"""Helpers for tests that start their own server: requests, start, stop. Not a test itself."""
import atexit
import json
import os
import re
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request

APP, DATA, PORT = sys.argv[1:4] if len(sys.argv) > 3 else ("", "", "0")
BASE = f"http://127.0.0.1:{PORT}"
LOG = f"{DATA}.log"
results = []


def check(name, ok, detail=None):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if not ok and detail is not None else ""), flush=True)


def finish():
    print(f"\n{sum(results)}/{len(results)} passed")
    sys.exit(0 if results and all(results) else 1)


def call(method, path, body=None, cookie=None, key=None):
    """Answers (status, parsed JSON). The session cookie, if one was set, is under `_cookie`."""
    req = urllib.request.Request(BASE + path, method=method, data=json.dumps(body).encode() if body is not None else None)
    if body is not None:
        req.add_header("Content-Type", "application/json")
    if cookie:
        req.add_header("Cookie", cookie)
    if key:
        req.add_header("Authorization", f"Bearer {key}")
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            raw, status, hdrs = res.read(), res.status, res.headers
    except urllib.error.HTTPError as err:
        raw, status, hdrs = err.read(), err.code, err.headers
    try:
        out = json.loads(raw)
    except ValueError:
        out = {}
    out["_cookie"] = "; ".join(c.split(";")[0] for c in hdrs.get_all("Set-Cookie") or [])
    return status, out


def code(answer):
    return (answer[0], (answer[1].get("error") or {}).get("code"))


def boot(**extra):
    with open(LOG, "wb") as log:
        proc = subprocess.Popen(["node", "node_modules/next/dist/bin/next", "start", "-p", PORT], cwd=APP, env={**os.environ, "KINEFLARE_DATA_DIR": DATA, **extra},
                                stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
    atexit.register(stop, proc)  # a test that breaks half way must not leave its server on the port
    return proc


def log_text():
    with open(LOG, encoding="utf-8", errors="replace") as f:
        return f.read()


def started(proc):
    for _ in range(240):
        if proc.poll() is not None:
            raise SystemExit(f"the server stopped: {log_text()[-1500:]}")
        try:
            urllib.request.urlopen(BASE + "/api/health", timeout=2).read()
            return proc
        except OSError:
            time.sleep(0.25)
    raise SystemExit("the server did not answer")


def stop(proc):
    if proc.poll() is None:
        os.killpg(proc.pid, signal.SIGTERM)
        try:
            proc.wait(timeout=20)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait()


def refuses(name, needle, **extra):
    """The server must stop by itself with exit code 1 and say why."""
    proc = boot(**extra)
    try:
        proc.wait(timeout=60)
    except subprocess.TimeoutExpired:
        pass
    check(f"refuses to start: {name}", proc.returncode == 1 and needle in log_text(), (proc.returncode, log_text()[-400:]))
    stop(proc)


def admin(*args):
    """Runs the operator's tool as an operator does. Answers (exit code, what it printed)."""
    env = {**os.environ, "KINEFLARE_DATA_DIR": DATA, "KINEFLARE_ORIGIN": BASE, "NODE_NO_WARNINGS": "1"}
    out = subprocess.run(["node", "scripts/admin.mjs", *args], cwd=APP, env=env, capture_output=True, text=True, timeout=60)
    return out.returncode, out.stdout + out.stderr


def link_code(text):
    return re.search(r"[?&](?:invite|code)=([\w-]+)", text)[1]


def person(name, **extra):
    return {"email": f"{name.lower()}@example.com", "password": "long-password-123", "name": name, **extra}


def signup(name, **extra):
    s, out = call("POST", "/api/auth/signup", person(name, **extra))
    if s != 200:
        raise SystemExit(f"could not sign {name} up: {s} {out}")
    return out["_cookie"]


def job_done(cookie, body):
    s, out = call("POST", "/api/jobs", body, cookie)
    if s != 200:
        raise SystemExit(f"could not start a job: {s} {out}")
    for _ in range(120):
        job = call("GET", f"/api/jobs/{out['jobs'][0]['id']}", cookie=cookie)[1]["job"]
        if job["status"] in ("succeeded", "failed"):
            return job
        time.sleep(0.5)
    raise SystemExit("a job never finished")


# The settings a public server needs. TREG_BASE_URL is set by each test that goes live.
PUBLIC = dict(KINEFLARE_PUBLIC="1", KINEFLARE_ORIGIN="https://kineflare.example", COOKIE_SECURE="1", KINEFLARE_DEMO_BILLING="0",
              KINEFLARE_CONTACT_EMAIL="help@example.com", KINEFLARE_OPERATOR="Example Operator")
LIVE = dict(TREG_MODE="live", TREG_TOKEN="made-up", TREG_DAILY_BUDGET_USD="50", KINEFLARE_ACCOUNT_DAILY_USD="1")
