import "server-only";

import type { LegalFacts } from "@/content/legal";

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
 * True when the session cookie must only travel over https. `COOKIE_SECURE` is a yes/no
 * setting like the others, so `true` or `YES` mark the cookie `Secure` instead of quietly
 * leaving it readable over plain http.
 */
export function cookieSecure(): boolean {
  return on(process.env.COOKIE_SECURE);
}

/** True when COOKIE_SECURE holds something that is neither yes nor no (a typo such as `ture`). */
function cookieFlagUnclear(): boolean {
  const v = process.env.COOKIE_SECURE;
  return word(v) !== "" && !on(v) && !off(v);
}

/**
 * The sample billing: the free top-up button and demo plan changes.
 * `KINEFLARE_DEMO_BILLING=off` closes it and `=on` (or `1`) opens it. Left unset, it is open on
 * a private install and closed on a public one. The start-up check refuses any other value, so
 * the fallback to the default here only covers a value changed after start-up.
 */
export function demoBillingOn(): boolean {
  const v = process.env.KINEFLARE_DEMO_BILLING;
  if (off(v)) return false;
  if (on(v)) return true;
  return !isPublicDeployment();
}

/**
 * True when KINEFLARE_DEMO_BILLING holds something that is neither on nor off (a typo such as
 * `of`). Read as unset, that kept the free top-up open on a private server
 * whose operator asked to close them.
 */
function demoBillingUnclear(): boolean {
  const v = process.env.KINEFLARE_DEMO_BILLING;
  return word(v) !== "" && !on(v) && !off(v);
}

/**
 * True when a new data folder should get the demo accounts and posts. `KINEFLARE_DEMO_SEED` is a
 * yes/no setting like the others, so `true` or `Yes` add the demo content instead of quietly
 * leaving a first-time visitor with an empty community feed.
 */
export function demoSeedOn(): boolean {
  return on(process.env.KINEFLARE_DEMO_SEED);
}

/** True when KINEFLARE_DEMO_SEED holds something that is neither yes nor no (a typo such as `ys`). */
function demoSeedUnclear(): boolean {
  const v = process.env.KINEFLARE_DEMO_SEED;
  return word(v) !== "" && !on(v) && !off(v);
}

/**
 * True when members may show their work to other people: posts, comments, contest entries,
 * public files and profile pages. `KINEFLARE_PUBLISHING` is on or off. Left unset, it is closed
 * on a public server and open on a private one. The rules that follow from it live in
 * `visibility.ts`.
 */
export function publishingOn(): boolean {
  const v = process.env.KINEFLARE_PUBLISHING;
  if (off(v)) return false;
  if (on(v)) return true;
  return !isPublicDeployment();
}

/** True when KINEFLARE_PUBLISHING holds something that is neither on nor off (a typo such as `of`). */
function publishingUnclear(): boolean {
  const v = process.env.KINEFLARE_PUBLISHING;
  return word(v) !== "" && !on(v) && !off(v);
}

/** Where people can write to whoever runs this server, or null when it is not set. */
export function contactEmail(): string | null {
  return process.env.KINEFLARE_CONTACT_EMAIL?.trim() || null;
}

/** The person or company that runs this server, or null when it is not set. Named on /terms and /privacy. */
export function operatorName(): string | null {
  return process.env.KINEFLARE_OPERATOR?.trim() || null;
}

/** Supercomputer's chat, computers and connected apps are real. A public server refuses to start like that. */
const superLive = () => process.env.SUPER_MODE === "live" || word(process.env.SUPER_ENGINE) === "hermes";

/** What /terms and /privacy need to know about this server. */
export function legalFacts(): LegalFacts {
  return {
    operator: operatorName(),
    contact: contactEmail(),
    live: liveGenerations(),
    chatLive: superLive(),
    publishing: publishingOn(),
    inviteOnly: signupMode() === "invite",
    mail: mailOn(),
  };
}

const RESEND = "https://api.resend.com/emails";

export interface MailSettings {
  key: string;
  from: string;
  url: string;
}

