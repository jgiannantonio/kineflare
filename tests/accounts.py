"""Accounts that hold up: guessing, passwords, sessions, mail links, download, deletion.

Runner: own-server. `python3 tests/run.py tests/accounts.py`. Mail goes to a stand-in on this
machine, never to a real address, and "live" is a made-up token with a gateway that never answers.
"""
import base64
import hashlib
import io
import json
import os
import pathlib
import re
import sqlite3
import threading
import time
import urllib.error
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from lib.own_server import BASE, DATA, LIVE, PUBLIC, admin, boot, call, check, code, finish, job_done, link_code, log_text, person, refuses, signup, started, stop

MINUTE, DAY = 60_000, 86_400_000
now = lambda: int(time.time() * 1000)


def sql(query, *args):
    db = sqlite3.connect(f"{DATA}/kineflare.db", timeout=10)
    try:
        with db:
            return db.execute(query, args).fetchall()
    finally:
        db.close()


def send(method, path, body=None, cookie=None, headers=None):
    """Answers (status, headers, bytes)."""
    req = urllib.request.Request(BASE + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers={"Content-Type": "application/json", **(headers or {})})
    if cookie:
        req.add_header("Cookie", cookie)
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            return res.status, res.headers, res.read()
    except urllib.error.HTTPError as err:
        return err.code, err.headers, err.read()


def login(name, password="long-password-123", cookie=None, headers=None):
    s, h, raw = send("POST", "/api/auth/login", {"email": f"{name}@example.com", "password": password}, cookie, headers)
    out = json.loads(raw)
    out["_cookie"] = "; ".join(c.split(";")[0] for c in h.get_all("Set-Cookie") or [])
    return s, out


me = lambda cookie: call("GET", "/api/auth/me", cookie=cookie)[1]["user"]
only = lambda cookie, name: "; ".join(c for c in cookie.split("; ") if c.startswith(name))


def until(test, seconds=10):
    for _ in range(int(seconds * 10)):
        found = test()
        if found:
            return found
        time.sleep(0.1)
    return test()


# --- what the server refuses to start with --------------------------------------------
refuses("a mail key without a sender", "belong together", KINEFLARE_MAIL_KEY="made-up")
refuses("a sender without a mail key", "belong together", KINEFLARE_MAIL_FROM="hello@example.com")
refuses("a sender that is not an address", "must be an address", KINEFLARE_MAIL_KEY="made-up", KINEFLARE_MAIL_FROM="hello", KINEFLARE_ORIGIN=BASE)
refuses("mail without this server's address", "KINEFLARE_ORIGIN", KINEFLARE_MAIL_KEY="made-up", KINEFLARE_MAIL_FROM="hello@example.com", KINEFLARE_ORIGIN="")

# --- mail off ------------------------------------------------------------------------
server = started(boot())
ada, ben = signup("Ada"), signup("Ben")

for bad in ("short-one", "password123", "Password123", "qwertyuiop", "aaaaaaaaaaaa", "zoe@example.com"):
    s, out = call("POST", "/api/auth/signup", {"email": "zoe@example.com", "password": bad})
    check(f"password: {bad} is refused", s == 400, f"{s} {out}")
stored = sql("SELECT password_hash FROM users WHERE email = 'ada@example.com'")[0][0]
check("password: the new kind of hash", stored.startswith("s2$"), stored[:3])

salt = os.urandom(16)
old = hashlib.scrypt(b"old-pass", salt=salt, n=2**14, r=8, p=1, dklen=64)
sql("UPDATE users SET password_hash = ? WHERE email = 'ben@example.com'", f"s1${base64.b64encode(salt).decode()}${base64.b64encode(old).decode()}")
check("password: an old hash refuses a wrong one", login("ben", "not-this-one")[0] == 400)
check("password: an old short one still works", login("ben", "old-pass")[0] == 200)
stored = sql("SELECT password_hash FROM users WHERE email = 'ben@example.com'")[0][0]
check("password: and its hash is renewed", stored.startswith("s2$"), stored[:3])
check("password: which works too", login("ben", "old-pass")[0] == 200)

