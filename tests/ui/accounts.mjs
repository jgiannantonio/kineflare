// The account area as people meet it: confirming an address, a lost password, a session that ended
// half way through a form, the download, and every account screen in every state.
// Runner: env KINEFLARE_MAIL_KEY=made-up KINEFLARE_MAIL_FROM=hello@example.com KINEFLARE_MAIL_URL=http://127.0.0.1:3989/emails KINEFLARE_ORIGIN=http://127.0.0.1:1 KINEFLARE_CONTACT_EMAIL=help@example.com
// Run it with: python3 tests/run.py tests/ui/accounts.mjs
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { launch, scenario } from "./browser.mjs";

const [base, out, W = "1440", H = "900"] = process.argv.slice(2);
const mails = [];
const post = createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () => {
    mails.push(JSON.parse(raw));
    res.end("{}");
  });
}).listen(3989, "127.0.0.1");
const b = await launch({ width: Number(W), height: Number(H), out });
const admin = (...args) => execFileSync("node", ["scripts/admin.mjs", ...args], { encoding: "utf8" });
const sql = (text) => {
  const db = new DatabaseSync(join(process.env.KINEFLARE_DATA_DIR, "kineflare.db"));
  db.exec(`PRAGMA busy_timeout = 5000; ${text}`);
  db.close();
};
/** The link in the newest such mail, once `n` of them came: a newer one makes the older link useless. */
const linkIn = async (to, words, n = 1) => {
  for (let i = 0; i < 100; i++) {
    const all = mails.filter((x) => x.to[0] === to && x.subject.includes(words));
    const m = all.length >= n && all.at(-1);
    if (m) return base + /http:\/\/127\.0\.0\.1:1(\/\S+)/.exec(m.text)[1];
    await b.sleep(100);
  }
  throw new Error(`no mail "${words}" to ${to}, or fewer than ${n}`);
};
const says = (text, what = text) => b.until(`document.body.innerText.includes(${JSON.stringify(text)})`, 15000, what);
const put = async (selector, text) => {
  await b.click(selector);
  await b.evaluate(`document.activeElement.select?.()`);
  await b.type(text);
};
const enter = async (scope, email, password) => {
  await put(`${scope} input[name="email"]`, email);
  await put(`${scope} input[name="password"]`, password);
  await b.click(`${scope} form button[type="submit"]`);
};
const email = "ada@example.com";
const first = "a-long-password-1";
const second = "a-long-password-2";
const third = "a-long-password-3";
const signedIn = `fetch("/api/auth/me").then((r) => r.json()).then((d) => d.user?.isGuest === false)`;

/** What is wrong with the page on screen, for anybody, with or without a mouse or eyes. */
const faults = () =>
  b.evaluate(`(() => {
    const bad = [];
    const seen = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
    const wide = document.documentElement.scrollWidth - innerWidth;
    if (wide > 1) bad.push("sideways by " + wide + "px");
    const main = document.querySelector("main");
    if (!main || main.innerText.trim().length < 20) bad.push("blank");
    if (document.querySelectorAll("main h1").length !== 1) bad.push(document.querySelectorAll("main h1").length + " h1");
    const name = (e) => (e.getAttribute("aria-label") || (e.getAttribute("aria-labelledby") || "").split(" ").map((i) => document.getElementById(i)?.textContent ?? "").join("") || [...(e.labels ?? [])].map((l) => l.textContent).join("") || (e.matches("input, select, textarea") ? "" : e.textContent + [...e.querySelectorAll("img[alt]")].map((i) => i.alt).join("")) || e.title || "").trim();
    for (const e of document.querySelectorAll("main button, main a, main input, main select, main textarea")) if (seen(e) && !name(e)) bad.push("no name: " + e.outerHTML.slice(0, 120));
    for (const e of document.querySelectorAll('main a')) if (seen(e) && !e.getAttribute("href")) bad.push("dead link: " + e.textContent);
    for (const e of document.querySelectorAll('main input[type="password"], main input[type="email"]')) if (!e.autocomplete || !e.name) bad.push("a password manager cannot fill " + e.outerHTML.slice(0, 120));
    const ids = [...document.querySelectorAll("[id]")].map((e) => e.id);
    const twice = ids.filter((x, i) => ids.indexOf(x) !== i);
    if (twice.length) bad.push("the same id twice: " + twice[0]);
    if (/did not load|Something went wrong|undefined|NaN/.test(main?.innerText ?? "")) bad.push("an error on screen");
    if (main?.querySelector(".shimmer")) bad.push("still loading");
    return bad;
  })()`);

