# Running Kineflare in production

This page is the plan and the checklist for putting Kineflare on the internet: the two ways to
run it, the settings, the container, backups, and what is still a decision for the owner.

## Two ways to run it, and no third

1. **Public demo.** `KINEFLARE_PUBLIC=1` and `TREG_MODE=mock`. Open to everyone. Every model
   answers with a ready-made sample file, and each studio says so before the press and on the
   result. Nothing costs money.
2. **Public with real generations.** `KINEFLARE_PUBLIC=1` and `TREG_MODE=live`. Only people you
   invite can make an account, and two daily caps stop the spending: one for the whole server
   and one for each account.

The server refuses to start in any other public form, and says which setting is wrong.

In both, publishing is closed: what a member makes, their name and their picture are visible to
nobody else. Only the sample community is. `KINEFLARE_PUBLISHING=on` opens it; then somebody has
to read the reports (see "Running it day to day").

## Status

| Area | State |
|---|---|
| Public start checks | The server refuses to start until the settings below are complete and readable. A typo in a setting stops the start; it is never read as "off". |
| Accounts | Passwords of 10 characters or more, hashed with scrypt at OWASP's settings. Ten wrong ones in 15 minutes close the door for a while (counted in the database). Sessions end after 30 days, or 14 without use. People can download their data and delete their account by themselves. |
| Mail | Optional, through Resend. Without it no address is confirmed, the operator hands out password links, and sign-up has to say "An account with that email already exists": a stranger can then find out who has an account. Set up mail where that matters. Tested against a stand-in; **no mail has gone through Resend itself yet**. |
| Security headers | CSP (no framing, nothing loaded from other sites), `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy` on every page; HSTS when the proxy says the visitor came over https. |
| Cross-site writes | A write whose `Origin` is another site gets `403`. |
| Rate limits | By the address the proxy wrote (the last `X-Forwarded-For` entry), so a client cannot dodge them by sending made-up addresses. |
| Uploads | Type read from the bytes (never the name), 20 MB images and audio, 30 MB video, stored files served with `sandbox` CSP and `nosniff`. Whoever uses a file confirms that the people in it agreed. |
| Secrets in logs | Provider errors pass through `redact()`; the start-up line names settings, never values. |
| Payments | None. The free sample top-up and plan changes are closed on a public server. The price list says that nobody can pay yet. |
| Terms and privacy | `/terms` and `/privacy` follow the settings. **Not yet approved by a lawyer**: see `docs/legal-review.md`. |
| Container | Built and started by CI on every pull request. Proven by hand on 2026-12-26: a restart, a killed server, a backup restored into an empty volume, and an update from a database of the version before. |

## Settings checklist

Put these in the server's environment (Docker `--env-file`, `deploy/run/env`, or `.env.local`).
Never commit them.

| Setting | Public demo | Public with real generations |
|---|---|---|
| `KINEFLARE_PUBLIC` | `1` | `1` |
| `KINEFLARE_ORIGIN` | `https://<your domain>` (also at build time, for link previews) | same |
| `COOKIE_SECURE` | `1` | `1` |
| `KINEFLARE_OPERATOR` | **required**: who runs the site, shown on `/terms` and `/privacy` | same |
| `KINEFLARE_CONTACT_EMAIL` | **required**: where people can write, shown there too | same |
| `TREG_MODE` | `mock` | `live` |
| `TREG_TOKEN` | not set | the Treg key, from a file or secret store |
| `TREG_DAILY_BUDGET_USD` | not needed | **required**: the most the server spends in 24 hours. Start at `5` |
| `KINEFLARE_ACCOUNT_DAILY_USD` | not needed | **required**: the most one account spends in 24 hours. Start at `1` |
| `KINEFLARE_SIGNUP` | leave unset (open) | leave unset (by invitation). `open` stops the start |
| `KINEFLARE_PUBLISHING` | leave unset (closed) | leave unset (closed) |
| `KINEFLARE_MAIL_KEY`, `KINEFLARE_MAIL_FROM` | optional, both or neither: a Resend API key and the sender, such as `Kineflare <hello@example.com>` | same, recommended |
| `KINEFLARE_DEMO_BILLING` | leave unset (closed) | leave unset (closed) |
| `KINEFLARE_DEMO_SEED` | `1` for the sample community | optional |
| `KINEFLARE_DATA_DIR` | `/data` in the container (already set) | a persistent disk |
| `SUPER_MODE`, `SUPER_ENGINE` | leave unset | leave unset. `live` and `hermes` stop the start, because the daily caps do not count what they cost |