a = call("POST", "/api/auth/forgot", {"email": "ada@example.com"})
b = call("POST", "/api/auth/forgot", {"email": "nobody@example.com"})
check("forgot: the same answer with mail off", a == b and a[0] == 200, (a, b))
check("forgot: and no link is made", sql("SELECT COUNT(*) FROM password_resets")[0][0] == 0)

# Hashing must leave the server free to answer others.
slowest, stopped = [0.0], threading.Event()


def ping():
    while not stopped.is_set():
        t = time.time()
        urllib.request.urlopen(BASE + "/api/health", timeout=30).read()
        slowest[0] = max(slowest[0], time.time() - t)


pinger = threading.Thread(target=ping)
pinger.start()
began = time.time()
with ThreadPoolExecutor(8) as pool:
    list(pool.map(lambda i: login(f"crowd{i}", "some-wrong-one"), range(8)))
took = time.time() - began
stopped.set()
pinger.join()
check("password: hashing does not hold up the server", slowest[0] < took / 2, f"slowest answer {slowest[0]:.2f} s while hashing took {took:.2f} s")

# --- guessing ------------------------------------------------------------------------
sql("DELETE FROM auth_attempts WHERE 1")
with ThreadPoolExecutor(18) as pool:
    answers = list(pool.map(lambda i: login("ada", f"guess-number-{i}")[0], range(18)))
check("guessing: of 18 at once, ten are looked at", sorted(answers) == [400] * 10 + [429] * 8, sorted(answers))
s, h, raw = send("POST", "/api/auth/login", person("Ada"), headers={"X-Forwarded-For": "203.0.113.9"})
err = json.loads(raw)["error"]
check("guessing: another address does not help, nor the right password", (s, err["code"]) == (429, "too_many_attempts"), (s, err))
check("guessing: it says when to try again", 0 < int(h["Retry-After"]) <= 900 and err["retryAfter"] == int(h["Retry-After"]) and "minute" in err["message"], (h["Retry-After"], err))
check("guessing: somebody else can still log in", login("ben", "old-pass")[0] == 200)
s, out = login("ada", cookie=only(ada, "px_device"))
check("guessing: a browser that was logged in before is not locked out", s == 200, (s, out))

stop(server)
server = started(boot())
check("guessing: a restart forgets nothing", login("ada")[0] == 429)
reset = link_code(admin("reset-password", "ada@example.com")[1])
s, out = call("POST", "/api/auth/reset", {"code": reset, "password": "a-second-password"})
check("guessing: a reset link opens the way for a new browser", s == 200 and login("ada", "a-second-password", cookie=out["_cookie"])[0] == 200, (s, out))
check("guessing: while strangers still wait", login("ada", "a-second-password")[0] == 429)
sql("UPDATE auth_attempts SET at = at - ?", 15 * MINUTE)
check("guessing: after 15 minutes anybody may try again", login("ada", "a-second-password")[0] == 200)
check("guessing: an address without an account counts the same", [login("nobody", f"guess-number-{i}")[0] for i in range(11)] == [400] * 10 + [429])

sql("DELETE FROM auth_attempts WHERE 1")
ada = login("ada", "a-second-password")[1]["_cookie"]
answers = [code(call("POST", "/api/account/export", {"password": f"guess-number-{i}"}, ada)) for i in range(5)]
answers += [code(call("POST", "/api/account/email", {"email": "x@example.com", "password": f"guess-number-{i}"}, ada)) for i in range(5)]
answers.append(code(call("DELETE", "/api/account", {"password": "a-second-password", "confirm": "DELETE"}, ada)))
check("guessing: checks inside settings share one count", answers == [(403, "wrong_password")] * 10 + [(429, "too_many_attempts")], answers)
sql("DELETE FROM auth_attempts WHERE 1")

