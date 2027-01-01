import { intParam, route } from "@/server/http";
import { openStream } from "@/server/super/hub";
import { ensureSuper } from "@/server/super/loop";

/** GET /api/super/events?timeout=900  The member's Server-Sent Events stream for every chat. It ends with the session. */
export const GET = route(({ req, user }) => {
  ensureSuper();
  return openStream(req, user.id, intParam(req, "timeout", 900, 1, 900) * 1000);
});
