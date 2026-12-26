#!/usr/bin/env python3
"""Compare the fairness of board sets from the simulator's per-board CSV files.

  python3 analyze.py pure.csv no68.csv mine.csv [--boot 4000] [--json out.json]
  python3 analyze.py --selftest

One column per file. Every number is "estimate [low, high]": a mean over boards with a
bootstrap 95% interval that resamples boards.

Seat unfairness.  p[b,s] is the true chance that seat s wins on board b; the simulator
only sees wins/games.  For a win count w out of n, r(1-r)/(n-1) with r = w/n is an
unbiased estimate of the sampling variance of r, so it is subtracted from the squared
deviations.  What is left estimates the variance of the TRUE win rates:
  raw       deviations from an even 1/players share
  adjusted  deviations from that seat's average over the whole set, i.e. without the
            advantage or handicap that a seat has on every board
Both are shown as a standard deviation in percentage points (0 = perfectly fair).

Best-minus-worst gap.  A maximum minus a minimum is inflated by noise, so each board's
win rates are first pulled toward the seat averages until their spread equals the
noise-free spread estimated above.  Exact when true rates are bell-shaped over boards.
"""
import argparse
import csv
import json
import os
import sys

import numpy as np

RES = ["wood", "brick", "sheep", "wheat", "ore"]


def load(path):
    rows = list(csv.DictReader(open(path)))
    if not rows:
        sys.exit(f"{path}: no boards")
    players = {int(r["players"]) for r in rows}
    if len(players) > 1:
        sys.exit(f"{path}: mixed player counts, split the file first")
    P = players.pop()
    col = lambda k: np.array([float(r[k]) for r in rows])
    return dict(
        P=P,
        games=col("games"),
        wins=np.stack([col(f"win{s + 1}") for s in range(P)], 1),
        turns=col("turns"),
        margin=col("margin"),
        dead=col("dead_share"),
        open_sd=col("open_sd"),
        starved=col("starved_share"),
        prod=np.stack([col("prod_" + r) for r in RES], 1),
    )


def fairness(wins):
    """wins: (..., boards, seats) -> raw variance, adjusted variance, gap, adjusted gap, seat means"""
    n = wins.sum(-1, keepdims=True)
    r = wins / n
    P, B = wins.shape[-1], wins.shape[-2]
    noise = (r * (1 - r) / (n - 1)).mean((-1, -2))
    raw = ((r - 1 / P) ** 2).mean((-1, -2)) - noise
    mu = r.mean(-2, keepdims=True)
    obs = ((r - mu) ** 2).sum(-2).mean(-1) / (B - 1)
    adj = obs - noise
    lam = np.sqrt(np.clip(adj, 0, None) / np.maximum(obs, 1e-12))[..., None, None]
    dev = lam * (r - mu)
    gap = np.ptp(mu + dev, axis=-1).mean(-1)
    gap_adj = np.ptp(dev, axis=-1).mean(-1)
    return raw, adj, gap, gap_adj, mu[..., 0, :]


def metrics(d, idx):
    """all metrics for board samples idx of shape (reps, boards)"""
    raw, adj, gap, gap_adj, mu = fairness(d["wins"][idx])
    sd = lambda v: 100 * np.sqrt(np.clip(v, 0, None))
    out = {
        "seat unfairness, raw (SD, pp)": sd(raw),
        "seat unfairness, adjusted (SD, pp)": sd(adj),
        "best - worst seat gap (pp)": 100 * gap,
        "  same, usual seat effect removed": 100 * gap_adj,
    }
    for s in range(d["P"]):
        out[f"seat {s + 1} wins (%)"] = 100 * mu[:, s]
    out["game length (turns)"] = d["turns"][idx].mean(1)
    out["winner's lead over 2nd (points)"] = d["margin"][idx].mean(1)
    out["dead starts (% of games)"] = 100 * d["dead"][idx].mean(1)
    out["opening income SD (cards/roll)"] = d["open_sd"][idx].mean(1)
    out["starved resource (% of games)"] = 100 * d["starved"][idx].mean(1)
    pr = d["prod"][idx]
    for k, r in enumerate(RES):
        out[f"{r} cards per game"] = pr[..., k].mean(1)
    out["scarcest / average resource"] = (pr.min(-1) / pr.mean(-1)).mean(1)
    return out


def summarize(d, reps, rng):
    B = len(d["games"])
    if B < 2:
        sys.exit("need at least 2 boards per set")
    est = {k: float(v[0]) for k, v in metrics(d, np.arange(B)[None, :]).items()}
    parts = []
    for i in range(0, reps, 250):
        parts.append(metrics(d, rng.integers(0, B, (min(250, reps - i), B))))
    boot = {k: np.concatenate([p[k] for p in parts]) for k in est}
    return est, boot


def table(head, rows):
    w = [max(len(r[i]) for r in [head] + rows) for i in range(len(head))]
    line = lambda r: "  ".join(c.ljust(w[0]) if i == 0 else c.rjust(w[i]) for i, c in enumerate(r))
    print(line(head))
    print("-" * len(line(head)))
    for r in rows:
        print(line(r))


