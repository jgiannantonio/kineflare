import { currentToken } from "@/server/account";
import { listSessions, signOutEverywhere, signOutOthers } from "@/server/account/profile";
import { endSession } from "@/server/auth";
import { route } from "@/server/http";

/** GET /api/account/sessions   Every signed-in session, newest first. */
export const GET = route(({ req, user }) => ({ sessions: listSessions(user.id, currentToken(req)) }));

/** DELETE /api/account/sessions[?all=1]   Signs out every session except this one, or with `all` this one too. */
export const DELETE = route(async ({ req, user }) => {
  if (req.nextUrl.searchParams.get("all") !== "1") return { signedOut: signOutOthers(user.id, currentToken(req)) };
  const signedOut = signOutEverywhere(user.id);
  await endSession();
  return { signedOut };
});
