import { publicUser } from "@/server/auth";
import { cancelEmailChange, changeEmail } from "@/server/account/profile";
import { clientKey, rateLimit, readJson, route } from "@/server/http";

/** POST /api/account/email  { email, password }   Where mail is on, the new address waits in `user.pendingEmail` for its link. */
export const POST = route(async ({ req, user }) => {
  rateLimit(`account-email:${user.id}`, 30, 3_600_000);
  const body = await readJson(req);
  return { user: publicUser(await changeEmail(user, { email: body.email, password: body.password }, clientKey(req))) };
});

/** DELETE /api/account/email   Forgets an address that was not confirmed yet. The one in use stays. */
export const DELETE = route(({ user }) => ({ user: publicUser(cancelEmailChange(user)) }));
