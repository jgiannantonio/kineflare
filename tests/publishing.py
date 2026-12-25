"""Publishing closed and open: what other people may see of a member.

Runner: own-server. `python3 tests/run.py tests/publishing.py` calls this file as
`publishing.py <app-root> <data-dir> <port>`. The same data folder is served three times:
publishing on, off, and on again. Mock mode only; nothing is spent.
"""
import json
import os
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request

APP, DATA, PORT = sys.argv[1], sys.argv[2], sys.argv[3]
BASE = f"http://127.0.0.1:{PORT}"
results = []


def check(name, ok, detail=None):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if not ok and detail is not None else ""))


def call(method, path, body=None, cookie=None):
    req = urllib.request.Request(BASE + path, method=method, data=json.dumps(body).encode() if body is not None else None)
    if body is not None:
        req.add_header("Content-Type", "application/json")
    if cookie:
        req.add_header("Cookie", cookie)
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            raw, status, hdrs = res.read(), res.status, res.headers
    except urllib.error.HTTPError as err:
        raw, status, hdrs = err.read(), err.code, err.headers
    try:
        out = json.loads(raw)
    except ValueError:
        out = {}
    out["_cookie"] = "; ".join(c.split(";")[0] for c in hdrs.get_all("Set-Cookie") or [])
    return status, out


def boot(**extra):
    env = {**os.environ, "KINEFLARE_DATA_DIR": DATA, "KINEFLARE_DEMO_SEED": "1", **extra}
    with open(f"{DATA}.log", "ab") as log:
        return subprocess.Popen(["node", "node_modules/next/dist/bin/next", "start", "-p", PORT], cwd=APP, env=env, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)


def wait_up(proc):
    for _ in range(240):
        if proc.poll() is not None:
            return False
        try:
            urllib.request.urlopen(BASE + "/api/health", timeout=2).read()
            return True
        except OSError:
            time.sleep(0.25)
    return False


def stop(proc):
    if proc.poll() is None:
        os.killpg(proc.pid, signal.SIGTERM)
        try:
            proc.wait(timeout=20)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait()


def signup(name):
    s, out = call("POST", "/api/auth/signup", {"email": f"{name.lower()}@example.com", "password": "password123", "name": name})
    assert s == 200, (s, out)
    return out["_cookie"], out["user"]["handle"]


def picture(cookie, prompt):
    s, out = call("POST", "/api/jobs", {"modelId": "flux-schnell", "prompt": prompt, "values": {}}, cookie)
    assert s == 200, (s, out)
    for _ in range(120):
        _, lib = call("GET", "/api/assets?source=generated", cookie=cookie)
        mine = [a for a in lib["assets"] if a["prompt"] == prompt]
        if mine:
            return mine[0]["id"]
        time.sleep(0.5)
    raise SystemExit("no picture was made")


# A typo refuses to start, on a private server too.
proc = boot(KINEFLARE_PUBLISHING="of")
try:
    proc.wait(timeout=60)
except subprocess.TimeoutExpired:
    pass
check("a typo in KINEFLARE_PUBLISHING refuses to start", proc.returncode == 1, proc.returncode)
stop(proc)

# 1. Open, which is what an unset value means on a private server.
proc = boot()
assert wait_up(proc), open(f"{DATA}.log").read()[-800:]
check("private, unset: publishing is open", call("GET", "/api/site")[1].get("publishing") is True)
ada, ada_handle = signup("Ada")
ben, ben_handle = signup("Ben")
seeded = call("GET", "/api/explore?tab=new&limit=60")[1]["posts"]
sample = seeded[0]
shared, face, loose = (picture(ada, p) for p in ("zanzibar lantern", "zanzibar face", "zanzibar loose file"))
s, out = call("POST", "/api/community/posts", {"assetId": shared, "title": "Zanzibar lantern", "allowRecreate": True}, ada)
check("open: publishing works", s == 200, out)
post = out["post"]["id"]
call("PATCH", "/api/account/profile", {"bio": "Paints lanterns", "avatarAssetId": face}, ada)
call("PATCH", f"/api/assets/{loose}", {"isPublic": True}, ada)
s, out = call("POST", f"/api/community/posts/{sample['id']}/comments", {"body": "zanzibar comment"}, ada)
check("open: commenting works", s == 200, out)
call("POST", f"/api/community/posts/{post}/comments", {"body": "zanzibar reply"}, ben)
call("POST", f"/api/profiles/{ada_handle}/follow", None, ben)
contest = next(c for c in call("GET", "/api/community/contests")[1]["contests"] if c["canEnter"] and c["kind"] in (None, "image"))
s, out = call("POST", f"/api/community/contests/{contest['slug']}/entries", {"postId": post}, ada)
check("open: entering a contest works", s == 200, out)


def seen(cookie):
    """Everything another person can read about Ada, as name -> visible."""
    def ok(path):
        return call("GET", path, cookie=cookie)[0] == 200

    def has(path, word="anzibar"):
        return word in json.dumps(call("GET", path, cookie=cookie)[1])

    return {
        "the feed": has("/api/explore?tab=new&limit=60"),
        "the post": ok(f"/api/community/posts/{post}"),
        "its comments": ok(f"/api/community/posts/{post}/comments"),
        "how it was made": ok(f"/api/community/posts/{post}/recreate"),
        "her comment on another post": has(f"/api/community/posts/{sample['id']}/comments?limit=100"),
        "the contest entry": has(f"/api/community/contests/{contest['slug']}/entries?sort=new"),
        "her profile": ok(f"/api/profiles/{ada_handle}"),
        "her posts": ok(f"/api/profiles/{ada_handle}/posts"),
        "her followers": ok(f"/api/profiles/{ada_handle}/followers"),
        "the published file": ok(f"/api/assets/{shared}/file"),
        "a public file without a post": ok(f"/api/assets/{loose}/file"),
        "her profile picture": ok(f"/api/assets/{face}/file"),
        "site search": call("GET", "/api/search?q=zanzibar", cookie=cookie)[1]["total"] > 0,
    }