At start the log prints one line such as
`[boot] public=yes generations=mock demo-billing=off secure-cookie=yes super=mock api-rate-limit=120 publishing=off signup=open mail=off`.
Check it after every deploy.

**With mail on**, a new account has to use the link sent to its address before it can make real
generations, a lost password is solved by a link, and the owner of an account hears about a new
password or address. **With mail off**, an address is taken as typed, and the "lost your
password" page says to write to the contact address.

## How to run it

The app is one Node process with one SQLite file. **Run exactly one instance**: the job
worker, some rate limits and the live notifications live in that process.

### Option A: the container

```bash
docker build --build-arg KINEFLARE_ORIGIN=https://kineflare.example.com -t kineflare .
docker volume create kineflare-data
cat > kineflare.env <<'EOF'
KINEFLARE_PUBLIC=1
KINEFLARE_ORIGIN=https://kineflare.example.com
COOKIE_SECURE=1
KINEFLARE_OPERATOR=Your Name
KINEFLARE_CONTACT_EMAIL=help@example.com
TREG_MODE=mock
KINEFLARE_DEMO_SEED=1
EOF
chmod 600 kineflare.env
docker run -d --name kineflare --restart unless-stopped \
  -p 127.0.0.1:3000:3000 -v kineflare-data:/data --env-file kineflare.env kineflare
docker logs kineflare | grep '\[boot\]'
curl -s http://127.0.0.1:3000/api/health
```

The build needs internet access (npm, and the fonts, which are bundled into the app). Write
values in the env file without quotes: Docker would make them part of the value.

### Option B: a plain server with `deploy/start.sh`

```bash
npm ci && KINEFLARE_ORIGIN=https://kineflare.example.com npm run build
mkdir -p deploy/run
echo https://kineflare.example.com > deploy/run/origin.txt     # also sets COOKIE_SECURE=1
cat > deploy/run/env <<'EOF'
KINEFLARE_PUBLIC=1
KINEFLARE_OPERATOR=Your Name
KINEFLARE_CONTACT_EMAIL=help@example.com
KINEFLARE_DEMO_SEED=1
EOF
deploy/start.sh mock        # listens on 127.0.0.1:3000; works on Linux and macOS
```

`start.sh` says "started" only once the app answers and its database opens. If it says anything else,
it exits with an error and shows the end of `deploy/run/server.log`, or names the port that is taken.
It does not restart the server after a reboot or a crash. On Linux, wrap it in a
systemd unit (or use the container with `--restart unless-stopped`).

### The proxy in front

Kineflare must sit behind an https proxy on the same machine. The proxy must:

- terminate TLS and send `X-Forwarded-Proto: https` (turns on HSTS);
- send `X-Forwarded-For` with the visitor's address (rate limits use the last entry). Without
  it nobody can be told apart, and wrong passwords are counted for each account only;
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

- `GET /api/health` answers `200 {"status":"ok"}` once the database does. Use it for the proxy,
  the container and an uptime monitor.
- The log goes to standard output (container) or `deploy/run/server.log`. Watch for
  `[api] unexpected error`, `[boot]`, `[mail]` (a mail that was not sent) and `[files]` (a file
  that could not be removed yet; it is tried again).

## Running it day to day

`scripts/admin.mjs` is the operator's tool. Run it on the server while the app runs. There is no
admin page on the web.

```bash
docker exec kineflare node scripts/admin.mjs <command>
# with deploy/start.sh:
KINEFLARE_DATA_DIR=deploy/run/data KINEFLARE_ORIGIN=https://kineflare.example.com node scripts/admin.mjs <command>
```

| Command | What it does |
|---|---|
| `invite` | Prints a link that makes one account and works for 14 days |
| `accounts` | Everyone with an account, when they were last here, and what they made today |
| `suspend <email>` | Ends sessions, open live streams, API keys, webhooks, queued jobs and waiting Supercomputer messages, blocks log-in, hides what they published |
| `unsuspend <email>` | Lets them log in again. Their API keys stay off, and they switch their webhooks on themselves |
| `reset-password <email>` | Prints a link that sets a new password: once, for one hour. Using it also ends their sessions, API keys and webhooks. Where the server sends mail it does not confirm an address that still waits. Send it only to the owner of the account |
| `takedown <post or asset id>` | Nobody but its owner sees it again, and it cannot be published again |
| `reports` | Posts that members reported, oldest first |
| `resolve <report id>` | Closes a report without taking anything down |

