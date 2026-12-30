"""What a friend's link pays where accounts are by invitation, and after a suspension or a deletion.

Runner: own-server. `python3 tests/run.py tests/invite_credits.py` calls this file as
`invite_credits.py <app-root> <data-dir> <port>`. tests/account_invites.py has the limit itself, on
an open server. Here the count must hold together with codes from scripts/admin.mjs, `suspend` and
"Delete account". Most of the paid invites are written straight into the database, as a claim writes them.
"""
import os
import sqlite3
import time

from lib.own_server import DATA, admin, boot, call, check, code, finish, link_code, person, started, stop

EACH, LIMIT, WELCOME = 50_000, 50, 150_000


def join(name, ref=None, invite=None):
    """Signs up with an invitation of the operator and a friend's code, as /join?invite=…&ref=… does."""
    body = person(name, invite=invite or link_code(admin("invite")[1]))
    return call("POST", "/api/auth/signup", {**body, "ref": ref} if ref else body)


def balance(cookie):
    return call("GET", "/api/auth/me", cookie=cookie)[1]["balance"]


def invites(cookie):
    out = call("GET", "/api/account/referral", cookie=cookie)[1]
    return out.get("invited"), out.get("creditsEarned")


def leave(name, cookie):
    return call("DELETE", "/api/account", {"confirm": "DELETE", "password": person(name)["password"]}, cookie)[0]


def log_in(name):
    return call("POST", "/api/auth/login", person(name))[1]["_cookie"]


proc = started(boot(KINEFLARE_SIGNUP="invite"))
db = sqlite3.connect(os.path.join(DATA, "kineflare.db"), timeout=10)

s, out = join("Ada")
ada = out["_cookie"]
ref = call("GET", "/api/account/referral", cookie=ada)[1]["code"]

invite = link_code(admin("invite")[1])
s, bo = join("Bo", ref, invite)
check("by invitation: a friend's link pays both, once", s == 200 and bo["balance"] == WELCOME + EACH and balance(ada) == WELCOME + EACH and invites(ada) == (1, EACH), (s, balance(ada), invites(ada)))
got = join("Cy", ref, invite)
check("by invitation: a sign-up that is refused pays nobody", code(got) == (403, "invite_required") and invites(ada) == (1, EACH) and balance(ada) == WELCOME + EACH, (got, invites(ada)))
check("by invitation: the friend cannot claim it a second time", code(call("POST", "/api/account/referral/claim", {"code": ref}, bo["_cookie"])) == (409, "already_redeemed") and balance(ada) == WELCOME + EACH)

admin("suspend", "bo@example.com")
check("a suspended friend changes nothing for the inviter", invites(ada) == (1, EACH) and balance(ada) == WELCOME + EACH, invites(ada))

admin("suspend", "ada@example.com")
s, cy = join("Cy", ref)
admin("unsuspend", "ada@example.com")
ada = log_in("Ada")
check("credits earned are what the wallet got, also after the inviter was suspended", s == 200 and invites(ada)[0] == 2 and balance(ada) == WELCOME + invites(ada)[1], (invites(ada), balance(ada)))

# Up to one place below the limit, whatever was paid until now.
owner = db.execute("SELECT user_id FROM account_referral_codes WHERE code = ?", (ref,)).fetchone()[0]
now = int(time.time() * 1000)
for i in range(LIMIT - 1 - invites(ada)[1] // EACH):
    db.execute("INSERT INTO users (id, email, handle, name, created_at) VALUES (?, ?, ?, 'Seed', ?)", (f"usr_seed{i}", f"seed{i}@example.com", f"seed{i}", now))
    db.execute("INSERT INTO account_referrals (invitee_id, inviter_id, credits, created_at) VALUES (?, ?, ?, ?)", (f"usr_seed{i}", owner, EACH, now))
    db.execute("INSERT INTO ledger (user_id, kind, amount, note, created_at) VALUES (?, 'grant', ?, 'Invite bonus: a friend joined', ?)", (owner, EACH, now))
db.commit()

s, dee = join("Dee", ref)
check("by invitation: the 50th friend is paid for", s == 200 and invites(ada) == (LIMIT, LIMIT * EACH) and balance(ada) == WELCOME + LIMIT * EACH, invites(ada))
check("a friend deletes their account", leave("Dee", dee["_cookie"]) == 200)
check("the inviter keeps what was paid, and sees one friend fewer", invites(ada) == (LIMIT - 1, LIMIT * EACH), invites(ada))
s, eve = join("Eve", ref)
check("that frees no paid place, and the next friend still gets theirs", s == 200 and eve["balance"] == WELCOME + EACH and invites(ada) == (LIMIT, LIMIT * EACH) and balance(ada) == WELCOME + LIMIT * EACH, (s, invites(ada), balance(ada)))

# The inviter leaves. Nobody they invited can be invited again, and the old link pays nobody.
check("the inviter deletes their account", leave("Ada", ada) == 200)
other = call("GET", "/api/account/referral", cookie=cy["_cookie"])[1]
check("a friend of somebody who left keeps the credits, and counts as invited", other["claimedInvite"] is not None and balance(cy["_cookie"]) == WELCOME + EACH, other)
check("and cannot be invited again", code(call("POST", "/api/account/referral/claim", {"code": call("GET", "/api/account/referral", cookie=eve["_cookie"])[1]["code"]}, cy["_cookie"])) == (409, "already_redeemed"))
s, fay = join("Fay", ref)
check("the link of somebody who left still makes the account, without the extra credits", s == 200 and fay["balance"] == WELCOME, (s, fay.get("balance")))
stop(proc)

finish()