def counts(cookie=None):
    c = call("GET", f"/api/community/contests/{contest['slug']}", cookie=cookie)[1]["contest"]
    p = call("GET", f"/api/community/posts/{sample['id']}", cookie=cookie)[1]["post"]
    return c["entries"], p["counts"]["comments"]


for who, cookie in (("signed out", None), ("another member", ben)):
    missing = [k for k, v in seen(cookie).items() if not v]
    check(f"open: {who} sees all of it", not missing, missing)
open_counts = counts()
notices = call("GET", "/api/notifications", cookie=ada)[1]
check("open: Ada is told who commented and followed", "Ben" in json.dumps(notices), notices)
stop(proc)

# 2. Closed, over the same data.
proc = boot(KINEFLARE_PUBLISHING="off")
assert wait_up(proc), open(f"{DATA}.log").read()[-800:]
check("closed: the site says so", call("GET", "/api/site")[1].get("publishing") is False)
for who, cookie in (("signed out", None), ("another member", ben)):
    visible = [k for k, v in seen(cookie).items() if v]
    check(f"closed: {who} sees none of it", not visible, visible)
check("closed: the counts leave hidden work out", counts() == (open_counts[0] - 1, open_counts[1] - 1), (open_counts, counts()))
check("closed: no notice names another member", "Ben" not in json.dumps(call("GET", "/api/notifications", cookie=ada)[1]))
still = call("GET", "/api/explore?tab=new&limit=60")[1]["posts"]
check("closed: the seeded community stays readable", {p["id"] for p in still} == {p["id"] for p in seeded} - {post}, len(still))
check("closed: a seeded file and profile open", call("GET", f"/api/assets/{sample['media']['assetId']}/file")[0] == 200 and call("GET", f"/api/profiles/{sample['author']['handle']}")[0] == 200)
check("closed: Ada still opens her own files", all(call("GET", f"/api/assets/{a}/file", cookie=ada)[0] == 200 for a in (shared, face, loose)))
check("closed: Ada still opens her own profile", call("GET", f"/api/profiles/{ada_handle}", cookie=ada)[0] == 200)
check("closed: no contest can be entered", not any(c["canEnter"] for c in call("GET", "/api/community/contests")[1]["contests"]))

for name, method, path, body in (
    ("publish a file that exists", "POST", "/api/community/posts", {"assetId": face}),
    ("publish a file that does not", "POST", "/api/community/posts", {"assetId": "ast_none"}),
    ("edit a post", "PATCH", f"/api/community/posts/{post}", {"title": "New"}),
    ("edit a post that does not exist", "PATCH", "/api/community/posts/none", {"title": "New"}),
    ("comment", "POST", f"/api/community/posts/{sample['id']}/comments", {"body": "hi"}),
    ("comment on nothing", "POST", "/api/community/posts/none/comments", {"body": "hi"}),
    ("enter a contest", "POST", f"/api/community/contests/{contest['slug']}/entries", {"postId": post}),
    ("enter no contest", "POST", "/api/community/contests/none/entries", {"postId": "none"}),
    ("make a file public", "PATCH", f"/api/assets/{face}", {"isPublic": True}),
    ("make no file public", "PATCH", "/api/assets/ast_none", {"isPublic": True}),
    ("follow a member", "POST", f"/api/profiles/{sample['author']['handle']}/follow", None),
    ("follow nobody", "POST", "/api/profiles/none/follow", None),
    ("make new work public by default", "PATCH", "/api/account/preferences", {"defaultPrivacy": "public"}),
):
    s, out = call(method, path, body, ada)
    check(f"closed: cannot {name}", s == 403 and out.get("error", {}).get("code") == "publishing_closed", (s, out))
check("closed: taking a file back still works", call("PATCH", f"/api/assets/{loose}", {"isPublic": False}, ada)[0] == 200)
stop(proc)

# 3. Open again: everything returns, except the file Ada took back.
proc = boot(KINEFLARE_PUBLISHING="on")
assert wait_up(proc), open(f"{DATA}.log").read()[-800:]
gone = [k for k, v in seen(None).items() if not v]
check("open again: everything comes back but the file she took back", gone == ["a public file without a post"], gone)
check("open again: the counts are back", counts() == open_counts, (open_counts, counts()))
stop(proc)

# 4. A public server that says nothing about publishing keeps it closed.
proc = boot(KINEFLARE_PUBLIC="1", KINEFLARE_ORIGIN="https://kineflare.example", COOKIE_SECURE="1", KINEFLARE_DEMO_BILLING="0", KINEFLARE_CONTACT_EMAIL="help@example.com", KINEFLARE_OPERATOR="Example Operator")
check("public, unset: the server starts", wait_up(proc), open(f"{DATA}.log").read()[-400:])
check("public, unset: publishing is closed", call("GET", "/api/site")[1].get("publishing") is False)
stop(proc)

print(f"\n{sum(results)}/{len(results)} passed")
sys.exit(0 if all(results) else 1)
