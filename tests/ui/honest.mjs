// What a public page claims. A server where publishing and billing are closed says so, marks
// every made-up person and picture, and promises nothing that is not there.
// Runner: env KINEFLARE_PUBLISHING=off KINEFLARE_DEMO_SEED=1 KINEFLARE_DEMO_BILLING=0 KINEFLARE_CONTACT_EMAIL=help@example.com
// Run it with: python3 tests/run.py tests/ui/honest.mjs
import { launch, scenario } from "./browser.mjs";

const [base, out, W = "1440", H = "900"] = process.argv.slice(2);
const b = await launch({ width: Number(W), height: Number(H), out });
const PAGES = ["/", "/explore", "/community", "/contests", "/contests/quiet-cities", "/pricing", "/mcp", "/developer", "/horizon", "/guide", "/whats-new", "/apps", "/audio", "/image", "/video", "/shorts", "/remix", "/join", "/wallet"];
/** Claims that were on these pages and are not true. */
const UNTRUE = [
  "Most chosen", "Early access", "Faster queue", "Commercial use", "Launch week", "All rights reserved", "moderator", "Trending in the community",
  "under a minute", "Near-instant", "in a few seconds", "Be first", "shared boards", "Offer ends", "2,000 credits for first place", "Every image model", "coming soon", "on the way", "Best value", "Save up to", "be the first", "every generative model", "enter it, and let members vote", "add credits",
  // Promotion inside the product.
  "Upgrade", "Get credits", "Top up credits", "Promo code", "For teams", "free credits", "earn credits",
];
async function noSideways(where) {
  const wide = await b.evaluate(`document.documentElement.scrollWidth - window.innerWidth`);
  if (wide > 1) throw new Error(`${where} is ${wide}px wider than the window`);
}
/** What is on the page, and what the tab and a shared link say. */
const text = () => b.evaluate(`[document.title, ...[...document.querySelectorAll("meta[content]")].map((m) => m.content), document.body.innerText].join("\\n").toLowerCase()`);

let ok = false;
try {
  ok = await scenario(b, [
    ["no page repeats a claim that is not true", async () => {
      const wrong = [];
      for (const path of PAGES) {
        await b.goto(base + path);
        await b.sleep(700);
        const words = await text();
        if (words.length < 40) throw new Error(`${path} is empty`);
        wrong.push(...UNTRUE.filter((c) => words.includes(c.toLowerCase())).map((c) => `${path}: ${c}`));
        await noSideways(path);
      }
      if (wrong.length) throw new Error(wrong.join(", "));
    }],
    ["home: the first screen says what the site is, and that this one is a demo", async () => {
      await b.goto(base);
      await b.until(`document.querySelector("main")?.innerText.includes("This is a demo")`, 10000, "the demo said on the first screen");
      const h = await b.evaluate(`[...document.querySelectorAll("main h1")].map((e) => ({ text: e.innerText, bottom: e.getBoundingClientRect().bottom }))`);
      if (h.length !== 1 || !/pictures, videos/i.test(h[0].text)) throw new Error(`the heading is ${JSON.stringify(h)}`);
      if (h[0].bottom > Number(H) / 2) throw new Error("a visitor has to scroll to learn what this is");
      await noSideways("/");
      await b.shot("00-first-screen");
    }],
    ["home: every post is marked a sample, and no contest is advertised", async () => {
      await b.goto(base);
      await b.until(`document.querySelectorAll('article a[href^="/community/post/"]').length > 3`, 15000, "seeded posts");
      const bare = await b.evaluate(`[...document.querySelectorAll("article")].filter((a) => a.querySelector('a[href^="/community/post/"]') && a.querySelector("[data-post-mark]")?.textContent !== "Sample").length`);
      if (bare) throw new Error(`${bare} posts have no mark`);
      if (!(await text()).includes("sample work that comes with")) throw new Error("the feed does not say that it shows samples");
      if (await b.evaluate(`!!document.querySelector('[data-section="contest"]')`)) throw new Error("a contest nobody can enter is advertised");
      await b.evaluate(`document.querySelector('[data-post-mark]').scrollIntoView({ block: "center" })`);
      await b.sleep(400);
      await b.shot("01-home");
    }],
    ["community, a post and a person are marked", async () => {
      await b.goto(`${base}/community`);
      await b.until(`document.querySelectorAll("li[data-post] [data-post-mark]").length > 3`, 15000, "marked posts");
      await b.shot("02-community");
      const { posts } = await b.evaluate(`fetch("/api/explore?tab=new&limit=1").then((r) => r.json())`);
      await b.goto(`${base}/community/post/${posts[0].id}`);
      await b.until(`document.querySelector("aside [data-post-mark]")?.textContent === "Sample post, made with AI"`, 10000, "the mark on the post");
      await noSideways("a post");
      await b.goto(`${base}/u/${posts[0].author.handle}`);
      await b.until(`document.querySelector("[data-person-mark]")?.textContent === "Sample profile, not a real person"`, 10000, "the mark on the profile");
      await b.shot("03-profile");
      await noSideways("a profile");
    }],
    ["contests: no prize, and nothing to enter", async () => {
      await b.goto(`${base}/contests/quiet-cities`);
      await b.until(`document.body.innerText.includes("None. This is a sample contest.") && document.body.innerText.includes("No entries on this site")`, 10000, "the prize and the state");
      if (await b.evaluate(`[...document.querySelectorAll("main button")].some((x) => /^(vote|enter)/i.test(x.textContent.trim()))`)) throw new Error("offers a vote or an entry the server refuses");
      await b.shot("04-contest");
    }],
    ["pricing: says nobody can pay, with nothing to press", async () => {
      await b.goto(`${base}/pricing`);
      await b.until(`document.querySelectorAll("main [data-plan]").length === 4`, 10000, "the plans");
      if (!(await text()).includes("nobody can pay for a plan yet")) throw new Error("does not say that nobody can pay");
      if (await b.evaluate(`!!document.querySelector("main button, main a, main input")`)) throw new Error("offers something to press");
      await b.shot("05-pricing");
    }],
  ]);
} finally {
  await b.close();
}
process.exit(ok ? 0 : 1);
