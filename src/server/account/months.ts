/** Calendar months for billing, in UTC. Pure, so `tests/account_months.py` can check any date. */

/** The same day `n` months later, or the last day of that month when it is shorter. */
export function addMonths(ms: number, n: number): number {
  const d = new Date(ms);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.getTime();
}

/**
 * The credit month that contains `now`, inside a subscription period.
 *
 * Every month is counted from the period start, not from the month before it. Counted one from the
 * next, a period that starts on the 31st moves to the 28th in February and stays there, which leaves
 * a few days at the end of a year that look like a 13th month and pay a 13th grant.
 */
export function creditWindow(periodStart: number, periodEnd: number, now: number): { start: number; end: number } {
  let month = 0;
  while (month < 11) {
    const next = addMonths(periodStart, month + 1);
    if (next > now || next >= periodEnd) break;
    month++;
  }
  return { start: addMonths(periodStart, month), end: Math.min(addMonths(periodStart, month + 1), periodEnd) };
}
