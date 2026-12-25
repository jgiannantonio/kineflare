// The screens while publishing is closed: no button the server would refuse, and the seeded
// community still readable.
// Runner: env KINEFLARE_PUBLISHING=off KINEFLARE_DEMO_SEED=1
// Run it with: python3 tests/run.py tests/ui/closed.mjs
import { launch, scenario } from "./browser.mjs";

const [base, out, W = "1440", H = "900"] = process.argv.slice(2);
const b = await launch({ width: Number(W), height: Number(H), out });
const send = (method, path, body) =>
  `fetch(${JSON.stringify(path)}, { method: ${JSON.stringify(method)}, headers: { "content-type": "application/json" }, body: ${JSON.stringify(JSON.stringify(body ?? {}))} }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }))`;

/** The visible buttons and links whose words match. */
const controls = (words) => `[...document.querySelectorAll("button, a")].filter((e) => e.getClientRects().length && ${words}.test((e.getAttribute("aria-label") || "") + " " + e.textContent)).map((e) => e.textContent.trim())`;

async function none(words, where) {
  const found = await b.evaluate(controls(words));
  if (found.length) throw new Error(`${where} offers: ${found.join(", ")}`);
}
async function noSideways(where) {
  const wide = await b.evaluate(`document.documentElement.scrollWidth - window.innerWidth`);
  if (wide > 1) throw new Error(`${where} is ${wide}px wider than the window`);
}

let handle = "";
let sample = null;
let ok = false;
try {
  ok = await scenario(b, [
    ["a member signs up and makes a picture and a video", async () => {
      await b.goto(`${base}/community`);
      const r = await b.evaluate(send("POST", "/api/auth/signup", { email: "ada@example.com", password: "long-password-123", name: "Ada" }));
      if (r.status !== 200) throw new Error(JSON.stringify(r));
      handle = r.body.user.handle;
      for (const modelId of ["flux-schnell", "veo-3.1-fast"]) {
        const job = await b.evaluate(send("POST", "/api/jobs", { modelId, prompt: "a quiet harbour", values: {} }));
        if (job.status !== 200) throw new Error(JSON.stringify(job));
      }
      await b.until(`fetch("/api/assets?source=generated").then((r) => r.json()).then((d) => new Set(d.assets.map((a) => a.kind)).size === 2)`, 60000, "both results");
    }],
    ["/community shows the seeded posts and no share button", async () => {
      await b.goto(`${base}/community?publish=1`);
      await b.until(`document.querySelectorAll('ul[aria-label="Fresh from the community"] li').length > 0`, 15000, "seeded posts");
      await none("/share your work/i", "/community");
      if (await b.evaluate(`!!document.querySelector('[role="dialog"]')`)) throw new Error("the share window opened");
      await b.shot("01-community");
      await noSideways("/community");
    }],
    ["a seeded post can be read, and not commented on", async () => {
      sample = await b.evaluate(`fetch("/api/explore?tab=new&limit=1").then((r) => r.json()).then((d) => d.posts[0])`);
      await b.goto(`${base}/community/post/${sample.id}`);
      await b.until(`document.body.innerText.includes("Comments are closed on this site.")`, 15000, "the closed line");
      if (await b.evaluate(`!!document.querySelector("#comment-body")`)) throw new Error("there is a comment box");
      await none("/^\\s*follow\\s*$/i", "the post");
      await b.shot("02-post");
      await noSideways("the post");
    }],
    ["a seeded profile has no follow button", async () => {
      await b.goto(`${base}/u/${sample.author.handle}`);
      await b.until(`!!document.querySelector("h1")`, 15000, "the profile");
      await none("/^\\s*follow\\s*$/i", "the profile");
    }],
    ["her own profile says that only she sees it", async () => {
      await b.goto(`${base}/u/${handle}`);
      await b.until(`document.body.innerText.includes("Only you can see this page.")`, 15000, "the note");
      await none("/share your work/i", "her profile");
      await b.shot("03-own-profile");
    }],
    ["an open contest cannot be entered", async () => {
      const slug = await b.evaluate(`fetch("/api/community/contests").then((r) => r.json()).then((d) => d.contests.find((c) => c.phase === "open")?.slug)`);
      if (!slug) throw new Error("no open contest to look at");
      await b.goto(`${base}/contests/${slug}`);
      await b.until(`!!document.querySelector("h1")`, 15000, "the contest");
      await none("/enter a post/i", "the contest");
      await b.shot("04-contest");
    }],
    ["the library viewer has no publish button", async () => {
      await b.goto(`${base}/library`);
      await b.click('button[aria-label*="quiet harbour"], [role="button"][aria-label*="quiet harbour"]');
      await b.until(`!!document.querySelector('[role="dialog"]')`, 10000, "the viewer");
      await none("/publish/i", "the library viewer");
      await b.shot("05-library");
    }],
    ["the image studio's viewer has no publish button", async () => {
      await b.goto(`${base}/image`);
      await b.click('button[aria-label*="quiet harbour"], button[aria-label*="Open"]');
      await b.until(`!!document.querySelector('[role="dialog"]')`, 10000, "the viewer");
      await none("/publish/i", "the image viewer");
      await b.shot("06-image");
    }],
    ["the video studio's viewer has no publish button", async () => {
      await b.goto(`${base}/video`);
      await b.click('button[aria-label*="quiet harbour"], button[aria-label*="Open"]');
      await b.until(`!!document.querySelector('[role="dialog"]')`, 10000, "the viewer");
      await none("/publish/i", "the video viewer");
      await b.shot("07-video");
    }],
    ["settings do not offer public by default", async () => {
      await b.goto(`${base}/settings`);
      await b.until(`document.body.innerText.includes("Language")`, 15000, "the preferences");
      if (await b.evaluate(`document.body.innerText.includes("New generations")`)) throw new Error("the privacy choice is shown");
    }],
  ]);
} finally {
  await b.close();
}
process.exit(ok ? 0 : 1);
