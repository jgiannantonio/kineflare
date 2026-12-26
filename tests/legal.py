"""/terms and /privacy: they say what this server does, and change with its settings.

Runner: own-server. `python3 tests/run.py tests/legal.py`.
"""
import html
import re
import sqlite3
import time
import urllib.request

from lib.own_server import BASE, DATA, LIVE, PUBLIC, boot, call, check, finish, job_done, refuses, signup, started, stop

GATEWAY = "http://127.0.0.1:9"  # nothing answers there, and nothing is generated here


def page(path):
    raw = urllib.request.urlopen(BASE + path, timeout=30).read().decode()
    main = re.search(r"<article.*?</article>", raw, re.S)[0]
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", re.sub(r"<!--.*?-->", "", main))))


refuses("a public server without an operator", "KINEFLARE_OPERATOR must", **{**PUBLIC, "KINEFLARE_OPERATOR": " "})
refuses("a public server without a contact address", "KINEFLARE_CONTACT_EMAIL must", **{**PUBLIC, "KINEFLARE_CONTACT_EMAIL": ""})
refuses("a public server with a contact that is no address", "KINEFLARE_CONTACT_EMAIL must", **{**PUBLIC, "KINEFLARE_CONTACT_EMAIL": "ask me"})

server = started(boot(**PUBLIC))
terms, privacy = page("/terms"), page("/privacy")
check("both name the operator and the address", all("Example Operator" in p and "help@example.com" in p for p in (terms, privacy)))
check("demo: says that nothing is made from the prompt", "ready-made sample" in terms and "not sent to any AI company" in privacy)
check("demo: names no AI company and no gateway", "Treg" not in privacy and "ByteDance" not in privacy)
check("no mail, so no word of a mail company", "Resend" not in privacy)
check("publishing is closed, and it says so", "Publishing is switched off" in terms and "Publishing is switched off" in privacy)
check("open sign-up: no word of invitations", "invitation" not in terms)
check("the rules: age, sexual content, faces and voices, the AI label", all(w in terms for w in ("at least 18", "Sexual content", "face, body or voice", "made with AI")))
check("deletion and download are explained", "Delete account" in privacy and "Your data" in privacy and "Backups" in privacy)
check("the draft note stays off the pages", not any(w in (terms + privacy).lower() for w in ("draft", "lawyer", "approved")))
stop(server)

server = started(boot(**PUBLIC, **LIVE, TREG_BASE_URL=GATEWAY, KINEFLARE_MAIL_KEY="made-up", KINEFLARE_MAIL_FROM="hello@example.com"))
terms, privacy = page("/terms"), page("/privacy")
check("live: names Treg and the companies behind the models", "Treg (treg.to)" in privacy and re.search(r"companies behind the models here: [A-Z].+ and .+\.", privacy), privacy[:400])
check("live: does not call itself a demo", "demo" not in (terms + privacy).lower())
check("live: by invitation", "Accounts are by invitation" in terms)
check("live with mail: names who sends it", "Resend" in privacy)
stop(server)

# The times on the privacy page hold for people who never come back, on a server nobody visits.
def sql(query, *args):
    db = sqlite3.connect(f"{DATA}/kineflare.db", timeout=10)
    try:
        with db:
            return db.execute(query, args).fetchall()
    finally:
        db.close()


server = started(boot(KINEFLARE_DEMO_SEED="1"))
ada = signup("Ada")
files = [job_done(ada, {"modelId": "flux-schnell", "prompt": f"Harbour {i}", "count": 1})["assets"][0]["id"] for i in range(2)]
moved = call("POST", "/api/library/bulk", {"action": "trash", "ids": files}, ada)
who = sql("SELECT id FROM users WHERE email = 'ada@example.com'")[0][0]
post = sql("SELECT id FROM community_posts LIMIT 1")[0][0]
stop(server)
day = 86_400_000
now = int(time.time() * 1000)
check("two files are in the trash", sql("SELECT COUNT(*) FROM library_trash")[0][0] == 2, moved)
for old, name in ((True, "old"), (False, "new")):
    sql("UPDATE library_trash SET trashed_at = ? WHERE asset_id = ?", now - (31 if old else 29) * day, files[0 if old else 1])
    sql("INSERT INTO dev_request_log (key_id, user_id, method, route, status, created_at) VALUES (?, ?, 'GET', '/v1/models', 200, ?)", name, who, now - (31 if old else 29) * day)
    sql("INSERT INTO auth_attempts (key, at) VALUES (?, ?)", name, now - (25 if old else 23) * day // 24)
    sql("INSERT INTO community_views (post_id, viewer, day) VALUES (?, ?, ?)", post, f"anon:{name}", now // day - (1 if old else -1))
    sql("INSERT INTO spend_kept (at, usd) VALUES (?, ?)", now - (25 if old else 23) * day // 24, 2 if old else 1)
server = started(boot())
time.sleep(1)
left = [[r[0] for r in sql(q)] for q in ("SELECT asset_id FROM library_trash", "SELECT key_id FROM dev_request_log", "SELECT key FROM auth_attempts", "SELECT viewer FROM community_views", "SELECT usd FROM spend_kept")]
check("what has had its time is removed without anybody asking", left == [[files[1]], ["new"], ["new"], ["anon:new"], [1]], left)
stop(server)

server = started(boot(KINEFLARE_PUBLISHING="on"))
terms, privacy = page("/terms"), page("/privacy")
check("publishing open: says that others can see it", "can be seen by anyone" in terms and "can be seen by anyone" in privacy and "switched off" not in terms + privacy)
check("a private install without a name still reads well", "null" not in terms + privacy and "undefined" not in terms + privacy and "the person who installed it" in terms)
stop(server)
finish()
