@AGENTS.md

# Kineflare

An open-source AI image, video and audio studio (Next.js 16, React 19, Node's built-in SQLite),
with an agent chat ("Supercomputer") that can run on a Hermes agent. Forked from
[Parallax](https://github.com/nickvasilescu/parallax) under MIT; keep `LICENSE` unchanged.

## Read first

- `AGENTS.md`: this Next.js version differs from older ones. Check `node_modules/next/dist/docs/` before writing Next code.
- `CONTRIBUTING.md`: server rules (routes, database, migrations, jobs, files, secrets).
- `docs/ui/README.md`: how to build a screen.
- `docs/api/<feature>.md`: the API of each feature; each ends with "Open improvements".

## Commands

```bash
npm ci
KINEFLARE_DEMO_SEED=1 npm run dev   # http://localhost:3000, mock mode, demo feed
npm run typecheck
npm run lint
npm run check:registry             # every model and control combination has an exact price
npm run build
npm test                           # builds must exist; runs tests/*.py and tests/ui/*.mjs
python3 tests/run.py tests/core_e2e.py tests/<feature>.py   # a subset
```

Node 22.13 or newer. Tests start the built app in mock mode with every key stripped, so they never spend money. UI tests need Chrome.

## Layout

| Path | What it is |
|---|---|
| `src/config/brand.ts` | Product name, tagline, repo URL. Change branding here |
| `src/app/` | Pages and API routes |
| `src/server/` | Database, auth, credits, jobs, worker, files, gateway; `src/server/<feature>/` per feature |
| `src/registry/` | Every model: controls, inputs, price, request builder |
| `src/components/`, `src/ui/`, `src/content/` | Screens, shared controls, all user-facing wording |
| `migrations/` | SQL, applied in order on first start. Never edit an existing one; add the next number |
| `tests/` | `<feature>.py` API tests (stdlib only), `ui/*.mjs` browser walk-throughs |
| `deploy/` | Background start/stop scripts, tunnel, Hermes join script |

## Rules that bite

- Every route uses `route()` or `publicRoute()` from `@/server/http`; errors are thrown `ApiError`s with member-readable messages.
- Start generations only through `submitJobs` in `@/server/jobs`. Never call the gateway, write `jobs`/`ledger`, or move credits directly.
- Every query on member data filters by `user_id`; another member's row answers 404.
- Credits are millicredits (1 credit = 1000). Times are Unix milliseconds.
- Never send a provider URL to the browser; only `/api/assets/<id>/file`.
- Develop in mock mode (`TREG_MODE=mock`). A prompt with `[fail]` forces a mock failure.
- Avoid new npm dependencies.
- Clean room: no other product's names, copy, images or branding.

## Environment

All optional, in `.env.local` (see `.env.example`). `TREG_TOKEN` switches to live generations; set `TREG_DAILY_BUDGET_USD` low when you do. App variables use the `KINEFLARE_` prefix (`KINEFLARE_DATA_DIR`, `KINEFLARE_ORIGIN`, `KINEFLARE_DEMO_SEED`, `KINEFLARE_DEMO_BILLING`, `KINEFLARE_PUBLIC`). Deployment settings are read in `src/server/config.ts`; running it publicly is `docs/production.md`.
