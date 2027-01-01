"""A job of a suspended person is not sent to the gateway again.

Runner: own-server. `python3 tests/run.py tests/suspended_job.py`. "Live" here is a made-up token and
a gateway on this machine that takes a call, holds it until the test says so, and hangs up without an answer.
"""
import sqlite3
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from lib.own_server import DATA, LIVE, admin, boot, call, check, finish, signup, started, stop

calls = []  # whose prompt it was, for every call that came in
let_go = threading.Event()


class Gateway(BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"])).decode()
        calls.append(next((name for name in ("ada", "ben", "cat") if f'"{name}"' in body), body))
        let_go.wait(60)
        self.close_connection = True  # and no answer

    def log_message(self, *_):
        pass


gateway = ThreadingHTTPServer(("127.0.0.1", 0), Gateway)
gateway.daemon_threads = True
threading.Thread(target=gateway.serve_forever, daemon=True).start()


def until(test, seconds=20.0):
    end = time.time() + seconds
    while time.time() < end and not test():
        time.sleep(0.1)
    return bool(test())


server = started(boot(**{**LIVE, "TREG_BASE_URL": f"http://127.0.0.1:{gateway.server_port}"}))
ada, ben, cat = signup("Ada"), signup("Ben"), signup("Cat")
db = sqlite3.connect(f"{DATA}/kineflare.db", timeout=10, isolation_level=None)
person = lambda name: db.execute("SELECT id FROM users WHERE email = ?", (f"{name}@example.com",)).fetchone()[0]
balance = lambda name: db.execute("SELECT SUM(amount) FROM ledger WHERE user_id = ?", (person(name),)).fetchone()[0]
job = lambda name: db.execute("SELECT status, attempts, error_code FROM jobs WHERE user_id = ?", (person(name),)).fetchone()
before = balance("ben")


def press(cookie, prompt):
    s, out = call("POST", "/api/jobs", {"modelId": "flux-schnell", "prompt": prompt}, cookie)
    if s != 200:
        raise SystemExit(f"could not start a job: {s} {out}")


press(ada, "ada")
press(ben, "ben")
check("both jobs are at the gateway", until(lambda: sorted(calls) == ["ada", "ben"]), calls)
c, out = admin("suspend", "ben@example.com")
check("Ben is suspended while his job runs", c == 0 and job("ben")[0] == "running", (out, job("ben")))
let_go.set()

# Ada is the measure: once her job was sent twice more, Ben's would have been too.
check("a job that got no answer is sent again", until(lambda: calls.count("ada") >= 3, 40), calls)
check("but not for a suspended person", calls.count("ben") == 1, calls)
check("the job is over, and says why", job("ben")[0] == "failed" and job("ben")[2] == "suspended", job("ben"))
check("and the credits are back", balance("ben") == before, (before, balance("ben")))

# Waiting in line, and suspended without the tool: the worker looks for itself.
db.execute("BEGIN IMMEDIATE")
db.execute("UPDATE users SET suspended_at = ? WHERE id = ?", (int(time.time() * 1000), person("cat")))
db.execute("""INSERT INTO jobs (id, user_id, kind, surface, model_id, status, prompt, endpoint, request, cost, created_at)
              SELECT 'job_waiting', ?, kind, surface, model_id, 'queued', 'cat', endpoint, replace(request, 'ben', 'cat'), 700, created_at FROM jobs WHERE user_id = ?""", (person("cat"), person("ben")))
db.execute("INSERT INTO ledger (user_id, kind, amount, job_id, created_at) VALUES (?, 'hold', -700, 'job_waiting', ?)", (person("cat"), int(time.time() * 1000)))
held = balance("cat")
db.execute("COMMIT")
check("a waiting job of a suspended person ends", until(lambda: job("cat")[0] == "failed"), job("cat"))
check("it never reached the gateway, and its credits are back", "cat" not in calls and balance("cat") == held + 700, (calls, held, balance("cat")))
stop(server)
finish()
