import "server-only";

import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { COMMON_PASSWORDS } from "./common-passwords";

/** Choosing, hashing and checking passwords. */

export const PASSWORD_MIN = 10;
const PASSWORD_MAX = 200;

/** Why a new password is refused, or null when it is good. */
export function passwordProblem(password: string, email?: string | null): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters for the password.`;
  if (password.length > PASSWORD_MAX) return "That password is too long.";
  const plain = password.toLowerCase();
  if (COMMON_PASSWORDS.has(plain) || /^(.)\1+$/.test(plain) || plain === email?.toLowerCase()) {
    return "That password is one of the first that people guess. Choose another.";
  }
  return null;
}

// OWASP's scrypt advice at 32 MiB a hash. `s1` is what this app used before; it is still read.
const S2: ScryptOptions = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const S1: ScryptOptions = { N: 2 ** 14, r: 8, p: 1 };
/** With S1, the same work as one S2, so an old hash does not answer faster than a new one. */
const S1_REST: ScryptOptions = { N: 2 ** 14, r: 8, p: 5 };

// Hashing runs off the main thread. Two at a time, so a burst of log-ins cannot fill the
// memory or hold every thread that reading files needs.
const AT_ONCE = 2;
let running = 0;
const waiting: (() => void)[] = [];

async function derive(password: string, salt: Buffer, options: ScryptOptions): Promise<Buffer> {
  if (running >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
  else running++;
  try {
    return await new Promise((resolve, reject) => scrypt(password, salt, 64, options, (err, key) => (err ? reject(err) : resolve(key))));
  } finally {
    const next = waiting.shift();
    if (next) next(); // hands its place over, so `running` stays as it is
    else running--;
  }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `s2$${salt.toString("base64")}$${(await derive(password, salt, S2)).toString("base64")}`;
}

/** Checks a password. Does the same work when there is no account, so timing does not say which emails exist. */
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  const [scheme, salt, hash] = (stored ?? "").split("$");
  const old = scheme === "s1";
  const known = (old || scheme === "s2") && !!salt && !!hash;
  const saltBytes = known ? Buffer.from(salt, "base64") : Buffer.alloc(16);
  const text = password.slice(0, PASSWORD_MAX + 1);
  const actual = await derive(text, saltBytes, old ? S1 : S2);
  if (old) await derive(text, saltBytes, S1_REST);
  const expected = known ? Buffer.from(hash, "base64") : Buffer.alloc(64);
  return expected.length === actual.length && timingSafeEqual(actual, expected) && known;
}

/** True for a hash made with older settings. Renew it when the password is next typed. */
export const needsRehash = (stored: string | null) => !stored?.startsWith("s2$");