def digits(k):
    return 3 if "cards/roll" in k or "scarcest" in k else 1 if "cards per game" in k or "turns" in k else 2


def selftest():
    """draw boards with known seat win rates, simulate wins, and see if the truth comes back"""
    rng = np.random.default_rng(7)
    ok = True
    print("known truth vs estimate, 400 repeats of 300 boards x 1000 games")
    for name, spread, seat in (
        ("perfectly fair", 0.0, [0, 0, 0, 0]),
        ("only a seat effect", 0.0, [0.03, 0, -0.01, -0.02]),
        ("small board effect", 0.015, [0.03, 0, -0.01, -0.02]),
        ("large board effect", 0.05, [0.03, 0, -0.01, -0.02]),
        ("large, skewed", -0.05, [0.03, 0, -0.01, -0.02]),
    ):
        T = [[], [], [], []]
        E = [[], [], [], []]
        for _ in range(400):
            x = rng.normal(size=(300, 4)) if spread >= 0 else rng.exponential(size=(300, 4)) - 1
            x = abs(spread) * (x - x.mean(1, keepdims=True)) / np.sqrt(0.75)
            p = np.clip(0.25 + np.array(seat) + x, 0.01, None)
            p /= p.sum(1, keepdims=True)
            w = np.stack([rng.multinomial(1000, q) for q in p]).astype(float)
            raw, adj, gap, ga, _ = fairness(w)
            for L, v in zip(E, (raw, adj, gap, ga)):
                L.append(v)
            c = p - p.mean(0)
            for L, v in zip(T, (((p - 0.25) ** 2).mean(), (c**2).sum(0).mean() / 299, np.ptp(p, axis=1).mean(), np.ptp(c, axis=1).mean())):
                L.append(v)
        f = lambda v: 100 * np.sqrt(max(np.mean(v), 0))
        t = [f(T[0]), f(T[1]), 100 * np.mean(T[2]), 100 * np.mean(T[3])]
        e = [f(E[0]), f(E[1]), 100 * np.mean(E[2]), 100 * np.mean(E[3])]
        lab = ("raw SD", "adjusted SD", "gap", "adjusted gap")
        print(f"  {name:20s}" + "  ".join(f"{a} {x:5.2f} -> {y:5.2f}" for a, x, y in zip(lab, t, e)))
        # variances are clipped at zero, so truly identical boards still show a gap of ~0.3 pp
        ok &= all(abs(x - y) < (0.5 if x < 0.01 else 0.25) for x, y in zip(t, e))
    print("selftest", "passed" if ok else "FAILED")
    sys.exit(0 if ok else 1)


def main():
    ap = argparse.ArgumentParser(description="compare board sets")
    ap.add_argument("files", nargs="*")
    ap.add_argument("--boot", type=int, default=4000)
    ap.add_argument("--json")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        selftest()
    if not a.files:
        ap.error("give at least one per_board.csv")
    names = [os.path.splitext(os.path.basename(f))[0] for f in a.files]
    data = [load(f) for f in a.files]
    res = [summarize(d, a.boot, np.random.default_rng([11, i])) for i, d in enumerate(data)]
    ci = lambda x: np.percentile(x, [2.5, 97.5])

    head = ["mean over boards [95% interval]"] + names
    rows = [
        ["boards"] + [str(len(d["games"])) for d in data],
        ["games per board"] + [f"{d['games'].mean():.0f}" for d in data],
        ["games without a winner"] + [str(int((d["games"] - d["wins"].sum(1)).sum())) for d in data],
    ]
    keys = []
    for e, _ in sorted(res, key=lambda r: -len(r[0])):
        keys += [k for k in e if k not in keys]
    for k in keys:
        q, r = digits(k), [k]
        for e, b in res:
            r.append("-" if k not in e else f"{e[k]:.{q}f} [{ci(b[k])[0]:.{q}f}, {ci(b[k])[1]:.{q}f}]")
        rows.append(r)
    table(head, rows)

    if len(res) > 1:
        print(f"\nchange against {names[0]} (negative = better; * = interval excludes 0)")
        rows = []
        for k in list(res[0][0])[:4] + ["dead starts (% of games)", "opening income SD (cards/roll)", "starved resource (% of games)"]:
            q, r = digits(k), [k]
            for e, b in res[1:]:
                lo, hi = ci(b[k] - res[0][1][k])
                r.append(f"{e[k] - res[0][0][k]:+.{q}f} [{lo:+.{q}f}, {hi:+.{q}f}]{'*' if lo > 0 or hi < 0 else ' '}")
            rows.append(r)
        table([""] + names[1:], rows)
    if a.json:
        out = {n: {k.strip(): dict(est=e[k], lo=float(ci(b[k])[0]), hi=float(ci(b[k])[1])) for k in e} for n, (e, b) in zip(names, res)}
        json.dump(out, open(a.json, "w"), indent=1)


if __name__ == "__main__":
    main()