# --- sessions ------------------------------------------------------------------------
guest = call("POST", "/api/auth/guest")[1]["_cookie"]
s, out = call("POST", "/api/auth/signup", person("Cleo"), guest)
check("session: signing up gives a new one", s == 200 and me(guest) is None and me(out["_cookie"])["name"] == "Cleo", (s, out))
cleo_handle = out["user"]["handle"]
cleo = out["_cookie"]
s, out = login("cleo", cookie=cleo)
check("session: logging in ends the one this browser had", s == 200 and me(cleo) is None and me(out["_cookie"]) is not None)
cleo, other = out["_cookie"], login("cleo")[1]["_cookie"]
s, out = call("POST", "/api/account/password", {"currentPassword": "long-password-123", "newPassword": "a-third-password"}, cleo)
check("session: a new password ends all others and renews this one", s == 200 and me(cleo) is None and me(other) is None and me(out["_cookie"]) is not None, (s, out))
check("session: a common new password is refused", call("POST", "/api/account/password", {"currentPassword": "a-third-password", "newPassword": "password1234"}, out["_cookie"])[0] == 400)
cleo, other = out["_cookie"], login("cleo", "a-third-password")[1]["_cookie"]
s, out = call("DELETE", "/api/account/sessions?all=1", cookie=cleo)
check("session: sign out everywhere", s == 200 and out["signedOut"] == 2 and me(cleo) is None and me(other) is None, (s, out))
cleo = login("cleo", "a-third-password")[1]["_cookie"]
sql("UPDATE sessions SET created_at = ?, last_seen_at = ? WHERE user_id = (SELECT id FROM users WHERE handle = ?)", now() - 20 * DAY, now() - 13 * DAY, cleo_handle)
check("session: 13 days without use is fine", me(cleo) is not None)
sql("UPDATE sessions SET last_seen_at = ? WHERE user_id = (SELECT id FROM users WHERE handle = ?)", now() - 14 * DAY - MINUTE, cleo_handle)
check("session: 14 days without use ends it", me(cleo) is None)
cleo = login("cleo", "a-third-password")[1]["_cookie"]
life = sql("SELECT MAX(expires_at - created_at) FROM sessions")[0][0]
check("session: 30 days at most", life == 30 * DAY, life / DAY)

# --- the download --------------------------------------------------------------------
job = job_done(cleo, {"modelId": "flux-schnell", "prompt": "Cleo's own lighthouse", "count": 1})
job_done(ada, {"modelId": "flux-schnell", "prompt": "Ada's secret garden", "count": 1})
s, hook = call("POST", "/api/developer/webhooks", {"url": "https://example.com/hook"}, cleo)
check("download: a webhook with a secret exists", s == 201 and sql("SELECT secret FROM dev_webhooks"), (s, hook))
check("download: needs the password", code(call("POST", "/api/account/export", {}, cleo))[0] == 400)
s, out = call("POST", "/api/account/export", {"password": "a-third-password"}, cleo)
check("download: nobody else can use the link", s == 200 and send("GET", out["url"], cookie=ada)[0] == 410 and send("GET", out["url"])[0] == 401, (s, out))
s, h, raw = send("GET", out["url"], cookie=cleo)
check("download: a zip", s == 200 and h["Content-Type"] == "application/zip" and "attachment" in h["Content-Disposition"], (s, dict(h)))
z = zipfile.ZipFile(io.BytesIO(raw))
data = json.loads(z.read("data.json"))
check("download: every file in it is whole", z.testzip() is None and len(z.namelist()) == 2, z.namelist())
asset = next(x for x in data["assets"] if x["job_id"] == job["id"])
on_disk = pathlib.Path(DATA, sql("SELECT path FROM assets WHERE id = ?", asset["id"])[0][0]).read_bytes()
check("download: the picture is the one in the library", z.read(asset["file"]) == on_disk)
check("download: the account, the prompt and the credits", data["account"]["email"] == "cleo@example.com" and data["jobs"][0]["prompt"] == "Cleo's own lighthouse" and data["ledger"])
text = z.read("data.json").decode()
secrets = [r[0] for r in sql("SELECT password_hash FROM users WHERE password_hash IS NOT NULL UNION SELECT token_hash FROM sessions UNION SELECT device_hash FROM login_devices UNION SELECT secret FROM dev_webhooks")]
check("download: no hash, no key, nothing of anybody else", not any(x in text for x in secrets) and "secret garden" not in text and "ada@example.com" not in text and '"secret"' not in text)
check("download: the link works once", send("GET", out["url"], cookie=cleo)[0] == 410)
guest = call("POST", "/api/auth/guest")[1]["_cookie"]
check("download: a guest needs no password", call("POST", "/api/account/export", {}, guest)[0] == 200)

