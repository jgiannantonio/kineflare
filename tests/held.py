"""A request that is held open does not outlive the access it began with.

Runner: own-server. `python3 tests/run.py tests/held.py`. Each request sends all but the last byte
of its body and waits. Meanwhile the owner sets a new password, resets it, revokes the key, or the
operator suspends the account. Then the last byte is sent, and nothing may be written.
"""
import http.client
import json
import sqlite3
import threading
import time
import urllib.request

from lib.own_server import BASE, DATA, admin, boot, call, check, finish, job_done, link_code, signup, started, stop, PORT

PASSWORD, NEXT = "long-password-123", "a-second-password"
IMAGE = {"modelId": "flux-schnell", "prompt": "a quiet harbour", "count": 1}


def sql(query, *args):
    db = sqlite3.connect(f"{DATA}/kineflare.db", timeout=10)
    try:
        with db:
            return db.execute(query, args).fetchall()
    finally:
        db.close()


def until(test, seconds=10.0):
    end = time.time() + seconds
    while time.time() < end:
        if test():
            return True
        time.sleep(0.05)
    return bool(test())


class Held:
    """A request that lacks its last byte. `finish()` sends it and answers (status, text)."""

    def __init__(self, method, path, body, cookie=None, key=None, kind="application/json"):
        raw = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.last = raw[-1:]
        self.http = http.client.HTTPConnection("127.0.0.1", int(PORT), timeout=60)
        self.http.putrequest(method, path)
        self.http.putheader("Content-Type", kind)
        self.http.putheader("Content-Length", str(len(raw)))
        if cookie:
            self.http.putheader("Cookie", cookie)
        if key:
            self.http.putheader("Authorization", f"Bearer {key}")
        self.http.endheaders()
        self.http.send(raw[:-1])

    def finish(self):
        self.http.send(self.last)
        res = self.http.getresponse()
        out = res.status, res.read().decode(errors="replace")
        self.http.close()
        return out


def form(png):
    edge = b"held-request"
    return b"--" + edge + b'\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n' + png + b"\r\n--" + edge + b"--\r\n", "multipart/form-data; boundary=held-request"


# What a stranger inside an account may leave behind, and the tables that would show it.
TABLES = ("dev_api_keys", "dev_webhooks", "jobs", "assets", "folders", "elements", "super_turns", "super_schedules", "super_chats", "super_mcp_servers", "cinema_projects")


def rows(user):
    """Everything of this account that a held request could add to or change."""
    out = {t: sql(f"SELECT COUNT(*) FROM {t} WHERE user_id = ?", user)[0][0] for t in TABLES}
    out["person"] = sql("SELECT name, bio, email, pending_email, password_hash FROM users WHERE id = ?", user)
    out["scopes"] = sql("SELECT name, scopes FROM dev_api_keys WHERE user_id = ? ORDER BY id", user)
    out["hooks"] = sql("SELECT url, enabled FROM dev_webhooks WHERE user_id = ? ORDER BY id", user)
    return out


class Account:
    def __init__(self, name):
        self.name = name
        self.cookie = signup(name)
        self.id = sql("SELECT id FROM users WHERE email = ?", f"{name.lower()}@example.com")[0][0]
        self.made = call("POST", "/api/developer/keys", {"name": "Main"}, self.cookie)[1]
        self.key = self.made["secret"]
        self.hook = call("POST", "/api/developer/webhooks", {"url": "http://127.0.0.1:9/x"}, self.cookie)[1]["webhook"]["id"]
        self.chat = call("POST", "/api/super/chats", {}, self.cookie)[1]["chat"]["id"]
        # The stranger: another browser, in the same account.
        self.thief = call("POST", "/api/auth/login", {"email": f"{name.lower()}@example.com", "password": PASSWORD})[1]["_cookie"]

    def by_session(self, password=NEXT):
        """`password` is the one that is right when the last byte comes."""
        body, kind = form(PNG)
        c = dict(cookie=self.thief)
        return {
            "a new API key": Held("POST", "/api/developer/keys", {"name": "Mine"}, **c),
            "an API key changed": Held("PATCH", f"/api/developer/keys/{self.made['key']['id']}", {"name": "Mine"}, **c),
            "a new webhook": Held("POST", "/api/developer/webhooks", {"url": "http://127.0.0.1:9/mine"}, **c),
            "a webhook pointed elsewhere": Held("PATCH", f"/api/developer/webhooks/{self.hook}", {"url": "http://127.0.0.1:9/mine", "enabled": True}, **c),
            "a job": Held("POST", "/api/jobs", IMAGE, **c),
            "a Supercomputer message": Held("POST", f"/api/super/chats/{self.chat}/messages", {"text": "hello", "mode": "auto"}, **c),
            "a Supercomputer schedule": Held("POST", "/api/super/schedules", {"title": "Mine", "prompt": "hello", "intervalMinutes": 60}, **c),
            "a file": Held("POST", "/api/assets", body, kind=kind, **c),
            "a folder": Held("POST", "/api/folders", {"name": "Mine"}, **c),
            "a film": Held("POST", "/api/cinema/projects", {"title": "Mine"}, **c),
            "the profile": Held("PATCH", "/api/account/profile", {"bio": "mine"}, **c),
            "the address": Held("POST", "/api/account/email", {"email": f"mine-{self.name.lower()}@example.com", "password": password}, **c),
            "the password": Held("POST", "/api/account/password", {"currentPassword": password, "newPassword": "the-strangers-own"}, **c),
            "the account deleted": Held("DELETE", "/api/account", {"confirm": "DELETE", "password": password}, **c),
        }

    def by_key(self):
        body, kind = form(PNG)
        call_tool = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "generate", "arguments": IMAGE}}
        return {
            "/api/v1 generation": Held("POST", "/api/v1/generations", IMAGE, key=self.key),
            "/api/v1 file": Held("POST", "/api/v1/files", body, key=self.key, kind=kind),
            "/api/v1 price": Held("POST", "/api/v1/quote", IMAGE, key=self.key),
            "MCP generate": Held("POST", "/api/mcp", call_tool, key=self.key),
            "MCP balance": Held("POST", "/api/mcp", {**call_tool, "params": {"name": "get_balance", "arguments": {}}}, key=self.key),
        }


