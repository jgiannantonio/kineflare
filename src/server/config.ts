import "server-only";

/**
 * Deployment settings that decide how open the app is. Read from the environment on every
 * call, so a test or a restart with new settings never sees a stale value.
 *
 * `KINEFLARE_PUBLIC=1` says "this server is reachable from the internet". It turns on the
 * checks in `publicConfigProblems()` (the server refuses to start until they pass) and closes
 * the demo-only ways to get free credits unless the operator opens them on purpose.
 */

// Yes/no settings. Case does not matter, so `TRUE` or `Yes` mean what the operator meant.
const word = (v: string | undefined) => v?.trim().toLowerCase() ?? "";
const on = (v: string | undefined) => ["1", "on", "true", "yes"].includes(word(v));
const off = (v: string | undefined) => ["0", "off", "false", "no"].includes(word(v));

/** True when the operator says the app is open to the internet. */
export function isPublicDeployment(): boolean {
  return on(process.env.KINEFLARE_PUBLIC);
}

/**
 * True when KINEFLARE_PUBLIC holds something that is neither yes nor no (a typo such as
 * `ture`). Reading that as "private" would skip every public check without a word, so the
 * server refuses to start instead.
 */
function publicFlagUnclear(): boolean {
  const v = process.env.KINEFLARE_PUBLIC;
  return word(v) !== "" && !on(v) && !off(v);
}

/**
 * The sample billing: the free top-up button, demo plan changes and the sample promo codes.
 * `KINEFLARE_DEMO_BILLING=off` closes it and `=on` (or `1`) opens it. Left unset, it is open on
 * a private install and closed on a public one.
 */
export function demoBillingOn(): boolean {
  const v = process.env.KINEFLARE_DEMO_BILLING;
  if (off(v)) return false;
  if (on(v)) return true;
  return !isPublicDeployment();
}

/** True when generations go to the paid gateway. Mirrors `tregMode()` without importing it. */
function liveGenerations(): boolean {
  const mode = process.env.TREG_MODE?.trim();
  if (mode === "mock") return false;
  if (mode === "live") return true;
  return !!process.env.TREG_TOKEN?.trim();
}

/**
 * What stops a public deployment from starting safely. Empty means ready. Each line says what
 * to set; none of them repeats a secret.
 */
export function publicConfigProblems(): string[] {
  if (publicFlagUnclear()) return ["KINEFLARE_PUBLIC must be 1 (open to the internet) or 0 (this machine only)."];
  if (!isPublicDeployment()) return [];
  const problems: string[] = [];
  const raw = process.env.KINEFLARE_ORIGIN?.trim();
  let origin: URL | null = null;
  try {
    origin = raw ? new URL(raw) : null;
  } catch {
    origin = null;
  }
  if (!origin) problems.push("KINEFLARE_ORIGIN must be the public https address, for example https://kineflare.example.com.");
  else if (origin.protocol !== "https:") problems.push("KINEFLARE_ORIGIN must start with https:// on a public server.");
  if (process.env.COOKIE_SECURE !== "1") problems.push("COOKIE_SECURE must be 1 on a public server, so the session cookie only travels over https.");
  if (liveGenerations()) {
    const budget = Number(process.env.TREG_DAILY_BUDGET_USD);
    if (!process.env.TREG_DAILY_BUDGET_USD?.trim() || !Number.isFinite(budget) || budget <= 0) {
      problems.push("TREG_DAILY_BUDGET_USD must be set to a positive number of dollars when real generations are on.");
    }
  }
  return problems;
}

/**
 * Called once at start-up. A public server with unsafe settings stops here with a list of what
 * to fix, instead of serving people with them.
 */
export function enforcePublicConfig(): void {
  const problems = publicConfigProblems();
  if (problems.length > 0) {
    console.error(`[boot] KINEFLARE_PUBLIC is set, but this server is not ready to be public:\n  - ${problems.join("\n  - ")}`);
    process.exit(1);
  }
  console.log(`[boot] ${configSummary()}`);
}

/** One line for the log at start-up. Names settings, never their values when they are secrets. */
export function configSummary(): string {
  const parts = [
    `public=${isPublicDeployment() ? "yes" : "no"}`,
    `generations=${liveGenerations() ? "live" : "mock"}`,
    `demo-billing=${demoBillingOn() ? "on" : "off"}`,
    `secure-cookie=${process.env.COOKIE_SECURE === "1" ? "yes" : "no"}`,
    `super=${process.env.SUPER_MODE === "live" ? "live" : "mock"}`,
  ];
  return parts.join(" ");
}
