"""Somebody else in an account, or beside it: what they can still see, learn or take.

Runner: own-server. `python3 tests/run.py tests/takeover.py`. Mock mode. Mail and webhooks go to
stand-ins on this machine.
"""
import json
import re
import sqlite3
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from lib.own_server import BASE, DATA, PUBLIC, admin, boot, call, check, code, finish, link_code, person, signup, started, stop

PASSWORD = "long-password-123"
IMAGE = {"modelId": "flux-schnell", "prompt": "a quiet harbour", "count": 1}


def sql(query, *args):
    db = sqlite3.connect(f"{DATA}/kineflare.db", timeout=10)
    try:
        with db:
            return db.execute(query, args).fetchall()
    finally:
        db.close()


def send(path, body, cookie=None, client=None):
    """A POST from the address `client`. Answers (status, parsed JSON)."""
    req = urllib.request.Request(BASE + path, method="POST", data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    if cookie:
        req.add_header("Cookie", cookie)
    if client:
        req.add_header("X-Forwarded-For", client)
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            raw, status, hdrs = res.read(), res.status, res.headers
    except urllib.error.HTTPError as err:
        raw, status, hdrs = err.read(), err.code, err.headers
    out = json.loads(raw)
    out["_cookie"] = "; ".join(c.split(";")[0] for c in hdrs.get_all("Set-Cookie") or [])
    return status, out


def login(name, password=PASSWORD):
    return call("POST", "/api/auth/login", {"email": f"{name}@example.com", "password": password})


def until(test, seconds=10.0):
    end = time.time() + seconds
    while time.time() < end:
        found = test()
        if found:
            return found
        time.sleep(0.05)
    return test()


def serve(handler):
    s = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    s.daemon_threads = True
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{s.server_port}"


me = lambda cookie: call("GET", "/api/auth/me", cookie=cookie)[1]["user"]
handle_of = lambda name: sql("SELECT handle FROM users WHERE email = ?", f"{name}@example.com")[0][0]


class Stream(threading.Thread):
    """An open event stream, as a browser tab holds one."""

    def __init__(self, path, cookie):
        super().__init__(daemon=True)
        self.path, self.cookie, self.text, self.closed = path, cookie, "", False
        self.start()
        until(lambda: "event: ready" in self.text or self.closed)

    def run(self):
        try:
            with urllib.request.urlopen(urllib.request.Request(BASE + self.path, headers={"Cookie": self.cookie}), timeout=60) as res:
                for line in res:
                    self.text += line.decode()
        except OSError:
            pass
        self.closed = True


SUPER, NOTICES = "/api/super/events", "/api/notifications/stream?timeout=900"

# --- open streams --------------------------------------------------------------------
server = started(boot(MOCK_DELAY_MS="1500"))


def act(cookie, words):
    """Something private: a message to the agent, and a picture."""
    chat = call("POST", "/api/super/chats", {}, cookie)[1]["chat"]["id"]
    call("POST", f"/api/super/chats/{chat}/messages", {"text": words, "mode": "ask"}, cookie)
    s, out = call("POST", "/api/jobs", {**IMAGE, "prompt": words}, cookie)
    if s != 200:
        raise SystemExit(f"could not start a job: {s} {out}")


def change_password(name, cookie):
    return call("POST", "/api/account/password", {"currentPassword": PASSWORD, "newPassword": "a-second-password"}, cookie)[1]["_cookie"]


def reset(name, cookie):
    call("POST", "/api/auth/reset", {"code": link_code(admin("reset-password", f"{name}@example.com")[1]), "password": "a-second-password"})
    return login(name, "a-second-password")[1]["_cookie"]


def everywhere(name, cookie):
    call("DELETE", "/api/account/sessions?all=1", cookie=cookie)
    return login(name)[1]["_cookie"]


def others(name, cookie):
    call("DELETE", "/api/account/sessions", cookie=cookie)
    return cookie


def suspend(name, cookie):
    act(cookie, f"before {name}")  # still running when the account is suspended
    admin("suspend", f"{name}@example.com")
    return None


for name, how in {"ada": change_password, "ben": reset, "cleo": everywhere, "dora": others, "emil": suspend}.items():
    what = how.__name__.replace("_", " ")
    owner = signup(name.capitalize())
    thief = login(name)[1]["_cookie"]
    streams = [Stream(SUPER, thief), Stream(NOTICES, thief)]
    check(f"{what}: both streams were open", all("event: ready" in s.text and not s.closed for s in streams), [s.text[-200:] for s in streams])
    if how is others:  # the test itself: an open stream does hear what happens
        act(owner, "a word in time")
        check("a stream with a good session hears both", until(lambda: all("a word in time" in s.text for s in streams)), [s.text[-300:] for s in streams])
    owner = how(name, owner)
    before = [len(s.text) for s in streams]
    if owner:
        act(owner, "buy the harbour")
    time.sleep(4)
    late = [s.text[n:] for s, n in zip(streams, before)]
    check(f"{what}: the stranger's streams say nothing more", not any("data:" in t for t in late), [t[-300:] for t in late])
    check(f"{what}: and are closed", until(lambda: all(s.closed for s in streams), 6), [s.closed for s in streams])
    if owner:
        mine = Stream(SUPER, owner)
        act(owner, "and a boat")
        check(f"{what}: the owner's own stream works", until(lambda: "and a boat" in mine.text), mine.text[-300:])

gus = signup("Gus")
short = Stream(f"{SUPER}?timeout=1", gus)
check("the Supercomputer stream ends by itself", until(lambda: short.closed, 5))
stop(server)

# --- what a reset leaves behind ------------------------------------------------------
delivered = []


class Hook(BaseHTTPRequestHandler):
    def do_POST(self):
        delivered.append(self.rfile.read(int(self.headers["Content-Length"])).decode())
        self.send_response(200)
        self.end_headers()

    def log_message(self, *_):
        pass


hook_url = serve(Hook)
server = started(boot(MOCK_DELAY_MS="1500"))


def opened(name):
    """An account with a key and a webhook that work."""
    cookie = signup(name)
    key = call("POST", "/api/developer/keys", {"name": "Main"}, cookie)[1]["secret"]
    s, out = call("POST", "/api/developer/webhooks", {"url": f"{hook_url}/{name}"}, cookie)
    if s != 201:
        raise SystemExit(f"could not make a webhook: {s} {out}")
    return cookie, key


alive = lambda key: call("GET", "/api/v1/balance", key=key)[0] == 200
hooks_on = lambda cookie: [w["enabled"] for w in call("GET", "/api/developer/webhooks", cookie=cookie)[1]["webhooks"]]

ivy, ivy_key = opened("Ivy")
check("reset: the key worked before", alive(ivy_key) and hooks_on(ivy) == [True])
ivy = reset("ivy", ivy)
check("reset: API keys are off", not alive(ivy_key))
check("reset: webhooks are off", hooks_on(ivy) == [False], hooks_on(ivy))

jon, jon_key = opened("Jon")
s, out = call("POST", "/api/account/password", {"currentPassword": PASSWORD, "newPassword": "a-second-password"}, jon)
jon = out["_cookie"]
check("new password: says what still opens the account", s == 200 and out.get("keysLeft") == 1 and out.get("webhooksLeft") == 1 and alive(jon_key), (s, out))
s, out = call("POST", "/api/account/password", {"currentPassword": "a-second-password", "newPassword": "a-third-password", "endKeys": True}, jon)
jon = out["_cookie"]
check("new password: switches keys and webhooks off when asked", s == 200 and out.get("keysLeft") == 0 and out.get("webhooksLeft") == 0 and not alive(jon_key) and hooks_on(jon) == [False], (s, out))
check("new password: endKeys must be yes or no", call("POST", "/api/account/password", {"currentPassword": "a-third-password", "newPassword": "a-fourth-password", "endKeys": "yes"}, jon)[0] == 400)

# --- webhooks of a suspended person ----------------------------------------------------
kim, _ = opened("Kim")
call("POST", "/api/jobs", {**IMAGE, "prompt": "kim one"}, kim)
check("webhook: delivers", until(lambda: any("kim one" in d for d in delivered)))
call("POST", "/api/jobs", {**IMAGE, "prompt": "kim two"}, kim)
until(lambda: sql("SELECT 1 FROM jobs WHERE prompt = 'kim two' AND status = 'running'"))
c, out = admin("suspend", "kim@example.com")
check("suspend: says it switched the webhook off", c == 0 and "1 webhooks" in out, out)
check("suspend: the webhook is off", sql("SELECT enabled FROM dev_webhooks WHERE url LIKE '%Kim'") == [(0,)])
# Even one that is on, as in a database from before, and with a delivery already waiting.
sql("UPDATE dev_webhooks SET enabled = 1 WHERE url LIKE '%Kim'")
sql("""INSERT INTO dev_webhook_deliveries (id, webhook_id, user_id, event, payload, status, next_attempt_at, created_at)
       SELECT 'dlv_waiting', id, user_id, 'webhook.test', '{"note":"kim waiting"}', 'pending', 0, 0 FROM dev_webhooks WHERE url LIKE '%Kim'""")
until(lambda: sql("SELECT 1 FROM jobs WHERE prompt = 'kim two' AND status = 'succeeded'"))
time.sleep(3)
check("suspend: nothing is delivered any more", not any("kim two" in d or "kim waiting" in d for d in delivered), delivered[-2:])
stop(server)

# --- mail on, in public ----------------------------------------------------------------
mails = []


class Post(Hook):
    def do_POST(self):
        mails.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"{}")