const SCREENS = ["/login", "/join", "/forgot", "/reset", "/reset?code=x", "/confirm", "/confirm?code=x", "/settings", "/settings/notifications", "/wallet", "/notifications", "/invite", "/u/ada"];
const walk = async (state) => {
  const wrong = [];
  for (const path of SCREENS) {
    await b.goto(base + path);
    let bad = await faults();
    for (let i = 0; i < 20 && bad.length; i++) {
      await b.sleep(200);
      bad = await faults();
    }
    await b.shot(`${state}${path.replace(/\W+/g, "-")}`);
    if (bad.length) wrong.push(`${path}: ${bad.join("; ")}`);
  }
  if (wrong.length) throw new Error(`\n        ${wrong.join("\n        ")}`);
  return `${SCREENS.length} screens`;
};

let ok = false;
try {
  ok = await scenario(b, [
    ["signed out: every account screen", () => walk("out")],
    ["a common password is refused in place, and nothing typed is lost", async () => {
      await b.goto(`${base}/join?next=/wallet`);
      await enter("main", email, "password123");
      await b.until(`document.querySelector('main form [role="alert"]')?.textContent.includes("first that people guess")`, 15000, "the reason");
      if ((await b.evaluate(`document.querySelector('main input[name="email"]').value`)) !== email) throw new Error("the email is gone");
    }],
    ["creating an account goes where the person was, and asks to confirm the address", async () => {
      await put('main input[name="password"]', first);
      await b.click('main form button[type="submit"]');
      await b.until(`location.pathname === "/wallet"`, 15000, "the wallet");
      await b.until(`document.querySelector("[data-confirm-bar]")?.innerText.includes(${JSON.stringify(email)})`, 15000, "the bar");
      await b.shot("flow-01-confirm-bar");
      await linkIn(email, "Confirm");
      await b.click("[data-confirm-bar] button"); // sends a second one
      await says("Look in your spam folder");
    }],
    ["the bar fits on a studio too", async () => {
      await b.goto(`${base}/image`);
      await b.until(`!!document.querySelector("[data-confirm-bar]")`);
      await b.shot("flow-02-bar-on-image");
      const wide = await b.evaluate(`document.documentElement.scrollWidth - innerWidth`);
      if (wide > 1) throw new Error(`sideways by ${wide}px`);
      const box = await b.evaluate(`(() => { const r = [...document.querySelectorAll("button")].find((e) => /generate/i.test(e.textContent))?.getBoundingClientRect(); return r && r.bottom <= innerHeight + 1; })()`);
      if (!box) throw new Error("Generate is pushed off the screen");
    }],
    ["the link in the mail confirms the address", async () => {
      await b.goto(await linkIn(email, "Confirm", 2));
      await b.shot("flow-03-confirm");
      await b.click("main button", "Confirm my email");
      await says("Your email is confirmed.");
      await b.until(`!document.querySelector("[data-confirm-bar]")`, 5000, "the bar to go");
      await b.click("main a", "Continue");
      await b.until(`location.pathname === "/"`, 15000, "the home page");
    }],
    ["a link for another account names it, and wants its password", async () => {
      // Made in another browser, by somebody who typed this address.
      const bo = { email: "bo@example.com", password: first };
      const made = await fetch(`${base}/api/auth/signup`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(bo) }).then((r) => r.json());
      await b.goto(await linkIn(bo.email, "Confirm"));
      await b.click("main button", "Confirm my email");
      await says(`@${made.user.handle}`, "whose link it is");
      await b.until(`!!document.querySelector('main input[name="password"]')`, 5000, "the password field");
      const bad = await faults();
      if (bad.length) throw new Error(bad.join("; "));
      await put('main input[name="password"]', second);
      await b.click('main form button[type="submit"]');
      await b.until(`document.querySelector('main form [role="alert"]')?.textContent.includes("not right")`, 15000, "the refusal");
      await b.shot("flow-03b-other-account");
      await put('main input[name="password"]', first);
      await b.click('main form button[type="submit"]');
      await says("Your email is confirmed.");
      if ((await b.evaluate(`fetch("/api/auth/me").then((r) => r.json()).then((d) => d.user?.email)`)) !== email) throw new Error("this browser changed accounts");
    }],
    ["member: every account screen", async () => {
      await b.evaluate(`fetch("/api/account/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: '{"handle":"ada"}' })`);
      return walk("member");
    }],
    ["a session that ends half way through a form loses nothing", async () => {
      await b.goto(`${base}/settings`);
      await b.until(`!!document.querySelector("section#profile textarea")`);
      await put("section#profile textarea", "I make quiet harbours.");
      sql("DELETE FROM sessions WHERE 1");
      await b.sleep(4000); // as a person does: within two seconds of the last read the page would not look again
      await b.click("section#profile form button", "Save");
      await b.until(`document.querySelector('[role="dialog"]')?.innerText.includes("You were signed out")`, 15000, "the window");
      await b.shot("flow-04-ended");
      await enter('[role="dialog"]', email, "not-the-password");
      await b.until(`!!document.querySelector('[role="dialog"] form [role="alert"]')`, 15000, "the refusal");
      await put('[role="dialog"] input[name="password"]', first);
      await b.click('[role="dialog"] form button[type="submit"]');
      await b.until(`!document.querySelector('[role="dialog"]')`, 15000, "the window to close");
      if ((await b.evaluate(`document.querySelector("section#profile textarea")?.value`)) !== "I make quiet harbours.") throw new Error("the text is gone");
      await b.click("section#profile form button", "Save");
      await b.until(`document.querySelector("section#profile").innerText.includes("Saved.")`, 15000, "the save");
    }],
    ["nor when it ended while the person was in another window", async () => {
      await b.goto(`${base}/settings`);
      await b.until(`!!document.querySelector("section#profile textarea")`);
      await put("section#profile textarea", "I make loud harbours.");
      sql("DELETE FROM sessions WHERE 1");
      await b.sleep(6000); // pages look again on return, at most every five seconds
      await b.evaluate(`window.dispatchEvent(new Event("focus"))`);
      await b.until(`document.querySelector('[role="dialog"]')?.innerText.includes("You were signed out")`, 15000, "the window");
      await b.sleep(6000); // to fetch the password from somewhere else, and back
      await b.evaluate(`window.dispatchEvent(new Event("focus"))`);
      await b.sleep(1500);
      await enter('[role="dialog"]', email, first);
      await b.until(`!document.querySelector('[role="dialog"]')`, 15000, "the window to close");
      if ((await b.evaluate(`document.querySelector("section#profile textarea")?.value`)) !== "I make loud harbours.") throw new Error("the text is gone");
    }],
    ["nor in a studio, where nobody becomes a guest without being asked", async () => {
      await b.goto(`${base}/image`);
      await b.until(`!!document.querySelector("main textarea") && ${signedIn}`, 15000, "the studio");
      await put("main textarea", "a quiet harbour");
      sql("DELETE FROM sessions WHERE 1");
      await b.sleep(4000);
      await b.click('main button[aria-label^="Generate"], main button', "Generate");
      await b.until(`document.querySelector('[role="dialog"]')?.innerText.includes("You were signed out")`, 15000, "the window");
      await enter('[role="dialog"]', email, first);
      await b.until(`!document.querySelector('[role="dialog"]')`, 15000, "the window to close");
      if ((await b.evaluate(`document.querySelector("main textarea")?.value`)) !== "a quiet harbour") throw new Error("the prompt is gone");
      await b.goto(`${base}/settings`);
      await b.until(`!!document.querySelector("section#profile textarea")`);
    }],
    ["closing that window shows the page signed out, with a way in", async () => {
      sql("DELETE FROM sessions WHERE 1");
      await b.click("section#profile form button", "Save");
      // Nothing changed since the last save, so nothing is sent; the devices list is.
      await b.click("section#sessions button", "Sign out everywhere");
      await b.until(`document.querySelector('[role="dialog"]')?.innerText.includes("You were signed out")`, 15000, "the window");
      await b.click('[role="dialog"] button', "Close");
      await b.until(`document.querySelector("main").innerText.includes("Your settings live here")`, 15000, "the way in");
    }],
    ["expired: every account screen", async () => {
      await b.goto(`${base}/login`);
      await enter("main", email, first);
      await b.until(signedIn, 15000, "the session");
      sql("DELETE FROM sessions WHERE 1");
      return walk("expired");
    }],
    ["the way back in leads to where the person was", async () => {
      await b.goto(`${base}/settings/notifications`);
      await b.click("main button", "Log in");
      await enter('[role="dialog"]', email, first);
      await b.until(`location.pathname === "/settings/notifications" && !!document.querySelector('main [role="switch"]')`, 15000, "the switches");
    }],
    ["a new address waits for its link, and can be called off", async () => {
      await b.goto(`${base}/settings#sign-in`);
      await b.until(`!!document.querySelector('form[aria-label="Change email"]')`);
      await put('form[aria-label="Change email"] input[name="email"]', "ada.new@example.com");
      await put('form[aria-label="Change email"] input[type="password"]', first);
      await b.click('form[aria-label="Change email"] button[type="submit"]');
      await b.until(`document.querySelector('[data-testid="pending-email"]')?.innerText.includes("ada.new@example.com")`, 15000, "the waiting line");
      await b.shot("flow-05-new-address");
      await b.click('[data-testid="pending-email"] button', "Keep my current address");
      await b.until(`!document.querySelector('[data-testid="pending-email"]')`, 15000, "the line to go");
    }],
    ["the download starts with the password", async () => {
      await b.send("Browser.setDownloadBehavior", { behavior: "deny" });
      await b.evaluate(`document.querySelector("section#data").scrollIntoView()`);
      await put('section#data input[type="password"]', "not-the-password");
      await b.click("section#data button", "Download my data");
      await b.until(`document.querySelector("section#data").innerText.includes("That password is not right.")`, 15000, "the refusal");
      await put('section#data input[type="password"]', first);
      await b.click("section#data button", "Download my data");
      await b.until(`document.querySelector("section#data").innerText.includes("Your download has started.")`, 15000, "the start");
      await b.shot("flow-06-data");
    }],
    ["sign out everywhere", async () => {
      await b.click("section#sessions button", "Sign out everywhere");
      await b.until(`location.pathname === "/login"`, 15000, "the log-in page");
      if (await b.evaluate(signedIn)) throw new Error("still signed in");
    }],
    ["a lost password, from the log-in page to the new one", async () => {
      await b.click("main a", "Lost your password?");
      await b.until(`location.pathname === "/forgot" && !!document.querySelector('main input[name="email"]')`, 15000, "the form");
      await put('main input[name="email"]', email);
      await b.click('main form button[type="submit"]');
      await says("If that address has an account");
      await b.shot("flow-07-forgot");
      const link = await linkIn(email, "Set a new");
      await b.goto(link);
      await put('main input[name="password"]', second);
      await b.click('main form button[type="submit"]');
      await says("Your password is changed");
      await b.goto(link);
      await put('main input[name="password"]', first);
      await b.click('main form button[type="submit"]');
      await b.until(`!!document.querySelector('main form [role="alert"] a[href="/forgot"]')`, 15000, "a way to a new link");
      await b.shot("flow-08-used-link");
    }],
    ["a new password can switch the API keys off with it", async () => {
      await b.goto(`${base}/login`);
      await enter("main", email, second);
      await b.until(signedIn, 15000, "the session");
      await b.evaluate(`fetch("/api/developer/keys", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"name":"Main"}' })`);
      await b.goto(`${base}/settings#sign-in`);
      const form = 'form[aria-label="Change password"]';
      await b.until(`document.querySelector('${form}')?.innerText.includes("Also switch off 1 API key")`, 15000, "the offer");
      await put(`${form} input[name="current-password"]`, second);
      await put(`${form} input[name="new-password"]`, third);
      await b.click(`${form} input[name="end-keys"]`);
      await b.shot("flow-09-end-keys");
      await b.click(`${form} button[type="submit"]`);
      await b.until(`document.querySelector('${form}').innerText.includes("Password changed.")`, 15000, "the change");
      await b.until(`!document.querySelector('${form} input[name="end-keys"]')`, 15000, "the offer to go");
      const left = await b.evaluate(`fetch("/api/developer/keys").then((r) => r.json()).then((d) => d.keys.filter((k) => !k.revokedAt).length)`);
      if (left !== 0) throw new Error(`${left} keys still work`);
      await b.evaluate(`fetch("/api/auth/logout", { method: "POST" })`);
    }],
    ["guest: every account screen", async () => {
      await b.evaluate(`fetch("/api/auth/guest", { method: "POST" })`);
      return walk("guest");
    }],
    ["a guest who logs in is told what happens to their work", async () => {
      await b.goto(`${base}/login`);
      await b.until(`document.querySelector("[data-guest-note]")?.innerText.includes("you cannot open it again")`, 15000, "the note");
      await b.shot("flow-09-guest-login");
    }],
    ["switching sides keeps the invitation code and the way back", async () => {
      await b.goto(`${base}/join?invite=abc&next=/wallet`);
      await b.click("main form button", "Log in instead");
      await b.click("main form button", "Create an account");
      const at = await b.evaluate(`location.pathname + location.search`);
      if (at !== "/join?invite=abc&next=/wallet") throw new Error(at);
    }],
    ["too many wrong passwords: told when to try again", async () => {
      await b.evaluate(`Promise.all(Array.from({ length: 10 }, (_, i) => fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "ben@example.com", password: "wrong-guess-" + i }) }))).then(() => 1)`);
      await b.goto(`${base}/login`);
      await enter("main", "ben@example.com", "one-more-guess");
      await b.until(`/Try again in \\d+ minutes?/.test(document.querySelector('main form [role="alert"]')?.textContent ?? "")`, 15000, "the time");
    }],
    ["suspended: told so at the log-in, and every account screen", async () => {
      admin("suspend", email);
      await b.goto(`${base}/login`);
      await enter("main", email, third);
      await b.until(`document.querySelector('main form [role="alert"]')?.textContent.includes("suspended") && document.querySelector('main form [role="alert"]').textContent.includes("help@example.com")`, 15000, "the reason and the address");
      await b.shot("flow-10-suspended");
      return walk("suspended");
    }],
    ["a confirmation link that is too old, in a fresh browser: the page itself leads to a confirmed account", async () => {
      const cara = "cara@example.com";
      await fetch(`${base}/api/auth/signup`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: cara, password: first }) });
      const link = await linkIn(cara, "Confirm");
      sql(`UPDATE account_links SET expires_at = 1 WHERE email = '${cara}'`);
      await b.send("Network.clearBrowserCookies");
      await b.goto(link);
      await b.click("main button", "Confirm my email");
      await b.until(`document.querySelector('main form [role="alert"]')?.textContent.includes("does not work any more")`, 15000, "the reason");
      const bad = await faults();
      if (bad.length) throw new Error(bad.join("; "));
      await b.shot("flow-11-old-link");
      // From here on only what the pages offer.
      await b.click('main form [role="alert"] a');
      await b.until(`!!document.querySelector('main input[name="email"]') && !document.querySelector('main input[name="password"]')`, 15000, "the form that sends a link");
      await put('main input[name="email"]', cara);
      await b.click('main form button[type="submit"]');
      await says("If that address has an account");
      await b.goto(await linkIn(cara, "Set a new"));
      await put('main input[name="password"]', second);
      await b.click('main form button[type="submit"]');
      await says("Your password is changed");
      await b.click("main a", "Log in");
      await b.until(`location.pathname === "/login" && !!document.querySelector('main input[name="email"]')`, 15000, "the log-in page");
      await enter("main", cara, second);
      await b.until(signedIn, 15000, "the session");
      const me = JSON.parse(await b.evaluate(`fetch("/api/auth/me").then((r) => r.text())`)).user;
      if (me.email !== cara || me.pendingEmail) throw new Error(`not confirmed: ${me.email}, ${me.pendingEmail}`);
    }],
  ]);
} finally {
  await b.close();
  post.close();
}
process.exit(ok ? 0 : 1);
