import "server-only";

import { createHash, randomBytes, randomInt } from "node:crypto";
import { cookies, headers } from "next/headers";
import { GUEST_CREDITS, MILLI, SIGNUP_CREDITS } from "@/config/economy";
import { attempt, countConfirmation, fromVisitor } from "./attempts";
import { contactEmail, cookieSecure, mailOn, signupMode } from "./config";
import { grant } from "./credits";
import { get, newId, run, tx } from "./db";
import { endAccess } from "./developer/access";
import { ApiError, badRequest } from "./errors";
import { checkInvite, requireOpenSignup, spendInvite } from "./invites";
import { afterAnswer, mails, sendMail } from "./mail";
import { hashPassword, needsRehash, passwordProblem, verifyPassword } from "./passwords";

export const SESSION_COOKIE = "px_session";
const DEVICE_COOKIE = "px_device";
const SESSION_DAYS = 30;
/** A session nobody uses ends sooner. */
const IDLE_DAYS = 14;
const DEVICE_DAYS = 365;
const DAY = 86_400_000;

export interface User {
  id: string;
  /** Always an address that was proven, or one typed on a server that sends no mail. */
  email: string | null;
  /** An address waiting for the link sent to it to be used. */
  pendingEmail: string | null;
  handle: string;
  name: string;
  isGuest: boolean;
  plan: string;
  avatarAssetId: string | null;
  bio: string;
  createdAt: number;
}

interface UserRow {
  id: string;
  email: string | null;
  pending_email: string | null;
  handle: string;
  name: string;
  password_hash: string | null;
  is_guest: number;
  plan: string;
  avatar_asset_id: string | null;
  suspended_at: number | null;
  bio: string;
  created_at: number;
}

function toUser(r: UserRow): User {
  return {
    id: r.id,
    email: r.email,
    pendingEmail: r.pending_email,
    handle: r.handle,
    name: r.name,
    isGuest: r.is_guest === 1,
    plan: r.plan,
    avatarAssetId: r.avatar_asset_id,
    bio: r.bio,
    createdAt: r.created_at,
  };
}

/** What the browser may know about the signed-in member. */
export function publicUser(u: User) {
  return {
    id: u.id,
    email: u.email,
    pendingEmail: u.pendingEmail,
    handle: u.handle,
    name: u.name,
    isGuest: u.isGuest,
    plan: u.plan,
    avatarUrl: u.avatarAssetId ? `/api/assets/${u.avatarAssetId}/file` : null,
    bio: u.bio,
    createdAt: u.createdAt,
  };
}

/* -------------------------------- accounts -------------------------------- */

export class AccountError extends Error {}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function cleanEmail(raw: unknown): string {
  const email = String(raw ?? "").trim().toLowerCase();
  if (email.length > 254 || !EMAIL.test(email)) throw new AccountError("Enter a valid email address.");
  return email;
}

function cleanPassword(raw: unknown, email?: string): string {
  const password = String(raw ?? "");
  const problem = passwordProblem(password, email);
  if (problem) throw new AccountError(problem);
  return password;
}

/** The name of an account whose owner gave none. Never the address: other people can see a name. */
const NO_NAME = "Maker";

function cleanName(raw: unknown): string {
  return String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || NO_NAME;
}

/**
 * The first handle of an account. It is made from nothing the person typed: a handle that comes
 * out different because another one is taken would say that the address, or the name, is in use.
 */
export function randomHandle(): string {
  const letters = "abcdefghijklmnopqrstuvwxyz0123456789";
  for (;;) {
    const handle = `maker-${Array.from({ length: 8 }, () => letters[randomInt(letters.length)]).join("")}`;
    if (!get("SELECT 1 FROM users WHERE handle = ?", handle)) return handle;
  }
}

/** Null for a suspended member too, so work that runs without a request (schedules, batches, API keys) stops. */
export function userById(id: string): User | null {
  const row = get<UserRow>("SELECT * FROM users WHERE id = ? AND suspended_at IS NULL", id);
  return row ? toUser(row) : null;
}