MAIL = dict(KINEFLARE_MAIL_KEY="made-up", KINEFLARE_MAIL_FROM="hello@example.com", KINEFLARE_MAIL_URL=f"{serve(Post)}/emails")
THIEF, OWNER, PHONE = "203.0.113.9", "203.0.113.50", "203.0.113.51"


def mailed(to, words, n=1):
    """Waits until `n` such mails came, and answers all there are."""
    find = lambda: [m["text"] for m in mails if m["to"] == [to] and words in m["subject"]]
    until(lambda: len(find()) >= n, 4)
    return find()


def mail_for(to, cookie):
    """Waits for the confirmation that names the account of this session. Another account's may be there already."""
    name = f"@{me(cookie)['handle']} "
    return until(lambda: next((t for t in mailed(to, "Confirm", 0) if name in t), ""), 4)


# An address with an account whose handle was made from it, as sign-up used to do; another whose owner chose hers.
server = started(boot())
for name in ("jane-roe77", "chosen-one5"):
    call("POST", "/api/auth/signup", {"email": f"{name}@example.com", "password": PASSWORD})
sql("UPDATE users SET handle = 'jane-roe77' WHERE email = 'jane-roe77@example.com'")
if any(c[1] == "handle_from_address" for c in sql("PRAGMA table_info(users)")):
    sql("UPDATE users SET handle_from_address = 1 WHERE email LIKE 'jane-roe77@%' OR email LIKE 'chosen-one5@%'")
