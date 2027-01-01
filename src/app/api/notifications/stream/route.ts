import { intParam, route } from "@/server/http";
import { subscribe, syncNotices, unreadCount } from "@/server/notify";
import { sessionStream } from "@/server/stream";

/** How often the stream re-checks jobs and balance, since the worker has no hooks yet. */
const SYNC_MS = 3000;

/**
 * GET /api/notifications/stream?heartbeat=15&timeout=300
 * Server-sent events for the signed-in member. The stream ends with the session.
 *   event: ready   data: { unread }           once, on open
 *   event: notice  data: { notice, unread }   a new notice
 *   event: unread  data: { unread }           the count changed (read, deleted)
 *   event: bye     data: { reconnect: true }  the server is closing; EventSource reconnects by itself
 *   ": ping"                                  heartbeat comment, ignored by EventSource
 */
export const GET = route(({ req, user }) =>
  sessionStream(req, {
    first: "retry: 3000\n\n",
    heartbeatMs: intParam(req, "heartbeat", 15, 1, 60) * 1000,
    lifetimeMs: intParam(req, "timeout", 300, 1, 900) * 1000,
    start({ send }) {
      const unsubscribe = subscribe(user.id, (e) => send(e.event, e.data));
      const tick = setInterval(() => {
        try {
          syncNotices(user.id);
        } catch (err) {
          console.error("[notify] sync failed:", (err as Error).message);
        }
      }, SYNC_MS);
      syncNotices(user.id, true); // may send "notice" events through the subscription above
      send("ready", { unread: unreadCount(user.id) });
      return () => {
        unsubscribe();
        clearInterval(tick);
      };
    },
  }),
);
