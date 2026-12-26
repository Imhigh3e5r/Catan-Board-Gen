#!/usr/bin/env python3
"""All self-checks in one go:  python3 selfcheck.py   (about a minute on two free cores)

1. rules      full recount of the state after every action, 3 to 6 players (sim --check)
2. referee    replay of logged games by an independent Python rules engine
3. symmetry   one board rotated and mirrored 12 ways must give the same seat win rates
4. repeatable same seed gives the same file whatever the number of processes
5. statistics the noise-corrected unfairness must match a noise-free cross-check from
              two independent runs of the same boards, and known truth in simulated data
"""
import atexit
import csv
import io
import os
import shutil
import subprocess
import sys
import tempfile

import numpy as np
from scipy.stats import chi2

HERE = os.path.dirname(os.path.abspath(__file__))
SIM = os.path.join(HERE, "sim")
tmp = tempfile.mkdtemp()
atexit.register(shutil.rmtree, tmp, True)
fails = 0


def run(*a):
    r = subprocess.run([str(x) for x in a], capture_output=True, text=True)
    return r.returncode, r.stdout, r.stderr


def report(name, ok, note):
    global fails
    fails += not ok
    print(f"{'ok  ' if ok else 'FAIL'}  {name}: {note}", flush=True)


def wins(text):
    rows = list(csv.DictReader(io.StringIO(text)))
    P = int(rows[0]["players"])
    return np.array([[float(r[f"win{s + 1}"]) for s in range(P)] for r in rows]), rows


for mode in ("base", "big"):
    run(sys.executable, os.path.join(HERE, "boards_ref.py"), "--n", 60, "--seed", 777, "--out", tmp, "--mode", mode)
f = lambda k: os.path.join(tmp, k + ".txt")

for name, players, games in (("pure", 4, 10), ("no68", 3, 10), ("spiral", 4, 10), ("big_no68", 5, 4), ("big_spiral", 6, 4)):
    rc, _, err = run(SIM, f(name), games, 1, players, "--check")
    report("rules", rc == 0, f"{name}, {players} players, {60 * games} games" + ("" if rc == 0 else " " + err.strip()))
    log = os.path.join(tmp, "log")
    run(SIM, f(name), 2, 2, players, "--log", log)
    rc, out, err = run(sys.executable, os.path.join(HERE, "replay_check.py"), f(name), log)
    report("referee", rc == 0, (out or err).strip().split("\n")[0])

line = open(f("pure")).readline().split()
v = list(map(int, line[3:]))
n = int(line[2])
T = [v[4 * i : 4 * i + 4] for i in range(n)]
H = [v[4 * n + 1 + 4 * i : 4 * n + 5 + 4 * i] for i in range(v[4 * n])]
with open(f("sym"), "w") as fh:
    for k in range(12):
        fh.write(f"s{k} base {n} " + " ".join(" ".join(map(str, t)) for t in T) + f" {len(H)} " + " ".join(" ".join(map(str, h)) for h in H) + "\n")
        if k == 5:  # mirror top to bottom
            T = [[q + r, -r, a, b] for q, r, a, b in T]
            H = [[q + r, -r, (6 - s) % 6, t] for q, r, s, t in H]
        else:  # turn 60 degrees clockwise
            T = [[-r, q + r, a, b] for q, r, a, b in T]
            H = [[-r, q + r, (s + 1) % 6, t] for q, r, s, t in H]
w, _ = wins(run(SIM, f("sym"), 5000, 3)[1])
e = w.sum(1, keepdims=True) * w.sum(0) / w.sum()
x2 = ((w - e) ** 2 / e).sum()
report("symmetry", chi2.sf(x2, 33) > 0.001, f"12 orientations x 5000 games, chi-square {x2:.1f} on 33 df (p = {chi2.sf(x2, 33):.2f})")

a = run(SIM, f("pure"), 50, 9, "--procs", 1)[1]
b = run(SIM, f("pure"), 50, 9, "--procs", 3)[1]
report("repeatable", a == b and len(a) > 0, "1 process and 3 processes give identical output")

sys.path.insert(0, HERE)
from analyze import fairness  # noqa: E402

w1, w2 = (wins(run(SIM, f("pure"), 1500, s)[1])[0] for s in (21, 22))
est = (fairness(w1)[0] + fairness(w2)[0]) / 2
cross = ((w1 / w1.sum(1, keepdims=True) - 0.25) * (w2 / w2.sum(1, keepdims=True) - 0.25)).mean()
u = lambda z: 100 * np.sqrt(max(z, 0))
report("statistics", abs(u(est) - u(cross)) < 0.4, f"seat unfairness {u(est):.2f} pp by noise correction, {u(cross):.2f} pp by cross-check of two runs")
rc, out, _ = run(sys.executable, os.path.join(HERE, "analyze.py"), "--selftest")
report("statistics", rc == 0, out.strip().split("\n")[-1])
print("ALL CHECKS PASSED" if not fails else f"{fails} CHECK(S) FAILED")
sys.exit(1 if fails else 0)
