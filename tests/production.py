"""Production settings: the public-server start checks, security headers, health, demo billing.

Runner: own-server. `python3 tests/run.py tests/production.py` calls this file as
`production.py <app-root> <data-dir> <port>` and starts no server of its own, because each
part needs the server started with different settings. Mock mode only; nothing is spent.
"""
import json
import os
import shutil
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request

APP, DATA, PORT = sys.argv[1], sys.argv[2], sys.argv[3]
BASE = f"http://127.0.0.1:{PORT}"
ORIGIN = "https://kineflare.example"
results = []


def check(name, ok, detail=None):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail not in (None, "") else ""))


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


opener = urllib.request.build_opener(NoRedirect)


def request(method, path, body=None, headers=None, cookie=None):
    """Returns (status, headers, parsed body). Cookies are handled by hand: the session cookie
    is marked Secure on a public server, and urllib would not send it back over http."""
    data = json.dumps(body).encode() if body is not None else None
    h = dict(headers or {})
    if data is not None:
        h["Content-Type"] = "application/json"
    if cookie:
        h["Cookie"] = cookie
    req = urllib.request.Request(BASE + path, data=data, method=method, headers=h)
    try:
        with opener.open(req, timeout=30) as res:
            raw, status, hdrs = res.read(), res.status, res.headers
    except urllib.error.HTTPError as err:
        raw, status, hdrs = err.read(), err.code, err.headers
    try:
        parsed = json.loads(raw or b"{}")
    except ValueError:
        parsed = {}
    return status, hdrs, parsed


def session_cookie(hdrs):
    for line in hdrs.get_all("Set-Cookie") or []:
        if line.startswith("px_session="):
            return line
    return ""


def boot(name, extra, drop=()):
    data = f"{DATA}-{name}"
    env = {k: v for k, v in os.environ.items() if k not in drop}
    env.update({"TREG_MODE": "mock", "SUPER_MODE": "mock", "KINEFLARE_DATA_DIR": data, **extra})
    log = open(f"{data}.log", "wb")
    proc = subprocess.Popen(
        ["node", "node_modules/next/dist/bin/next", "start", "-p", PORT],
        cwd=APP, env=env, stdout=log, stderr=subprocess.STDOUT, start_new_session=True,
    )
    return proc, data


def wait_up(proc):
    for _ in range(240):
        if proc.poll() is not None:
            return False
        try:
            urllib.request.urlopen(BASE + "/api/health", timeout=2).read()
            return True
        except Exception:
            time.sleep(0.25)
    return False


def stop(proc, data):
    if proc.poll() is None:
        os.killpg(proc.pid, signal.SIGTERM)
        try:
            proc.wait(timeout=15)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait()
    shutil.rmtree(data, ignore_errors=True)


def log_of(data):
    with open(f"{data}.log", encoding="utf-8", errors="replace") as f:
        return f.read()


PUBLIC_DROP = ("KINEFLARE_DEMO_BILLING", "KINEFLARE_ORIGIN", "COOKIE_SECURE", "TREG_DAILY_BUDGET_USD")

# 1. A public server with nothing set refuses to start, and says what to set.
proc, data = boot("bare", {"KINEFLARE_PUBLIC": "1", "TREG_MODE": "live"}, drop=PUBLIC_DROP)
try:
    proc.wait(timeout=60)
    exited = True
except subprocess.TimeoutExpired:
    exited = False
log = log_of(data)
check("public, unset: the server refuses to start", exited and proc.returncode != 0, f"exit {proc.returncode}")
check("public, unset: names KINEFLARE_ORIGIN", "KINEFLARE_ORIGIN must" in log)
check("public, unset: names COOKIE_SECURE", "COOKIE_SECURE must" in log)
check("public, live without a budget: names TREG_DAILY_BUDGET_USD", "TREG_DAILY_BUDGET_USD must" in log)
stop(proc, data)

