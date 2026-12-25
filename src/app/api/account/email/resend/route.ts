import { resendConfirmation } from "@/server/account/profile";
import { route } from "@/server/http";

/** POST /api/account/email/resend   Sends the link for the address that waits to be confirmed again. */
export const POST = route(({ user }) => {
  resendConfirmation(user);
  return { sent: true };
});