# Every table that points at a member, or at something of theirs, is in the download or left out on purpose.
source = pathlib.Path("src/server/account/export.ts").read_text() if os.path.exists("src/server/account/export.ts") else pathlib.Path(__file__).resolve().parent.parent.joinpath("src/server/account/export.ts").read_text()
owners = re.findall(r'"(\w+)"', re.search(r"const OWNER = \[(.*?)\]", source)[1])
named = set(re.findall(r'"?(\w+)"?', re.search(r"const LEFT_OUT = new Set\(\[(.*?)\]\)", source)[1])) | set(re.findall(r"^  (\w+): \[", source, re.M)) | {"community_views"}
adrift = []
for (table,) in sql("SELECT name FROM sqlite_master WHERE type = 'table'"):
    keys = sql(f'SELECT "table", "from" FROM pragma_foreign_key_list(\'{table}\')')
    if keys and table not in named and not any(t == "users" and c in owners for t, c in keys):
        adrift.append(table)
check("download: no table is forgotten", adrift == [], adrift)

# --- deletion ------------------------------------------------------------------------
invited = call("GET", "/api/account/referral", cookie=cleo)[1]["code"]
s, out = call("POST", "/api/auth/signup", person("Gus", ref=invited))
stats = call("GET", "/api/account/referral", cookie=cleo)[1]
check("invite: a friend's link pays both at sign-up", s == 200 and out["balance"] == 150_000 + stats["creditsEach"] and stats["invited"] == 1, (out["balance"], stats))
s, out = call("POST", "/api/auth/signup", person("Hal", ref="NOSUCHCODE"))
check("invite: a code that does not work changes nothing", s == 200 and out["balance"] == 150_000, (s, out))
who = sql("SELECT id FROM users WHERE handle = ?", cleo_handle)[0][0]
folder = pathlib.Path(DATA, "assets", who)
os.chmod(folder, 0o500)  # the disk refuses to let go of the files
s, out = call("DELETE", "/api/account", {"password": "a-third-password", "confirm": "DELETE"}, cleo)
row = until(lambda: sql("SELECT path, tries, last_error FROM file_removals WHERE tries > 0"))
check("delete: a file that would not go is remembered and logged", s == 200 and folder.exists() and row and row[0][0] == f"assets/{who}" and "could not remove" in log_text(), (s, row))
left = [t for (t,) in sql("SELECT name FROM sqlite_master WHERE type = 'table'") if t != "file_removals" and "fts" not in t
        and any(who in map(str, r) for r in sql(f'SELECT * FROM "{t}"'))]
check("delete: no row anywhere names the member", left == [], left)
os.chmod(folder, 0o700)
sql("UPDATE file_removals SET next_at = 0")
check("delete: and goes at the next try", until(lambda: not folder.exists() and not sql("SELECT 1 FROM file_removals"), 40))
stop(server)

