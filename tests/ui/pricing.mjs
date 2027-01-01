// The Pricing page: a plain list of the server's plans that says nobody can pay yet. There is
// nothing to press and no offer, and the old business page is gone.
// Run it with: python3 tests/run.py tests/ui/pricing.mjs
// (the runner starts the app in mock mode and calls: node tests/ui/pricing.mjs <base-url> <out-dir> [width] [height])
import { launch, scenario } from "./browser.mjs";

const [base, out, W = "1440", H = "900"] = process.argv.slice(2);
const b = await launch({ width: Number(W), height: Number(H), out });
const noSideways = async () => {
  if (await b.evaluate(`document.documentElement.scrollWidth > window.innerWidth + 1`)) throw new Error("page is wider than the window");
};
const usd = (cents) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents % 100 ? 2 : 0 });

let ok = false;
try {
  ok = await scenario(b, [
    ["every plan is listed at the server's price", async () => {
      await b.goto(`${base}/pricing`);
      const { plans } = await b.evaluate(`fetch("/api/billing/plans").then((r) => r.json())`);
      await b.until(`document.querySelectorAll("main [data-plan]").length === ${plans.length}`, 15000, "the plans");
      for (const p of plans) {
        const shown = await b.evaluate(`document.querySelector('[data-plan="${p.id}"] [data-price]').textContent`);
        const want = p.priceMonthCents === 0 ? "Free" : `${usd(p.priceMonthCents)} a month, or ${usd(p.priceYearCents)} a year`;
        if (shown !== want) throw new Error(`${p.id} shows "${shown}", the server says "${want}"`);
      }
      await b.shot("01-pricing");
      return `${plans.length} plans`;
    }],
    ["it says nobody can pay, and offers nothing to press", async () => {
      await b.until(`document.querySelector("main").innerText.includes("Nobody can pay for a plan yet")`, 5000, "the sentence");
      const n = await b.evaluate(`document.querySelectorAll("main button, main a, main input").length`);
      if (n) throw new Error(`${n} controls on a page where nothing can be bought`);
    }],
    ["no sideways scroll", noSideways],
    ["the business page is gone", async () => {
      const status = await b.evaluate(`fetch("/enterprise").then((r) => r.status)`);
      if (status !== 404) throw new Error(`/enterprise answers ${status}`);
    }],
  ]);
} finally {
  await b.close();
}
process.exit(ok ? 0 : 1);
