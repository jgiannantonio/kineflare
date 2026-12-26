import "server-only";

import { createHash } from "node:crypto";
import { attempt, fromVisitor } from "./attempts";
import { signupMode } from "./config";
import { get, run } from "./db";
import { ApiError } from "./errors";

/**
 * Invitation codes. `node scripts/admin.mjs invite` makes them; this side only checks and uses
 * them. A code makes one account and then never works again.
 */

const refuse = (message: string) => new ApiError(403, "invite_required", message);

/** The hash of a code that would work now, or null when this server is open to everyone. */
export function checkInvite(code: unknown, client: string): string | null {
  if (signupMode() === "open") return null;
  if (typeof code !== "string" || !code.trim()) throw refuse("This site is by invitation. Use the link you were sent, or log in.");
  const tried = attempt(fromVisitor("invite", client));
  const hash = createHash("sha256").update(code.trim().slice(0, 200)).digest("hex");
  if (!get("SELECT 1 FROM invites WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?", hash, Date.now())) {
    throw refuse("That invitation does not work. It may have been used already, or be older than 14 days.");
  }
  tried.right();
  return hash;
}

/** Marks the code as used. Call inside the transaction that makes the account, so two people cannot share one. */
export function spendInvite(hash: string | null, userId: string) {
  if (hash === null) return;
  const now = Date.now();
  if (run("UPDATE invites SET used_at = ?, used_by = ? WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?", now, userId, hash, now).changes !== 1) {
    throw refuse("That invitation has just been used.");
  }
}

/** Guests are only for a server that is open to everyone. */
export function requireOpenSignup() {
  if (signupMode() !== "open") throw refuse("This site is by invitation. Log in, or use the link you were sent.");
}
