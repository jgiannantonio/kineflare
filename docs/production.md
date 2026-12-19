# Running Kineflare in production

This page is the plan and the checklist for putting Kineflare on the internet. It says what
the code already does, how to run it, and what is still a decision for the owner.

**Short version.** For a public demo, run it in **mock mode** with `KINEFLARE_PUBLIC=1`. Mock
mode answers every model with a built-in sample file, so a stranger can click through every
studio and nothing costs money. Turn on real generations only with a Treg account, a low
`TREG_DAILY_BUDGET_USD`, and the cost section below in mind.

## Status

| Area | State |
|---|---|
| Licence and credit | Done. `LICENSE` is the MIT licence from Parallax, plus a copyright line for Kineflare's changes. The README credits Parallax. |
| Public start checks | Done. With `KINEFLARE_PUBLIC=1` the server refuses to start until `KINEFLARE_ORIGIN` is an https address, `COOKIE_SECURE=1`, and (in live mode) `TREG_DAILY_BUDGET_USD` is set. |
| Security headers | Done. CSP (no framing, nothing loaded from other sites), `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy` on every page; HSTS when the proxy says the visitor came over https. No `X-Powered-By`. |
| Cross-site writes | Already in place: a write whose `Origin` is another site gets `403`. |
| Rate limits | Fixed. Limits now key on the address the proxy wrote (the last `X-Forwarded-For` entry), so a client cannot dodge them by sending made-up addresses. |
| Uploads | Already in place: type read from the bytes (never the name), 20 MB images and audio, 30 MB video, stored files served with `sandbox` CSP and `nosniff`. Set the same limit at the proxy (below). |
| Secrets in logs | Reviewed. Provider errors pass through `redact()`; the start-up line names settings, never values. |
| Demo billing and sample offers | Done. On a public server the free top-up, demo plan changes and the sample promo codes (`HELLO-KINEFLARE`, `STUDIO-100`, `LAUNCH-WEEK`) are closed unless `KINEFLARE_DEMO_BILLING=on`. The launch-week strip ended on 2026-11-20 and hides itself. |
| Health check | Done. `GET /api/health` → `200 {"status":"ok"}` once the database answers. |
| Container | Done. `Dockerfile` (Node 22, ffmpeg, runs as `node`, data on a `/data` volume, health check). The runtime layout (production packages only, public settings) was started and checked; the image itself has not been built yet. |
| Backups | Done. `scripts/backup.mjs` takes a consistent SQLite snapshot while the server runs and copies new media. |
| Shared-link previews and SEO | Done. Open Graph and X card tags with a preview image, `robots.txt` keeping crawlers out of the API and account pages, cache headers for the sample media. |
| Ads browser test | Fixed. The test clicked the Product chip while the page was still smooth-scrolling; the browser helper now waits for a target to hold still. |
| Pricing browser test | Fixed. It expected the launch countdown, which ended on 2026-11-20; it now checks the banner is gone once the offer is over. |
| `npm audit` | Done: 0 issues. See the last section. |
| Domain, hosting, Treg account, live budget | **Owner's decision.** See "What still needs the owner". |

## Settings checklist

Put these in the server's environment (Docker `--env-file`, `deploy/run/env`, or `.env.local`).
Never commit them.

| Setting | Public demo (mock) | Public with real generations |
|---|---|---|
| `KINEFLARE_PUBLIC` | `1` | `1` |
| `KINEFLARE_ORIGIN` | `https://<your domain>` (also at build time, for link previews) | same |
| `COOKIE_SECURE` | `1` | `1` |
| `TREG_MODE` | `mock` | `live` (or leave unset with a token) |
| `TREG_TOKEN` | not set | the Treg key, from a file or secret store |
| `TREG_DAILY_BUDGET_USD` | not needed | **required**, start at `5` |
| `KINEFLARE_DEMO_BILLING` | leave unset (closed) | leave unset (closed) |
| `KINEFLARE_DEMO_SEED` | `1` for a filled community feed | optional |
| `KINEFLARE_DATA_DIR` | `/data` in the container | a persistent disk |
| `SUPER_MODE` | leave unset (mock) | leave unset unless you accept its costs |
| `SUPER_ENGINE` | leave unset | read `docs/hermes-on-orgo.md` first |

At start the log prints one line such as
`[boot] public=yes generations=mock demo-billing=off secure-cookie=yes super=mock api-rate-limit=120`. Check it
after every deploy.

## How to run it

The app is one Node process with one SQLite file. **Run exactly one instance**: the job
worker, the rate limits and the live notifications live in that process.

### Option A: the container

```bash
docker build --build-arg KINEFLARE_ORIGIN=https://kineflare.example.com -t kineflare .
docker volume create kineflare-data
cat > kineflare.env <<'EOF'
KINEFLARE_PUBLIC=1
KINEFLARE_ORIGIN=https://kineflare.example.com
COOKIE_SECURE=1
TREG_MODE=mock
KINEFLARE_DEMO_SEED=1
EOF
chmod 600 kineflare.env
docker run -d --name kineflare --restart unless-stopped \
  -p 127.0.0.1:3000:3000 -v kineflare-data:/data --env-file kineflare.env kineflare
docker logs kineflare | grep '\[boot\]'
curl -s http://127.0.0.1:3000/api/health
```