# 2. An http origin is not enough.
proc, data = boot("http", {"KINEFLARE_PUBLIC": "1", "KINEFLARE_ORIGIN": "http://kineflare.example", "COOKIE_SECURE": "1"}, drop=PUBLIC_DROP)
try:
    proc.wait(timeout=60)
except subprocess.TimeoutExpired:
    pass
check("public, http origin: refused", proc.returncode not in (None, 0) and "must start with https://" in log_of(data), f"exit {proc.returncode}")
stop(proc, data)

# 3. A correctly set public server.
proc, data = boot("public", {"KINEFLARE_PUBLIC": "1", "KINEFLARE_ORIGIN": ORIGIN, "COOKIE_SECURE": "1"}, drop=PUBLIC_DROP)
try:
    up = wait_up(proc)
    check("public, set: the server starts", up, log_of(data)[-400:] if not up else "")
    if not up:
        raise SystemExit
    check("public, set: the start-up line names the mode, not secrets", "[boot] public=yes generations=mock demo-billing=off secure-cookie=yes" in log_of(data))

    s, h, out = request("GET", "/api/health")
    check("health answers ok", s == 200 and out.get("status") == "ok", f"{s} {out}")
    check("health is never cached", "no-store" in (h.get("Cache-Control") or ""))

    s, h, _ = request("GET", "/")
    csp = h.get("Content-Security-Policy") or ""
    check("home page loads", s == 200, s)
    check("CSP: no framing", "frame-ancestors 'none'" in csp, csp[:120])
    check("CSP: nothing from other sites", "default-src 'self'" in csp and "connect-src 'self'" in csp and "object-src 'none'" in csp)
    check("CSP: no upgrade over plain http", "upgrade-insecure-requests" not in csp)
    check("nosniff", h.get("X-Content-Type-Options") == "nosniff")
    check("referrer policy", h.get("Referrer-Policy") == "strict-origin-when-cross-origin")
    check("X-Frame-Options DENY", h.get("X-Frame-Options") == "DENY")
    check("no HSTS over plain http", h.get("Strict-Transport-Security") is None)
    check("no X-Powered-By", h.get("X-Powered-By") is None)

    s, h, _ = request("GET", "/", headers={"X-Forwarded-Proto": "https"})
    check("HSTS behind an https proxy", (h.get("Strict-Transport-Security") or "").startswith("max-age="), h.get("Strict-Transport-Security"))
    check("CSP upgrades stray http links behind an https proxy", "upgrade-insecure-requests" in (h.get("Content-Security-Policy") or ""))

    s, h, _ = request("GET", "/media/hero/tile-1.jpg")
    check("sample media is cacheable", s == 200 and "max-age=" in (h.get("Cache-Control") or ""), f"{s} {h.get('Cache-Control')}")

    body = urllib.request.urlopen(BASE + "/robots.txt", timeout=10).read().decode()
    check("robots.txt keeps crawlers out of the API and accounts", "Disallow: /api/" in body and "Disallow: /settings" in body, body[:200])

    # Cross-site writes are refused; our own public address is accepted.
    s, _, out = request("POST", "/api/auth/guest", headers={"Origin": "https://evil.example", "X-Forwarded-For": "10.0.0.1"})
    check("a write from another site is refused", s == 403, s)
    s, h, out = request("POST", "/api/auth/guest", headers={"Origin": ORIGIN, "X-Forwarded-For": "10.0.0.1"})
    cookie_line = session_cookie(h)
    check("a write from the public address works", s == 200 and out.get("user"), s)
    check("session cookie is Secure and HttpOnly", "Secure" in cookie_line and "HttpOnly" in cookie_line, cookie_line.split(";", 1)[-1])
    cookie = cookie_line.split(";", 1)[0]

    # Demo billing is closed by default on a public server.
    s, _, wallet = request("GET", "/api/wallet", cookie=cookie)
    check("wallet says demo billing is off", s == 200 and wallet.get("demoBilling") is False, f"{s} {wallet.get('demoBilling')}")
    pack = (wallet.get("packs") or [{}])[0].get("id")
    s, _, out = request("POST", "/api/wallet/topup", {"packId": pack}, cookie=cookie)
    check("free top-up is closed", s == 403, f"{s} {out}")
    s, _, plans = request("GET", "/api/billing/plans", cookie=cookie)
    check("plans say demo billing is off", s == 200 and plans.get("demoBilling") is False, s)
    for code in ("HELLO-KINEFLARE", "launch-week", "STUDIO-100"):
        s, _, out = request("POST", "/api/billing/promo", {"code": code}, cookie=cookie)
        check(f"sample code {code} does not work", s == 404 and out.get("error", {}).get("code") == "invalid_code", f"{s} {out}")
    s, _, after = request("GET", "/api/wallet", cookie=cookie)
    check("balance did not change", after.get("balance") == wallet.get("balance"), f"{wallet.get('balance')} -> {after.get('balance')}")

    # Rate limits key on the address our proxy wrote (the last X-Forwarded-For entry), so a
    # client cannot dodge them by sending a new made-up address first.
    codes = []
    for i in range(11):
        s, _, _ = request("POST", "/api/auth/guest", headers={"X-Forwarded-For": f"203.0.113.{i}, 198.51.100.7"})
        codes.append(s)
    check("made-up leading addresses do not dodge the guest limit", codes[:10] == [200] * 10 and codes[10] == 429, codes)
    s, _, _ = request("POST", "/api/auth/guest", headers={"X-Forwarded-For": "198.51.100.8"})
    check("another real address still gets in", s == 200, s)