export function createGuest(): User {
  requireOpenSignup();
  return tx(() => {
    const id = newId("usr");
    const tag = randomBytes(3).toString("hex");
    run("INSERT INTO users (id, handle, name, is_guest, created_at) VALUES (?, ?, ?, 1, ?)", id, `guest-${tag}`, "Guest", Date.now());
    grant(id, "grant", GUEST_CREDITS * MILLI, "Guest starter credits");
    return userById(id)!;
  });
}

/** True for an account that still has to use the link in its mail. Only where this server sends mail. */
export const unconfirmed = (user: User) => mailOn() && !user.isGuest && user.email === null && user.pendingEmail !== null;

/** Call before anything that spends money or gives out credits or keys. */
export function requireConfirmed(user: User) {
  if (unconfirmed(user)) throw new ApiError(403, "email_unconfirmed", `Confirm your email first. We sent a link to ${user.pendingEmail}.`);
}

/**
 * Creates an account. When `guest` is given, that guest account is upgraded in place,
 * so everything made as a guest is kept. On a server by invitation, `invite` must be a good code.
 *
 * On a server that sends mail the address stays pending until its link is used, and an address
 * that is taken gives exactly the same answer. Call `sendConfirmation` with the result: its mail is
 * counted here, before anything is written, so a mail that may not be sent is never promised.
 */
export async function signUp(input: { email: unknown; password: unknown; name?: unknown; invite?: unknown; ref?: unknown }, guest: User | null, client: string): Promise<User> {
  const invite = checkInvite(input.invite, client);
  const email = cleanEmail(input.email);
  const password = cleanPassword(input.password, email);
  const name = cleanName(input.name);
  const id = guest?.isGuest ? guest.id : newId("usr");
  if (mailOn()) countConfirmation(email, id, client);
  const hash = await hashPassword(password);
  const ref = typeof input.ref === "string" ? input.ref.trim().slice(0, 40) || null : null;
  const [proven, pending] = mailOn() ? [null, email] : [email, null];
  return tx(() => {
    if (proven && get("SELECT 1 FROM users WHERE email = ?", proven)) throw new AccountError("An account with that email already exists.");
    if (guest?.isGuest) {
      const upgraded = run(
        "UPDATE users SET email = ?, pending_email = ?, pending_ref = ?, name = ?, handle = ?, password_hash = ?, is_guest = 0 WHERE id = ? AND is_guest = 1",
        proven,
        pending,
        ref,
        name,
        randomHandle(),
        hash,
        guest.id,
      ).changes;
      if (upgraded !== 1) throw new AccountError("This guest account has just been turned into an account. Reload the page.");
      spendInvite(invite, guest.id);
      grant(guest.id, "grant", (SIGNUP_CREDITS - GUEST_CREDITS) * MILLI, "Welcome credits");
      run("DELETE FROM sessions WHERE user_id = ?", guest.id);
      return userById(guest.id)!;
    }
    run(
      "INSERT INTO users (id, email, pending_email, pending_ref, handle, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      id,
      proven,
      pending,
      ref,
      randomHandle(),
      name,
      hash,
      Date.now(),
    );
    spendInvite(invite, id);
    grant(id, "grant", SIGNUP_CREDITS * MILLI, "Welcome credits");
    return userById(id)!;
  });
}

/**
 * Checks an email and password. Wrong ones count against the account and against the address
 * they come from, when that is known. A browser that has logged in to the account before is counted on its own, so
 * a stranger who keeps guessing cannot keep its owner out. (Neither can they stop a reset link,
 * and using one makes a new browser known.)
 */
