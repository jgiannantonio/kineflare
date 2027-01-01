"""Accounts by invitation: KINEFLARE_SIGNUP=invite.

Runner: own-server. `python3 tests/run.py tests/invites.py` calls this file as
`invites.py <app-root> <data-dir> <port>`. Codes are made with scripts/admin.mjs, as an operator
does. Mock mode only: the live start-up checks use a made-up token and never serve a request.
"""
import json
import os
import sqlite3
import threading
import time

from lib.own_server import DATA, LIVE, PUBLIC, admin, boot, call, check, code as answer, finish, link_code, person, refuses, started, stop


def invite():
    return link_code(admin("invite")[1])


def refused(got):
    return answer(got) == (403, "invite_required")


refuses("public, live and open", "KINEFLARE_SIGNUP must be invite", **PUBLIC, **LIVE, KINEFLARE_SIGNUP="open")
refuses("a typo", "KINEFLARE_SIGNUP must be open", KINEFLARE_SIGNUP="invites")

# Open, which is what an unset value means here. A guest and a member from before.
proc = started(boot())
check("private, unset: sign-up is open", call("GET", "/api/site")[1].get("signup") == "open")
s, guest = call("POST", "/api/auth/guest")
check("open: a guest account works", s == 200, guest)
check("open: signing up needs no code", call("POST", "/api/auth/signup", person("p0"))[0] == 200)
stop(proc)

proc = started(boot(KINEFLARE_SIGNUP="invite"))
check("invite: the site says so", call("GET", "/api/site")[1].get("signup") == "invite")
check("invite: no guests", refused(call("POST", "/api/auth/guest")))
check("invite: an older guest session no longer works", call("GET", "/api/auth/me", cookie=guest["_cookie"])[1]["user"] is None)
check("invite: no sign-up without a code", refused(call("POST", "/api/auth/signup", person("p1"))))
check("invite: no sign-up with a made-up code", refused(call("POST", "/api/auth/signup", person("p1", invite="made-up"))))
check("invite: a code that is not text", refused(call("POST", "/api/auth/signup", person("p1", invite={"a": 1}))))
check("invite: an existing account still logs in", call("POST", "/api/auth/login", person("p0"))[0] == 200)
check("invite: the palette does not offer a guest account", "try-as-guest" not in json.dumps(call("GET", "/api/search/commands")[1]))

code = invite()
s, out = call("POST", "/api/auth/signup", person("p0", invite=code))
check("invite: a taken email does not use the code up", s == 400, out)
s, out = call("POST", "/api/auth/signup", person("p1", invite=code))
check("invite: a good code makes an account", s == 200, out)
check("invite: a code works once", refused(call("POST", "/api/auth/signup", person("p2", invite=code))))

db = sqlite3.connect(os.path.join(DATA, "kineflare.db"), timeout=10)
check("invite: codes are stored as hashes only", code not in json.dumps(db.execute("SELECT * FROM invites").fetchall()) and code not in json.dumps(db.execute("SELECT * FROM admin_log").fetchall()))
old = invite()
db.execute("UPDATE invites SET expires_at = ? WHERE used_at IS NULL", (int(time.time() * 1000) - 1,))
db.commit()
check("invite: an expired code is refused", refused(call("POST", "/api/auth/signup", person("p3", invite=old))))
fresh = invite()
days = (db.execute("SELECT expires_at FROM invites WHERE used_at IS NULL ORDER BY expires_at DESC LIMIT 1").fetchone()[0] / 1000 - time.time()) / 86400
check("invite: a code lasts 14 days", 13.9 < days <= 14, days)
stop(proc)

# Fresh server, so the sign-up rate limit starts again.
proc = started(boot(KINEFLARE_SIGNUP="invite"))
answers = []
threads = [threading.Thread(target=lambda n=n: answers.append(call("POST", "/api/auth/signup", person(f"p1{n}", invite=fresh)))) for n in range(6)]
for t in threads:
    t.start()
for t in threads:
    t.join()
check("invite: six people at once with one code make one account", sorted(a[0] for a in answers) == [200] + [403] * 5, [a[0] for a in answers])
check("invite: and one row", db.execute("SELECT COUNT(*) FROM users WHERE email LIKE 'p1_@example.com'").fetchone()[0] == 1)
stop(proc)

finish()