/**
 * How this server sends mail about accounts, or null when it sends none. It takes both
 * `KINEFLARE_MAIL_KEY` (a Resend API key) and `KINEFLARE_MAIL_FROM` (the sender). The start-up
 * check refuses one without the other. `KINEFLARE_MAIL_URL` points the tests at a stand-in.
 */
export function mailSettings(): MailSettings | null {
  const key = process.env.KINEFLARE_MAIL_KEY?.trim();
  const from = process.env.KINEFLARE_MAIL_FROM?.trim();
  return key && from ? { key, from, url: process.env.KINEFLARE_MAIL_URL?.trim() || RESEND } : null;
}

/** True when this server sends mail, and so asks people to confirm their address. */
export const mailOn = () => mailSettings() !== null;

/** What is wrong with the mail settings, or null. Never repeats the key. */
function mailProblem(): string | null {
  const key = process.env.KINEFLARE_MAIL_KEY?.trim();
  const from = process.env.KINEFLARE_MAIL_FROM?.trim();
  if (!key && !from) return null;
  if (!key || !from) return "KINEFLARE_MAIL_KEY and KINEFLARE_MAIL_FROM belong together: set both to send mail, or neither.";
  if (!/^(?:[^<>\r\n]+<[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>|[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+)$/.test(from)) {
    return "KINEFLARE_MAIL_FROM must be an address, such as hello@example.com or Kineflare <hello@example.com>.";
  }
  try {
    new URL(process.env.KINEFLARE_ORIGIN?.trim() ?? "");
  } catch {
    return "KINEFLARE_ORIGIN must be set to this server's address when it sends mail, because the links in the mail start with it.";
  }
  const url = process.env.KINEFLARE_MAIL_URL?.trim();
  if (url && !/^(?:https:\/\/|http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/)/.test(url)) return "KINEFLARE_MAIL_URL must start with https://, or name this machine.";
  return null;
}

/**
 * Who may make an account. `KINEFLARE_SIGNUP` is open (anyone, guests too) or invite (one
 * account per invitation code, no guests). Left unset, a server that is public and makes real
 * generations is by invitation, and every other server is open.
 */
export function signupMode(): "open" | "invite" {
  const v = word(process.env.KINEFLARE_SIGNUP);
  if (v === "open" || v === "invite") return v;
  return isPublicDeployment() && liveGenerations() ? "invite" : "open";
}

/** True when KINEFLARE_SIGNUP holds something that is neither open nor invite. */
function signupUnclear(): boolean {
  return !["", "open", "invite"].includes(word(process.env.KINEFLARE_SIGNUP));
}

/** What `TREG_DAILY_BUDGET_USD` falls back to when it is not set. */
const DEFAULT_DAILY_BUDGET_USD = 10;

/**
 * The most the server may spend on the paid gateway in 24 hours, in US dollars. Unset or blank
 * means the default. A value that is not a number of dollars (`5 USD`, `$5`, `-1`) gives 0, so
 * a typo pauses paid generations instead of removing the cap; the start-up check refuses such a
 * value in live mode before anyone can generate.
 */
export function dailyBudgetUsd(): number {
  const raw = process.env.TREG_DAILY_BUDGET_USD?.trim();
  if (!raw) return DEFAULT_DAILY_BUDGET_USD;
  return budgetUnclear() ? 0 : Number(raw);
}

/** True when TREG_DAILY_BUDGET_USD is set to something that is not a number of dollars. */
function budgetUnclear(): boolean {
  const raw = process.env.TREG_DAILY_BUDGET_USD?.trim();
  if (!raw) return false;
  const usd = Number(raw);
  return !Number.isFinite(usd) || usd < 0;
}

/**
 * The most one account may spend on the paid gateway in 24 hours, in US dollars, or null for no
 * such cap. A public live server refuses to start without one. As with the server's budget, a
 * value that is not a number of dollars counts as 0, never as no cap.
 */
export function accountDailyUsd(): number | null {
  const raw = process.env.KINEFLARE_ACCOUNT_DAILY_USD?.trim();
  if (!raw) return null;
  return accountCapUnclear() ? 0 : Number(raw);
}

/** True when KINEFLARE_ACCOUNT_DAILY_USD is set to something that is not a positive number of dollars. */
function accountCapUnclear(): boolean {
  const raw = process.env.KINEFLARE_ACCOUNT_DAILY_USD?.trim();
  if (!raw) return false;
  const usd = Number(raw);
  return !Number.isFinite(usd) || usd <= 0;
}

/** What `KINEFLARE_API_RATE_LIMIT` falls back to when it is not set. */
const DEFAULT_API_RATE_LIMIT = 120;

/**
 * Requests per minute each developer API key may make. Unset or blank means the default. Only a
 * whole number of 1 or more counts: `60/min`, `1.5` or `0` once fell back to 120 without a word,
 * so an operator who asked for a tighter limit got a looser one. The start-up check refuses such
 * a value, so the fallback here only covers a value changed after start-up.
 */
export function apiRateLimit(): number {
  const raw = process.env.KINEFLARE_API_RATE_LIMIT?.trim();
  if (!raw || rateLimitUnclear()) return DEFAULT_API_RATE_LIMIT;
  return Number(raw);
}

/** True when KINEFLARE_API_RATE_LIMIT is set to something that is not a whole number, 1 or more. */
function rateLimitUnclear(): boolean {
  const raw = process.env.KINEFLARE_API_RATE_LIMIT?.trim();
  if (!raw) return false;
  return !/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) < 1;
}

/**
 * True when generations go to the paid gateway: `TREG_MODE=live`, or no TREG_MODE and a token.
 * `tregMode()` in treg.ts reads this too, so the start-up checks and the worker can never
 * disagree about whether money is being spent. Case and spaces do not matter (` Mock` from a
 * hand-edited .env still means mock). A value that is neither stays mock here, and the
 * start-up check refuses it, because with a token set it used to mean live.
 */
export function liveGenerations(): boolean {
  const mode = word(process.env.TREG_MODE);
  if (mode === "mock") return false;
  if (mode === "live") return true;
  if (mode !== "") return false;
  return !!process.env.TREG_TOKEN?.trim();
}

/** True when TREG_MODE holds something that is neither mock nor live (a typo such as `mokc`). */
function tregModeUnclear(): boolean {
  const mode = word(process.env.TREG_MODE);
  return mode !== "" && mode !== "mock" && mode !== "live";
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
  if (!cookieSecure()) problems.push("COOKIE_SECURE must be 1 on a public server, so the session cookie only travels over https.");
  if (!operatorName()) problems.push("KINEFLARE_OPERATOR must name the person or company that runs this server. The terms and the privacy page show it.");
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(contactEmail() ?? "")) problems.push("KINEFLARE_CONTACT_EMAIL must be the address people can write to, for example help@example.com.");
  if (liveGenerations()) {
    if (signupMode() === "open") problems.push("KINEFLARE_SIGNUP must be invite, or unset, when a public server makes real generations. Open sign-up would let anyone spend the budget.");
    const budget = Number(process.env.TREG_DAILY_BUDGET_USD);
    if (!process.env.TREG_DAILY_BUDGET_USD?.trim() || !Number.isFinite(budget) || budget <= 0) {
      problems.push("TREG_DAILY_BUDGET_USD must be set to a positive number of dollars when real generations are on.");
    }
    if (accountDailyUsd() === null) problems.push("KINEFLARE_ACCOUNT_DAILY_USD must be set to a positive number of dollars when real generations are on: the most one account may spend in 24 hours.");
  }
  // These charge by the token or by the hour, outside the two caps, so nothing here could stop them.
  if (superLive()) {
    problems.push("SUPER_MODE=live and SUPER_ENGINE=hermes must be off on a public server. The chat model, cloud computers and connected apps cost money that the daily caps do not count. Supercomputer still makes pictures, video and sound without them.");
  }
  return problems;
}

