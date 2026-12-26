import "server-only";

import { get, run } from "../db";

/** What opens an account, or sends its work away, without a password: API keys and webhooks. */

export function accessLeft(userId: string): { keys: number; webhooks: number } {
  return get<{ keys: number; webhooks: number }>(
    `SELECT (SELECT COUNT(*) FROM dev_api_keys WHERE user_id = ? AND revoked_at IS NULL) AS keys,
            (SELECT COUNT(*) FROM dev_webhooks WHERE user_id = ? AND enabled = 1) AS webhooks`,
    userId,
    userId,
  )!;
}

/** Revokes every key for good and switches every webhook off. The member can switch those on again. */
export function endAccess(userId: string) {
  run("UPDATE dev_api_keys SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", Date.now(), userId);
  run("UPDATE dev_webhooks SET enabled = 0 WHERE user_id = ?", userId);
}
