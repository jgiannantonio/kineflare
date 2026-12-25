import "server-only";

import { createHash } from "node:crypto";
import { all, run, tx } from "./db";
import { ApiError } from "./errors";

/**
 * Counts wrong passwords and codes in the database, so a restart or a second process does not
 * give a guesser a fresh start.
 *
 * A try is written down before the password is checked and crossed out when it was right.
 * Counting afterwards would let a hundred guesses sent at once all pass the check first.
 */

const MINUTE = 60_000;
const KEEP = 24 * 60 * MINUTE;

export interface Attempt {
  /** The password or code was right: this try no longer counts. */
  right(): void;
}

export function attempt(keys: string[], { max = 10, windowMs = 15 * MINUTE } = {}): Attempt {
  const hashed = keys.map((k) => createHash("sha256").update(`attempt:${k}`).digest("hex"));
  const ids = tx(() => {
    const now = Date.now();
    run("DELETE FROM auth_attempts WHERE at < ?", now - KEEP);
    let until = 0;
    for (const key of hashed) {
      const recent = all<{ at: number }>("SELECT at FROM auth_attempts WHERE key = ? AND at > ? ORDER BY at DESC LIMIT ?", key, now - windowMs, max);
      if (recent.length >= max) until = Math.max(until, recent[max - 1].at + windowMs);
    }
    if (until > 0) throw tooMany(until - now);
    return hashed.map((key) => run("INSERT INTO auth_attempts (key, at) VALUES (?, ?)", key, now).lastInsertRowid);
  });
  return { right: () => ids.forEach((id) => run("DELETE FROM auth_attempts WHERE id = ?", id)) };
}

function tooMany(ms: number): ApiError {
  const minutes = Math.max(1, Math.ceil(ms / MINUTE));
  return new ApiError(429, "too_many_attempts", `Too many tries. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`, Math.max(1, Math.ceil(ms / 1000)));
}
