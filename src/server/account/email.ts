import "server-only";

import { randomBytes } from "node:crypto";
import { attempt, fromVisitor } from "@/server/attempts";
import { AccountError, cleanEmail, hashToken, requirePassword, userById, type User } from "@/server/auth";
import { mailOn } from "@/server/config";
import { get, run, tx } from "@/server/db";
import { ApiError } from "@/server/errors";
import { afterAnswer, mails, sendMail } from "@/server/mail";

/**
 * Proving that an address belongs to the person who typed it.
 *
 * An address counts (`users.email`) only after the link sent to it was used. Until then it waits
 * in `users.pending_email`, where several accounts may name the same one. So nobody can hold
 * somebody else's address, and no answer on the screen ever says that an address is taken: the
 * person who reads mail there is told instead.
 *
 * Opening the link is not enough either. A stranger can make an account with your address, and the
 * mail comes to you. So a link counts only together with its own account: the browser that is
 * logged in to it, or its password.
 */

const HOUR = 3_600_000;
const newCode = () => randomBytes(24).toString("base64url");

/**
 * At most five mails of one sort an hour to one address, so nobody can fill a member's inbox.
 * The owner loses nothing: the last link sent is then less than an hour old and still works.
 * Links that confirm an address are counted by `countConfirmation` instead.
 */
function mayMail(sort: string, email: string): boolean {
  try {
    attempt([`mail-${sort}:${email}`], { max: 5, windowMs: HOUR });
    return true;
  } catch (err) {
    if (err instanceof ApiError) return false;
    throw err;
  }
}

/**
 * Sends the link for the member's pending address, or tells its owner that it is in use. After the
 * answer. Call `countConfirmation` first, before the address is written down.
 */
export function sendConfirmation(userId: string) {
  afterAnswer(async () => {
    const who = get<{ pending_email: string | null; handle: string }>("SELECT pending_email, handle FROM users WHERE id = ?", userId);
    const email = who?.pending_email;
    if (!email) return;
    if (get("SELECT 1 FROM users WHERE email = ?", email)) {
      if (mayMail("member", email)) await sendMail(mails.alreadyMember(email));
      return;
    }
    const code = newCode();
    const now = Date.now();
    tx(() => {
      run("DELETE FROM account_links WHERE expires_at < ? OR (user_id = ? AND kind = 'confirm')", now, userId);
      run("INSERT INTO account_links (code_hash, kind, user_id, email, created_at, expires_at) VALUES (?, 'confirm', ?, ?, ?, ?)", hashToken(code), userId, email, now, now + 24 * HOUR);
    });
    await sendMail(mails.confirm(email, code, who.handle));
  });
}

/**
 * Uses a link from a mail, in the browser that is logged in to its account (`by`) or, anywhere else,
 * with the password of that account. It logs nobody in.
 */
export async function confirmEmail(input: { code: unknown; password?: unknown }, by: User | null, client: string): Promise<User> {
  const tried = attempt(fromVisitor("confirm", client));
  const hash = typeof input.code === "string" ? hashToken(input.code.trim().slice(0, 200)) : "";
  const find = () => {
    const row = get<{ id: string; email: string; handle: string; before: string | null }>(
      `SELECT u.id, l.email, u.handle, u.email AS before FROM account_links l JOIN users u ON u.id = l.user_id
        WHERE l.code_hash = ? AND l.kind = 'confirm' AND l.expires_at > ? AND u.pending_email = l.email AND u.suspended_at IS NULL`,
      hash,
      Date.now(),
    );
    if (!row || get("SELECT 1 FROM users WHERE email = ?", row.email)) {
      throw new AccountError("This link does not work any more. It may have been used already, or be older than a day. If you cannot log in, set a new password: the link we mail you for that confirms your address too.");
    }
    return row;
  };
  const asked = find();
  tried.right();
  if (by?.id !== asked.id) {
    if (!input.password) {
      throw new ApiError(403, "password_needed", `This link is for the account @${asked.handle}. Enter the password of that account to confirm. If you did not make it, close this page: your address will not be used.`);
    }
    await requirePassword(asked.id, input.password);
  }
  const { user, before } = tx(() => {
    const row = find(); // It may have been used while the password was checked.
    run("DELETE FROM account_links WHERE user_id = ? AND kind = 'confirm'", row.id);
    run("UPDATE users SET email = ?, pending_email = NULL WHERE id = ?", row.email, row.id);
    // A link to set a new password that went to the old address must not outlive it.
    run("DELETE FROM password_resets WHERE user_id = ?", row.id);
    return { user: userById(row.id)!, before: row.before };
  });
  if (before) afterAnswer(() => sendMail(mails.emailChanged(before, user.email!)));
  return user;
}

/**
 * "I lost my password." The answer is the same whether or not the address has an account, and
 * whether or not this server can send mail; everything that depends on it happens afterwards.
 */
export function forgotPassword(raw: unknown, client: string) {
  const email = cleanEmail(raw);
  attempt(fromVisitor("forgot", client), { windowMs: HOUR });
  if (!mailOn()) return;
  afterAnswer(async () => {
    // An account that never confirmed can still be reached: using the link proves the address.
    const row =
      get<{ id: string; handle: string }>("SELECT id, handle FROM users WHERE email = ? AND suspended_at IS NULL", email) ??
      get<{ id: string; handle: string }>("SELECT id, handle FROM users WHERE email IS NULL AND is_guest = 0 AND pending_email = ? AND suspended_at IS NULL AND NOT EXISTS (SELECT 1 FROM users WHERE email = ?) ORDER BY created_at DESC LIMIT 1", email, email);
    if (!row || !mayMail("reset", email)) return;
    const code = newCode();
    const now = Date.now();
    tx(() => {
      // Only the newest mailed link works. The operator's stays: anybody can ask for a mail.
      run("DELETE FROM password_resets WHERE (user_id = ? AND email IS NOT NULL) OR expires_at < ?", row.id, now);
      run("INSERT INTO password_resets (code_hash, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)", hashToken(code), row.id, email, now, now + HOUR);
    });
    await sendMail(mails.reset(email, code, row.handle));
  });
}
