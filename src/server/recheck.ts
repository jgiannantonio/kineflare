import "server-only";

/**
 * Is the person behind this request still welcome?
 *
 * A request can take long: its body arrives as slowly as the sender likes, and a password check or
 * a look at an outside address takes time too. Meanwhile the session or the key it came with may
 * have ended: a new password, a reset, a revoked key, a suspension. So the wrappers (`route`,
 * `apiRoute`, the MCP endpoint) leave a check with the request and with its `User`, and it runs
 *  - after the body was read, in `readJson` and `readForm`, for every route;
 *  - inside the transaction that writes, where something lasting is made or time has passed.
 *
 * Work that goes on without its request loads its own `User` (`userById`), which has no check: it
 * may outlive the session that started it.
 */
const checks = new WeakMap<object, () => void>();

/** `check` throws the answer (401 or 403) when the way in has ended. */
export function recheckWith(check: () => void, ...from: object[]) {
  for (const it of from) checks.set(it, check);
}

export function recheck(from: object) {
  checks.get(from)?.();
}
