import "server-only";

import { all, run } from "./db";
import { expireTrash } from "./library/trash";

/**
 * Removes what has had its time, every hour. The privacy page names these times, so they must
 * hold on a quiet server too, and for people who never come back.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** API calls are listed for this long. */
const CALLS_DAYS = 30;

const state = ((globalThis as unknown as { __kineflareExpiry?: { timer?: NodeJS.Timeout } }).__kineflareExpiry ??= {});

/** Starts the loop. Safe to call again. */
export function ensureExpiry() {
  if (state.timer) return;
  state.timer = setInterval(sweep, HOUR);
  state.timer.unref?.();
  sweep();
}

function sweep() {
  const now = Date.now();
  const jobs: [string, () => unknown][] = [
    ["trash", () => all<{ user_id: string }>("SELECT DISTINCT user_id FROM library_trash").forEach((t) => expireTrash(t.user_id, now))],
    ["API calls", () => run("DELETE FROM dev_request_log WHERE created_at < ?", now - CALLS_DAYS * DAY)],
    ["attempts", () => run("DELETE FROM auth_attempts WHERE at < ?", now - DAY)],
    // The number of views is on the post. These rows only stop a second count on the same day.
    ["views", () => run("DELETE FROM community_views WHERE day < ?", Math.floor(now / DAY))],
    ["spending of deleted accounts", () => run("DELETE FROM spend_kept WHERE at < ?", now - DAY)],
    ["links", () => (run("DELETE FROM account_links WHERE expires_at < ?", now), run("DELETE FROM password_resets WHERE expires_at < ?", now))],
  ];
  for (const [what, remove] of jobs) {
    try {
      remove();
    } catch (err) {
      console.error(`[expiry] ${what}:`, err instanceof Error ? err.message : err);
    }
  }
}