finally:
    stop(proc, data)

# 4. An operator can open the demo billing on purpose.
proc, data = boot("public-demo", {"KINEFLARE_PUBLIC": "1", "KINEFLARE_ORIGIN": ORIGIN, "COOKIE_SECURE": "1", "KINEFLARE_DEMO_BILLING": "on"}, drop=PUBLIC_DROP)
try:
    check("public with demo billing on: starts", wait_up(proc))
    s, h, _ = request("POST", "/api/auth/guest")
    cookie = session_cookie(h).split(";", 1)[0]
    s, _, wallet = request("GET", "/api/wallet", cookie=cookie)
    check("KINEFLARE_DEMO_BILLING=on opens it", wallet.get("demoBilling") is True, wallet.get("demoBilling"))
    s, _, out = request("POST", "/api/billing/promo", {"code": "HELLO-KINEFLARE"}, cookie=cookie)
    check("sample codes work again", s == 200, f"{s} {out}")
finally:
    stop(proc, data)

# 5. A private install (no KINEFLARE_PUBLIC) keeps the demo billing open by default.
proc, data = boot("private", {}, drop=PUBLIC_DROP)
try:
    check("private install: starts without any of the public settings", wait_up(proc))
    s, h, _ = request("POST", "/api/auth/guest")
    cookie = session_cookie(h).split(";", 1)[0]
    s, _, wallet = request("GET", "/api/wallet", cookie=cookie)
    check("private install: demo billing on by default", wallet.get("demoBilling") is True, wallet.get("demoBilling"))
finally:
    stop(proc, data)

# 6. The public flag is read the way an operator writes it. `TRUE` still means public, so the
# checks run; a value that is neither yes nor no stops the start instead of meaning private.
for name, value, needle in (("upper", "TRUE", "KINEFLARE_ORIGIN must"), ("typo", "ture", "KINEFLARE_PUBLIC must be 1")):
    proc, data = boot(f"flag-{name}", {"KINEFLARE_PUBLIC": value}, drop=PUBLIC_DROP)
    try:
        proc.wait(timeout=60)
    except subprocess.TimeoutExpired:
        pass
    check(f"KINEFLARE_PUBLIC={value}: refused with a reason", proc.returncode not in (None, 0) and needle in log_of(data), f"exit {proc.returncode}")
    stop(proc, data)

