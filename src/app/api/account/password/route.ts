import { currentToken } from "@/server/account";
import { changePassword } from "@/server/account/profile";
import { startSession } from "@/server/auth";
import { rateLimit, readJson, route } from "@/server/http";

/** POST /api/account/password  { currentPassword, newPassword }   Ends every other session and gives this one a new token. */
export const POST = route(async ({ req, user }) => {
  rateLimit(`account-password:${user.id}`, 30, 3_600_000);
  const body = await readJson(req);
  const signedOut = await changePassword(user, { currentPassword: body.currentPassword, newPassword: body.newPassword }, currentToken(req));
  await startSession(user);
  return { changed: true, signedOut };
});