call("PATCH", "/api/account/profile", {"handle": "chosen-one5"}, login("chosen-one5")[1]["_cookie"])
check("private, no mail: an old handle stays", handle_of("jane-roe77") == "jane-roe77")
stop(server)
sql("DELETE FROM auth_attempts WHERE 1")

server = started(boot(**PUBLIC, **MAIL, KINEFLARE_SIGNUP="open"))


def join(address, client, password=PASSWORD):
    """What the form sends: no name."""
    return send("/api/auth/signup", {"email": address, "password": password}, client=client)


s1, taken = join("jane-roe77@example.com", "203.0.113.1", "not-janes-password")
s2, free = join("nobody-known5@example.com", "203.0.113.1", "not-janes-password")


def form(answer, address):
    """The answer without what differs between any two sign-ups."""
    u = {**answer["user"]}
    u.pop("id"), u.pop("createdAt")
    u["handle"] = re.sub(r"[a-z0-9]{8}$", "x" * 8, u["handle"])
    return json.dumps({"user": u, "balance": answer["balance"]}).replace(address, "ADDRESS")


a, b = form(taken, "jane-roe77@example.com"), form(free, "nobody-known5@example.com")
check("sign-up: a taken address and a free one give the same answer, to the letter", (s1, s2) == (200, 200) and a == b, (a, b))
check("sign-up: the handle and the name say nothing of the address", re.fullmatch(r"maker-[a-z0-9]{8}", free["user"]["handle"]) and "nobody" not in free["user"]["handle"] + free["user"]["name"], free["user"])
guest = send("/api/auth/guest", {}, client="203.0.113.1")[1]["_cookie"]
answers = [call("GET", f"/api/account/handle?handle={h}", cookie=guest)[1]["available"] for h in ("jane-roe77", "nobody-known5")]
check("handle check: does not say it for an account from before either", answers == [True, True], answers)
check("handle check: a handle that somebody chose stays theirs", handle_of("chosen-one5") == "chosen-one5")

