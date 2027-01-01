"""Permission for faces and voices: nothing that uses a file starts before the person confirmed it.

Runner: own-server. `python3 tests/run.py tests/consent.py`. Covers every media slot of every
model that can be used, read from the server, and each way in: web, apps, cinema, REST and MCP.
(Supercomputer: tests/super_hermes.py. The window people see: tests/ui/consent.mjs.)
"""
import sqlite3
import time

from lib.own_server import DATA, boot, call, check, code, finish, job_done, signup, started, stop

REFUSED = (400, "consent_required")


def sql(query, *args):
    db = sqlite3.connect(f"{DATA}/kineflare.db", timeout=10)
    try:
        with db:
            return db.execute(query, args).fetchall()
    finally:
        db.close()


server = started(boot())
ada = signup("Ada")
sql("INSERT INTO ledger (user_id, kind, amount, created_at) SELECT id, 'grant', 100000000, 0 FROM users WHERE email = 'ada@example.com'")
s, out = call("POST", "/api/developer/keys", {"name": "test", "scopes": ["read", "generate"]}, ada)
key = out.get("token") or out.get("secret") or (out.get("key") or {}).get("token")
check("setup: an API key", s in (200, 201) and key, (s, list(out)))
picture = job_done(ada, {"modelId": "flux-schnell", "prompt": "a face", "count": 1})
sound = job_done(ada, {"modelId": "fish-s2.1-pro", "prompt": "Hello there."})
file = {"image": picture["assets"][0]["id"], "audio": sound["assets"][0]["id"]}
check("text alone needs no permission, and says so", picture["consentAt"] is None and sound["consentAt"] is None)
jobs = lambda: sql("SELECT COUNT(*) FROM jobs")[0][0]
balance = lambda: call("GET", "/api/auth/me", cookie=ada)[1]["balance"]


def finished(ids):
    for _ in range(120):
        found = [call("GET", f"/api/jobs/{i}", cookie=ada)[1]["job"] for i in ids]
        if all(j["status"] in ("succeeded", "failed") for j in found):
            return found
        time.sleep(0.5)
    raise SystemExit("a job never finished")


# --- every slot of every model --------------------------------------------------------
listed = [m["id"] for m in call("GET", "/api/v1/models?available=1", key=key)[1]["models"] if m["status"] == "available"]
detail = [call("GET", f"/api/v1/models/{i}", key=key)[1] for i in listed]
models = [d.get("model", d) for d in detail]
with_slots = [m for m in models if m["slots"]]
check("there are models that take files", len(with_slots) > 10, len(with_slots))
start, before, tried, wrong = balance(), jobs(), 0, []
for m in with_slots:
    for slot in m["slots"]:
        # The slot itself, the ones the model cannot do without, and the ones this one waits for.
        needs = [x["id"] for x in m["slots"] if x["min"] > 0] + [k[5:] for k in (slot.get("when") or {}) if k.startswith("slot:")]
        fill = {x["id"]: [file[x["accept"][0]]] for x in m["slots"] if x["id"] == slot["id"] or x["id"] in needs}
        draft = {"modelId": m["id"], "prompt": "Say hello", "inputs": fill}
        for consent in ({}, {"consent": False}, {"consent": "true"}, {"consent": 1}):
            tried += 1
            got = code(call("POST", "/api/jobs", {**draft, **consent}, ada))
            if got != REFUSED:
                wrong.append((m["id"], slot["id"], consent, got))
check(f"web: {sum(len(m['slots']) for m in with_slots)} slots of {len(with_slots)} models, {tried} tries without a clear yes, all refused", wrong == [], wrong)
check("web: nothing was queued and nothing was paid", (jobs(), balance()) == (before, start), (jobs() - before, start - balance()))
for m in with_slots:
    fill = {x["id"]: [file[x["accept"][0]]] for x in m["slots"]}
    t = int(time.time() * 1000)
    s, out = call("POST", "/api/jobs", {"modelId": m["id"], "prompt": "Say hello", "inputs": fill, "consent": True}, ada)
    if s != 200 or not all(j["consentAt"] and j["consentAt"] >= t - 1000 for j in out["jobs"]):
        wrong.append((m["id"], s, out.get("error")))
        continue
    finished([j["id"] for j in out["jobs"]])
check("web: with a yes each of them starts, and the time is kept with the job", wrong == [], wrong)
s, out = call("POST", "/api/jobs", {"modelId": "nano-banana-2", "prompt": "a boat", "consent": True}, ada)
check("a yes without files stores nothing", s == 200 and out["jobs"][0]["consentAt"] is None, s)
finished([out["jobs"][0]["id"]])
s, out = call("POST", "/api/jobs", {"modelId": "flux-schnell", "prompt": "a boat", "inputs": {"refs": [file["image"]]}}, ada)
check("a file the model does not take is dropped, so it needs no yes", s == 200 and out["jobs"][0]["inputs"] == {}, (s, out.get("error")))
finished([out["jobs"][0]["id"]])

