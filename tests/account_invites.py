"""The invite limit. Usage: account_invites.py <app-root> <data-dir> <port>

Runner: own-server. Reaching the limit takes 50 paid invites and sign-ups are rate limited, so the
first 49 are written straight into the database, in the same rows a claim writes.
"""
import http.cookiejar
import json
import os
import signal
import sqlite3
import subprocess
import sys
import time
import urllib.error
import urllib.request

APP, DATA, PORT = sys.argv[1], sys.argv[2], sys.argv[3]
BASE = f"http://127.0.0.1:{PORT}"
PASSWORD = "correct horse battery"
EACH, LIMIT = 50_000, 50
results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))


class Member:
    """One browser: its own cookie jar and account."""

    def __init__(self, name):
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        s, out = self.call("POST", "/api/auth/signup", {"email": f"{name}@example.com", "password": PASSWORD, "name": name})
        if s != 200:
            raise RuntimeError(f"sign-up of {name} failed: {s} {out}")

    def call(self, method, path, body=None):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(BASE + path, data=data, method=method, headers={"Content-Type": "application/json"} if data else {})
        try:
            with self.opener.open(req, timeout=60) as res:
                return res.status, json.loads(res.read() or b"{}")
        except urllib.error.HTTPError as err:
            return err.code, json.loads(err.read() or b"{}")

    def balance(self):
        return self.call("GET", "/api/account")[1].get("balance")

    def invites(self):
        out = self.call("GET", "/api/account/referral")[1]
        return out.get("invited"), out.get("creditsEarned")


def seed_paid_invites(code, count):
    """`count` friends who joined with this code, each paid to the inviter."""
    now = int(time.time() * 1000)
    db = sqlite3.connect(os.path.join(DATA, "kineflare.db"), timeout=10)
    inviter = db.execute("SELECT user_id FROM account_referral_codes WHERE code = ?", (code,)).fetchone()[0]
    for i in range(count):
        friend = f"usr_seed{i}"
        db.execute("INSERT INTO users (id, email, handle, name, created_at) VALUES (?, ?, ?, ?, ?)", (friend, f"seed{i}@example.com", f"seed{i}", f"Seed {i}", now))
        db.execute("INSERT INTO account_referrals (invitee_id, inviter_id, credits, created_at) VALUES (?, ?, ?, ?)", (friend, inviter, EACH, now))
        db.execute("INSERT INTO ledger (user_id, kind, amount, note, created_at) VALUES (?, 'grant', ?, 'Invite bonus: a friend joined', ?)", (inviter, EACH, now))
    db.commit()
    db.close()


def run():
    inviter = Member("inviter")
    code = inviter.call("GET", "/api/account/referral")[1]["code"]

    # The inviter's own bonus for joining is not something they earned by inviting.
    other = Member("other").call("GET", "/api/account/referral")[1]["code"]
    inviter.call("POST", "/api/account/referral/claim", {"code": other})
    check("joining with an invite is not counted as earned", inviter.invites() == (0, 0), str(inviter.invites()))

    seed_paid_invites(code, LIMIT - 1)
    start = inviter.balance()

    last = Member("last-paid")
    s, _ = last.call("POST", "/api/account/referral/claim", {"code": code})
    check("the 50th invite is paid", s == 200 and inviter.balance() == start + EACH, f"{s} {start}->{inviter.balance()}")

    over = Member("over")
    before = over.balance()
    s, _ = over.call("POST", "/api/account/referral/claim", {"code": code})
    check("the 51st friend still gets their credits", s == 200 and over.balance() == before + EACH, f"{s}")
    check("the 51st invite does not pay the inviter", inviter.balance() == start + EACH, f"{inviter.balance()}")
    check("credits earned is what the inviter was paid", inviter.invites() == (LIMIT + 1, LIMIT * EACH), str(inviter.invites()))

    # Deleting an account removes its referral row. That must not free a paid place.
    for m in (last, over):
        s, _ = m.call("DELETE", "/api/account", {"confirm": "DELETE", "password": PASSWORD})
        check("an invited friend deletes their account", s == 200, f"{s}")
    check("credits earned stay after friends leave", inviter.invites() == (LIMIT - 1, LIMIT * EACH), str(inviter.invites()))
    s, _ = Member("late").call("POST", "/api/account/referral/claim", {"code": code})
    check("a friend who leaves does not free a paid invite", s == 200 and inviter.balance() == start + EACH, f"{s} {inviter.balance()}")


log = open(os.path.join(os.path.dirname(DATA), "logs", "invites.log"), "w")
server = subprocess.Popen(
    ["node", "node_modules/next/dist/bin/next", "start", "-p", PORT],
    cwd=APP, env=dict(os.environ, TREG_MODE="mock", KINEFLARE_DATA_DIR=DATA), stdout=log, stderr=subprocess.STDOUT, start_new_session=True,
)
try:
    up = False
    for _ in range(120):
        try:
            urllib.request.urlopen(BASE + "/api/auth/me", timeout=3)
            up = True
            break
        except Exception:
            if server.poll() is not None:
                break
            time.sleep(0.5)
    check("server up", up)
    if up:
        run()
finally:
    if server.poll() is None:
        os.killpg(server.pid, signal.SIGTERM)
        try:
            server.wait(timeout=20)
        except subprocess.TimeoutExpired:
            os.killpg(server.pid, signal.SIGKILL)
    log.close()

print(f"\n{sum(results)}/{len(results)} checks passed")
sys.exit(0 if results and all(results) else 1)
