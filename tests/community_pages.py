"""Paging follows and saved posts shows every row once, also when rows share a millisecond.

Runner: own-server. `python3 tests/run.py tests/community_pages.py`. The demo accounts all follow each
other at one moment. The saves are given one time here, as a burst of quick taps can have.
"""
import base64
import json
import sqlite3
from urllib.parse import quote

from lib.own_server import DATA, boot, call, check, finish, signup, started, stop


def walk(path, items, cookie=None, limit=1):
    """Every item of a list, read a page at a time."""
    out, cursor = [], None
    for _ in range(50):
        s, page = call("GET", f"{path}?limit={limit}" + (f"&cursor={quote(cursor)}" if cursor else ""), cookie=cookie)
        if s != 200:
            return f"{s} {page}"
        out += [x["id"] for x in page[items]]
        cursor = page["nextCursor"]
        if not cursor:
            return out
    return f"never ended: {out}"


server = started(boot(KINEFLARE_DEMO_SEED="1"))
ada = signup("Ada")
posts = call("GET", "/api/explore?tab=new&limit=5")[1]["posts"]
handle = posts[0]["author"]["handle"]

for which in ("followers", "following"):
    path = f"/api/profiles/{handle}/{which}"
    full = [m["id"] for m in call("GET", path)[1]["members"]]
    check(f"{which}: the demo account has several", len(full) >= 3, full)
    for size in (1, 2):
        got = walk(path, "members", limit=size)
        check(f"{which}: {size} at a time shows each once, in the same order", got == full, (got, full))

for p in posts:
    call("POST", f"/api/community/posts/{p['id']}/save", cookie=ada)
db = sqlite3.connect(f"{DATA}/kineflare.db", timeout=10, isolation_level=None)
newest = posts[2]["id"]
db.execute("UPDATE community_saves SET created_at = 1000 WHERE post_id != ?", (newest,))
db.execute("UPDATE community_saves SET created_at = 2000 WHERE post_id = ?", (newest,))
SAVED = "/api/community/saved"
full = [p["id"] for p in call("GET", SAVED, cookie=ada)[1]["posts"]]
check("saved: all five, the latest save first", len(full) == 5 and full[0] == newest, full)
for size in (1, 2):
    got = walk(SAVED, "posts", ada, size)
    check(f"saved: {size} at a time shows each once, in the same order", got == full, (got, full))

# A page left open during an update holds a cursor with the time only. It must still be read.
old = base64.urlsafe_b64encode(json.dumps({"s": 2000}).encode()).decode().rstrip("=")
s, out = call("GET", f"{SAVED}?cursor={old}", cookie=ada)
check("saved: a cursor from before still works", s == 200 and [p["id"] for p in out["posts"]] == full[1:], (s, out))
stop(server)
finish()
