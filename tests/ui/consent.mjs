// The question about permission: comes up when a file is used, and only then. A no starts nothing,
// loses nothing and says why; a yes starts what was asked for.
// Run it with: python3 tests/run.py tests/ui/consent.mjs
import { launch, scenario } from "./browser.mjs";

const [base, out, W = "1440", H = "900"] = process.argv.slice(2);
const b = await launch({ width: Number(W), height: Number(H), out });
const jobs = () => b.evaluate(`fetch("/api/jobs?limit=100").then((r) => r.json()).then((d) => d.jobs.length)`);
const balance = () => b.evaluate(`fetch("/api/auth/me").then((r) => r.json()).then((d) => d.balance)`);
const asked = () => b.until(`document.querySelector("[data-consent]")?.getClientRects().length > 0`, 10000, "the question");
const gone = () => b.until(`!document.querySelector("[data-consent]")`, 5000, "the question to go");
const WHY = "Not started. You can only use files when everybody in them agrees.";
const upload = (selector) => `(async () => {
  const c = document.createElement("canvas"); c.width = 320; c.height = 180;
  const g = c.getContext("2d"); g.fillStyle = "#c84"; g.fillRect(0, 0, 320, 180);
  const blob = await new Promise((r) => c.toBlob(r, "image/png"));
  const dt = new DataTransfer(); dt.items.add(new File([blob], "face.png", { type: "image/png" }));
  const input = document.querySelector(${JSON.stringify(selector)});
  input.files = dt.files; input.dispatchEvent(new Event("change", { bubbles: true }));
})()`;

let ok = false;
let before = 0;
let had = 0;
try {
  ok = await scenario(b, [
    ["words alone: no question", async () => {
      await b.goto(`${base}/image`);
      await b.evaluate(`fetch("/api/auth/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "ada@example.com", password: "long-password-123", name: "Ada" }) }).then((r) => r.status)`);
      await b.goto(`${base}/image`);
      await b.click("textarea");
      await b.type("A paper boat");
      await b.key("Enter");
      await b.until(`fetch("/api/jobs").then((r) => r.json()).then((d) => d.jobs.length > 0 && d.jobs.every((j) => j.status === "succeeded"))`, 60000, "the picture");
      if (await b.evaluate(`!!document.querySelector("[data-consent]")`)) throw new Error("asked without a file");
    }],
    ["with a picture the question comes up, readable and inside the window", async () => {
      await b.goto(`${base}/remix`);
      await b.until(`!!document.querySelector('section[aria-label="Remix settings"] input[type=file]')`);
      await b.evaluate(upload('section[aria-label="Remix settings"] input[type=file]'));
      await b.until(`!!document.querySelector('section[aria-label="Remix settings"] img')`, 15000, "the picture in the zone");
      before = await jobs();
      had = await balance();
      await b.click("button", "Generate");
      await asked();
      await b.sleep(300);
      await b.shot("01-asked");
      const bad = await b.evaluate(`(() => {
        const d = document.querySelector("[data-consent]").closest('[role="dialog"]');
        const r = d.getBoundingClientRect();
        const bad = [];
        if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) bad.push("outside the window");
        if (!d.innerText.includes("Does everyone in it agree?")) bad.push("no title");
        if (!d.contains(document.activeElement)) bad.push("the keyboard is not in it");
        return bad;
      })()`);
      if (bad.length) throw new Error(bad.join(", "));
    }],
    ["Cancel starts nothing, costs nothing, keeps the picture and says why", async () => {
      await b.click("[data-consent] button", "Cancel");
      await gone();
      await b.until(`document.body.innerText.includes(${JSON.stringify(WHY)})`, 5000, "the reason");
      await b.shot("02-canceled");
      if ((await jobs()) !== before || (await balance()) !== had) throw new Error("something was started");
      if (!(await b.evaluate(`!!document.querySelector('section[aria-label="Remix settings"] img')`))) throw new Error("the picture is gone");
    }],
    ["Escape is a no as well", async () => {
      await b.click("button", "Generate");
      await asked();
      await b.key("Escape");
      await gone();
      await b.sleep(300);
      if ((await jobs()) !== before) throw new Error("something was started");
    }],
    ["a yes with the keyboard starts it, once, and it is kept with the job", async () => {
      await b.click("button", "Generate");
      await asked();
      await b.evaluate(`[...document.querySelectorAll("[data-consent] button")].find((e) => e.textContent.includes("I have permission")).focus()`);
      await b.key("Enter");
      await gone();
      await b.until(`fetch("/api/jobs?limit=100").then((r) => r.json()).then((d) => d.jobs.length === ${before + 1} && d.jobs[0].consentAt > 0)`, 10000, "one job with the time of the yes");
    }],
    ["it is asked again the next time", async () => {
      await b.click("button", "Generate");
      await asked();
      await b.click("[data-consent] button", "Cancel");
      await gone();
    }],
    ["leaving the page with the question open starts nothing", async () => {
      const now = await jobs();
      await b.click("button", "Generate");
      await asked();
      await b.goto(`${base}/image`);
      if ((await jobs()) !== now) throw new Error("something was started");
    }],
  ]);
} finally {
  await b.close();
}
process.exit(ok ? 0 : 1);