Each command leaves a line in the `admin_log` table. Links are shown once and stored only as hashes.

## Data and backups

Everything lives in the data folder (`/data` in the container, `deploy/run/data` with
`start.sh`): `kineflare.db` (with its `-wal` and `-shm` files) and `assets/`.

```bash
# Daily, while the server runs. Keeps 14 database snapshots; media is copied incrementally.
docker exec kineflare node scripts/backup.mjs /data /data/backups --keep 14
docker cp kineflare:/data/backups ./          # then copy ./backups to another machine or a bucket
# With deploy/start.sh:
node scripts/backup.mjs deploy/run/data /path/to/backups --keep 14
```

A backup on the same disk is not a backup. It holds people's private files and their hashed
passwords, so keep it as private as the server. Files that people delete stay in `backups/assets`
until you remove them, and the privacy page says so.

**Restore, in the container.** This puts the newest snapshot into a new, empty volume and leaves
the old one alone:

```bash
docker rm -f kineflare
docker volume create kineflare-restored
docker run --rm --user root -v kineflare-restored:/data -v "$PWD/backups:/backup:ro" --entrypoint sh kineflare -c \
  'cp "$(ls /backup/db/*.db | tail -1)" /data/kineflare.db && cp -R /backup/assets /data/ && chown -R node:node /data'
docker run -d --name kineflare --restart unless-stopped \
  -p 127.0.0.1:3000:3000 -v kineflare-restored:/data --env-file kineflare.env kineflare
```

**Restore, on a plain server.** Stop the server, copy one `db/kineflare-<time>.db` to
`<data>/kineflare.db`, remove `kineflare.db-wal` and `kineflare.db-shm`, copy `assets/` back,
start the server.

A restore also brings back what was undone since the backup. Accounts that people deleted are
there again, and so is what you took down or suspended: do those once more.

**Updating:** back up, `git pull`, `npm ci && npm run build` (or rebuild the image), restart.
New migrations run by themselves at start. They only go forward: to go back to an older version,
restore the backup from before the update.

**A crash** loses nothing that was stored. Queued work carries on after the start, and work that
cannot be finished gives its credits back.

## Money: what a public live server can spend

Credits inside Kineflare are not money; the Treg bill is. A credit costs about $0.036 of
provider spend, and a new account gets 150 (about $5.40).

- `KINEFLARE_ACCOUNT_DAILY_USD` stops one account, `TREG_DAILY_BUDGET_USD` stops the server, both
  over the last 24 hours. Every way to generate goes through the same check: the studios, the
  API, MCP, Cinema, Apps and Supercomputer. So the server
  stops at `TREG_DAILY_BUDGET_USD`, however many people come.
- Only invited people have an account, so only they can spend at all.
- A call that was sent and got no answer may have been charged, so it counts at its price.
- The caps count the price in the catalogue, or what Treg says it charged when that is more. That
  is known only afterwards, so the last job before a cap can still pass it by the difference. Set
  a limit in the Treg account as well.

## What still needs the owner

1. **A domain** and its DNS record.
2. **A host**: a small VM (1 vCPU, 1–2 GB RAM, a persistent disk) with Docker or Node 22, or a
   container host with a persistent volume. The app as it is needs a disk and one long-running
   process, so a serverless platform would take changes first.
3. **A Treg account and a budget**, for real generations only: the `TREG_TOKEN` and the two caps.
4. **Legal approval** of `/terms` and `/privacy`, with the operator's name and the contact address
   they show. The points for the lawyer are in `docs/legal-review.md`.
5. **Where backups go**, how long they are kept, and a daily cron entry for them.

## Known limits

- One process only (SQLite, the job worker, some rate limits in memory). Fine for a demo and for
  invited people; a busy service would need a shared store first.
- Limits on sign-ups and guests from one address start again when the server restarts. Wrong
  passwords and codes do not: those are counted in the database.
- The CSP allows inline scripts: pages are partly prerendered, and a prerendered page cannot
  carry a per-request nonce. Everything else is restricted to the app's own address.
- There is no payment processor.
- Nothing checks what is in a picture. With publishing closed only its owner sees it.

## npm audit

`npm audit` reports **0** issues (checked 2026-12-26). Run it again before each release.
