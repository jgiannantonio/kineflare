import { resendConfirmation } from "@/server/account/profile";
import { clientKey, route } from "@/server/http";

/** POST /api/account/email/resend   Sends the link for the address that waits to be confirmed again. 429 when no more may be sent. */
export const POST = route(({ req, user }) => {
  resendConfirmation(user, clientKey(req));
  return { sent: true };
});