# --- counting per address, behind a proxy ---------------------------------------------
server = started(boot(**PUBLIC, KINEFLARE_SIGNUP="open"))
answers = [login(f"spray{i}", "some-wrong-one", headers={"X-Forwarded-For": f"198.51.100.{i}, 203.0.113.1"})[0] for i in range(11)]
check("address: ten wrong ones over ten accounts, whatever the client writes in front", answers == [400] * 10 + [429], answers)
check("address: another address may still try", login("ben", "old-pass", headers={"X-Forwarded-For": "203.0.113.2"})[0] == 200)


def guess(path, body, client="203.0.113.7"):
    """One try from the address `client`. Answers (status, code)."""
    s, _, raw = send("POST", path, body, headers={"X-Forwarded-For": client})
    return s, (json.loads(raw).get("error") or {}).get("code")


answers = [guess("/api/auth/reset", {"code": f"made-up-{i}", "password": "a-good-long-one"}) for i in range(11)]
check("guessing: codes of reset links", answers[-1] == (429, "too_many_attempts") and answers[0][0] == 400, answers)
answers = [guess("/api/auth/confirm", {"code": f"made-up-{i}"}) for i in range(11)]
check("guessing: codes of confirmation links", answers[-1] == (429, "too_many_attempts") and answers[0][0] == 400, answers)
# Next writes the socket's own address when no proxy did. That is this machine, not a visitor.
answers = [login("somebody", f"no-proxy-{i}")[0] for i in range(11)]
check("no address: ten wrong ones shut that account, not everybody", answers == [400] * 10 + [429] and login("ben", "old-pass")[0] == 200, answers)
stop(server)

server = started(boot(**PUBLIC, KINEFLARE_SIGNUP="invite"))
answers = [guess("/api/auth/signup", person(f"Guess{i}", invite=f"made-up-{i}")) for i in range(11)]
check("guessing: invitation codes", answers[-1] == (429, "too_many_attempts") and answers[9][0] in (400, 403), answers)
for i in range(11):
    call("POST", "/api/auth/signup", person(f"Guess{i}", invite=f"made-up-{i}"))
s, out = call("POST", "/api/auth/signup", person("Invited", invite=link_code(admin("invite")[1])))
check("no address: a stranger's bad codes do not stop a good invitation", s == 200, (s, out))
stop(server)

# --- mail on, live -------------------------------------------------------------------
mails, failing = [], [0]