# 6b. COOKIE_SECURE is read the same way. `TRUE` marks the session cookie Secure, on a public
# server and a private one; a value that is neither yes nor no stops the start instead of
# quietly sending the cookie over plain http.
proc, data = boot("cookie-upper", {"KINEFLARE_PUBLIC": "1", "KINEFLARE_ORIGIN": ORIGIN, "COOKIE_SECURE": "TRUE"}, drop=PUBLIC_DROP)
try:
    up = wait_up(proc)
    check("public, COOKIE_SECURE=TRUE: starts", up, "" if up else log_of(data)[-400:])
    if up:
        s, h, _ = request("POST", "/api/auth/guest")
        check("public, COOKIE_SECURE=TRUE: the session cookie is Secure", "; secure" in session_cookie(h).lower(), session_cookie(h)[:120])
finally:
    stop(proc, data)

proc, data = boot("cookie-private", {"COOKIE_SECURE": "yes"}, drop=PUBLIC_DROP)
try:
    up = wait_up(proc)
    check("private, COOKIE_SECURE=yes: starts", up, "" if up else log_of(data)[-400:])
    if up:
        s, h, _ = request("POST", "/api/auth/guest")
        check("private, COOKIE_SECURE=yes: the session cookie is Secure", "; secure" in session_cookie(h).lower(), session_cookie(h)[:120])
        check("private, COOKIE_SECURE=yes: the start-up line says so", "secure-cookie=yes" in log_of(data))
finally:
    stop(proc, data)

proc, data = boot("cookie-typo", {"COOKIE_SECURE": "ture"}, drop=PUBLIC_DROP)
try:
    proc.wait(timeout=60)
except subprocess.TimeoutExpired:
    pass
check("COOKIE_SECURE=ture: refused with a reason", proc.returncode not in (None, 0) and "COOKIE_SECURE must be 1" in log_of(data), f"exit {proc.returncode}")
stop(proc, data)

# 7. The daily budget is read as a number of dollars. On any live server, public or not, a value
# such as "5 USD" stops the start: read as a number it is NaN, which once meant "no cap at all".
# The servers here exit before serving anything, and run.py strips every key, so nothing is sent.
for name, value in (("unit", "5 USD"), ("sign", "$5"), ("negative", "-1")):
    proc, data = boot(f"budget-{name}", {"TREG_MODE": "live", "TREG_DAILY_BUDGET_USD": value}, drop=PUBLIC_DROP)
    try:
        proc.wait(timeout=60)
    except subprocess.TimeoutExpired:
        pass
    check(f"live, TREG_DAILY_BUDGET_USD={value!r}: refused with a reason",
          proc.returncode not in (None, 0) and "TREG_DAILY_BUDGET_USD must be a number" in log_of(data), f"exit {proc.returncode}")
    stop(proc, data)

# In mock mode nothing is paid, so the same value does not stop the start.
proc, data = boot("budget-mock", {"TREG_DAILY_BUDGET_USD": "5 USD"}, drop=PUBLIC_DROP)
try:
    up = wait_up(proc)
    check("mock, TREG_DAILY_BUDGET_USD='5 USD': starts", up, "" if up else log_of(data)[-400:])
finally:
    stop(proc, data)

