# Security

Kineflare is young software. Treat it as a starting point, not a hardened service.

**Reporting a problem.** Please do not open a public issue for a security problem. Use
GitHub's "Report a vulnerability" button on this repository (Security tab), and include the
steps to reproduce it.

**Before you put it on the internet**

Follow [`docs/production.md`](docs/production.md). In short:

- Set `KINEFLARE_PUBLIC=1`. The server then refuses to start until it is safe to be public. It
  needs an https `KINEFLARE_ORIGIN`, `COOKIE_SECURE=1`, and the operator's name and contact
  address. With real generations it also needs both spending caps, and sign-up is by invitation.
- Serve it over HTTPS through a proxy on the same machine that sets `X-Forwarded-For` and
  `X-Forwarded-Proto` and limits request bodies to about 40 MB. Run one instance only.
- `TREG_DAILY_BUDGET_USD` caps what the server can spend in a day, and
  `KINEFLARE_ACCOUNT_DAILY_USD` what one account can.
- Payments are not connected. Credits are granted by the app itself; do not sell them.
- Publishing is closed on a public server. If you open it with `KINEFLARE_PUBLISHING=on`, anyone
  can show a picture to everyone and nothing checks it first: read
  `node scripts/admin.mjs reports` every day.
- A Supercomputer that runs on a real model or on a Hermes agent is refused on a public server.
  On a private one, read the warning in [`docs/hermes-on-orgo.md`](docs/hermes-on-orgo.md): the
  agent's own tools are not behind Kineflare's approval cards.
- Keys live in the environment, in `.env.local` or in files named by `*_FILE` settings. Never
  commit them.
- A backup holds people's private files. Keep it as private as the server.

**What is in place**

- Sessions are random tokens stored only as hashes, in an `HttpOnly`, `SameSite=Lax` cookie
  (`Secure` with `COOKIE_SECURE=1`). They end after 30 days, or 14 without use. Logging in,
  signing up and changing the password start a new one; a new password ends all others.
  A live stream ends with the session that opened it, and a request whose session or API key ends
  while its body is still on the way is refused.
- A link to set a new password also ends API keys and webhooks. Changing the password in settings
  offers to.
- Passwords have 10 characters or more, the most common ones are refused, and they are hashed
  with scrypt (N=2^15, r=8, p=3). Older hashes are renewed at the next log-in.
- Ten wrong passwords in 15 minutes, for one account or from one address, give `429`. The count
  is in the database, so a restart does not clear it. A browser that has logged in to the account
  before has a count of its own, so a stranger cannot lock the owner out.
- Links for invitations, new passwords and confirming an address are random, work once, end by
  themselves and are stored only as hashes. The link that confirms an address also needs the session
  or the password of its account, so nobody can get a stranger to confirm an account for them.
- Logging in and asking for a new password never say whether an address has an account, and a new
  account's handle and name say nothing of its address. Signing
  up does not either where the server sends mail; without mail it has to say that an address is taken.
- Writes that come from another site's page are refused (`403`).
- Sign-up, guest accounts and other sensitive endpoints are rate limited per client address (the
  last `X-Forwarded-For` entry) and per account.
- Uploads are typed by their bytes, never their name, and capped (20 MB images and audio,
  30 MB video). Stored files are served with `nosniff` and a `sandbox` policy, so a file can
  never run as a page.
- Pages carry a Content Security Policy (nothing loaded from other sites, no framing),
  `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options` and `Permissions-Policy`;
  HSTS is sent when the proxy says the visitor came over https.
- Provider errors are scrubbed of keys and links before they reach a log.
- The operator can suspend an account, take a file down and reset a password with
  `scripts/admin.mjs`, on the server only. Every use is written to the `admin_log` table.
