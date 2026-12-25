"use client";

import { RotateCw } from "lucide-react";
import useSWR from "swr";
import { MILLI, formatCredits } from "@/config/economy";
import { pricingCopy as t } from "@/content/pricing";
import { errorMessage, fetcher } from "@/lib/api";
import { Button } from "@/ui";

/** The part of `GET /api/billing/plans` shown here. Money is US cents, credits are whole. */
interface Plan {
  id: string;
  name: string;
  rank: number;
  priceMonthCents: number;
  priceYearCents: number;
  monthlyCredits: number;
  concurrency: number;
}

/** 1900 -> "$19", 1583 -> "$15.83". */
function money(cents: number): string {
  const digits = cents % 100 === 0 ? 0 : 2;
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** A plain list of the plans. There is nothing to press: nobody can pay yet. */
export function PricingPage() {
  const { data, error, mutate } = useSWR<{ plans: Plan[] }>("/api/billing/plans", fetcher, { revalidateOnFocus: false });
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6 px-4 pt-12 pb-20">
      <h1 className="text-[32px] leading-10 font-semibold tracking-[-0.03em] text-text-primary">{t.title}</h1>
      <p className="text-base leading-6 text-text-primary">{t.lead}</p>
      {error ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl border border-border-subtle bg-surface-primary p-6">
          <p className="text-sm leading-5 text-text-primary">
            {t.failed} {errorMessage(error)}
          </p>
          <Button variant="outline" size="md" onClick={() => mutate()}>
            <RotateCw className="size-4" strokeWidth={1.5} aria-hidden />
            {t.retry}
          </Button>
        </div>
      ) : !data ? (
        <div aria-hidden data-skeleton className="shimmer h-[300px] rounded-2xl bg-surface-secondary" />
      ) : (
        <ul className="flex flex-col rounded-2xl border border-border-subtle bg-surface-primary px-6">
          {data.plans.map((p) => (
            <li key={p.id} data-plan={p.id} className="flex flex-col gap-1 border-b border-border-subtle py-4 last:border-b-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
              <h2 className="text-base leading-6 font-semibold text-text-primary">{p.name}</h2>
              <div className="flex flex-col gap-1 text-sm leading-5 sm:items-end sm:text-right">
                <p data-price className="text-text-primary">
                  {p.priceMonthCents === 0 ? t.free : `${t.perMonth(money(p.priceMonthCents))}, ${t.or} ${t.perYear(money(p.priceYearCents))}`}
                </p>
                <p className="text-text-secondary">
                  {p.monthlyCredits > 0 ? t.monthlyCredits(formatCredits(p.monthlyCredits * MILLI)) : t.noMonthlyCredits} · {t.jobs(p.concurrency)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm leading-5 text-text-secondary">
        {t.credits} {t.currency}
      </p>
    </div>
  );
}
