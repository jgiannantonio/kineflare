"""The daily cap on each account: KINEFLARE_ACCOUNT_DAILY_USD, on every path that spends.

Runner: own-server. `python3 tests/run.py tests/spending.py`. "Live" here is a made-up token and
a gateway on this machine that takes a call and never answers, so jobs stay in progress and
nothing can be spent.
"""
import os
import pathlib
import re
import sqlite3
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from lib.own_server import APP, DATA, LIVE, PUBLIC, boot, call, check, code, finish, job_done, refuses, signup, started, stop

hits = []


class Gateway(BaseHTTPRequestHandler):
    def do_POST(self):
        hits.append(self.path)
        time.sleep(600)

    do_GET = do_POST

    def log_message(self, *_):
        pass


gateway = ThreadingHTTPServer(("127.0.0.1", 0), Gateway)
gateway.daemon_threads = True
threading.Thread(target=gateway.serve_forever, daemon=True).start()
LIVE = {**LIVE, "TREG_BASE_URL": f"http://127.0.0.1:{gateway.server_port}"}

# Nothing else in the code may start a job or call the gateway. extract.ts only picks up the file of
# a job the worker has already run, from an endpoint that is free.
source = {p: p.read_text() for p in pathlib.Path(APP, "src").rglob("*.ts*")}
where = lambda pattern: sorted(str(p.relative_to(APP)) for p, text in source.items() if re.search(pattern, text))
check("only submitJobs writes a job", where(r"INSERT INTO jobs") == ["src/server/jobs.ts"], where(r"INSERT INTO jobs"))
check("only the worker calls the gateway", where(r"\btregCall\(") == ["src/server/extract.ts", "src/server/treg.ts", "src/server/worker.ts"], where(r"\btregCall\("))

refuses("public and live without an account cap", "KINEFLARE_ACCOUNT_DAILY_USD must be set", **{**PUBLIC, **LIVE, "KINEFLARE_ACCOUNT_DAILY_USD": ""})
for bad in ("0", "-1", "1 USD"):
    refuses(f"an account cap of {bad!r}", "KINEFLARE_ACCOUNT_DAILY_USD must be a positive number", **{**LIVE, "KINEFLARE_ACCOUNT_DAILY_USD": bad})
refuses("public with SUPER_MODE=live", "SUPER_MODE=live and SUPER_ENGINE=hermes must be off", **PUBLIC, SUPER_MODE="live")
refuses("public with SUPER_ENGINE=hermes", "SUPER_MODE=live and SUPER_ENGINE=hermes must be off", **PUBLIC, SUPER_ENGINE=" Hermes ")

IMAGE = {"modelId": "flux-schnell", "prompt": "a quiet harbour"}

# In mock mode there is no cap, however small the setting: nothing costs anything.
proc = started(boot(KINEFLARE_ACCOUNT_DAILY_USD="0.000001"))
ada, ben, cat = signup("Ada"), signup("Ben"), signup("Cat")
job = job_done(ada, IMAGE)
picture = job["assets"][0]["id"]
check("mock: a tiny cap stops nothing", job["status"] == "succeeded", job)
key = call("POST", "/api/developer/keys", {"name": "Main", "scopes": ["read", "generate"]}, ada)[1]["secret"]
db = sqlite3.connect(os.path.join(DATA, "kineflare.db"), timeout=10)
usd = db.execute("SELECT est_usd FROM jobs").fetchone()[0]
stop(proc)