# 8. TREG_MODE is read one way everywhere. `mock ` (a trailing space from a hand-edited .env)
# used to pass the start-up checks as mock while the worker, which compared the raw text, saw a
# token and sent the generation to the paid gateway. The token here is a made-up placeholder
# and the gateway address is a closed local port, so even a wrong reading reaches nothing.
GATEWAY_STUB = {"TREG_TOKEN": "placeholder-not-a-key", "TREG_BASE_URL": "http://127.0.0.1:9"}
proc, data = boot("mode-space", {"TREG_MODE": "mock ", **GATEWAY_STUB}, drop=PUBLIC_DROP)
try:
    up = wait_up(proc)
    check("TREG_MODE='mock ' with a token: starts", up, "" if up else log_of(data)[-400:])
    if up:
        check("TREG_MODE='mock ': the start-up line says mock", "generations=mock" in log_of(data))
        s, h, _ = request("POST", "/api/auth/guest")
        cookie = session_cookie(h).split(";", 1)[0]
        s, _, out = request("POST", "/api/jobs", {"modelId": "flux-schnell", "prompt": "a lighthouse at dusk"}, cookie=cookie)
        ids = [j["id"] for j in out.get("jobs", [])]
        job = {}
        for _ in range(120):
            job = request("GET", f"/api/jobs/{ids[0]}", cookie=cookie)[2].get("job", {}) if ids else {}
            if job.get("status") in ("succeeded", "failed", "canceled"):
                break
            time.sleep(0.5)
        check("TREG_MODE='mock ': the generation is made by the mock, not sent out",
              s == 200 and job.get("status") == "succeeded", f"{s} {job.get('status')} {job.get('error')}")
finally:
    stop(proc, data)

# A mode that is neither mock nor live stops the start: with a token set it once meant live.
proc, data = boot("mode-typo", {"TREG_MODE": "mokc", **GATEWAY_STUB}, drop=PUBLIC_DROP)
try:
    proc.wait(timeout=60)
except subprocess.TimeoutExpired:
    pass
check("TREG_MODE=mokc: refused with a reason", proc.returncode not in (None, 0) and "TREG_MODE must be mock" in log_of(data), f"exit {proc.returncode}")
stop(proc, data)

# 9. KINEFLARE_API_RATE_LIMIT: a whole number is used (spaces do not matter), and anything else
# stops the start. `60/min` or `0` used to fall back to 120 without a word, a looser limit than
# the operator asked for.
proc, data = boot("rate-ok", {"KINEFLARE_API_RATE_LIMIT": " 30 "}, drop=PUBLIC_DROP)
try:
    up = wait_up(proc)
    check("KINEFLARE_API_RATE_LIMIT=' 30 ': starts", up, "" if up else log_of(data)[-400:])
    check("KINEFLARE_API_RATE_LIMIT=' 30 ': the start-up line says 30", "api-rate-limit=30" in log_of(data))
finally:
    stop(proc, data)

for bad in ("60/min", "0", "1.5"):
    proc, data = boot("rate-typo", {"KINEFLARE_API_RATE_LIMIT": bad}, drop=PUBLIC_DROP)
    try:
        proc.wait(timeout=60)
    except subprocess.TimeoutExpired:
        pass
    check(f"KINEFLARE_API_RATE_LIMIT={bad}: refused with a reason",
          proc.returncode not in (None, 0) and "KINEFLARE_API_RATE_LIMIT must be a whole number" in log_of(data), f"exit {proc.returncode}")
    stop(proc, data)

# 10. KINEFLARE_DEMO_BILLING is read like the other yes/no settings. ` OFF ` closes the free
# credits on a private server; a value that is neither on nor off stops the start. `of` used to
# be read as unset, which left the free credits open on a private server.
proc, data = boot("billing-upper", {"KINEFLARE_DEMO_BILLING": " OFF "}, drop=PUBLIC_DROP)
try:
    up = wait_up(proc)
    check("KINEFLARE_DEMO_BILLING=' OFF ': starts", up, "" if up else log_of(data)[-400:])
    check("KINEFLARE_DEMO_BILLING=' OFF ': the start-up line says off", "demo-billing=off" in log_of(data))
    s, h, _ = request("POST", "/api/auth/guest")
    cookie = session_cookie(h).split(";", 1)[0]
    s, _, wallet = request("GET", "/api/wallet", cookie=cookie)
    check("KINEFLARE_DEMO_BILLING=' OFF ': closed on a private server", wallet.get("demoBilling") is False, wallet.get("demoBilling"))
finally:
    stop(proc, data)

