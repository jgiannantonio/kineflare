// The terms and the privacy page: reached from the footer and from sign-up, readable at any width.
// Runner: env KINEFLARE_CONTACT_EMAIL=help@example.com KINEFLARE_PUBLISHING=off
// Run it with: python3 tests/run.py tests/ui/legal.mjs
import { launch, scenario } from "./browser.mjs";

const [base, out, W = "1440", H = "900"] = process.argv.slice(2);
const b = await launch({ width: Number(W), height: Number(H), out });

let ok = false;
try {
  ok = await scenario(b, [
    ...["/terms", "/privacy"].map((path) => [`${path} from the footer`, async () => {
      await b.goto(base);
      await b.until(`!!document.querySelector('footer a[href="${path}"]')`);
      await b.evaluate(`document.querySelector('footer a[href="${path}"]').scrollIntoView()`);
      await b.click(`footer a[href="${path}"]`);
      await b.until(`location.pathname === "${path}" && document.querySelectorAll("main article section").length > 6`, 15000, "the page");
      await b.sleep(300);
      await b.shot(`page${path.replace("/", "-")}`);
      const bad = await b.evaluate(`(() => {
        const bad = [];
        if (document.documentElement.scrollWidth - innerWidth > 1) bad.push("sideways");
        // Next keeps the page before this one in the document, hidden. Only what is shown counts.
        if ([...document.querySelectorAll("main h1")].filter((h) => h.checkVisibility()).length !== 1) bad.push("h1");
        if (!document.querySelector('main a[href="mailto:help@example.com"]')) bad.push("no contact link");
        if (/draft/i.test(document.querySelector("main").innerText)) bad.push("says draft");
        for (const s of document.querySelectorAll("main article section")) if (!s.querySelector("h2") || s.innerText.length < 40) bad.push("empty " + s.id);
        return bad;
      })()`);
      if (bad.length) throw new Error(bad.join(", "));
    }]),
    ["sign-up links to both, in a new tab, so the form is kept", async () => {
      await b.goto(`${base}/join`);
      await b.until(`!!document.querySelector('main a[href="/terms"][target="_blank"]') && !!document.querySelector('main a[href="/privacy"][target="_blank"]')`, 15000, "the links");
      await b.shot("join");
    }],
  ]);
} finally {
  await b.close();
}
process.exit(ok ? 0 : 1);
