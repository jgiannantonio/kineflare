import { settleReferral } from "@/server/account/codes";
import { confirmEmail, forgotPassword, sendConfirmation } from "@/server/account/email";
import { AccountError, createGuest, endSession, logIn, publicUser, resetPassword, signUp, startSession, userById, type User } from "@/server/auth";
import { signupMode } from "@/server/config";
import { balance } from "@/server/credits";
import { badRequest, clientKey, notFound, publicRoute, rateLimit, readJson } from "@/server/http";

const HOUR = 3_600_000;

/**
 * POST /api/auth/signup  { email, password, name?, invite? }   a guest who signs up keeps their work
 * POST /api/auth/login   { email, password }
 * POST /api/auth/guest                                 a throwaway account, so people can try first
 * On a server by invitation, signup needs `invite` and guest is refused: 403 invite_required.
 * POST /api/auth/logout
 * POST /api/auth/forgot  { email }            always the same answer; sends a link when this server sends mail
 * POST /api/auth/reset   { code, password }   a new password, with a link from a mail or the operator
 * POST /api/auth/confirm { code, password? }  proves an address, with the link sent to it. Needs the session of
 *                                      the account the link is for, or its password
 *
 * Signing up and logging in always start a new session.
 */
export const POST = publicRoute<{ action: string }>(async ({ req, user, params }) => {
  const who = clientKey(req);
  let next: User | null;
  let body: Record<string, unknown>;
  let fresh = false;
  try {
    switch (params.action) {
      case "signup":
        // By invitation, each account costs a code, and wrong codes are counted.
        if (signupMode() === "open") rateLimit(`signup:${who}`, 10, HOUR);
        body = await readJson(req);
        next = await signUp({ email: body.email, password: body.password, name: body.name, invite: body.invite, ref: body.ref }, user, who);
        settleReferral(next);
        if (next.pendingEmail) sendConfirmation(next.id);
        fresh = true;
        break;
      case "login":
        // Only against a flood: wrong passwords are counted in the database.
        rateLimit(`login:${who}`, 60, 60_000);
        body = await readJson(req);
        next = await logIn({ email: body.email, password: body.password }, who);
        fresh = true;
        break;
      case "guest":
        if (!user) rateLimit(`guest:${who}`, 10, HOUR);
        next = user ?? createGuest();
        fresh = !user;
        break;
      case "reset":
        body = await readJson(req);
        settleReferral(await resetPassword({ code: body.code, password: body.password }, who));
        await endSession();
        next = null;
        break;
      case "forgot":
        body = await readJson(req);
        forgotPassword(body.email, who);
        return { ok: true };
      case "confirm":
        body = await readJson(req);
        settleReferral(await confirmEmail({ code: body.code, password: body.password }, user, who));
        next = (user && userById(user.id)) ?? null;
        break;
      case "logout":
        await endSession();
        next = null;
        break;
      default:
        throw notFound();
    }
  } catch (err) {
    if (err instanceof AccountError) throw badRequest(err.message);
    throw err;
  }
  if (next && fresh) await startSession(next);
  return { user: next ? publicUser(next) : null, balance: next ? balance(next.id) : 0 };
});
