#!/usr/bin/env python3
"""Write reference board sets for the playtest simulator.

  python3 boards_ref.py [--n 300] [--seed 1] [--out boards_ref] [--mode base|big]

pure    tiles, number tokens and harbor types all shuffled, no rule at all
no68    the same, reshuffled until no two of {6, 8} touch (most simple generators)
spiral  official variable set-up: shuffled tiles, tokens laid in the printed letter
        order, spiralling counter-clockwise inward from a random corner, skipping desert

Harbor types are shuffled over the fixed harbor spots in all three sets.
The big (5-6 player) harbor spots are this script's own even spacing round the coast,
because no official coordinates were given; replace BIG_HARBORS if you have them.
"""
import argparse
import os
import random

DIRS = [(1, 0), (0, 1), (-1, 1), (-1, 0), (0, -1), (1, -1)]  # sides 0=E 1=SE 2=SW 3=W 4=NW 5=NE

BASE = dict(
    tiles=[0] * 4 + [1] * 3 + [2] * 4 + [3] * 4 + [4] * 3 + [5],
    order=[5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11],  # letters A..R
    harbors=[(0, -2, 4), (1, -2, 5), (2, -1, 5), (2, 0, 0), (1, 1, 1), (-1, 2, 1), (-2, 2, 2), (-2, 1, 3), (-1, -1, 3)],
    types=[0, 1, 2, 3, 4, 5, 5, 5, 5],
    hexes=[(q, r) for r in range(-2, 3) for q in range(-2, 3) if abs(q + r) <= 2],
)
BIG = dict(
    tiles=[0] * 6 + [1] * 5 + [2] * 6 + [3] * 6 + [4] * 5 + [5] * 2,
    order=[2, 5, 4, 6, 3, 9, 8, 11, 11, 10, 6, 3, 8, 4, 8, 10, 11, 12, 10, 5, 4, 9, 5, 9, 12, 3, 2, 6],  # A..Zc
    harbors=None,
    types=[0, 1, 2, 2, 3, 4, 5, 5, 5, 5, 5],
    hexes=[(q, r) for r in range(-3, 4) for q in range(-3, 3) if -3 <= q + r <= 2],
)


def coast(hexes):
    """Coast sides (q, r, side) in order round the island."""
    hs = set(hexes)
    sides = {(q, r, s) for q, r in hexes for s, (dq, dr) in enumerate(DIRS) if (q + dq, r + dr) not in hs}
    cur = min(sides, key=lambda t: (t[1], t[0], t[2]))
    out = []
    while cur not in out:
        out.append(cur)
        q, r, s = cur
        n = (s + 1) % 6  # next side clockwise: on this hex, or on the neighbour that covers it
        if (q, r, n) in sides:
            cur = (q, r, n)
        else:
            cur = (q + DIRS[n][0], r + DIRS[n][1], (s + 5) % 6)
    assert len(out) == len(sides)
    return out


_c = coast(BIG["hexes"])
BIG["harbors"] = [_c[round(i * len(_c) / 11)] for i in range(11)]


def ring_walk(hexes, start_corner, ccw=True):
    """All hexes as an inward spiral that begins at one of the six corners."""
    left, out = set(hexes), []
    walk_dir = None
    cur = start_corner
    # directions listed counter-clockwise on screen (y grows downward): E NE NW W SW SE
    ccw_dirs = [(1, 0), (1, -1), (0, -1), (-1, 0), (-1, 1), (0, 1)]
    if not ccw:
        ccw_dirs = ccw_dirs[::-1]
    # first heading: the counter-clockwise one that has the open sea on its right-hand side
    for k, d in enumerate(ccw_dirs):
        nxt = (cur[0] + d[0], cur[1] + d[1])
        prev = ccw_dirs[(k - 1) % 6]
        if nxt in left and (cur[0] + prev[0], cur[1] + prev[1]) not in left:
            walk_dir = k
            break
    while True:
        out.append(cur)
        left.discard(cur)
        if not left:
            return out
        for turn in range(6):  # keep heading, else turn left
            d = ccw_dirs[(walk_dir + turn) % 6]
            nxt = (cur[0] + d[0], cur[1] + d[1])
            if nxt in left:
                walk_dir = (walk_dir + turn) % 6
                cur = nxt
                break
        else:
            raise RuntimeError("spiral got stuck")


def corners(hexes):
    hs = set(hexes)
    return [h for h in hexes if sum((h[0] + a, h[1] + b) in hs for a, b in DIRS) == 3]


def fmt(bid, mode, hexes, res, num, harbors, types):
    t = " ".join(f"{q} {r} {res[(q, r)]} {num[(q, r)]}" for q, r in hexes)
    h = " ".join(f"{q} {r} {s} {ty}" for (q, r, s), ty in zip(harbors, types))
    return f"{bid} {mode} {len(hexes)} {t} {len(harbors)} {h}"


def make(kind, spec, rng):
    hexes, tiles, types = spec["hexes"], spec["tiles"][:], spec["types"][:]
    rng.shuffle(tiles)
    rng.shuffle(types)
    res = dict(zip(hexes, tiles))
    land = [h for h in hexes if res[h] != 5]
    num = {h: 0 for h in hexes}
    if kind == "spiral":
        path = ring_walk(hexes, rng.choice(corners(hexes)))
        for h, n in zip([h for h in path if res[h] != 5], spec["order"]):
            num[h] = n
    else:
        toks = spec["order"][:]
        while True:
            rng.shuffle(toks)
            num.update(zip(land, toks))
            if kind == "pure" or not any(
                num[h] in (6, 8) and num.get((h[0] + a, h[1] + b), 0) in (6, 8) for h in land for a, b in DIRS
            ):
                break
    return res, num, types


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=300)
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "boards_ref"))
    ap.add_argument("--mode", choices=["base", "big"], default="base")
    a = ap.parse_args()
    spec = BASE if a.mode == "base" else BIG
    os.makedirs(a.out, exist_ok=True)
    for kind in ("pure", "no68", "spiral"):
        rng = random.Random(f"{kind}-{a.mode}-{a.seed}")
        name = kind if a.mode == "base" else f"big_{kind}"
        path = os.path.join(a.out, name + ".txt")
        with open(path, "w") as f:
            for i in range(a.n):
                res, num, types = make(kind, spec, rng)
                f.write(fmt(f"{name}{i:04d}", a.mode, spec["hexes"], res, num, spec["harbors"], types) + "\n")
        print(path)


if __name__ == "__main__":
    main()