/**
 * Called once at start-up. A public server with unsafe settings stops here with a list of what
 * to fix, instead of serving people with them. So does any live server whose daily budget
 * or account cap is not a number, and any server whose COOKIE_SECURE is neither yes nor no, whose TREG_MODE is
 * neither mock nor live, whose KINEFLARE_DEMO_BILLING or KINEFLARE_PUBLISHING is neither on nor
 * off, whose KINEFLARE_SIGNUP is neither open nor invite, or whose KINEFLARE_DEMO_SEED is neither yes nor no.
 */
export function enforcePublicConfig(): void {
  // Checked on every server: with a token set, a misspelt mode once meant real, paid generations.
  if (tregModeUnclear()) {
    console.error("[boot] TREG_MODE must be mock (sample files, nothing is spent) or live (the paid gateway). Leave it unset to decide by whether TREG_TOKEN is set.");
    process.exit(1);
  }
  // Checked on every live server, public or not: a cap the server cannot read is no cap at all.
  if (liveGenerations() && budgetUnclear()) {
    console.error("[boot] TREG_DAILY_BUDGET_USD must be a number of US dollars, such as 5 (no currency sign or unit). Leave it unset for the default of 10.");
    process.exit(1);
  }
  if (liveGenerations() && accountCapUnclear()) {
    console.error("[boot] KINEFLARE_ACCOUNT_DAILY_USD must be a positive number of US dollars, such as 1 (no currency sign or unit). Leave it unset for no cap on each account, which only a private server may do.");
    process.exit(1);
  }
  // Also checked on every server: read as "no", a typo would send the session cookie over http.
  if (cookieFlagUnclear()) {
    console.error("[boot] COOKIE_SECURE must be 1 (the site is served over https) or 0 (plain http, this machine only).");
    process.exit(1);
  }
  // Also checked on every server: read as the default, a typo would loosen the API limit.
  if (rateLimitUnclear()) {
    console.error(`[boot] KINEFLARE_API_RATE_LIMIT must be a whole number of requests per minute for each API key, such as 60. Leave it unset for the default of ${DEFAULT_API_RATE_LIMIT}.`);
    process.exit(1);
  }
  // Also checked on every server: read as unset, a typo could leave the free credits open.
  if (demoBillingUnclear()) {
    console.error("[boot] KINEFLARE_DEMO_BILLING must be off (no free top-up or demo plan changes) or on (open them). Leave it unset to open them only when KINEFLARE_PUBLIC is not set.");
    process.exit(1);
  }
  // Also checked on every server: read as "no", a typo would leave a new install without its demo content.
  if (demoSeedUnclear()) {
    console.error("[boot] KINEFLARE_DEMO_SEED must be 1 (add the demo accounts and posts to a new data folder) or 0 (leave it empty).");
    process.exit(1);
  }
  // Also checked on every server: read as unset, a typo could let everyone in.
  if (signupUnclear()) {
    console.error("[boot] KINEFLARE_SIGNUP must be open (anyone may make an account) or invite (only with an invitation code).");
    process.exit(1);
  }
  // Also checked on every server: read as unset, a typo could leave publishing open to everyone.
  if (publishingUnclear()) {
    console.error("[boot] KINEFLARE_PUBLISHING must be off (what members make stays private to them) or on (they may publish it). Leave it unset to open it only when KINEFLARE_PUBLIC is not set.");
    process.exit(1);
  }
  // Also checked on every server: half a mail setting would leave people waiting for a link.
  const mail = mailProblem();
  if (mail) {
    console.error(`[boot] ${mail}`);
    process.exit(1);
  }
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
    `secure-cookie=${cookieSecure() ? "yes" : "no"}`,
    `super=${process.env.SUPER_MODE === "live" ? "live" : "mock"}`,
    `api-rate-limit=${apiRateLimit()}`,
    `publishing=${publishingOn() ? "on" : "off"}`,
    `signup=${signupMode()}`,
    `mail=${mailOn() ? "on" : "off"}`,
  ];
  return parts.join(" ");
}
