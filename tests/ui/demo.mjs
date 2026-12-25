// A server that generates nothing real says so: beside every button that generates, and on
// every result. Walks through each studio with a result already made.
// Run it with: python3 tests/run.py tests/ui/demo.mjs
import { launch, scenario } from "./browser.mjs";

const [base, out, W = "1440", H = "900"] = process.argv.slice(2);
const b = await launch({ width: Number(W), height: Number(H), out });
const call = async (method, path, body) => {
  const r = await b.evaluate(
    `fetch(${JSON.stringify(path)}, { method: ${JSON.stringify(method)}, headers: { "content-type": "application/json" }, body: ${body ? JSON.stringify(JSON.stringify(body)) : "undefined"} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
  );
  if (r.status !== 200) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
};
const BEFORE = "You will get a ready-made sample, not something made from your prompt.";
const AFTER = "Ready-made sample, not made from the prompt";

/** Really readable: on the page, and nothing lies over the middle of it. */
const readable = (selector, words) => `[...document.querySelectorAll(${JSON.stringify(selector)})].some((e) => {
  if (!e.textContent.includes(${JSON.stringify(words)})) return false;
  e.scrollIntoView({ block: "nearest" });
  const r = e.getBoundingClientRect();
  if (!r.width || !r.height) return false;
  const top = document.elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  if (getComputedStyle(e).pointerEvents === "none") return r.y >= 0 && r.bottom <= innerHeight && r.x >= 0 && r.right <= innerWidth;
  return top[0] === e;
})`;
const before = (where) => b.until(readable("[data-demo-note]", BEFORE), 15000, `the note on ${where}`);
const after = (where, words = AFTER) => b.until(readable("[data-sample]", words), 60000, `the mark on ${where}`);
async function noSideways(where) {
  const wide = await b.evaluate(`document.documentElement.scrollWidth - window.innerWidth`);
  if (wide > 1) throw new Error(`${where} is ${wide}px wider than the window`);
}
async function look(where, path, name, { result = true } = {}) {
  await b.goto(base + path);
  await before(where);
  if (result) await after(where);
  await b.sleep(400);
  await b.shot(name);
  await noSideways(where);
}
async function made(body) {
  const { jobs } = await call("POST", "/api/jobs", body);
  await b.until(`fetch("/api/jobs/${jobs[0].id}").then((r) => r.json()).then((d) => d.job.status === "succeeded")`, 60000, `${body.surface} result`);
}

const prompt = "a quiet harbour";
let ok = false;
try {
  ok = await scenario(b, [
    ["a visitor reads it before making anything", async () => {
      for (const path of ["/image", "/video", "/audio", "/remix", "/ads", "/cinema", "/supercomputer", "/apps/event-poster", "/mcp"]) {
        await b.goto(base + path);
        await before(path);
        await noSideways(path);
      }
      await b.shot("01-visitor");
    }],
    ["the image studio, and its viewer", async () => {
      await b.goto(`${base}/image`);
      await call("POST", "/api/auth/signup", { email: "ada@example.com", password: "password123", name: "Ada" });
      await made({ modelId: "flux-schnell", prompt, surface: "image" });
      await look("the image studio", "/image", "02-image");
      await b.click('button[aria-label*="quiet harbour"]');
      await b.until(`document.querySelector('[role="dialog"] [data-sample]')?.getClientRects().length > 0`, 5000, "the mark in the viewer");
      await b.shot("03-image-viewer");
    }],
    ["the video studio, and its viewer", async () => {
      await made({ modelId: "veo-3.1-fast", prompt, surface: "video" });
      await look("the video studio", "/video", "04-video");
      await b.click('button[aria-label*="quiet harbour"]');
      await b.until(`document.querySelector('[role="dialog"] [data-sample]')?.getClientRects().length > 0`, 5000, "the mark in the viewer");
      await b.shot("05-video-viewer");
    }],
    ["shorts", async () => {
      await made({ modelId: "veo-3.1-fast", prompt, surface: "shorts" });
      await b.goto(`${base}/shorts`);
      await b.click("button", "Start generating");
      await before("the shorts form");
      await b.shot("06-shorts-form");
    }],
    ["audio", async () => {
      await made({ modelId: "fish-s2.1-pro", prompt, surface: "speech" });
      await look("the audio studio", "/audio", "07-audio");
    }],
    ["an app", async () => {
      await b.goto(`${base}/image`);
      const { assets } = await call("GET", "/api/assets?kind=image");
      await call("POST", "/api/apps/restyle/run", { fields: {}, inputs: { photo: [assets[0].id] } });
      await look("an app", "/apps/restyle", "08-app");
    }],
    ["the canvas", async () => {
      await b.goto(`${base}/canvas`);
      await b.click("button", "New canvas");
      await before("the canvas");
      await b.click('textarea[placeholder^="Describe a picture"]');
      await b.type(prompt);
      await b.click('button[aria-label^="Generate"]');
      await after("the canvas");
      await b.shot("09-canvas");
    }],
    ["cinema", async () => {
      const { project } = await call("POST", "/api/cinema/projects", { title: "Harbour" });
      const { scenes } = await call("GET", `/api/cinema/projects/${project.id}`);
      const { shot } = await call("POST", `/api/cinema/scenes/${scenes[0].id}/shots`, { action: "The sea", duration: 4 });
      await call("POST", `/api/cinema/shots/${shot.id}/takes`, { mode: "still" });
      await look("cinema", `/cinema?project=${project.id}`, "10-cinema");
    }],
    ["ads", async () => {
      const { assets } = await call("GET", "/api/assets?kind=image");
      const { product } = await call("POST", "/api/ads/products", { name: "Candle", description: "A soy candle", imageIds: [assets[0].id] });
      const { campaign } = await call("POST", "/api/ads/campaigns", { name: "Autumn", productId: product.id, formats: ["hero-shot"], variations: 1 });
      const { quote } = await call("GET", `/api/ads/campaigns/${campaign.id}/quote`);
      await call("POST", `/api/ads/campaigns/${campaign.id}/run`, { expectedCost: quote.total });
      await b.goto(`${base}/ads`);
      const phone = Number(W) < 1024;
      if (phone) {
        await b.click("button", "Open the ads list");
        await b.until(`!!document.querySelector('[role="dialog"] nav')`, 5000, "the list");
        await b.sleep(300);
      }
      await b.click("button", "Autumn");
      if (phone) await b.key("Escape");
      await after("an ad");
      await b.shot("11-ads");
    }],
    ["Supercomputer", async () => {
      const { chat } = await call("POST", "/api/super/chats", {});
      await call("POST", `/api/super/chats/${chat.id}/messages`, { text: "generate an image of a red fox", mode: "auto" });
      await look("a chat", `/supercomputer/c/${chat.id}`, "12-super");
    }],
    ["the library", async () => {
      await b.goto(`${base}/library`);
      await after("a library tile", "Sample");
      await b.shot("13-library");
      await b.click('button[aria-label*="quiet harbour"]');
      await b.until(`document.querySelector('[role="dialog"] [data-sample]')?.getClientRects().length > 0`, 5000, "the mark in the viewer");
    }],
  ]);
} finally {
  await b.close();
}
process.exit(ok ? 0 : 1);
