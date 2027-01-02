"""Paging the Supercomputer chat list shows every chat once, with pinned chats and with equal times.

Runner: own-server. `python3 tests/run.py tests/super_pages.py`. Times and pins are set in the
database here, so the order does not depend on how fast the chats were made.
"""
import sqlite3
from urllib.parse import quote

from lib.own_server import DATA, boot, call, check, finish, signup, started, stop

CHATS = "/api/super/chats"


def walk(cookie, limit, query=""):
    """Every chat title, read a page at a time."""
    out, cursor = [], None
    for _ in range(50):
        s, page = call("GET", f"{CHATS}?limit={limit}{query}" + (f"&cursor={quote(cursor)}" if cursor else ""), cookie=cookie)
        if s != 200:
            return f"{s} {page}"
        out += [c["title"] for c in page["chats"]]
        cursor = page.get("nextCursor")
        if not cursor:
            return out
    return f"never ended: {out}"


server = started(boot())
ada = signup("Ada")
bob = signup("Bob")
ids = {}
for title in ("old pin", "new pin", "newest", "tie a", "tie b", "tie c", "oldest"):
    ids[title] = call("POST", CHATS, {"title": title}, cookie=ada)[1]["chat"]["id"]
call("POST", CHATS, {"title": "someone else's"}, cookie=bob)

db = sqlite3.connect(f"{DATA}/kineflare.db", timeout=10, isolation_level=None)
for title, pinned, at in (("old pin", 1, 1000), ("new pin", 1, 6000), ("newest", 0, 9000), ("tie a", 0, 5000), ("tie b", 0, 5000), ("tie c", 0, 5000), ("oldest", 0, 500)):
    db.execute("UPDATE super_chats SET pinned = ?, updated_at = ? WHERE id = ?", (pinned, at, ids[title]))

s, out = call("GET", CHATS, cookie=ada)
full = [c["title"] for c in out["chats"]]
check("all: pinned on top, then newest first", full[:3] == ["new pin", "old pin", "newest"] and full[-1] == "oldest" and sorted(full) == sorted(ids), full)
check("all: one page has no next page", out.get("nextCursor", "missing") is None, out.get("nextCursor", "missing"))
for size in (1, 2, 3, 7):
    got = walk(ada, size)
    check(f"{size} at a time shows each chat once, in the same order", got == full, got)
got = walk(ada, 1, "&search=tie")
check("a search pages the same way", got == [t for t in full if t.startswith("tie")], got)
got = walk(ada, 1, "&pinned=1")
check("pinned only pages the same way", got == ["new pin", "old pin"], got)

# `before` came first, and a client may still send it.
s, out = call("GET", f"{CHATS}?before=5000", cookie=ada)
check("before: still returns the chats changed before that time", s == 200 and [c["title"] for c in out["chats"]] == ["old pin", "oldest"], (s, out))
for bad in ("%25%25%25", "bm90IGpzb24", "e30", "W10", "bnVsbA"):
    s, out = call("GET", f"{CHATS}?cursor={bad}", cookie=ada)
    check(f"a cursor that is not one is refused: {bad}", s == 400, s)
stop(server)
finish()