# A stranger names the owner's address first, again and again.
victim = "victim@example.com"
thieves = [join(victim, THIEF, "the-thiefs-password") for _ in range(5)]
check("address: a stranger may name it", [s for s, _ in thieves] == [200] * 5, thieves)
s, out = join(victim, THIEF, "the-thiefs-password")
check("address: but not without end, and is told so", code((s, out)) == (429, "too_many_attempts"), (s, out))
check("address: and no account is left behind", sql("SELECT COUNT(*) FROM users WHERE pending_email = ?", victim)[0][0] == 5)
s, out = join(victim, OWNER)
owner = out["_cookie"]
theirs = mailed(victim, "Confirm", 6)
check("owner: still gets a mail", s == 200 and len(theirs) == 6, (s, len(theirs)))
wrong = mail_for(victim, thieves[-1][1]["_cookie"])
right = mail_for(victim, owner)
check("owner: each mail names its account", wrong and right and wrong != right)
if not (wrong and right):  # on a version that names none, the newest link is the one people open
    wrong = right = theirs[-1]
confirm = lambda text, cookie=None, client=OWNER, **more: send("/api/auth/confirm", {"code": link_code(text), **more}, cookie, client)
check("owner: a stranger's link asks for that account's password", code(confirm(wrong, owner)) == (403, "password_needed"), confirm(wrong, owner))
check("owner: on another device too", code(confirm(wrong)) == (403, "password_needed"))
check("owner: their own password does not fit it", code(confirm(wrong, owner, password=PASSWORD)) == (403, "wrong_password"))
check("owner: no stranger has the address", sql("SELECT COUNT(*) FROM users WHERE email = ?", victim)[0][0] == 0)
s, out = confirm(right, owner)
check("owner: the link for their own account works at a press", s == 200 and out["user"]["email"] == victim, (s, out))
check("owner: and the address is theirs alone", login("victim")[0] == 200 and login("victim", "the-thiefs-password")[0] == 400)
check("stranger: the other links are dead", confirm(wrong, thieves[-1][1]["_cookie"])[0] == 400)

s, out = join("phone@example.com", PHONE)
text = mailed("phone@example.com", "Confirm")[0]
check("another device: not without the password", code(confirm(text)) == (403, "password_needed"))
s, out = confirm(text, password=PASSWORD)
check("another device: with it the address counts, and nobody is logged in", s == 200 and out["user"] is None and login("phone")[0] == 200, (s, out))
join("guessed@example.com", PHONE)
text = mailed("guessed@example.com", "Confirm")[0]
answers = [code(confirm(text, password=f"guess-number-{i}")) for i in range(11)]
check("another device: guesses are counted", answers == [(403, "wrong_password")] * 10 + [(429, "too_many_attempts")], answers)

# A lost password of an account that never confirmed: the mail names it, and nobody else stays in.
stranger = join("lost@example.com", THIEF, "the-thiefs-password")[1]["_cookie"]
send("/api/auth/forgot", {"email": "lost@example.com"}, client=PHONE)
text = mailed("lost@example.com", "Set a new")[0]
named = f"@{me(stranger)['handle']}" in text
send("/api/auth/reset", {"code": link_code(text), "password": PASSWORD}, client=PHONE)
check("lost password: the mail names the account, and only its owner is left in", named and me(stranger) is None and login("lost")[0] == 200 and login("lost", "the-thiefs-password")[0] == 400, text)

# A link proves the address it was mailed to, and no other.
bank = "bank-victim@example.com"
evil = join("evil@example.com", THIEF, "the-thiefs-password")[1]["_cookie"]
send("/api/auth/forgot", {"email": "evil@example.com"}, client=THIEF)
text = mailed("evil@example.com", "Set a new")[0]
s, out = send("/api/account/email", {"email": bank, "password": "the-thiefs-password"}, evil, THIEF)
check("reset link: the address can be changed meanwhile", s == 200 and out["user"]["pendingEmail"] == bank, (s, out))
s, out = send("/api/auth/reset", {"code": link_code(text), "password": "the-thiefs-password"}, client=THIEF)
check("reset link: sent to one address, it does not prove another", sql("SELECT COUNT(*) FROM users WHERE email = ?", bank)[0][0] == 0 and login("bank-victim", "the-thiefs-password")[0] == 400, (s, out))
check("reset link: and is dead once the address it went to is given up", s == 400, (s, out))
waiting = join("operator-case@example.com", THIEF, "the-thiefs-password")[1]
link = link_code(admin("reset-password", f"@{waiting['user']['handle']}")[1])
send("/api/auth/forgot", {"email": "operator-case@example.com"}, client=PHONE)
asked = mailed("operator-case@example.com", "Set a new")
s, out = send("/api/auth/reset", {"code": link, "password": PASSWORD}, client=PHONE)
check("operator's link: a stranger who asks for a mail does not cancel it", asked and s == 200, (len(asked), s, out))
check("operator's link: went to no address, so it proves none", sql("SELECT email, pending_email FROM users WHERE id = ?", waiting["user"]["id"]) == [(None, "operator-case@example.com")] and login("operator-case")[0] == 400)
s, out = confirm(mailed("operator-case@example.com", "Confirm")[0], password=PASSWORD)
check("operator's link: the address is then proved by its own link", s == 200 and login("operator-case")[0] == 200, (s, out))