export async function logIn(input: { email: unknown; password: unknown }, client: string): Promise<User> {
  const email = String(input.email ?? "").trim().toLowerCase().slice(0, 254);
  const wrong = () => new AccountError(`That email and password do not match.${mailOn() ? " If your account is new, open the link we mailed you first." : ""}`);
  const row = get<UserRow>("SELECT * FROM users WHERE email = ?", email);
  const device = (await cookies()).get(DEVICE_COOKIE)?.value;
  const known = row && device && get("SELECT 1 FROM login_devices WHERE user_id = ? AND device_hash = ?", row.id, hashToken(device));
  const tried = attempt(known ? [`login-device:${row.id}:${hashToken(device)}`] : [`login:${email}`, ...fromVisitor("login", client)]);
  const password = String(input.password ?? "");
  if (!(await verifyPassword(password, row?.password_hash ?? null)) || !row) throw wrong();
  tried.right();
  const renewed = needsRehash(row.password_hash) ? await hashPassword(password) : null;
  // The password may have been changed, or the account suspended, while the hash was running.
  const now = get<UserRow>("SELECT * FROM users WHERE id = ?", row.id);
  if (!now || now.password_hash !== row.password_hash) throw wrong();
  if (now.suspended_at !== null) {
    const to = contactEmail();
    throw new ApiError(403, "suspended", `This account is suspended.${to ? ` Write to ${to} about it.` : ""}`);
  }
  if (renewed) run("UPDATE users SET password_hash = ? WHERE id = ?", renewed, row.id);
  return toUser(now);
}

/** Asks for the password of an account again before something that matters. Wrong ones are counted per account. It takes a moment: `recheck` the person before writing. */
export async function requirePassword(userId: string, password: unknown) {
  if (typeof password !== "string" || !password) throw badRequest("Enter your current password.");
  const tried = attempt([`password:${userId}`]);
  const hash = get<{ password_hash: string | null }>("SELECT password_hash FROM users WHERE id = ?", userId)?.password_hash ?? null;
  const right = await verifyPassword(password, hash);
  // It may have been changed while this ran. The old one opens nothing then.
  if (!right || !get("SELECT 1 FROM users WHERE id = ? AND password_hash = ?", userId, hash)) throw new ApiError(403, "wrong_password", "That password is not right.");
  tried.right();
}

/**
 * Sets a new password with a code from a mail or from `node scripts/admin.mjs reset-password`.
 * The code works once, for an hour. People do this when somebody else is in their account, so
 * everything that was open ends with it: sessions, API keys, webhooks and a waiting download.
 */
export async function resetPassword(input: { code: unknown; password: unknown }, client: string): Promise<User> {
  const code = typeof input.code === "string" ? hashToken(input.code.trim().slice(0, 200)) : "";
  const find = () =>
    get<{ id: string; email: string | null; pending_email: string | null; mailed_to: string | null }>(
      // A mailed link is dead once the account no longer goes by the address it was mailed to.
      `SELECT u.id, u.email, u.pending_email, r.email AS mailed_to FROM password_resets r JOIN users u ON u.id = r.user_id
        WHERE r.code_hash = ? AND r.expires_at > ? AND u.suspended_at IS NULL AND (r.email IS NULL OR r.email = COALESCE(u.email, u.pending_email))`,
      code,
      Date.now(),
    );
  const dead = () => new AccountError("This link does not work any more. It may have been used already, or be older than an hour. Ask for a new one.");
  const tried = attempt(fromVisitor("reset", client));
  const row = find();
  if (!row) throw dead();
  tried.right();
  const hash = await hashPassword(cleanPassword(input.password, row.email ?? row.pending_email ?? undefined));
  const email = tx(() => {
    const user = find();
    if (!user) throw dead();
    run("DELETE FROM password_resets WHERE user_id = ?", user.id);
    run("UPDATE users SET password_hash = ? WHERE id = ?", hash, user.id);
    run("DELETE FROM sessions WHERE user_id = ?", user.id);
    run("DELETE FROM login_devices WHERE user_id = ?", user.id);
    run("DELETE FROM account_links WHERE user_id = ? AND kind = 'export'", user.id);
    endAccess(user.id);
    // An account that never confirmed: a link mailed to its address is the proof. The operator's link
    // went to nobody's address and proves none, except where no mail is sent and none is asked for.
    if (!user.email && user.pending_email && (user.mailed_to || !mailOn()) && !get("SELECT 1 FROM users WHERE email = ?", user.pending_email)) {
      run("UPDATE users SET email = pending_email, pending_email = NULL WHERE id = ?", user.id);
      run("DELETE FROM account_links WHERE user_id = ?", user.id);
      return user.pending_email;
    }
    return user.email;
  });
  await knowDevice(row.id);
  if (email) tellPasswordChanged(email);
  return userById(row.id)!;
}

