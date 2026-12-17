# Kineflare

**An open-source AI studio for images, video, voice and music: one web app, 39 models, and the
exact price shown before you press Generate.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

![The Kineflare home page](docs/screenshots/home.png)

Kineflare puts many generative models behind one interface: studios for pictures, video,
voices and music, tools built on top of them (Remix, Cinema, Shorts, Ads, Apps), a community
feed, a library, credits, a developer REST API, an MCP server for AI agents, and
Supercomputer, an agent chat that plans and makes things for you.

It runs with Node.js and nothing else: the database is one SQLite file, and without a
provider key every model answers with a built-in sample file. You can click through the whole
product locally without an account anywhere and without spending anything.

| | |
|---|---|
| ![The image studio](docs/screenshots/image.png) | ![The community feed](docs/screenshots/community.png) |

## Status and credit

Kineflare is a fork of **[Parallax](https://github.com/nickvasilescu/parallax) by Nick
Vasilescu**, used under the MIT licence; his copyright notice is kept in [`LICENSE`](LICENSE).
Parallax was built in a day by a swarm of coding agents working from a written product spec
and a design system, each on its own cloud computer, with one orchestrator merging the work.
This fork renames and rebrands it and adds the production hardening described in
[`docs/production.md`](docs/production.md).

It is young software. The studios, library, community, API and MCP server are covered by the
test suite in mock mode. Read [What is not real yet](#what-is-not-real-yet) before you rely on it.

## Quick start

You need Node.js 22.13 or newer (the app uses Node's built-in SQLite) and git.

```bash
git clone https://github.com/jgiannantonio/kineflare.git
cd kineflare
npm ci
KINEFLARE_DEMO_SEED=1 npm run dev
```

Open http://localhost:3000. You start as a guest with 60 credits; signing up adds more and
keeps what you made. Generations come back as sample files, and no key or money is involved.

`KINEFLARE_DEMO_SEED=1` fills a new install with four house accounts and about sixty published
pictures, each with the prompt that made it, so Recreate works on all of them. Nobody can sign
in as the demo accounts. Leave the variable out for an empty feed. Data goes to `./data`.

## Features

| Page | What it does |
|---|---|
| `/image`, `/video`, `/audio` | The studios: pick a model, set its controls, see the price, generate |
| `/remix` | Restyle or move a picture or clip you already have |
| `/cinema` | Plan a film shot by shot and generate the shots as a batch |
| `/shorts` | Turn one idea into a short vertical video |
| `/ads` | Product ad campaigns with rounds and winners |
| `/apps` | One-purpose tools built on the models |
| `/canvas` | An open board for pictures and notes (kept in the browser) |
| `/supercomputer` | An agent chat that plans, asks before it spends, and generates |
| `/`, `/explore`, `/community`, `/u/<handle>`, `/contests` | Home, the public feed, posts, profiles, likes, comments, follows |
| `/library` | Everything you made or uploaded, with folders and favourites |
| `/pricing`, `/wallet`, `/settings`, `/notifications` | Plans, credits and your account |
| `/developer`, `/mcp` | API keys, webhooks, usage, and the MCP server for agents |
| `/guide`, `/horizon` | How it works, and a preview of what comes next |

## How it works

```
 browser, API client or MCP agent
        │
        ▼
 Next.js 16, one Node process
   pages: src/app        API: src/app/api, /api/v1, /api/mcp
                          route(): session, same-origin check, one error shape
        │
        ▼
 src/server ── submitJobs(): validate ► price (src/registry) ► hold credits ► queue
        │
        ▼
 SQLite file ◄──► in-process worker ──► treg.to gateway (live) or sample files (mock)
        │
        ▼
 data/assets/<user>/…  served only as /api/assets/<id>/file
```

- **Next.js 16** (App Router, React 19) for pages and API routes, in one Node process.
- **Node's built-in SQLite** for everything stored; migrations in `migrations/` run at start.
- **Credits** are a ledger (hold, charge, release, refund) in millicredits; generations are
  priced from the model registry, and `npm run check:registry` proves every combination of
  controls has an exact price.
- **One gateway**, [treg.to](https://treg.to), reaches every model in live mode. Provider URLs
  never reach the browser.
- Feature loops (webhooks, ads, cinema batches, Supercomputer) start with the server.

## Developer API and MCP server

Members can create API keys at `/developer` and use the REST API under `/api/v1` (OpenAPI at
`/api/v1/openapi.json`) or the MCP server at `/api/mcp`. A guest cannot hold keys, so the
example signs up first. With the quick-start server running, in another terminal:

```bash
BASE=http://localhost:3000
# An account (kept in a cookie file) and a key with the read and generate scopes
curl -s -c jar.txt -H 'Content-Type: application/json' \
  -d '{"email":"dev@example.com","password":"a-long-password"}' $BASE/api/auth/signup > /dev/null
KEY=$(curl -s -b jar.txt -H 'Content-Type: application/json' -d '{"name":"readme"}' \
  $BASE/api/developer/keys | python3 -c 'import json,sys; print(json.load(sys.stdin)["secret"])')

# Price a picture, start it, and read it back (mock mode: a sample file, no cost)
curl -s -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
  -d '{"modelId":"flux-schnell","prompt":"a lighthouse in fog"}' $BASE/api/v1/quote
JOB=$(curl -s -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
  -d '{"modelId":"flux-schnell","prompt":"a lighthouse in fog"}' $BASE/api/v1/generations \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["generations"][0]["id"])')
sleep 5; curl -s -H "Authorization: Bearer $KEY" $BASE/api/v1/generations/$JOB

# The same key on the MCP server
curl -s -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' $BASE/api/mcp
```

To give an agent the tools, point its MCP client at `http://localhost:3000/api/mcp` with the
header `Authorization: Bearer <key>`. The reference is [`docs/api/developer.md`](docs/api/developer.md).

## Real generations

Copy `.env.example` to `.env.local` and set `TREG_TOKEN` (a [treg.to](https://treg.to) key).
The app then runs in live mode, and **generations cost real money** on that account. Set
`TREG_DAILY_BUDGET_USD` low: it stops paid requests once that much was spent in 24 hours.

## Supercomputer on a Hermes agent

Supercomputer can run on a scripted stand-in (the default, no keys), on Kineflare's own agent
loop (`SUPER_MODE=live` and a model key), or on your own
[Hermes](https://github.com/NousResearch/hermes-agent) agent, for example on an
[Orgo](https://www.orgo.ai) computer. With Hermes, the agent does the thinking and Kineflare
gives it the studio's tools over MCP; when it wants a picture, the member gets an approval
card with the price. The guide is [`docs/hermes-on-orgo.md`](docs/hermes-on-orgo.md).

- The Hermes engine is tested end to end against a stand-in agent, not yet a live one.
- The agent's own tools (shell, files, memory) are **not** behind Kineflare's approval cards.
  Do not point a public Kineflare at a personal agent.

## Configuration

Everything is optional for local use. Put settings in `.env.local` (see `.env.example`).

| Variable | What it does |
|---|---|
| `TREG_TOKEN` | The gateway key. Without it the app runs in mock mode |
| `TREG_MODE` | Force `mock` or `live` (any case). Any other value stops the start |
| `TREG_DAILY_BUDGET_USD` | Stop paid requests after this many dollars in 24 hours (falls back to 10 when unset). Write a plain number such as `5`: in live mode the server will not start with anything else |
| `KINEFLARE_DATA_DIR` | Where the database and files live. Default `./data` |
| `KINEFLARE_DEMO_SEED` | `1` adds the demo accounts and posts to a new data folder |
| `KINEFLARE_ORIGIN` | The public address when the app runs behind a proxy or a public link, e.g. `https://kineflare.example.com`. Links and shared-link previews use it, and writes from pages at that address are accepted |
| `COOKIE_SECURE` | `1` when serving over https, so the session cookie is `Secure` (`true`/`yes` work too). Any value other than yes or no stops the start |
| `KINEFLARE_PUBLIC` | `1` when the server is open to the internet. It will not start until `KINEFLARE_ORIGIN` is https and `COOKIE_SECURE=1` (and, in live mode, `TREG_DAILY_BUDGET_USD` is set), and it closes the demo billing by default |
| `KINEFLARE_DEMO_BILLING` | `off` closes the free top-up, the demo plan changes and the sample promo codes; `on` opens them. Unset: open, except when `KINEFLARE_PUBLIC=1` |
| `KINEFLARE_API_RATE_LIMIT` | Requests per minute per API key, a whole number such as 60 (default 120). Any other value stops the server at start |
| `SUPER_MODE` | `live` lets Supercomputer use the three keys below; they can cost money |
| `ANTHROPIC_API_KEY`, `ORGO_API_KEY`, `COMPOSIO_API_KEY` | The agent's model, its cloud computer, and its app connections |
| `SUPER_ENGINE` | `hermes` runs the Supercomputer chat on a Hermes agent |
| `HERMES_URL`, `HERMES_API_KEY_FILE`, `SUPER_ENGINE_TOKEN_FILE`, `SUPER_ENGINE_NAME` | Where the agent is, its key, the token it uses to call Kineflare's tools, and the name members see |

## Deploying

For a server on the internet, follow **[`docs/production.md`](docs/production.md)**: the
settings checklist, a `Dockerfile`, the https proxy in front, the health check
(`/api/health`), backups of the data folder (`scripts/backup.mjs`), and what a public server
with real generations can spend. Read [`SECURITY.md`](SECURITY.md) too.

To run the built app in the background on one machine (Linux or macOS):

```bash
npm ci && npm run build
deploy/start.sh mock      # sample files; drop "mock" for real generations
deploy/stop.sh
```

`deploy/start.sh` keeps its data and log in `deploy/run/` and listens on `127.0.0.1` only;
put a proxy or tunnel on the same machine in front of it, or start it with `BIND=0.0.0.0`.

## What is not real yet

- **Payments.** There is no payment processor. The demo top-up adds credits for free and says
  so; a public server keeps it closed (see `KINEFLARE_DEMO_BILLING`). Do not sell credits.
- **Moderation.** Anyone can publish to the community feed; there is no report queue yet.
- **Supercomputer's live mode** can start cloud computers and connect outside apps, which can
  cost money. It has had far less testing than the studios.
- **Canvas** boards live in the browser only. **Horizon** is a preview page.
- **Sample marketing.** The `LAUNCH-WEEK` offer ended on 2026-11-20 and hides itself (`promo`
  in `src/content/site.ts` explains how to run a new one). The `-17%` badge is the yearly
  price of the demo plans.

Each page in `docs/api/` ends with an "Open improvements" list. Those are good first changes.

## Checks and tests

```bash
npm run typecheck
npm run lint
npm run check:registry     # every model, every combination of controls, has an exact price
npm run build
npm test                   # needs the build; the browser tests need Chrome (set CHROME_BIN)
```

`npm test` starts the built app in mock mode on an empty data folder for each test file, and
removes every key from its environment, so a test can never spend money. The `.py` files test
the API (Python 3, standard library only); the `.mjs` files are browser walk-throughs that
save screenshots in `ui-shots/`. It uses port 3190; set `PORT` to use another. To run a few:
`python3 tests/run.py tests/core_e2e.py tests/ui/home.mjs`. GitHub Actions runs the same
checks on every pull request (`.github/workflows/ci.yml`).

## Where things are

| Path | What it is |
|---|---|
| `src/app/` | Pages and API routes |
| `src/server/` | Database, accounts, credits, jobs, the worker, files, the gateway, settings |
| `src/registry/` | Every model: its controls, inputs, price and request |
| `src/components/`, `src/ui/`, `src/content/` | Screens, shared controls, and all wording |
| `migrations/` | The database tables, applied in order on first start |
| `seed/demo/` | The demo content |
| `docs/api/` | The API reference, one page per feature |
| `docs/production.md`, `Dockerfile`, `scripts/backup.mjs` | Deploying, the container, backups |
| `docs/hermes-on-orgo.md` | Running Supercomputer on a Hermes agent |
| `docs/ui/README.md`, `CONTRIBUTING.md` | How to build a screen, and how to build a feature |
| `deploy/` | Scripts to run the built app in the background, and to join it to an agent |

## Contributing

Read [`CONTRIBUTING.md`](CONTRIBUTING.md). Agents: read [`AGENTS.md`](AGENTS.md) first. Please
report security problems privately, as [`SECURITY.md`](SECURITY.md) explains.

## Licence

[MIT](LICENSE). Kineflare is a fork of [Parallax](https://github.com/nickvasilescu/parallax) by
Nick Vasilescu, used under its MIT licence.

Kineflare is an independent project. It is not affiliated with, endorsed by, or sponsored by
any company whose models, products or services it mentions or connects to. Model and product
names belong to their owners. The pictures in this repository were generated with the app
itself.
