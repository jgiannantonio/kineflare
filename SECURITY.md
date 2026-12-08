# Security

Kineflare is young software. Treat it as a starting point, not a hardened service.

**Reporting a problem.** Please do not open a public issue for a security problem. Use
GitHub's "Report a vulnerability" button on this repository (Security tab), and include the
steps to reproduce it.

**Before you put it on the internet**

Follow [`docs/production.md`](docs/production.md). In short:

- Set `KINEFLARE_PUBLIC=1`. The server then refuses to start until it is safe to be public:
  `KINEFLARE_ORIGIN` must be your https address and `COOKIE_SECURE=1` must be set, and with
  real generations `TREG_DAILY_BUDGET_USD` must be set too. It also closes the demo billing
  (free top-ups, demo plan changes, sample promo codes) unless you open it on purpose.
- Serve it over HTTPS through a proxy on the same machine that sets `X-Forwarded-For` and
  `X-Forwarded-Proto` and limits request bodies to about 40 MB. Run one instance only.
- Set `TREG_DAILY_BUDGET_USD`. It caps what the server can spend in a day, and on a public
  server with real generations, strangers can spend up to that cap every day.
- Payments are not connected. Credits are granted by the app itself; do not sell them.
- Anyone can upload a picture and publish it to the community feed, and there is no
  moderation queue yet. Watch the feed on a public server.
- If Supercomputer runs on a Hermes agent, read the warning in
  [`docs/hermes-on-orgo.md`](docs/hermes-on-orgo.md): the agent's own tools are not behind
  Kineflare's approval cards. Use a narrow agent for anything public.
- Keys live in `.env.local` or in files named by `*_FILE` settings. Never commit them.

**What is in place**

- Sessions are random tokens stored only as hashes, in an `HttpOnly`, `SameSite=Lax` cookie
  (`Secure` with `COOKIE_SECURE=1`). Passwords are hashed with scrypt.
- Writes that come from another site's page are refused (`403`).
- Sign-up, log-in, guest accounts and other sensitive endpoints are rate limited per client
  address (the last `X-Forwarded-For` entry) and per account.
- Uploads are typed by their bytes, never their name, and capped (20 MB images and audio,
  30 MB video). Stored files are served with `nosniff` and a `sandbox` policy, so a file can
  never run as a page.
- Pages carry a Content Security Policy (nothing loaded from other sites, no framing),
  `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options` and `Permissions-Policy`;
  HSTS is sent when the proxy says the visitor came over https.
- Provider errors are scrubbed of keys and links before they reach a log.
