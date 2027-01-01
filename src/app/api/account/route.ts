import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/server/auth";
import { accountOverview } from "@/server/account";
import { deleteAccount } from "@/server/account/profile";
import { rateLimit, readJson, route } from "@/server/http";

/** GET /api/account   Profile, balance, subscription and preferences in one read. */
export const GET = route(({ user }) => accountOverview(user));

/** DELETE /api/account  { confirm: "DELETE", password }   password is not needed for guests. */
export const DELETE = route(async ({ req, user }) => {
  rateLimit(`account-delete:${user.id}`, 30, 3_600_000);
  const body = await readJson(req);
  await deleteAccount(user, { password: body.password, confirm: body.confirm });
  (await cookies()).delete(SESSION_COOKIE);
  return { deleted: true };
});
