"""The operator's tool, scripts/admin.mjs, used beside a running server.

Runner: own-server. `python3 tests/run.py tests/admin.py`. Mock mode only.
"""
import json
import os
import sqlite3
import time
import urllib.request

from lib.own_server import BASE, DATA, admin, boot, call, check, code, finish, job_done, link_code, person, signup, started, stop

IMAGE = {"modelId": "flux-schnell", "prompt": "a quiet harbour"}

c, out = admin("accounts")
check("no database yet: says so and stops", c == 1 and "No database at" in out, out)
c, out = admin("delete-everything")
check("an unknown command prints the commands", c == 2 and "reset-password <email>" in out, out)

proc = started(boot(KINEFLARE_DEMO_SEED="1", KINEFLARE_CONTACT_EMAIL="help@example.com", MOCK_DELAY_MS="300"))
ada, ben = signup("Ada"), signup("Ben")
db = sqlite3.connect(os.path.join(DATA, "kineflare.db"), timeout=10)
user = lambda name: db.execute("SELECT id FROM users WHERE email = ?", (f"{name}@example.com",)).fetchone()[0]
ben_page = f"/api/profiles/{call('GET', '/api/auth/me', cookie=ben)[1]['user']['handle']}"
log = lambda: [r[0] for r in db.execute("SELECT action FROM admin_log ORDER BY id")]

c, out = admin("suspend")
check("a command without its value prints the commands", c == 2, out)
c, out = admin("accounts")
check("accounts: lists both members", c == 0 and "ada@example.com" in out and "ben@example.com" in out and "2 accounts" in out, out)
c, out = admin("suspend", "nobody@example.com")
check("an unknown email changes nothing", c == 1 and "No account has the email" in out and log() == ["accounts"], (out, log()))

# Something to hide: a post by Ben, liked and reported.
picture, face, spare = (job_done(ben, {**IMAGE, "prompt": f"harbour {n}"})["assets"][0]["id"] for n in range(3))
post = call("POST", "/api/community/posts", {"assetId": picture, "title": "Harbour\x1b[2J at dusk"}, ben)[1]["post"]["id"]
call("PATCH", "/api/account/profile", {"avatarAssetId": face}, ben)
call("PATCH", f"/api/assets/{spare}", {"isPublic": True}, ben)
key = call("POST", "/api/developer/keys", {"name": "Main", "scopes": ["read", "generate"]}, ben)[1]["secret"]
check("before: Ben's key works", call("GET", "/api/v1/balance", key=key)[0] == 200)
check("reports: none yet", "No open reports." in admin("reports")[1])
s, out = call("POST", f"/api/community/posts/{post}/report", {"reason": "nudity", "note": "look\x1b]0;x\x07 at this"}, ada)
check("a member reports the post", s == 200, out)
c, out = admin("reports")
report = out.split()[0]
check("reports: shows the report, the post and who made it", c == 0 and post in out and "nudity" in out and "ben@example.com" in out, out)
check("reports: a member's text cannot control the terminal", "\x1b" not in out and "\x07" not in out, repr(out))
check("resolve: closes it", admin("resolve", report)[0] == 0 and "No open reports." in admin("reports")[1])
check("resolve: only once", admin("resolve", report)[0] == 1)
call("POST", f"/api/community/posts/{post}/report", {"reason": "nudity"}, ada)
check("reported again: it is open again", report in admin("reports")[1])

# --- suspend ------------------------------------------------------------------
stop(proc)
# The worker is off, so these two stay queued until the server is back.
db.execute("INSERT INTO jobs (id, user_id, kind, surface, model_id, status, endpoint, request, cost, created_at) SELECT 'job_waiting', ?, kind, surface, model_id, 'queued', endpoint, request, 700, ? FROM jobs LIMIT 1",
           (user("ben"), int(time.time() * 1000)))
db.execute("INSERT INTO ledger (user_id, kind, amount, job_id, created_at) VALUES (?, 'hold', -700, 'job_waiting', ?)", (user("ben"), int(time.time() * 1000)))
db.commit()
balance = lambda: db.execute("SELECT SUM(amount) FROM ledger WHERE user_id = ?", (user("ben"),)).fetchone()[0]
held = balance()
c, out = admin("suspend", " Ben@Example.com ")
check("suspend: says what it ended", c == 0 and "1 API keys, 0 webhooks, 1 queued jobs" in out, out)
check("suspend: the queued job is cancelled and its credits returned", db.execute("SELECT status FROM jobs WHERE id = 'job_waiting'").fetchone()[0] == "canceled" and balance() == held + 700, (held, balance()))
check("suspend: twice is refused", admin("suspend", "ben@example.com")[0] == 1)
proc = started(boot(KINEFLARE_CONTACT_EMAIL="help@example.com"))
check("suspend: the session is over", call("GET", "/api/auth/me", cookie=ben)[1]["user"] is None)
s, out = call("POST", "/api/auth/login", person("Ben"))
check("suspend: cannot log in, and is told where to write", code((s, out)) == (403, "suspended") and "help@example.com" in out["error"]["message"], out)
check("suspend: a wrong password does not reveal it", code(call("POST", "/api/auth/login", {**person("Ben"), "password": "wrong-password"})) == (400, "invalid_request"))
check("suspend: the API key is dead", call("GET", "/api/v1/balance", key=key)[0] == 401)
hidden = {
    "post": call("GET", f"/api/community/posts/{post}")[0],
    "profile": call("GET", ben_page)[0],
    "file": call("GET", f"/api/assets/{picture}/file")[0],
    "public file": call("GET", f"/api/assets/{spare}/file")[0],
    "picture": call("GET", f"/api/assets/{face}/file")[0],
}
check("suspend: what they published is hidden", set(hidden.values()) == {404}, hidden)
check("suspend: Ada is not touched", (call("GET", "/api/auth/me", cookie=ada)[1]["user"] or {}).get("email") == "ada@example.com")
check("suspend: no password link for a suspended member", admin("reset-password", "ben@example.com")[0] == 1)

