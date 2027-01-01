import { currentToken } from "@/server/account";
import { changePassword } from "@/server/account/profile";
import { startSession } from "@/server/auth";
import { rateLimit, readJson, route } from "@/server/http";

/**
 * POST /api/account/password  { currentPassword, newPassword, endKeys? }
 * Ends every other session and gives this one a new token. `endKeys: true` also revokes the API
 * keys and switches the webhooks off; `keysLeft` and `webhooksLeft` say what still works.
 */
export const POST = route(async ({ req, user }) => {
  rateLimit(`account-password:${user.id}`, 30, 3_600_000);
  const body = await readJson(req);
  const done = await changePassword(user, { currentPassword: body.currentPassword, newPassword: body.newPassword, endKeys: body.endKeys }, currentToken(req));
  await startSession(user);
  return { changed: true, ...done };
});
