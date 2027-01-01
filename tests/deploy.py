"""deploy/start.sh and deploy/stop.sh: "started" only when it is true, and nothing left after a stop.

Runner: own-server. `python3 tests/run.py tests/deploy.py` calls this file as
`deploy.py <app-root> <data-dir> <port>`. The scripts run in a folder of their own, so a server that
somebody runs from deploy/ is left alone, with a small stand-in for the app that can be slow, die or
answer with an error.
"""
import os
import shutil
import signal
import subprocess
import time
import urllib.error
import urllib.request

from lib.own_server import APP, BASE, DATA, PORT, check, finish

HOME = os.path.join(os.path.dirname(DATA), "app")
RUN = os.path.join(HOME, "deploy", "run")
STAND_IN = """
const { spawn } = require("node:child_process");
const { writeFileSync } = require("node:fs");
const arg = (name) => process.argv[process.argv.indexOf(name) + 1];
const helper = spawn("sleep", ["300"], { stdio: "ignore" });
writeFileSync(process.env.KINEFLARE_DATA_DIR + ".helper", String(helper.pid));
if (process.env.STAND_IN === "dies") {
  setTimeout(() => { console.error("the reason it died"); helper.kill(); process.exit(1); }, 700);
} else {
  const server = require("node:http").createServer((req, res) => {
    res.statusCode = process.env.STAND_IN === "broken" ? 500 : 200;
    res.end(arg("-H"));
  });
  server.on("error", (e) => { console.error(e.code); helper.kill(); process.exit(1); });
  setTimeout(() => server.listen(Number(arg("-p")), arg("-H")), 2000);
}
"""


def script(name, *args, **env):
    began = time.time()
    out = subprocess.run(["bash", os.path.join(HOME, "deploy", name), *args], env={**os.environ, "PORT": PORT, **env}, capture_output=True, text=True, timeout=120)
    return out.returncode, out.stdout + out.stderr, time.time() - began


def answers():
    try:
        with urllib.request.urlopen(BASE + "/api/health", timeout=2) as res:
            return res.read().decode()
    except urllib.error.HTTPError as err:
        return err.code
    except OSError:
        return None


def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def number(name):
    with open(os.path.join(RUN, name), encoding="utf-8") as f:
        return int(f.read())


def behave(how):
    with open(os.path.join(RUN, "env"), "w", encoding="utf-8") as f:
        f.write(f"STAND_IN={how}\n")


os.makedirs(os.path.join(HOME, ".next"))
os.makedirs(RUN)
os.makedirs(os.path.join(HOME, "node_modules", "next", "dist", "bin"))
for name in ("start.sh", "stop.sh", "detach.sh"):
    shutil.copy(os.path.join(APP, "deploy", name), os.path.join(HOME, "deploy", name))
with open(os.path.join(HOME, "node_modules", "next", "dist", "bin", "next"), "w", encoding="utf-8") as f:
    f.write(STAND_IN)

taken = None
try:
    behave("slow")
    s, out, took = script("start.sh", "mock")
    now = answers()
    check("start: waits for a slow server, and says started when it answers", s == 0 and "started, pid" in out and took >= 2 and now is not None, (s, out, took, now))
    check("start: listens on this machine only, unless told otherwise", now == "127.0.0.1", now)
    pid, helper = number("server.pid"), number("data.helper")
    check("start: the server has a session of its own, so it outlives the terminal", os.getsid(pid) == pid and os.getsid(helper) == pid)
    s, out, _ = script("stop.sh")
    time.sleep(0.3)
    check("stop: ends the server and what it started", s == 0 and f"stopped pid {pid}" in out and answers() is None and not alive(pid) and not alive(helper), (s, out))
    check("stop: a second time is harmless", script("stop.sh")[0] == 0)

    behave("dies")
    s, out, _ = script("start.sh", "mock")
    check("start: a server that dies is not called started, and the reason is shown", s != 0 and "started, pid" not in out and "the reason it died" in out, (s, out))
    check("start: and leaves no pid behind", not os.path.exists(os.path.join(RUN, "server.pid")))

    behave("broken")
    s, out, _ = script("start.sh", "mock")
    check("start: a server that answers with errors is not called started", s != 0 and "started, pid" not in out and "500" in out, (s, out))
    check("start: and stop still ends it", f"stopped pid {number('server.pid')}" in script("stop.sh")[1] and answers() is None)

    # Another server already answers on the port. Ours cannot run there, whatever answers.
    taken = subprocess.Popen(["python3", "-m", "http.server", PORT, "--bind", "127.0.0.1"], cwd=RUN, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        if answers() is not None:
            break
        time.sleep(0.1)
    behave("slow")
    s, out, _ = script("start.sh", "mock")
    check("start: another server on the port is not taken for ours", s != 0 and "started, pid" not in out and PORT in out, (s, out))
    check("start: and the other server is left alone", taken.poll() is None and answers() is not None)
finally:
    if taken:
        taken.send_signal(signal.SIGTERM)
        taken.wait(timeout=10)
    script("stop.sh")

finish()