check("unsuspend: works", admin("unsuspend", "ben@example.com")[0] == 0)
s, out = call("POST", "/api/auth/login", person("Ben"))
ben = out["_cookie"]
check("unsuspend: can log in, and the post is back", s == 200 and call("GET", f"/api/community/posts/{post}")[0] == 200)
check("unsuspend: the old API key stays off", call("GET", "/api/v1/balance", key=key)[0] == 401)

# --- takedown -----------------------------------------------------------------
c, out = admin("takedown", post)
check("takedown: a post", c == 0 and picture in out, out)
check("takedown: nobody else sees it, its owner does",
      call("GET", f"/api/community/posts/{post}")[0] == 404 and call("GET", f"/api/assets/{picture}/file")[0] == 404 and call("GET", f"/api/assets/{picture}/file", cookie=ben)[0] == 200)
check("takedown: its report is closed with it", "No open reports." in admin("reports")[1])
taken = (403, "taken_down")
check("takedown: cannot be published again", code(call("POST", "/api/community/posts", {"assetId": picture}, ben)) == taken)
check("takedown: cannot be made public again", code(call("PATCH", f"/api/assets/{picture}", {"isPublic": True}, ben)) == taken)
check("takedown: cannot be a profile picture", code(call("PATCH", "/api/account/profile", {"avatarAssetId": picture}, ben)) == taken)
check("takedown: a profile picture", admin("takedown", face)[0] == 0 and call("GET", f"/api/assets/{face}/file")[0] == 404 and call("GET", ben_page)[1]["profile"]["avatarUrl"] is None)
check("takedown: an unknown id", admin("takedown", "pst_none")[0] == 1)

# --- suspend, while Supercomputer still has messages of theirs to answer ---------
def alive():
    try:
        return urllib.request.urlopen(BASE + "/api/health", timeout=5).status == 200
    except OSError:
        return False


def busy_chat(name):
    """A member with one slow answer under way and two messages waiting. Answers (user id, chat id)."""
    cookie = signup(name)
    chat = call("POST", "/api/super/chats", {}, cookie)[1]["chat"]["id"]
    for n in range(3):
        call("POST", f"/api/super/chats/{chat}/messages", {"text": f"[slow] message {n}"}, cookie)
    return user(name.lower()), chat


turns = lambda chat: [r[0] for r in db.execute("SELECT status FROM super_turns WHERE chat_id = ? ORDER BY created_at, rowid", (chat,))]
cara, chat = busy_chat("Cara")
check("waiting messages: one is being answered, two wait", turns(chat) == ["running", "queued", "queued"], turns(chat))
c, out = admin("suspend", "cara@example.com")
check("waiting messages: suspend stops them and says so", c == 0 and "2 waiting messages" in out and turns(chat)[1:] == ["stopped"] * 2, (out, turns(chat)))
time.sleep(5)  # the answer under way takes three seconds; the next message would come after it
check("waiting messages: the site goes on for everybody", alive())
if not alive():
    stop(proc)
    proc = started(boot(MOCK_DELAY_MS="300"))
# Suspended by hand in the database, or between two looks at it: the server must cope by itself.
dan, chat = busy_chat("Dan")
db.execute("UPDATE users SET suspended_at = ? WHERE id = ?", (int(time.time() * 1000), dan))
db.commit()
time.sleep(5)
check("waiting messages: also when nobody stopped them", alive())
check("waiting messages: none is left waiting", not {"queued", "running", "waiting"} & set(turns(chat)), turns(chat))
if not alive():
    stop(proc)
    proc = started(boot(MOCK_DELAY_MS="300"))

# --- reset-password -----------------------------------------------------------
c, out = admin("reset-password", "ben@example.com")
first = link_code(out)
second = link_code(admin("reset-password", "ben@example.com")[1])
reset = lambda c, p="new-password": call("POST", "/api/auth/reset", {"code": c, "password": p})
check("reset: a newer link replaces the older one", reset(first)[0] == 400)
check("reset: a short password does not use the link up", reset(second, "short")[0] == 400)
s, out = reset(second)
check("reset: works", s == 200, out)
check("reset: works once", reset(second, "another-password")[0] == 400)
check("reset: every session is over", call("GET", "/api/auth/me", cookie=ben)[1]["user"] is None)
check("reset: only the new password works", call("POST", "/api/auth/login", person("Ben"))[0] == 400 and call("POST", "/api/auth/login", {**person("Ben"), "password": "new-password"})[0] == 200)
old = link_code(admin("reset-password", "ben@example.com")[1])
hour = (db.execute("SELECT expires_at FROM password_resets").fetchone()[0] / 1000 - time.time()) / 60
db.execute("UPDATE password_resets SET expires_at = ?", (int(time.time() * 1000) - 1,))
db.commit()
check("reset: a link lasts one hour", 59 < hour <= 60 and reset(old)[0] == 400, hour)
check("reset: made-up and missing codes", reset("made-up")[0] == 400 and reset(None)[0] == 400)

everything = json.dumps([db.execute(f"SELECT * FROM {t}").fetchall() for t in ("admin_log", "password_resets", "invites")])
check("codes are never stored", not any(x in everything for x in (first, second, old)))
want = {"accounts", "reports", "resolve", "suspend", "unsuspend", "takedown", "reset-password"}
check("every command left a line in the log", set(log()) == want, log())
stop(proc)
finish()