The build needs internet access (npm, and the fonts, which are bundled into the app).

### Option B: a plain server with `deploy/start.sh`

```bash
npm ci && KINEFLARE_ORIGIN=https://kineflare.example.com npm run build
echo https://kineflare.example.com > deploy/run/origin.txt     # also sets COOKIE_SECURE=1
printf 'KINEFLARE_PUBLIC=1\nKINEFLARE_DEMO_SEED=1\n' > deploy/run/env
deploy/start.sh mock        # listens on 127.0.0.1:3000; works on Linux and macOS
```

`start.sh` does not restart the server after a reboot or a crash. On Linux, wrap it in a
systemd unit (or use the container with `--restart unless-stopped`).

### The proxy in front

Kineflare must sit behind an https proxy on the same machine. The proxy must:

- terminate TLS and send `X-Forwarded-Proto: https` (turns on HSTS);
- send `X-Forwarded-For` with the visitor's address (rate limits use the last entry);
- allow request bodies up to about 40 MB (the largest upload is 30 MB);
- not buffer `/api/notifications/stream` (server-sent events) and allow long reads on it.

Caddy does all of this by default:

```
kineflare.example.com {
    request_body {
        max_size 40MB
    }
    reverse_proxy 127.0.0.1:3000
}
```

For nginx, set `client_max_body_size 40m;`, `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`,
`proxy_set_header X-Forwarded-Proto $scheme;`, `proxy_set_header Host $host;`, and for the
stream location `proxy_buffering off; proxy_read_timeout 1h;`.

A Cloudflare Tunnel or an Orgo public link also works (see `docs/hermes-on-orgo.md`); the app
then sees the tunnel's headers.

### Health and monitoring

- `GET /api/health` for the proxy, the container and an uptime monitor.
- The log goes to standard output (container) or `deploy/run/server.log`. Watch for
  `[api] unexpected error` and `[boot]` lines.

## Data and backups

Everything lives in the data folder (`/data` in the container, `deploy/run/data` with
`start.sh`): `kineflare.db` (with its `-wal` and `-shm` files) and `assets/`.

```bash
# Daily, while the server runs. Keeps 14 database snapshots; media is copied incrementally.
node scripts/backup.mjs /path/to/data /path/to/backups --keep 14
# In the container:
docker exec kineflare node scripts/backup.mjs /data /data/backups --keep 14   # then copy /data/backups off the host
```

Copy the backup folder to another machine or a bucket. A backup on the same disk is not a
backup.

**Restore:** stop the server, copy one `db/kineflare-<time>.db` to `<data>/kineflare.db`,
delete `kineflare.db-wal` and `kineflare.db-shm`, copy `assets/` back, start the server.

**Updating:** back up, `git pull`, `npm ci && npm run build` (or rebuild the image), restart.
New migrations run by themselves at start.

## Money: what a public live server can spend

Credits inside Kineflare are not money; the Treg bill is. A credit costs about $0.036 of
provider spend. Every guest gets 60 credits (about $2) and every sign-up 150 (about $5.40),
and anyone on the internet can make a guest account (ten an hour per address). So on a public
live server, **strangers can spend up to `TREG_DAILY_BUDGET_USD` every day**. That cap is the
only brake. Keep it low, or keep the public server in mock mode and show real generations from
a private instance.

`SUPER_MODE=live` can start Orgo cloud computers and connect outside apps through Composio,
which also cost money and act outside Kineflare. Leave it off on a public server.

## What still needs the owner

1. **A domain** and its DNS record.
2. **Hosting**: a small VM (1 vCPU, 1–2 GB RAM, a persistent disk) with Docker or Node 22, or
   a container host with a persistent volume. Not a serverless platform: the app needs a disk
   and one long-running process.
3. **Mock or live.** Mock is free and safe to show. Live needs a Treg account, a `TREG_TOKEN`
   kept in a secret store, and a chosen `TREG_DAILY_BUDGET_USD` (it costs real money every day
   people use it).
4. **Moderation.** Anyone can upload a picture and publish it to the community feed. There is
   no report queue or admin screen yet. Decide whether a public demo should allow that, or
   watch the feed.
5. **Off-site backups**: where `scripts/backup.mjs` output goes, and a cron entry for it.
6. **Making the GitHub repository public**, when ready.

## Known limits

- One process only (SQLite, in-memory rate limits and job worker). Fine for a demo; a busy
  service would need a shared store first.
- The CSP allows inline scripts: pages are partly prerendered, and a prerendered page cannot
  carry a per-request nonce. Everything else is restricted to the app's own address.
- There is no payment processor and no email delivery (no email verification or password
  reset by email).
- Rate limits reset when the server restarts.

## npm audit

`npm audit` reports **0** issues (checked 2026-12-07). The earlier reports were all in
development tools (ESLint's `minimatch` through `typescript-eslint`, and `cross-spawn`, whose
advisories concern Windows); `npm audit fix` moved them to fixed versions inside the ranges
`package.json` already allowed, so no dependency was added to `package.json` and nothing that
ships to the server changed. `npm audit --omit=dev` was already clean. Run `npm audit` again
before each release.