def refused(what, account, held, act):
    time.sleep(1)  # the server has looked the person up and waits for the body
    act()
    before = rows(account.id)
    for name, request in held.items():
        s, text = request.finish()
        check(f"{what}: {name} is refused", s in (401, 403), (s, text[:300]))
    after = rows(account.id)
    check(f"{what}: and nothing was written", after == before, {k: (before[k], after[k]) for k in after if after[k] != before[k]})


server = started(boot(KINEFLARE_ALLOW_LOCAL_WEBHOOKS="1"))
first = signup("First")
asset = job_done(first, IMAGE)["assets"][0]
PNG = urllib.request.urlopen(urllib.request.Request(f"{BASE}/api/assets/{asset['id']}/file", headers={"Cookie": first}), timeout=30).read()

# The test itself: a held request of somebody who is still welcome goes through.
fay = Account("Fay")
held = {**fay.by_session(), **fay.by_key()}
time.sleep(1)
good = {}
for name, request in held.items():
    if name in ("the address", "the password", "the account deleted"):  # sent with the password that comes after
        request.http.close()
        continue
    good[name] = request.finish()
check("nothing happened meanwhile: every held request is answered", all(s in (200, 201) for s, _ in good.values()), {n: a for n, a in good.items() if a[0] not in (200, 201)})
until(lambda: not sql("SELECT 1 FROM jobs WHERE status IN ('queued', 'running')"), 60)

gus = Account("Gus")
refused("new password, keys ended", gus, {**gus.by_session(), **gus.by_key()},
        lambda: call("POST", "/api/account/password", {"currentPassword": PASSWORD, "newPassword": NEXT, "endKeys": True}, gus.cookie))

hal = Account("Hal")
refused("reset", hal, {**hal.by_session(), **hal.by_key()},
        lambda: call("POST", "/api/auth/reset", {"code": link_code(admin("reset-password", "hal@example.com")[1]), "password": NEXT}))
s, out = call("POST", "/api/auth/login", {"email": "hal@example.com", "password": NEXT})
keys = call("GET", "/api/developer/keys", cookie=out["_cookie"])[1].get("keys")
check("reset: the owner is in, and no key works", s == 200 and keys and all(k["revokedAt"] for k in keys), (s, keys))

ida = Account("Ida")
refused("sign out everywhere", ida, ida.by_session(PASSWORD), lambda: call("DELETE", "/api/account/sessions?all=1", cookie=ida.cookie))

jan = Account("Jan")
refused("key revoked", jan, jan.by_key(), lambda: call("DELETE", f"/api/developer/keys/{jan.made['key']['id']}", cookie=jan.cookie))

kit = Account("Kit")
refused("key may only read now", kit, {"a generation": Held("POST", "/api/v1/generations", IMAGE, key=kit.key)}, lambda: call("PATCH", f"/api/developer/keys/{kit.made['key']['id']}", {"scopes": ["read"]}, kit.cookie))

lea = Account("Lea")
refused("suspended", lea, {**lea.by_session(PASSWORD), **lea.by_key()}, lambda: admin("suspend", "lea@example.com"))
admin("unsuspend", "lea@example.com")
check("suspended: no key works after unsuspend either", sql("SELECT COUNT(*) FROM dev_api_keys WHERE user_id = ? AND revoked_at IS NULL", lea.id) == [(0,)])


# --- after the body: a password that is being checked while the owner resets ----------
# The stranger knows the old password. Checking it and hashing the new one takes a moment, longer
# when several wait in line. The reset that is done in that moment must win.
mia = Account("Mia")
answers = []
wrong = {"email": "nobody@example.com", "password": "wrong-password"}
line = [threading.Thread(target=call, args=("POST", "/api/auth/login", wrong)) for _ in range(4)]
line.append(threading.Thread(target=lambda: answers.append(call("POST", "/api/account/password", {"currentPassword": PASSWORD, "newPassword": "the-strangers-own"}, mia.thief))))
for t in line:
    t.start()
    time.sleep(0.01)
# What a reset leaves behind, written at once: a real one would wait in the same line.
sql("UPDATE users SET password_hash = (SELECT password_hash FROM users WHERE id = ?) WHERE id = ?", gus.id, mia.id)
sql("DELETE FROM sessions WHERE user_id = ?", mia.id)
for t in line:
    t.join()
s, out = call("POST", "/api/auth/login", {"email": "mia@example.com", "password": NEXT})
check("a new password at work while the owner resets: the owner's password stays", s == 200, (s, answers))
stop(server)
finish()
