/**
 * The words on the pricing page. Every price, credit amount and limit comes from the server
 * (`/api/billing/plans`). Nothing here may state a number the server does not own.
 */
export const pricingCopy = {
  title: "Pricing",
  lead: "Nobody can pay for a plan yet. These are the prices we have in mind. No card is asked for and nothing is charged.",
  credits: "Every generation uses credits. The price shows on the Generate button before you press it, and a job that fails costs nothing.",
  free: "Free",
  perMonth: (price: string) => `${price} a month`,
  perYear: (price: string) => `${price} a year`,
  or: "or",
  monthlyCredits: (n: string) => `${n} credits a month`,
  noMonthlyCredits: "No monthly credits",
  jobs: (n: number) => `${n} jobs at once`,
  currency: "Prices are in US dollars.",
  failed: "The plans could not be loaded.",
  retry: "Try again",
} as const;
