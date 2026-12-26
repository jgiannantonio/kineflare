// A server by invitation, as a visitor meets it: told so before pressing anything, let in by a link.
// Then the way back in after a lost password.
// Runner: env KINEFLARE_SIGNUP=invite KINEFLARE_CONTACT_EMAIL=help@example.com
// Run it with: python3 tests/run.py tests/ui/invite.mjs
import { execFileSync } from "node:child_process";
import { launch, scenario } from "./browser.mjs";

const [base, out, W = "1440", H = "900"] = process.argv.slice(2);
const b = await launch({ width: Number(W), height: Number(H), out });
const admin = (...args) => execFileSync("node", ["scripts/admin.mjs", ...args], { encoding: "utf8" });
const invite = () => /invite=([\w-]+)/.exec(admin("invite"))[1];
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
      await b.type("long-password-123");
      await b.click('form button[type="submit"]');
      await b.until(`fetch("/api/auth/me").then((r) => r.json()).then((d) => d.user?.isGuest === false)`, 15000, "the account");
    }],
    ["a member is not offered a friend's link that lets nobody in", async () => {
      await b.goto(`${base}/invite`);
      await b.until(`document.querySelector("main")?.innerText.includes("Only the person who runs this site can invite")`, 15000, "who can invite");
      const words = await b.evaluate(`document.body.innerText`);
      if (/each get|your invite link/i.test(words)) throw new Error("promises credits for a link nobody can join with");
      await b.shot("03-invite-page");
      await noSideways("/invite");
      for (const path of ["/settings", "/"]) {
        await b.goto(base + path);
        await b.until(`fetch("/api/auth/me").then((r) => r.json()).then((d) => !!d.user) && !!document.querySelector("main h1")`, 15000, path);
        await b.sleep(1500);
        if (await b.evaluate(`!!document.querySelector('a[href="/invite"]')`)) throw new Error(`${path} leads to the invite page`);
      }
    }],
    ["/login says where to write after a lost password", async () => {
      await b.evaluate(`fetch("/api/auth/logout", { method: "POST" })`);
      await b.goto(`${base}/login`);
      await b.until(`document.querySelector('form a[href="mailto:help@example.com"]')?.getClientRects().length > 0`, 15000, "the address");
      await b.shot("04-login");
      await noSideways("/login");
    }],
    ["a reset link sets a new password", async () => {
      const link = admin("reset-password", "ada@example.com").split("\n")[0];
      await b.goto(link);
      await b.click('input[name="password"]');
      await b.type("a-new-password");
      await b.shot("05-reset");
      await noSideways("/reset");
      await b.click('form button[type="submit"]');
      await b.until(`document.body.innerText.includes("Your password is changed")`, 15000, "the confirmation");
      const s = await b.evaluate(`fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "ada@example.com", password: "a-new-password" }) }).then((r) => r.status)`);
      if (s !== 200) throw new Error(`the new password answers ${s}`);
    }],
    ["the same link a second time says why it fails", async () => {
      await b.goto(`${base}/reset?code=used`);
      await b.click('input[name="password"]');
      await b.type("another-password");
      await b.click('form button[type="submit"]');
      await b.until(`document.querySelector('form [role="alert"]')?.textContent.includes("does not work any more")`, 15000, "the reason");
    }],
  ]);
} finally {
  await b.close();
}
process.exit(ok ? 0 : 1);
