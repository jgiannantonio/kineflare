"""Billing months for every start day. Usage: account_months.py <app-root> <data-dir> <port>

Runner: own-server. It needs no server: it calls the calendar code directly, because the days that
matter (plans started on the 29th to the 31st) cannot be reached through the API on any given date.
"""
import json
import os
import subprocess
import sys

APP = sys.argv[1]
results = []


def check(name, ok, detail=""):
    ok = bool(ok)
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))


# For every start day in 2027 and 2028 (a leap year), visit each day of a yearly and a monthly
# period and collect the distinct credit months: each one is one grant.
SCRIPT = """
import { addMonths, creditWindow } from "./src/server/account/months.ts";
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const months = (start, n) => {
  const end = addMonths(start, n);
  const seen = new Map();
  let inside = true;
  for (let now = start; now < end; now += DAY) {
    const w = creditWindow(start, end, now);
    seen.set(w.start, w.end);
    if (now < w.start || now >= w.end) inside = false;
  }
  const list = [...seen];
  const joined = list[0][0] === start && list.at(-1)[1] === end && list.every(([, e], i) => i === list.length - 1 || e === list[i + 1][0]);
  return { start: iso(start), count: list.length, inside, joined, starts: list.map(([s]) => iso(s)) };
};
const out = { year: [], month: [], jan31: months(Date.UTC(2027, 0, 31), 12).starts };
for (let start = Date.UTC(2027, 0, 1); start < Date.UTC(2029, 0, 1); start += DAY) {
  for (const [name, n] of [["year", 12], ["month", 1]]) {
    const { starts, ...rest } = months(start, n);
    out[name].push(rest);
  }
}
console.log(JSON.stringify(out));
"""
tsx = os.path.join(APP, "node_modules", ".bin", "tsx")
ran = subprocess.run([tsx, "--input-type=module", "-e", SCRIPT], cwd=APP, capture_output=True, text=True, timeout=120)
if ran.returncode != 0:
    print(ran.stderr[-2000:])
    sys.exit(1)
out = json.loads(ran.stdout)

wrong = [f"{p['start']} has {p['count']}" for p in out["year"] if p["count"] != 12]
check("a yearly plan has 12 credit months, whatever day it starts", len(out["year"]) == 731 and not wrong, f"{len(wrong)} start days wrong {wrong[:3]}")
wrong = [f"{p['start']} has {p['count']}" for p in out["month"] if p["count"] != 1]
check("a monthly plan has one credit month", len(out["month"]) == 731 and not wrong, f"{len(wrong)} start days wrong {wrong[:3]}")
both = out["year"] + out["month"]
check("every day falls inside its own credit month", all(p["inside"] for p in both))
check("credit months cover the period with no gap or overlap", all(p["joined"] for p in both))
check(
    "a plan started on the 31st goes back to the 31st after a short month",
    out["jan31"][:5] == ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"],
    " ".join(out["jan31"]),
)

print(f"\n{sum(results)}/{len(results)} checks passed")
sys.exit(0 if all(results) else 1)