# The same through settings, from an account that has an address already.
mallory = join("mallory@example.com", "203.0.113.60", "the-thiefs-password")[1]["_cookie"]
confirm(mailed("mallory@example.com", "Confirm")[0], mallory)
s, out = send("/api/account/email", {"email": "second@example.com", "password": "the-thiefs-password"}, mallory, THIEF)
text = mailed("second@example.com", "Confirm")[0]
owner = join("second@example.com", OWNER)[1]["_cookie"]
check("settings: a stranger's change needs that account too", s == 200 and code(confirm(text, owner)) == (403, "password_needed"), (s, out))
check("settings: and the owner of the address confirms their own", confirm(mail_for("second@example.com", owner) or text, owner)[1].get("user", {}).get("email") == "second@example.com")

# "Sent" only when it was. Taken or free, the answers are the same.
rows = {}
for address in ("again@example.com", "chosen-one5@example.com"):
    client = "203.0.113.70" if address.startswith("again") else "203.0.113.71"
    cookie = join(address, client)[1]["_cookie"]
    rows[address] = [code(send("/api/account/email/resend", {}, cookie, client)) for _ in range(6)]
check("send again: four more in an hour, then it says so", rows["again@example.com"] == [(200, None)] * 4 + [(429, "too_many_attempts")] * 2, rows)
check("send again: the same for a taken address", rows["again@example.com"] == rows["chosen-one5@example.com"], rows)
check("send again: as many mails as it said", len(mailed("again@example.com", "Confirm", 5)) == 5)
stop(server)

# Behind no proxy nobody can tell people apart. The owner still gets a mail.
sql("DELETE FROM auth_attempts WHERE 1")
server = started(boot(**PUBLIC, **MAIL, KINEFLARE_SIGNUP="open"))
for _ in range(5):
    join("third@example.com", None, "the-thiefs-password")
owner = join("third@example.com", None)[1]["_cookie"]
check("no proxy: the owner still gets a mail", len(mailed("third@example.com", "Confirm", 6)) == 6)
# A stranger's bad codes must not shut the doors that everybody uses.
for i in range(11):
    send("/api/auth/reset", {"code": f"made-up-{i}", "password": PASSWORD})
    send("/api/auth/confirm", {"code": f"made-up-{i}"})
    send("/api/auth/forgot", {"email": f"nobody{i}@example.com"})
s, out = confirm(mail_for("third@example.com", owner), owner, None)
check("no proxy: after a stranger's bad codes, a good confirmation link works", s == 200 and out["user"]["email"] == "third@example.com", (s, out))
s, out = send("/api/auth/forgot", {"email": "third@example.com"})
text = (mailed("third@example.com", "Set a new") or [""])[0]
check("no proxy: a lost password can be asked for", s == 200 and "code=" in text, (s, out))
s, out = send("/api/auth/reset", {"code": link_code(text) if text else "none", "password": "a-second-password"})
check("no proxy: and a good reset link works", s == 200 and login("third", "a-second-password")[0] == 200, (s, out))
left = join("left-over@example.com", None)[1]["user"]["handle"]
stop(server)

# A server that sends no mail proves no address, so there the operator's link lets such an account in.
server = started(boot())
s, out = send("/api/auth/reset", {"code": link_code(admin("reset-password", f"@{left}")[1]), "password": "a-second-password"})
check("mail switched off: the operator's link opens an account that never confirmed", s == 200 and login("left-over", "a-second-password")[0] == 200, (s, out))
stop(server)
finish()
