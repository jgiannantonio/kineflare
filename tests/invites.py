"""Accounts by invitation: KINEFLARE_SIGNUP=invite.

Runner: own-server. `python3 tests/run.py tests/invites.py` calls this file as
`invites.py <app-root> <data-dir> <port>`. Codes are made with scripts/admin.mjs, as an operator
does. Mock mode only: the live start-up checks use a made-up token and never serve a request.
"""
import json
import os
import re
import signal
import sqlite3
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

APP, DATA, PORT = sys.argv[1], sys.argv[2], sys.argv[3]
BASE = f"http://127.0.0.1:{PORT}"
results = []


def check(name, ok, detail=None):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if not ok and detail is not None else ""))


def call(method, path, body=None, cookie=None):
    req = urllib.request.Request(BASE + path, method=method, data=json.dumps(body).encode() if body is not None else None)
    req.add_header("Content-Type", "application/json")
    if cookie:
        req.add_header("Cookie", cookie)
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            out, status, hdrs = json.loads(res.read()), res.status, res.headers
    except urllib.error.HTTPError as err:
        out, status, hdrs = json.loads(err.read()), err.code, err.headers
    out["_cookie"] = "; ".join(c.split(";")[0] for c in hdrs.get_all("Set-Cookie") or [])
    return status, out


def boot(**extra):
    env = {**os.environ, "KINEFLARE_DATA_DIR": DATA, **extra}
    with open(f"{DATA}.log", "wb") as log:
        return subprocess.Popen(["node", "node_modules/next/dist/bin/next", "start", "-p", PORT], cwd=APP, env=env, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)


def wait_up(proc):
    for _ in range(240):
        if proc.poll() is not None:
            return False
        try:
            urllib.request.urlopen(BASE + "/api/health", timeout=2).read()
            return True
        except OSError:
            time.sleep(0.25)
    return False


def stop(proc):
    if proc.poll() is None:
        os.killpg(proc.pid, signal.SIGTERM)
        try:
            proc.wait(timeout=20)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait()


def refuses(name, needle, **extra):
    proc = boot(**extra)
    try:
        proc.wait(timeout=60)
    except subprocess.TimeoutExpired:
        pass
    text = open(f"{DATA}.log").read()
    check(f"refuses to start: {name}", proc.returncode == 1 and needle in text, (proc.returncode, text[-300:]))
    stop(proc)


def invite():
    out = subprocess.run(["node", "scripts/admin.mjs", "invite"], cwd=APP, env={**os.environ, "KINEFLARE_DATA_DIR": DATA, "KINEFLARE_ORIGIN": BASE}, capture_output=True, text=True)
    found = re.search(r"/join\?invite=([\w-]+)", out.stdout)
    assert found, out
    return found[1]


def person(n, **extra):
    return {"email": f"p{n}@example.com", "password": "password123", "name": f"Person {n}", **extra}


def refused(answer):
    return answer[0] == 403 and answer[1].get("error", {}).get("code") == "invite_required"


LIVE = dict(KINEFLARE_PUBLIC="1", KINEFLARE_ORIGIN="https://kineflare.example", COOKIE_SECURE="1", KINEFLARE_DEMO_BILLING="0", KINEFLARE_CONTACT_EMAIL="help@example.com",
            KINEFLARE_OPERATOR="Example Operator", TREG_MODE="live", TREG_TOKEN="made-up", TREG_DAILY_BUDGET_USD="5", KINEFLARE_ACCOUNT_DAILY_USD="1")
refuses("public, live and open", "KINEFLARE_SIGNUP must be invite", **LIVE, KINEFLARE_SIGNUP="open")
refuses("a typo", "KINEFLARE_SIGNUP must be open", KINEFLARE_SIGNUP="invites")

# Open, which is what an unset value means here. A guest and a member from before.
proc = boot()
assert wait_up(proc), open(f"{DATA}.log").read()[-800:]
check("private, unset: sign-up is open", call("GET", "/api/site")[1].get("signup") == "open")
s, guest = call("POST", "/api/auth/guest")
check("open: a guest account works", s == 200, guest)
check("open: signing up needs no code", call("POST", "/api/auth/signup", person(0))[0] == 200)
stop(proc)

proc = boot(KINEFLARE_SIGNUP="invite")
assert wait_up(proc), open(f"{DATA}.log").read()[-800:]
check("invite: the site says so", call("GET", "/api/site")[1].get("signup") == "invite")
check("invite: no guests", refused(call("POST", "/api/auth/guest")))
check("invite: an older guest session no longer works", call("GET", "/api/auth/me", cookie=guest["_cookie"])[1]["user"] is None)
check("invite: no sign-up without a code", refused(call("POST", "/api/auth/signup", person(1))))
check("invite: no sign-up with a made-up code", refused(call("POST", "/api/auth/signup", person(1, invite="made-up"))))
check("invite: a code that is not text", refused(call("POST", "/api/auth/signup", person(1, invite={"a": 1}))))
check("invite: an existing account still logs in", call("POST", "/api/auth/login", person(0))[0] == 200)
check("invite: the palette does not offer a guest account", "try-as-guest" not in json.dumps(call("GET", "/api/search/commands")[1]))

code = invite()
s, out = call("POST", "/api/auth/signup", person(0, invite=code))
check("invite: a taken email does not use the code up", s == 400, out)
s, out = call("POST", "/api/auth/signup", person(1, invite=code))
check("invite: a good code makes an account", s == 200, out)
check("invite: a code works once", refused(call("POST", "/api/auth/signup", person(2, invite=code))))

db = sqlite3.connect(os.path.join(DATA, "kineflare.db"), timeout=10)
check("invite: codes are stored as hashes only", code not in json.dumps(db.execute("SELECT * FROM invites").fetchall()) and code not in json.dumps(db.execute("SELECT * FROM admin_log").fetchall()))
old = invite()
db.execute("UPDATE invites SET expires_at = ? WHERE used_at IS NULL", (int(time.time() * 1000) - 1,))
db.commit()
check("invite: an expired code is refused", refused(call("POST", "/api/auth/signup", person(3, invite=old))))
fresh = invite()
days = (db.execute("SELECT expires_at FROM invites WHERE used_at IS NULL ORDER BY expires_at DESC LIMIT 1").fetchone()[0] / 1000 - time.time()) / 86400
check("invite: a code lasts 14 days", 13.9 < days <= 14, days)
stop(proc)

# Fresh server, so the sign-up rate limit starts again.
proc = boot(KINEFLARE_SIGNUP="invite")
assert wait_up(proc)
answers = []
threads = [threading.Thread(target=lambda n=n: answers.append(call("POST", "/api/auth/signup", person(10 + n, invite=fresh)))) for n in range(6)]
for t in threads:
    t.start()
for t in threads:
    t.join()
check("invite: six people at once with one code make one account", sorted(a[0] for a in answers) == [200] + [403] * 5, [a[0] for a in answers])
check("invite: and one row", db.execute("SELECT COUNT(*) FROM users WHERE email LIKE 'p1_@example.com'").fetchone()[0] == 1)
stop(proc)

print(f"\n{sum(results)}/{len(results)} passed")
sys.exit(0 if all(results) else 1)
