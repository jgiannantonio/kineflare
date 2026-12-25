// A server by invitation, as a visitor meets it: told so before pressing anything, let in by a link.
// Runner: env KINEFLARE_SIGNUP=invite
// Run it with: python3 tests/run.py tests/ui/invite.mjs
import { execFileSync } from "node:child_process";
import { launch, scenario } from "./browser.mjs";

const [base, out, W = "1440", H = "900"] = process.argv.slice(2);
const b = await launch({ width: Number(W), height: Number(H), out });
const invite = () => /invite=([\w-]+)/.exec(execFileSync("node", ["scripts/admin.mjs", "invite"], { encoding: "utf8" }))[1];
const noSideways = async (where) => {
  const wide = await b.evaluate(`document.documentElement.scrollWidth - window.innerWidth`);
  if (wide > 1) throw new Error(`${where} is ${wide}px wider than the window`);
};

let ok = false;
try {
  ok = await scenario(b, [
    ["/join says the site is by invitation and asks for the code", async () => {
      await b.goto(`${base}/join`);
      await b.until(`document.body.innerText.includes("is by invitation")`, 15000, "the note");
      if (!(await b.evaluate(`!!document.querySelector('input[name="invite"]')`))) throw new Error("there is no field for the code");
      await b.shot("01-join");
      await noSideways("/join");
    }],
    ["/login has no code field", async () => {
      await b.goto(`${base}/login`);
      await b.until(`!!document.querySelector('input[name="email"]')`, 15000, "the form");
      if (await b.evaluate(`!!document.querySelector('input[name="invite"]')`)) throw new Error("the log-in form asks for a code");
    }],
    ["pressing Generate as a visitor opens the sign-in window", async () => {
      await b.goto(`${base}/image`);
      await b.click("textarea");
      await b.type("a quiet harbour");
      await b.click("button", "Generate");
      await b.until(`!!document.querySelector('[role="dialog"] input[name="invite"]')`, 15000, "the sign-in window");
      await b.shot("02-window");
    }],
    ["the link fills the code in and makes the account", async () => {
      const code = invite();
      await b.goto(`${base}/join?invite=${code}`);
      await b.until(`document.querySelector('input[name="invite"]')?.value === ${JSON.stringify(code)}`, 15000, "the code");
      await b.click('input[name="email"]');
      await b.type("ada@example.com");
      await b.click('input[name="password"]');
      await b.type("password123");
      await b.click('form button[type="submit"]');
      await b.until(`fetch("/api/auth/me").then((r) => r.json()).then((d) => d.user?.isGuest === false)`, 15000, "the account");
    }],
  ]);
} finally {
  await b.close();
}
process.exit(ok ? 0 : 1);
