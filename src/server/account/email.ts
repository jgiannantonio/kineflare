import "server-only";

import { randomBytes } from "node:crypto";
import { attempt } from "@/server/attempts";
import { AccountError, cleanEmail, hashToken, userById, type User } from "@/server/auth";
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
 */

const HOUR = 3_600_000;
const newCode = () => randomBytes(24).toString("base64url");

/**
 * At most five mails of one sort an hour to one address, so nobody can fill a stranger's inbox.
 * The owner loses nothing: the last link sent is then less than an hour old and still works.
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

/** Sends the link for the member's pending address, or tells its owner that it is in use. After the answer. */
export function sendConfirmation(userId: string) {
  afterAnswer(async () => {
    const email = get<{ pending_email: string | null }>("SELECT pending_email FROM users WHERE id = ?", userId)?.pending_email;
    if (!email) return;
    if (get("SELECT 1 FROM users WHERE email = ?", email)) {
      if (mayMail("member", email)) await sendMail(mails.alreadyMember(email));
      return;
    }
    if (!mayMail("confirm", email)) return;
    const code = newCode();
    const now = Date.now();
    tx(() => {
      run("DELETE FROM account_links WHERE expires_at < ? OR (user_id = ? AND kind = 'confirm')", now, userId);
      run("INSERT INTO account_links (code_hash, kind, user_id, email, created_at, expires_at) VALUES (?, 'confirm', ?, ?, ?, ?)", hashToken(code), userId, email, now, now + 24 * HOUR);
    });
    await sendMail(mails.confirm(email, code));
  });
}

/** Uses a link from a mail. It works on any device; it does not log anyone in. */
export function confirmEmail(code: unknown, client: string): User {
  const tried = attempt([`confirm-from:${client}`]);
  const hash = typeof code === "string" ? hashToken(code.trim().slice(0, 200)) : "";
  const { user, before } = tx(() => {
    const row = get<{ id: string; email: string; before: string | null }>(
      `SELECT u.id, l.email, u.email AS before FROM account_links l JOIN users u ON u.id = l.user_id
        WHERE l.code_hash = ? AND l.kind = 'confirm' AND l.expires_at > ? AND u.pending_email = l.email AND u.suspended_at IS NULL`,
      hash,
      Date.now(),
    );
    if (!row || get("SELECT 1 FROM users WHERE email = ?", row.email)) {
      throw new AccountError("This link does not work any more. It may have been used already, or be older than a day. Log in and ask for a new one.");
    }
    run("DELETE FROM account_links WHERE user_id = ? AND kind = 'confirm'", row.id);
    run("UPDATE users SET email = ?, pending_email = NULL WHERE id = ?", row.email, row.id);
    // A link to set a new password that went to the old address must not outlive it.
    run("DELETE FROM password_resets WHERE user_id = ?", row.id);
    return { user: userById(row.id)!, before: row.before };
  });
  tried.right();
  if (before) afterAnswer(() => sendMail(mails.emailChanged(before, user.email!)));
  return user;
}

/**
 * "I lost my password." The answer is the same whether or not the address has an account, and
 * whether or not this server can send mail; everything that depends on it happens afterwards.
 */
export function forgotPassword(raw: unknown, client: string) {
  const email = cleanEmail(raw);
  attempt([`forgot-from:${client}`], { windowMs: HOUR });
  if (!mailOn()) return;
  afterAnswer(async () => {
    // An account that never confirmed can still be reached: using the link proves the address.
    const row =
      get<{ id: string }>("SELECT id FROM users WHERE email = ? AND suspended_at IS NULL", email) ??
      get<{ id: string }>("SELECT id FROM users WHERE email IS NULL AND is_guest = 0 AND pending_email = ? AND suspended_at IS NULL AND NOT EXISTS (SELECT 1 FROM users WHERE email = ?) ORDER BY created_at DESC LIMIT 1", email, email);
    if (!row || !mayMail("reset", email)) return;
    const code = newCode();
    const now = Date.now();
    tx(() => {
      run("DELETE FROM password_resets WHERE user_id = ? OR expires_at < ?", row.id, now); // only the newest link works
      run("INSERT INTO password_resets (code_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)", hashToken(code), row.id, now, now + HOUR);
    });
    await sendMail(mails.reset(email, code));
  });
}