for bad in ("of", "closed"):
    proc, data = boot("billing-typo", {"KINEFLARE_DEMO_BILLING": bad}, drop=PUBLIC_DROP)
    try:
        proc.wait(timeout=60)
    except subprocess.TimeoutExpired:
        pass
    check(f"KINEFLARE_DEMO_BILLING={bad}: refused with a reason",
          proc.returncode not in (None, 0) and "KINEFLARE_DEMO_BILLING must be off" in log_of(data), f"exit {proc.returncode}")
    stop(proc, data)

# 11. KINEFLARE_DEMO_SEED is read like the other yes/no settings. ` Yes ` fills a new data folder
# with the demo content; a value that is neither yes nor no stops the start. `true` used to be
# read as no, which left a first-time visitor with an empty community feed and no message.
proc, data = boot("seed-yes", {"KINEFLARE_DEMO_SEED": " Yes "}, drop=PUBLIC_DROP)
try:
    up = wait_up(proc)
    check("KINEFLARE_DEMO_SEED=' Yes ': starts", up, "" if up else log_of(data)[-400:])
    for _ in range(40):
        if "[demo seed] added" in log_of(data):
            break
        time.sleep(0.25)
    check("KINEFLARE_DEMO_SEED=' Yes ': adds the demo content", "[demo seed] added" in log_of(data), log_of(data)[-400:])
finally:
    stop(proc, data)

for bad in ("ys", "demo"):
    proc, data = boot("seed-typo", {"KINEFLARE_DEMO_SEED": bad}, drop=PUBLIC_DROP)
    try:
        proc.wait(timeout=60)
    except subprocess.TimeoutExpired:
        pass
    check(f"KINEFLARE_DEMO_SEED={bad}: refused with a reason",
          proc.returncode not in (None, 0) and "KINEFLARE_DEMO_SEED must be 1" in log_of(data), f"exit {proc.returncode}")
    stop(proc, data)

# 12. A scheduled run has no browser request behind it, so the links its agent hands out are built
# from KINEFLARE_ORIGIN. That is read like everywhere else: spaces and a trailing slash are dropped.
# It used the raw value, so ` https://kineflare.example/ ` gave a sign-in link of
# ` https://kineflare.example/ /supercomputer/connect/mail`, which no browser can open.
proc, data = boot("origin-slash", {"KINEFLARE_ORIGIN": f" {ORIGIN}/ "}, drop=PUBLIC_DROP)
try:
    up = wait_up(proc)
    check("KINEFLARE_ORIGIN with a trailing slash: starts", up, "" if up else log_of(data)[-400:])
    s, h, _ = request("POST", "/api/auth/guest")
    cookie = session_cookie(h).split(";", 1)[0]
    s, _, out = request("POST", "/api/super/schedules", {"title": "Mail", "prompt": "email sam@example.com see you at noon",
                                                         "intervalMinutes": 1440, "runNow": True}, cookie=cookie)
    check("scheduled run: created", s == 200 and out.get("schedule", {}).get("id"), f"{s} {str(out)[:120]}")
    url = None
    for _ in range(240):
        _, _, sch = request("GET", "/api/super/schedules", cookie=cookie)
        chat = (sch.get("schedules") or [{}])[0].get("chatId")
        if chat:
            _, _, rows = request("GET", f"/api/super/chats/{chat}/rows?after=0", cookie=cookie)
            urls = [r["body"].get("url") for r in rows.get("rows", []) if r["kind"] == "card" and r["body"].get("card") == "connect"]
            if urls and urls[-1]:
                url = urls[-1]
                break
        time.sleep(0.25)
    check("scheduled run: the sign-in link uses the clean public address",
          url and url.startswith(f"{ORIGIN}/supercomputer/connect/mail?"), url)
finally:
    stop(proc, data)

passed = sum(results)
print(f"{passed}/{len(results)} checks passed")
sys.exit(0 if passed == len(results) else 1)