class Post(BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        time.sleep(1.5)  # a slow mail service must not be felt in the answers
        fail = failing[0] > 0
        failing[0] -= fail
        mails.append({**body, "auth": self.headers["Authorization"], "key": self.headers["Idempotency-Key"], "failed": bool(fail)})
        self.send_response(503 if fail else 200)
        self.end_headers()
        self.wfile.write(b"{}")

    def log_message(self, *_):
        pass


class Gateway(Post):
    def do_POST(self):
        time.sleep(600)

    do_GET = do_POST


def serve(handler):
    s = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    s.daemon_threads = True
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{s.server_port}"


def mail(to, words, skip=0):
    """Waits for the mail to `to` whose subject holds `words`."""
    find = lambda: [m for m in mails if m["to"] == [to] and words in m["subject"] and not m["failed"]][skip:]
    return (until(find) or [{"text": "", "subject": "none"}])[0]


sql("DELETE FROM auth_attempts WHERE 1")
server = started(boot(**{**LIVE, "TREG_BASE_URL": serve(Gateway)}, KINEFLARE_ORIGIN=BASE, KINEFLARE_MAIL_KEY="made-up-mail-key", KINEFLARE_MAIL_FROM="Kineflare <hello@example.com>", KINEFLARE_MAIL_URL=f"{serve(Post)}/emails"))


def timed(path, body, cookie=None):
    t = time.time()
    s, out = call("POST", path, body, cookie)
    return time.time() - t, s, out


shape = lambda out: json.dumps({k: (sorted(v) if isinstance(v, dict) else type(v).__name__) for k, v in out.items() if k != "_cookie"}, sort_keys=True)
t1, s1, new = timed("/api/auth/signup", person("Dora"))
t2, s2, taken = timed("/api/auth/signup", {**person("Ben"), "password": "not-bens-password"})
check("mail: signing up with a taken address gives the same answer", s1 == s2 == 200 and shape(new) == shape(taken) and new["user"]["pendingEmail"] == "dora@example.com" and taken["user"]["pendingEmail"] == "ben@example.com" and new["user"]["email"] is taken["user"]["email"] is None, (s1, s2, taken))
check("mail: as fast, however slow the mail is", max(t1, t2) < 1.4, (t1, t2))
hello = mail("dora@example.com", "Confirm")
check("mail: the link goes to the new address", f"{BASE}/confirm?code=" in hello["text"] and hello["from"] == "Kineflare <hello@example.com>" and hello["auth"] == "Bearer made-up-mail-key", hello)
told = mail("ben@example.com", "already have")
check("mail: the owner of the taken one is told, without a link that does anything", told["text"] and "code=" not in told["text"], told)
check("mail: ben's own password still works", login("ben", "old-pass")[0] == 200 and login("ben", "not-bens-password")[0] == 400)

dora = new["_cookie"]
friend = call("GET", "/api/account/referral", cookie=login("ben", "old-pass")[1]["_cookie"])[1]["code"]
s, ivy = call("POST", "/api/auth/signup", person("Ivy", ref=friend))
before = call("GET", "/api/auth/me", cookie=ivy["_cookie"])[1]["balance"]
call("POST", "/api/auth/confirm", {"code": link_code(mail("ivy@example.com", "Confirm")["text"])}, ivy["_cookie"])
check("invite: with mail on, the credits come with the confirmed address", before == 150_000 and call("GET", "/api/auth/me", cookie=ivy["_cookie"])[1]["balance"] == 200_000, before)
check("unconfirmed: may look around", me(dora)["name"] == "Dora" and call("GET", "/api/assets", cookie=dora)[0] == 200)
picture = {"modelId": "flux-schnell", "prompt": "A lighthouse", "count": 1}
check("unconfirmed: may not generate", code(call("POST", "/api/jobs", picture, dora)) == (403, "email_unconfirmed"))
check("unconfirmed: may not make an API key", code(call("POST", "/api/developer/keys", {"name": "x"}, dora)) == (403, "email_unconfirmed"))
check("unconfirmed: may not log in with the password yet", login("dora")[0] == 400)
link = link_code(hello["text"])
check("confirm: a made-up code is refused", call("POST", "/api/auth/confirm", {"code": "made-up"})[0] == 400)
check("confirm: in another browser, not without the password", code(call("POST", "/api/auth/confirm", {"code": link})) == (403, "password_needed"))
s, out = call("POST", "/api/auth/confirm", {"code": link, "password": person("Dora")["password"]})
check("confirm: works in any browser with it, and logs nobody in", s == 200 and out["user"] is None and me(dora)["email"] == "dora@example.com" and me(dora)["pendingEmail"] is None, (s, out))
check("confirm: works once", call("POST", "/api/auth/confirm", {"code": link})[0] == 400)
check("confirm: now they may generate and log in", call("POST", "/api/jobs", picture, dora)[0] == 200 and login("dora")[0] == 200)
s, out = call("POST", "/api/auth/signup", person("Emil"))
emil = out["_cookie"]
link = link_code(mail("emil@example.com", "Confirm")["text"])
sql("UPDATE account_links SET expires_at = ?", now() - 1)
check("confirm: an old link is refused", call("POST", "/api/auth/confirm", {"code": link})[0] == 400)
check("confirm: a new one can be asked for", call("POST", "/api/account/email/resend", cookie=emil)[0] == 200 and link_code(mail("emil@example.com", "Confirm", 1)["text"]) != link)

t1, s1, a = timed("/api/auth/forgot", {"email": "dora@example.com"})
t2, s2, b = timed("/api/auth/forgot", {"email": "nobody@example.com"})
check("forgot: the same answer, as fast", (s1, a) == (s2, b) == (200, a) and max(t1, t2) < 1.4, (t1, a, t2, b))
first = link_code(mail("dora@example.com", "Set a new")["text"])
call("POST", "/api/auth/forgot", {"email": "dora@example.com"})
second = link_code(mail("dora@example.com", "Set a new", 1)["text"])
hour = (sql("SELECT MAX(expires_at) FROM password_resets")[0][0] - now()) / MINUTE
check("forgot: valid for one hour", 58 < hour <= 60, hour)
check("forgot: only the newest link works", call("POST", "/api/auth/reset", {"code": first, "password": "a-new-password"})[0] == 400)
check("reset: ends every session", call("POST", "/api/auth/reset", {"code": second, "password": "a-new-password"})[0] == 200 and me(dora) is None)
check("reset: works once", call("POST", "/api/auth/reset", {"code": second, "password": "another-password"})[0] == 400)
check("reset: the owner is told", mail("dora@example.com", "was changed")["text"])
check("forgot: nobody else got a mail", not [m for m in mails if m["to"] == ["nobody@example.com"]])
call("POST", "/api/auth/forgot", {"email": "emil@example.com"})
s, out = call("POST", "/api/auth/reset", {"code": link_code(mail("emil@example.com", "Set a new")["text"]), "password": "a-new-password"})
check("reset: using a mailed link proves the address too", s == 200 and login("emil", "a-new-password")[0] == 200, (s, out))

dora = login("dora", "a-new-password")[1]["_cookie"]
s, out = call("POST", "/api/account/email", {"email": "dora.new@example.com", "password": "a-new-password"}, dora)
check("new address: waits for its link", s == 200 and out["user"]["email"] == "dora@example.com" and out["user"]["pendingEmail"] == "dora.new@example.com", (s, out))
check("new address: the old one is told", "dora.new@example.com" in mail("dora@example.com", "A new email address")["text"])
s2, out2 = call("POST", "/api/account/email", {"email": "ben@example.com", "password": "a-new-password"}, dora)
check("new address: a taken one gives the same answer", s2 == 200 and shape(out2) == shape(out) and mail("ben@example.com", "already have", 1)["text"], (s2, out2))
check("new address: can be called off", call("DELETE", "/api/account/email", cookie=dora)[1]["user"]["pendingEmail"] is None)
mail("dora.new@example.com", "Confirm")  # the first one, called off: the next must not be taken for it
call("POST", "/api/account/email", {"email": "dora.new@example.com", "password": "a-new-password"}, dora)
link = link_code(mail("dora.new@example.com", "Confirm", 1)["text"])
s, out = call("POST", "/api/auth/confirm", {"code": link}, dora)
check("new address: counts once its link is used", s == 200 and out["user"]["email"] == "dora.new@example.com" and login("dora.new", "a-new-password")[0] == 200 and login("dora", "a-new-password")[0] == 400, (s, out))
check("new address: and the old one hears of it", "dora.new@example.com" in mail("dora@example.com", "address was changed")["text"])

failing[0] = 1
call("POST", "/api/auth/signup", person("Finn"))
mail("finn@example.com", "Confirm")
tries = [m for m in mails if m["to"] == ["finn@example.com"]]
check("mail: a failed one is sent again under the same key", [m["failed"] for m in tries] == [True, False] and tries[0]["key"] == tries[1]["key"], tries)
c, out = admin("accounts")
check("operator: sees who has not confirmed", c == 0 and re.search(r"finn@example\.com .*not confirmed", out), out)
c, out = admin("reset-password", "finn@example.com")
check("operator: can send them a link by hand", c == 0 and "/reset?code=" in out, out)
time.sleep(2)
text = log_text()
codes = [m[0] for m in (re.findall(r"code=([\w-]+)", x["text"]) for x in mails) if m]
check("log: no address, code or key in it", "@example.com" not in text and "made-up-mail-key" not in text and not any(x in text for x in codes), text[-800:])
stop(server)
finish()