# --- REST and MCP ---------------------------------------------------------------------
draft = {"modelId": "nano-banana-2", "prompt": "in the snow", "inputs": {"refs": [file["image"]]}}
check("REST: refused", code(call("POST", "/api/v1/generations", draft, key=key)) == REFUSED)
s, out = call("POST", "/api/v1/generations", {**draft, "consent": True}, key=key)
check("REST: with a yes it starts", s == 201 and out["generations"][0]["consentAt"], (s, out.get("error")))
finished([out["generations"][0]["id"]])


def mcp(method, params):
    return call("POST", "/api/mcp", {"jsonrpc": "2.0", "id": 1, "method": method, "params": params}, key=key)[1].get("result", {})


tool = next(t for t in mcp("tools/list", {})["tools"] if t["name"] == "generate")
check("MCP: the tool tells the agent to ask the user", "Never decide this yourself" in tool["inputSchema"]["properties"]["consent"]["description"])
before = jobs()
out = mcp("tools/call", {"name": "generate", "arguments": draft})
check("MCP: refused", out.get("isError") and "permission" in str(out) and jobs() == before, out)
out = mcp("tools/call", {"name": "generate", "arguments": {**draft, "consent": True}})
check("MCP: with a yes it starts", not out.get("isError") and out["structuredContent"]["generations"][0]["consentAt"], out)
finished([out["structuredContent"]["generations"][0]["id"]])
names = call("GET", "/api/v1/openapi.json")[1]
check("the API description has the field", '"consent"' in __import__("json").dumps(names))

# --- apps -----------------------------------------------------------------------------
run = {"fields": {}, "inputs": {"photo": [file["image"]]}}
check("apps: refused", code(call("POST", "/api/apps/restyle/run", run, ada)) == REFUSED)
s, out = call("POST", "/api/apps/restyle/run", {**run, "consent": True}, ada)
check("apps: with a yes it starts", s == 200 and out["run"]["jobs"][0]["consentAt"], (s, out.get("error")))
finished([j["id"] for j in out["run"]["jobs"]])

# --- cinema ---------------------------------------------------------------------------
pid = call("POST", "/api/cinema/projects", {"title": "Keeper", "aspect": "16:9"}, ada)[1]["project"]["id"]
scene = call("GET", f"/api/cinema/projects/{pid}", cookie=ada)[1]["scenes"][0]["id"]
other = job_done(ada, {"modelId": "flux-schnell", "prompt": "another face", "count": 1})["assets"][0]["id"]
cast = [call("POST", f"/api/cinema/projects/{pid}/elements", {"kind": "character", "name": n, "refAssetIds": [f]}, ada)[1]["element"]["id"] for n, f in (("Ada", file["image"]), ("Ben", other))]
shots = [call("POST", f"/api/cinema/scenes/{scene}/shots", {"action": f"Ada looks out, {i}", "castIds": [cast[0]]}, ada)[1]["shot"]["id"] for i in range(8)]
check("cinema: a take with the face of somebody in the cast is refused", code(call("POST", f"/api/cinema/shots/{shots[0]}/takes", {"mode": "still"}, ada)) == REFUSED)
check("cinema: so are all missing stills at once", code(call("POST", f"/api/cinema/projects/{pid}/batch", {}, ada)) == REFUSED)
s, out = call("POST", f"/api/cinema/projects/{pid}/batch", {"consent": True}, ada)
check("cinema: with a yes they start", s == 200 and out["batch"]["counts"]["waiting"] > 0, (s, out))
s2, _ = call("PATCH", f"/api/cinema/shots/{shots[-1]}", {"castIds": cast}, ada)
batch = out["batch"]["id"]
for _ in range(120):
    b = call("GET", f"/api/cinema/batches/{batch}", cookie=ada)[1]["batch"]
    if b["status"] == "done" and b["counts"]["finished"] + b["counts"]["failed"] == b["counts"]["total"]:
        break
    time.sleep(0.5)
last = next(i for i in b["items"] if i["shotId"] == shots[-1])
check("cinema: a face added afterwards is not covered by that yes", s2 == 200 and b["counts"]["finished"] == 7 and last["status"] == "failed" and "permission" in last["error"], (s2, b["counts"], last))
stored = sql("SELECT COUNT(*) FROM jobs WHERE surface = 'cinema' AND consent_at IS NOT NULL")[0][0]
check("cinema: each job of it keeps the time", stored == 7, stored)
check("nowhere is there a job with files and no yes", sql("SELECT COUNT(*) FROM jobs WHERE inputs != '{}' AND consent_at IS NULL")[0][0] == 0)
stop(server)
finish()
