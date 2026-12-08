import { MILLI, TOPUP_PACKS } from "@/config/economy";
import { demoBillingOn } from "@/server/account/billing";
import { balance, grant } from "@/server/credits";
import { ApiError, badRequest, rateLimit, readJson, route } from "@/server/http";

/**
 * POST /api/wallet/topup  { packId }
 * There is no payment processor yet, so this adds the credits for free and says so.
 * Real provider spend stays capped by TREG_DAILY_BUDGET_USD. Turn it off with
 * KINEFLARE_DEMO_BILLING=off; it is off by default when KINEFLARE_PUBLIC=1.
 */
export const POST = route(async ({ req, user }) => {
  if (!demoBillingOn()) throw new ApiError(403, "forbidden", "Top-ups are not open yet.");
  const { packId } = await readJson(req);
  const pack = TOPUP_PACKS.find((p) => p.id === packId);
  if (!pack) throw badRequest("Pick a credit pack.");
  rateLimit(`topup:${user.id}`, 20, 3_600_000);
  grant(user.id, "topup", pack.credits * MILLI, `${pack.credits} credits (demo top-up)`);
  return { balance: balance(user.id) };
});