export function tellPasswordChanged(email: string) {
  if (mailOn()) afterAnswer(() => sendMail(mails.passwordChanged(email)));
}

/* -------------------------------- sessions -------------------------------- */

/** How a session token is stored. The token itself is never written down. */
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

const SEEN_EVERY = 60_000;

/** The person behind a session that still counts, or null. Changes nothing. */
function liveSession(hash: string, now: number) {
  const row = get<UserRow & { seen_at: number | null }>(
    "SELECT u.*, s.last_seen_at AS seen_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND COALESCE(s.last_seen_at, s.created_at) > ? AND u.suspended_at IS NULL",
    hash,
    now,
    now - IDLE_DAYS * DAY,
  );
  // A guest made while the server was open has no way in once it is by invitation.
  return !row || (row.is_guest === 1 && signupMode() === "invite") ? null : row;
}

/** For something that stays open longer than one request: is this session still good? */
export const sessionAlive = (token: string) => liveSession(hashToken(token), Date.now()) !== null;

export function userFromToken(token: string): User | null {
  const hash = hashToken(token);
  const now = Date.now();
  const row = liveSession(hash, now);
  if (!row) return null;
  // "Last active" for the sessions screen. One write a minute per session at most.
  if (now - (row.seen_at ?? 0) > SEEN_EVERY) run("UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?", now, hash);
  return toUser(row);
}

/** Leaves a mark in this browser that says it has logged in to the account before. It opens nothing by itself. */
async function knowDevice(userId: string) {
  const jar = await cookies();
  const token = jar.get(DEVICE_COOKIE)?.value ?? randomBytes(32).toString("base64url");
  const now = Date.now();
  run("DELETE FROM login_devices WHERE seen_at < ?", now - DEVICE_DAYS * DAY);
  run("INSERT INTO login_devices (user_id, device_hash, seen_at) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET seen_at = excluded.seen_at", userId, hashToken(token), now);
  jar.set(DEVICE_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: cookieSecure(), path: "/api", maxAge: DEVICE_DAYS * 86_400 });
}

/**
 * Starts a session and sets the cookie. The session this browser had before ends, so a token
 * from before a log-in or a password change is worth nothing afterwards. Only the token's hash
 * is stored. The browser's user-agent is kept so the member can tell their devices apart; no address is kept.
 */
export async function startSession(user: User) {
  const userId = user.id;
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  const before = (await cookies()).get(SESSION_COOKIE)?.value;
  if (before) run("DELETE FROM sessions WHERE token_hash = ?", hashToken(before));
  const agent = ((await headers()).get("user-agent") ?? "").slice(0, 300) || null;
  run(
    "INSERT INTO sessions (token_hash, user_id, created_at, expires_at, user_agent, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)",
    hashToken(token),
    userId,
    now,
    now + SESSION_DAYS * DAY,
    agent,
    now,
  );
  run("DELETE FROM sessions WHERE expires_at < ? OR COALESCE(last_seen_at, created_at) < ?", now, now - IDLE_DAYS * DAY);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: cookieSecure(),
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
  if (!user.isGuest) await knowDevice(userId);
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) run("DELETE FROM sessions WHERE token_hash = ?", hashToken(token));
  jar.delete(SESSION_COOKIE);
}