# A cap below the price of one picture: every way to spend must answer the same.
jobs = lambda: db.execute("SELECT COUNT(*) FROM jobs").fetchone()[0]
before = jobs()
proc = started(boot(**{**LIVE, "KINEFLARE_ACCOUNT_DAILY_USD": f"{usd / 2:.8f}"}))
refused = (429, "daily_limit")
check("a live server does not call itself a demo", call("GET", "/api/site")[1].get("demo") is False)
check("a sample made earlier stays marked", call("GET", f"/api/v1/files/{picture}", key=key)[1].get("file", {}).get("sample") is True, call("GET", f"/api/v1/files/{picture}", key=key))
check("a live price does not promise a sample", call("POST", "/api/v1/quote", IMAGE, key=key)[1].get("sample") is False, call("POST", "/api/v1/quote", IMAGE, key=key))
check("web: refused", code(call("POST", "/api/jobs", IMAGE, ada)) == refused)
check("API: refused", code(call("POST", "/api/v1/generations", IMAGE, key=key)) == refused, call("POST", "/api/v1/generations", IMAGE, key=key))
mcp = call("POST", "/api/mcp", {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "generate", "arguments": IMAGE}}, key=key)
check("MCP: refused", mcp[1].get("result", {}).get("isError") is True and "daily_limit" in str(mcp), mcp)
check("Apps: refused", code(call("POST", "/api/apps/restyle/run", {"inputs": {"photo": [picture]}, "consent": True}, ada)) == refused)

project = call("POST", "/api/cinema/projects", {"title": "Harbour"}, ada)[1]["project"]["id"]
scene = call("GET", f"/api/cinema/projects/{project}", cookie=ada)[1]["scenes"][0]["id"]
shot = call("POST", f"/api/cinema/scenes/{scene}/shots", {"action": "The sea", "duration": 4}, ada)[1]["shot"]["id"]
check("Cinema: refused", code(call("POST", f"/api/cinema/shots/{shot}/takes", {"mode": "still", "consent": True}, ada)) == refused)
call("POST", f"/api/cinema/projects/{project}/batch", {"consent": True}, ada)

product = call("POST", "/api/ads/products", {"name": "Candle", "description": "A soy candle", "imageIds": [picture]}, ada)[1]["product"]["id"]
campaign = call("POST", "/api/ads/campaigns", {"name": "Autumn", "productId": product, "formats": ["hero-shot"], "variations": 1}, ada)[1]["campaign"]["id"]
call("POST", f"/api/ads/campaigns/{campaign}/run", {"consent": True}, ada)

chat = call("POST", "/api/super/chats", {}, ada)[1]["chat"]["id"]
s, out = call("POST", f"/api/super/chats/{chat}/messages", {"text": "generate an image of a red fox", "mode": "auto"}, ada)
check("Supercomputer: the message is taken", s == 200, out)
said = ""
for _ in range(80):
    said = str(call("GET", f"/api/super/chats/{chat}/rows?after=0", cookie=ada)[1])
    if "24 hours" in said:
        break
    time.sleep(0.25)
check("Supercomputer: refused", "24 hours" in said, said[-600:])
time.sleep(3)  # the Ads and Cinema feeders look every second or two
check("no path wrote a job", jobs() == before, db.execute("SELECT surface, status FROM jobs").fetchall())
check("nothing reached the gateway", not hits, hits)
stop(proc)

# Room for two and a half pictures, and six requests at once.
proc = started(boot(**{**LIVE, "KINEFLARE_ACCOUNT_DAILY_USD": f"{usd * 2.5:.8f}", "TREG_DAILY_BUDGET_USD": f"{usd * 3.5:.8f}"}))


def at_once(n, cookie):
    answers = []
    threads = [threading.Thread(target=lambda: answers.append(code(call("POST", "/api/jobs", IMAGE, cookie)))) for _ in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    return sorted(answers, key=str)


got = at_once(6, ben)
check("six requests at once: two fit, four do not", got == [(200, None)] * 2 + [refused] * 4, got)
check("another account still has its own room", code(call("POST", "/api/jobs", IMAGE, cat)) == (200, None))
check("the server's own cap still holds", code(call("POST", "/api/jobs", IMAGE, cat)) == (503, "model_unavailable"))
s, out = call("DELETE", "/api/account", {"password": "password123", "confirm": "DELETE"}, ben)
check("Ben deletes his account", s == 200, out)
check("what a deleted account spent still counts", code(call("POST", "/api/jobs", IMAGE, cat)) == (503, "model_unavailable"))
stop(proc)
finish()
