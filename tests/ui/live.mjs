// A public server with real generations, as a visitor meets it. The Supercomputer chat is always a
// scripted stand-in there, and says so to everybody, before anything is typed. Nothing is generated:
// the token is made up and the gateway's address is a closed port.
// Runner: env KINEFLARE_PUBLIC=1 KINEFLARE_ORIGIN=https://kineflare.example COOKIE_SECURE=1 KINEFLARE_DEMO_BILLING=0 KINEFLARE_CONTACT_EMAIL=help@example.com KINEFLARE_OPERATOR=Example TREG_MODE=live TREG_TOKEN=made-up TREG_BASE_URL=http://127.0.0.1:3988 TREG_DAILY_BUDGET_USD=5 KINEFLARE_ACCOUNT_DAILY_USD=1
// Run it with: python3 tests/run.py tests/ui/live.mjs
import { execFileSync } from "node:child_process";
import { launch, scenario } from "./browser.mjs";

const [base, out, W = "1440", H = "900"] = process.argv.slice(2);
const b = await launch({ width: Number(W), height: Number(H), out });
const PAGES = ["/", "/explore", "/community", "/contests", "/pricing", "/mcp", "/developer", "/horizon", "/guide", "/whats-new", "/apps", "/apps/restyle", "/audio", "/image", "/video", "/shorts", "/remix", "/cinema", "/canvas", "/library", "/search", "/login", "/join", "/forgot", "/settings", "/wallet", "/notifications", "/invite", "/terms", "/privacy",
  "/supercomputer", "/supercomputer/projects", "/supercomputer/skills", "/supercomputer/connectors", "/supercomputer/schedules", "/supercomputer/memory"];
const SAYS = "The replies are scripted";
/** Read without a mouse: on the screen as it opens, with nothing over it. */
const said = `[...document.querySelectorAll("[data-chat-demo]")].some((e) => {
  const r = e.getBoundingClientRect();
  return e.innerText.includes(${JSON.stringify(SAYS)}) && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
})`;
const noSideways = async (where) => {
  const wide = await b.evaluate(`document.documentElement.scrollWidth - window.innerWidth`);
  if (wide > 1) throw new Error(`${where} is ${wide}px wider than the window`);
};

let ok = false;
try {
  ok = await scenario(b, [
    ["home: the tile does not promise an agent, and is marked", async () => {
      const html = await fetch(base).then((r) => r.text());
      if (html.includes("runs whole projects")) throw new Error("the page as sent promises an agent that runs whole projects");
      await b.goto(base);
      await b.until(`document.querySelector('nav[aria-label="Studios"] a[href="/supercomputer"]')?.innerText.toLowerCase().includes("demo")`, 15000, "the mark on the tile");
      await b.evaluate(`document.querySelector('nav[aria-label="Studios"]').scrollIntoView({ block: "center" })`);
      await b.sleep(400);
      await b.shot("01-home-tile");
      const cut = await b.evaluate(`[...document.querySelectorAll('nav[aria-label="Studios"] .truncate')].filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.innerText)`);
      if (cut.length) throw new Error(`cut off: ${cut.join(", ")}`);
      await noSideways("/");
    }],
    ["signed out: every Supercomputer page says it in plain words", async () => {
      for (const path of ["", "/projects", "/skills", "/connectors", "/schedules", "/memory"]) {
        await b.goto(`${base}/supercomputer${path}`);
        await b.until(said, 15000, `the words on /supercomputer${path}`);
        await noSideways(path);
        if (!path) await b.shot("02-signed-out");
      }
    }],
    ["signed out: no page says that it can be tried without an account", async () => {
      const wrong = [];
      const read = async (where) => {
        const words = await b.evaluate(`[...[...document.querySelectorAll("meta[content]")].map((m) => m.content), document.body.innerText].join("\\n")`);
        const m = /[^\n]*(without an account|as a guest|no account needed)[^\n]*/i.exec(words);
        if (m) wrong.push(`${where}: ${m[0]}`);
      };
      for (const path of PAGES) {
        await b.goto(base + path);
        await b.sleep(700);
        await read(path);
        // Work the visitor has not made yet is on a tab of its own.
        const tab = { "/shorts": "Your shorts", "/remix": "History" }[path];
        if (!tab) continue;
        await b.click('[role="tab"]', tab);
        await b.sleep(400);
        await read(`${path}, ${tab}`);
        await b.shot(`02-${path.slice(1)}-own`);
      }
      if (wrong.length) throw new Error(wrong.join(" | "));
    }],
    ["signed out: the guide says that accounts are by invitation", async () => {
      await b.goto(`${base}/guide`);
      await b.until(`document.querySelector("#credits")?.innerText.includes("by invitation")`, 15000, "the words");
      await b.evaluate(`document.querySelector("#credits").scrollIntoView()`);
      await b.sleep(400);
      await b.shot("02-guide");
      await noSideways("/guide");
    }],
    ["a member reads it too, beside the scripted answer", async () => {
      const code = /invite=([\w-]+)/.exec(execFileSync("node", ["scripts/admin.mjs", "invite"], { encoding: "utf8" }))[1];
      const s = await b.evaluate(`fetch("/api/auth/signup", { method: "POST", headers: { "content-type": "application/json" }, body: ${JSON.stringify(JSON.stringify({ email: "ada@example.com", password: "long-password-123", name: "Ada", invite: code }))} }).then((r) => r.status)`);
      if (s !== 200) throw new Error(`sign-up answered ${s}`);
      await b.goto(`${base}/supercomputer`);
      await b.until(said, 15000, "the words");
      await b.click("#super-prompt");
      await b.type("Give me four ad angles for a reusable water bottle");
      await b.key("Enter");
      await b.until(`location.pathname.includes("/supercomputer/c/")`, 30000, "the chat");
      await b.until(`document.body.innerText.includes("Got it")`, 30000, "the answer");
      await b.until(said, 5000, "the words in the chat");
      await b.sleep(400);
      await b.shot("03-chat");
      await noSideways("a chat");
    }],
  ]);
} finally {
  await b.close();
}
process.exit(ok ? 0 : 1);
