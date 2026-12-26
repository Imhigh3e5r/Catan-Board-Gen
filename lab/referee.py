#!/usr/bin/env python3
"""
referee.py - independent referee for CATAN board files. Written from the rules only.

  python3 referee.py boards.txt [more.txt ...]     check every board, print the tables
  python3 referee.py --selftest                    prove that every check really fires
  python3 referee.py --make random base 2000 [SEED] > file     my own plain random boards
  python3 referee.py --make typical big 2000 [SEED] > file     random, but 6s and 8s kept apart

Options when checking
  --all-ids     list every failing id, however many there are
  --maps        print, for every resource and number, how often it lands on each hex
  --csv FILE    write one row per board: every rule result and every measurement
  --show ID     draw that board and say in words what is wrong with it

Exit code: 0 every board passed, 1 a rule was broken, 2 nothing to check in one of the files,
           3 the referee's two separate implementations disagree (a bug in here, not in the boards)

One board per line:  id mode ntiles [q r res num]*ntiles nharbors [q r side type]*nharbors
  mode base|big; res 0 wood 1 brick 2 sheep 3 wheat 4 ore 5 desert; type 0-4 = 2:1, 5 = 3:1

What is measured on every board
  dots          6 and 8 count 5, 5 and 9 count 4, ... 2 and 12 count 1, the desert 0
  market gap    dots of the richest resource minus dots of the poorest
  lean          how far a resource's dot-weighted centre is from the middle of the island (1 = one hex)
  road steps    from each settlement spot to the nearest corner of a tile of that resource (0 = on it)
  area          average dots of a hex and its six neighbours, for hexes that have all six

Every rule is written twice. judge() is the quick numpy version and only uses axial hex
neighbours. plain_check() is slow and only uses corner coordinates. They share no geometry
code, both run on the boards, and they have to give the same answer for every rule.
"""
import csv
import math
import random
import sys
from collections import Counter, deque

import numpy as np

RES = ("wood", "brick", "sheep", "wheat", "ore", "desert")
DESERT, ANY = 5, 5                      # resource 5 = desert; harbor type 5 = 3:1
DOT = np.array([0, 0, 1, 2, 3, 4, 5, 0, 5, 4, 3, 2, 1])

BOX = {
    "base": dict(
        tiles=(4, 3, 4, 4, 3, 1),
        tokens=(2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12),
        harbors=(1, 1, 1, 1, 1, 4),
        market=(11, 12),
        spots=((0, -2, 4), (1, -2, 5), (2, -1, 5), (2, 0, 0), (1, 1, 1),
               (-1, 2, 1), (-2, 2, 2), (-2, 1, 3), (-1, -1, 3)),
    ),
    "big": dict(
        tiles=(6, 5, 6, 6, 5, 2),
        tokens=(2, 2, 12, 12) + tuple(sorted((3, 4, 5, 6, 8, 9, 10, 11) * 3)),
        harbors=(1, 1, 2, 1, 1, 5),
        market=(17, 18),
        spots=None,                     # any 11 separate coastal sides
    ),
}
RULES = ("B1", "B2", "B3", "B4", "B5",
         "G1", "G2", "G3", "G4", "G5", "G6", "G7", "G8", "G9", "G10", "G11")
FAR = 4                                 # G11: no resource further than this many roads from any spot


def rule_text(mode):
    lo, hi = BOX[mode]["market"]
    base = mode == "base"
    return {
        "B1": "every hex present, exactly once",
        "B2": "resource tiles match the box",
        "B3": "number tokens match the box",
        "B4": "harbor types match the box",
        "B5": "harbors on the 9 official spots" if base else "11 separate coastal harbor spots",
        "G1": "same resource never touches",
        "G2": "6s and 8s never touch",
        "G3": "equal numbers never touch",
        "G4": f"every resource has {lo} or {hi} dots",
        "G5": "no resource has a number twice",
        "G6": "at most one 6/8 per resource" if base else "one or two 6/8 per resource",
        "G7": "no resource has both 2 and 12" if base else "at most one 2/12 per resource",
        "G8": "no settlement spot above 11 dots",
        "G9": "no 2:1 harbor on its own resource",
        "G10": "3:1 harbors never side by side",
        "G11": f"every resource within {FAR} roads",
    }


# ------------------------------------------------------------------ geometry, axial only
STEP = ((1, 0), (0, 1), (-1, 1), (-1, 0), (0, -1), (1, -1))     # sides E SE SW W NW NE


def nb(t, s):
    d = STEP[s % 6]
    return (t[0] + d[0], t[1] + d[1])


class Geo:
    """Everything here comes from 'which hex is next to which'; no corner coordinates."""

    def __init__(self, mode):
        self.mode = mode
        if mode == "base":
            self.tiles = [(q, r) for r in range(-2, 3) for q in range(-2, 3) if abs(q + r) <= 2]
        else:
            self.tiles = [(q, r) for r in range(-3, 4) for q in range(-3, 3) if -3 <= q + r <= 2]
        self.at = at = {t: i for i, t in enumerate(self.tiles)}
        self.T = T = len(self.tiles)
        self.H = sum(BOX[mode]["harbors"])

        pairs = [(i, at[nb(t, s)]) for i, t in enumerate(self.tiles) for s in (0, 1, 2) if nb(t, s) in at]
        self.pa, self.pb = np.array(pairs).T

        # a settlement spot is the meeting point of three hexes, land or sea
        self.spots = sorted({tuple(sorted((t, nb(t, s), nb(t, s + 1)))) for t in self.tiles for s in range(6)})
        self.V = V = len(self.spots)
        self.touch = np.array([[t in sp for sp in self.spots] for t in self.tiles], dtype=np.int16)

        # a road joins two spots that share two hexes, at least one of them land
        self.roads = [(i, j) for i in range(V) for j in range(i + 1, V)
                      if len(c := set(self.spots[i]) & set(self.spots[j])) == 2 and any(h in at for h in c)]
        links = [[] for _ in range(V)]
        for i, j in self.roads:
            links[i].append(j)
            links[j].append(i)
        walk = np.full((V, V), 99, dtype=np.int8)
        for s in range(V):
            walk[s, s] = 0
            todo = deque([s])
            while todo:
                a = todo.popleft()
                for b in links[a]:
                    if walk[s, b] == 99:
                        walk[s, b] = walk[s, a] + 1
                        todo.append(b)
        # steps[tile, spot] = road steps from the spot to the nearest corner of the tile
        self.steps = np.array([walk[self.touch[i] == 1].min(0) for i in range(T)], dtype=np.int8)

        # walk once round the coast, clockwise
        t, s = next((t, s) for t in self.tiles for s in range(6) if nb(t, s) not in at)
        first, self.coast = (t, s), []
        while True:
            self.coast.append((t, s))
            if nb(t, s + 1) in at:
                t, s = nb(t, s + 1), (s - 1) % 6
            else:
                s = (s + 1) % 6
            if (t, s) == first:
                break
        self.C = len(self.coast)
        self.coast_at = np.full((T, 6), -1)
        for k, (t, s) in enumerate(self.coast):
            self.coast_at[at[t], s] = k
        # tiles touching either end of a coastal side: its own tile and the ones either side of it
        self.harbor_tiles = np.array([[at.get(h, T) for h in (t, nb(t, s - 1), nb(t, s + 1))]
                                      for t, s in self.coast])
        want = BOX[mode]["spots"]
        self.official = None if want is None else \
            np.array(sorted(int(self.coast_at[at[(q, r)], s]) for q, r, s in want))

        self.look = np.full((64, 64), -1)
        for (q, r), i in at.items():
            self.look[q + 32, r + 32] = i

        self.inner = [i for i, t in enumerate(self.tiles) if all(nb(t, s) in at for s in range(6))]
        self.hood = np.array([[int(j == i or self.tiles[j] in [nb(self.tiles[i], s) for s in range(6)])
                               for i in self.inner] for j in range(T)])
        self.xy = np.array([(q + r / 2, r * math.sqrt(3) / 2) for q, r in self.tiles])
        self.xy = self.xy - self.xy.mean(0)

        # turns and mirror images that put the island back onto itself
        self.syms = []
        for mirror in (0, 1):
            for turn in range(6):
                pts = []
                for q, r in self.tiles:
                    if mirror:
                        q, r = r, q
                    for _ in range(turn):
                        q, r = -r, q + r
                    pts.append((q, r))
                dq = min(p[0] for p in pts) - min(t[0] for t in self.tiles)
                dr = min(p[1] for p in pts) - min(t[1] for t in self.tiles)
                pts = [(q - dq, r - dr) for q, r in pts]
                if set(pts) == set(self.tiles):
                    self.syms.append(np.array([at[p] for p in pts]))


_geo = {}


def geo(mode):
    if mode not in _geo:
        _geo[mode] = Geo(mode)
    return _geo[mode]


# ------------------------------------------------------------------ reading
class Board:
    __slots__ = ("id", "mode", "tiles", "harbors")

    def __init__(self, name, mode, tiles, harbors):
        self.id, self.mode, self.tiles, self.harbors = name, mode, tiles, harbors


def parse(line):
    tok = line.split()
    if len(tok) < 4:
        raise ValueError("line is too short")
    if tok[1] not in BOX:
        raise ValueError(f"unknown mode {tok[1][:20]!r}")
    try:
        v = [int(x) for x in tok[2:]]
    except ValueError:
        raise ValueError("something on the line is not a whole number")
    if max(map(abs, v)) > 10 ** 6:
        raise ValueError("absurdly large number")
    nt = v[0]
    if nt < 0 or len(v) < 2 + 4 * nt:
        raise ValueError("line ends inside the tile list")
    nh = v[1 + 4 * nt]
    if nh < 0 or len(v) != 2 + 4 * nt + 4 * nh:
        raise ValueError(f"{len(v)} numbers on the line, expected {2 + 4 * nt + 4 * nh}")
    w = v[2 + 4 * nt:]
    return Board(tok[0], tok[1],
                 [tuple(v[1 + 4 * i:5 + 4 * i]) for i in range(nt)],
                 [tuple(w[4 * i:4 * i + 4]) for i in range(nh)])


def to_line(b):
    return " ".join([str(b.id), b.mode, str(len(b.tiles))] + [str(x) for t in b.tiles for x in t] +
                    [str(len(b.harbors))] + [str(x) for h in b.harbors for x in h])


def read_file(path):
    good, junk = [], []
    with open(path, encoding="utf-8", errors="replace") as f:
        for n, line in enumerate(f, 1):
            if line.strip():
                try:
                    good.append(parse(line))
                except ValueError as e:
                    junk.append((n, line.split()[0][:30], str(e)))
    return good, junk


# ------------------------------------------------------------------ rules, second (plain) version
CORNER = dict(N=(0, -2), NE=(1, -1), SE=(1, 1), S=(0, 2), SW=(-1, 1), NW=(-1, -1))
SIDE_ENDS = (("NE", "SE"), ("SE", "S"), ("S", "SW"), ("SW", "NW"), ("NW", "N"), ("N", "NE"))
ROWS = dict(base=(3, 4, 5, 4, 3), big=(3, 4, 5, 6, 5, 4, 3))
SPOKEN = dict(zip(range(6), ("E", "SE", "SW", "W", "NW", "NE")))
_plain = {}


def corner(q, r, name):
    dx, dy = CORNER[name]
    return (2 * q + r + dx, 3 * r + dy)


def plain_geo(cells):
    """Touching pairs, tiles at each corner and the road map, for any list of hexes."""
    if cells not in _plain:
        cs = [{corner(q, r, n) for n in CORNER} for q, r in cells]
        pairs = [(i, j) for i in range(len(cells)) for j in range(i) if len(cs[i] & cs[j]) >= 2]
        where = {}
        for i, c in enumerate(cs):
            for p in c:
                where.setdefault(p, []).append(i)
        roads = {}
        for q, r in cells:
            for a, b in SIDE_ENDS:
                a, b = corner(q, r, a), corner(q, r, b)
                roads.setdefault(a, set()).add(b)
                roads.setdefault(b, set()).add(a)
        if len(_plain) > 200:
            _plain.clear()
        _plain[cells] = (cs, pairs, where, roads)
    return _plain[cells]


def plain_cells(mode):
    rows, half = ROWS[mode], len(ROWS[mode]) // 2
    return [(max(-half, -half - r) + k, r) for r, n in zip(range(-half, half + 1), rows) for k in range(n)]


def plain_steps(b, k):
    """{corner: road steps to the nearest corner of a tile of resource k}; unreachable corners are left out."""
    cs, _, _, roads = plain_geo(tuple((q, r) for q, r, _, _ in b.tiles))
    gone = {p: 0 for i, t in enumerate(b.tiles) if t[2] == k for p in cs[i]}
    todo = deque(gone)
    while todo:
        p = todo.popleft()
        for nxt in roads[p]:
            if nxt not in gone:
                gone[nxt] = gone[p] + 1
                todo.append(nxt)
    return gone


def plain_check(b):
    """{rule: [what is wrong, in words]}; an empty list means the rule holds."""
    box, base = BOX[b.mode], b.mode == "base"
    bad = {k: [] for k in RULES}
    cells = tuple((q, r) for q, r, _, _ in b.tiles)
    res = [t[2] for t in b.tiles]
    num = [t[3] for t in b.tiles]
    pips = [6 - abs(7 - n) if 2 <= n <= 12 and n != 7 else 0 for n in num]
    name = lambda i: RES[res[i]] if 0 <= res[i] <= 5 else f"resource {res[i]}"
    at = lambda i: "({},{})".format(*cells[i])

    # box contents
    want, seen = plain_cells(b.mode), Counter(cells)
    bad["B1"] += [f"hex {c} missing" for c in want if c not in seen]
    bad["B1"] += [f"hex {c} given {k} times" for c, k in seen.items() if k > 1]
    bad["B1"] += [f"hex {c} is not on this island" for c in seen if c not in set(want)]
    for k in sorted(set(res) | set(range(6))):
        need = box["tiles"][k] if 0 <= k <= 5 else 0
        if res.count(k) != need:
            bad["B2"].append(f"{res.count(k)} {RES[k] if 0 <= k <= 5 else 'unknown'} tiles, box has {need}")
    bad["B3"] += [f"desert {at(i)} carries a {num[i]}" for i in range(len(res)) if res[i] == DESERT and num[i] != 0]
    bad["B3"] += [f"{name(i)} {at(i)} has no number" for i in range(len(res)) if res[i] != DESERT and num[i] == 0]
    for k in sorted((set(num) | set(box["tokens"])) - {0}):
        if num.count(k) != box["tokens"].count(k):
            bad["B3"].append(f"number {k} used {num.count(k)} times, box has {box['tokens'].count(k)}")
    types = [h[3] for h in b.harbors]
    for k in sorted(set(types) | set(range(6))):
        need = box["harbors"][k] if 0 <= k <= 5 else 0
        if types.count(k) != need:
            bad["B4"].append(f"{types.count(k)} harbors of type {k}, box has {need}")

    cs, pairs, where, _ = plain_geo(cells)
    # harbor spots
    ends, usable = [], True
    for q, r, s, _ in b.harbors:
        if (q, r) not in seen or not 0 <= s <= 5:
            bad["B5"].append(f"harbor ({q},{r}) side {s} is not on a tile")
            ends.append(None)
            usable = False
            continue
        e = tuple(corner(q, r, c) for c in SIDE_ENDS[s])
        ends.append(e)
        if sum(e[0] in c and e[1] in c for c in cs) != 1:
            bad["B5"].append(f"harbor ({q},{r}) side {s} is inland")
            usable = False
    if len(b.harbors) != sum(box["harbors"]):
        bad["B5"].append(f"{len(b.harbors)} harbors, box has {sum(box['harbors'])}")
        usable = False
    spots = [h[:3] for h in b.harbors]
    if len(set(spots)) != len(spots):
        bad["B5"].append("two harbors on the same side")
        usable = False
    if box["spots"] is not None:
        bad["B5"] += [f"harbor {s} is not an official spot" for s in spots if s not in box["spots"]]
    used = Counter(p for e in ends if e for p in e)
    if any(k > 1 for k in used.values()):
        bad["B5"].append("two harbors share a corner")

    # guarantees
    for i, j in pairs:
        if res[i] == res[j]:
            bad["G1"].append(f"{name(i)} {at(j)} touches {name(j)} {at(i)}")
        if num[i] in (6, 8) and num[j] in (6, 8):
            bad["G2"].append(f"{num[j]} at {at(j)} touches {num[i]} at {at(i)}")
        if num[i] == num[j] != 0:
            bad["G3"].append(f"{num[j]} at {at(j)} touches {num[i]} at {at(i)}")
    for k in range(5):
        mine = [num[i] for i in range(len(res)) if res[i] == k]
        total = sum(pips[i] for i in range(len(res)) if res[i] == k)
        if total not in box["market"]:
            bad["G4"].append(f"{RES[k]} has {total} dots")
        bad["G5"] += [f"{RES[k]} has {mine.count(n)} tiles with {n}" for n in range(2, 13) if mine.count(n) > 1]
        red = mine.count(6) + mine.count(8)
        if red > (1 if base else 2) or (not base and red == 0):
            bad["G6"].append(f"{RES[k]} has {red} red numbers")
        two, twelve = mine.count(2), mine.count(12)
        if (two and twelve) if base else two + twelve > 1:
            bad["G7"].append(f"{RES[k]} has {two} x 2 and {twelve} x 12")
    for p, ts in sorted(where.items()):
        if sum(pips[i] for i in ts) > 11:
            bad["G8"].append(f"spot between {' '.join(at(i) for i in ts)} is worth {sum(pips[i] for i in ts)}")
    for k in range(5):
        gone = plain_steps(b, k)
        away = max(gone.values()) if gone else 0
        if len(gone) < len(where):
            bad["G11"].append(f"{RES[k]} cannot be reached from every spot")
        elif away > FAR:
            bad["G11"].append(f"{RES[k]} is {away} roads away from {sum(v == away for v in gone.values())} spot(s)")
    if not usable:
        bad["G9"].append("cannot be judged, see B5")
        bad["G10"].append("cannot be judged, see B5")
        return bad
    for (q, r, s, t), e in zip(b.harbors, ends):
        if t != ANY:
            for i in sorted({i for p in e for i in where[p]}):
                if res[i] == t:
                    bad["G9"].append(f"{RES[t] if 0 <= t <= 5 else t} harbor ({q},{r}) side {SPOKEN[s]} "
                                     f"touches {name(i)} {at(i)}")
    # order round the coast = order of compass angle seen from the middle of the island
    pts = [(x / 2, y / (2 * math.sqrt(3))) for x, y in ((2 * q + r, 3 * r) for q, r in cells)]
    cx, cy = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
    angle = lambda e: math.atan2((e[0][1] + e[1][1]) / 2 / (2 * math.sqrt(3)) - cy, (e[0][0] + e[1][0]) / 4 - cx)
    ring = sorted(range(len(ends)), key=lambda k: angle(ends[k]))
    for a, c in zip(ring, ring[1:] + ring[:1]):
        if types[a] == types[c] == ANY:
            bad["G10"].append("3:1 at ({},{}) side {} is next to 3:1 at ({},{}) side {}".format(
                *b.harbors[a][:2], SPOKEN[b.harbors[a][2]], *b.harbors[c][:2], SPOKEN[b.harbors[c][2]]))
    return bad


def plain_measure(b):
    """The measurements again, one board at a time, from corner coordinates."""
    cells = tuple((q, r) for q, r, _, _ in b.tiles)
    _, pairs, where, _ = plain_geo(cells)
    pips = [6 - abs(7 - t[3]) if t[3] else 0 for t in b.tiles]
    pts = [((2 * q + r) / 2, 3 * r / (2 * math.sqrt(3))) for q, r in cells]
    mid = [sum(p[k] for p in pts) / len(pts) for k in (0, 1)]
    out = dict(dots=[], lean=[], step=[], far=[])
    for k in range(5):
        mine = [i for i, t in enumerate(b.tiles) if t[2] == k]
        total = sum(pips[i] for i in mine)
        out["dots"].append(total)
        out["lean"].append(math.dist(mid, [sum(pips[i] * pts[i][a] for i in mine) / total for a in (0, 1)]))
        gone = plain_steps(b, k)
        out["step"].append(sum(gone.values()) / len(where))
        out["far"].append(max(gone.values()))
    out["gap"] = max(out["dots"]) - min(out["dots"])
    worth = [sum(pips[i] for i in ts) for ts in where.values()]
    out["best"], out["rich"] = max(worth), sum(w >= 10 for w in worth)
    out["hist"] = [worth.count(k) for k in range(16)]
    near = {i: [i] for i in range(len(cells))}
    for i, j in pairs:
        near[i].append(j)
        near[j].append(i)
    hood = [sum(pips[j] for j in n) / 7 for n in near.values() if len(n) == 7]
    out["heat"] = max(hood) - min(hood)
    return out


# ------------------------------------------------------------------ rules, quick version
class Batch:
    """All boards of one mode that have the right number of hexes and harbors, as arrays."""

    def __init__(self, mode, boards):
        self.g, self.mode, self.boards = geo(mode), mode, boards
        g, N = self.g, len(boards)
        t = np.array([b.tiles for b in boards], dtype=np.int64).reshape(N, g.T, 4)
        h = np.array([b.harbors for b in boards], dtype=np.int64).reshape(N, g.H, 4)
        pos = self._tile(t[..., 0], t[..., 1])
        self.shape = (np.sort(pos, 1) == np.arange(g.T)).all(1)
        order = np.argsort(pos, 1, kind="stable")
        self.res = np.take_along_axis(t[..., 2], order, 1)
        self.num = np.take_along_axis(t[..., 3], order, 1)
        self.dots = DOT[np.where((self.num < 0) | (self.num > 12), 0, self.num)]
        hp = self._tile(h[..., 0], h[..., 1])
        s_ok = (h[..., 2] >= 0) & (h[..., 2] <= 5)
        c = np.where((hp >= 0) & s_ok, g.coast_at[hp, np.where(s_ok, h[..., 2], 0)], -1)
        order = np.argsort(c, 1, kind="stable")
        self.hspot = np.take_along_axis(c, order, 1)
        self.htype = np.take_along_axis(h[..., 3], order, 1)

    def _tile(self, q, r):
        ok = (abs(q) < 32) & (abs(r) < 32)
        return np.where(ok, self.g.look[np.where(ok, q, 31) + 32, np.where(ok, r, 31) + 32], -1)


def judge(B):
    """{rule: array of True/False, one per board}"""
    g, box, base = B.g, BOX[B.mode], B.mode == "base"
    res, num, N = B.res, B.num, len(B.boards)
    ok = {"B1": B.shape}
    ok["B2"] = np.all([(res == k).sum(1) == n for k, n in enumerate(box["tiles"])], axis=0)
    full = np.sort(np.array(box["tokens"] + (0,) * box["tiles"][DESERT]))
    ok["B3"] = (np.sort(num, 1) == full).all(1) & ((num == 0) == (res == DESERT)).all(1)
    ok["B4"] = np.all([(B.htype == k).sum(1) == n for k, n in enumerate(box["harbors"])], axis=0)
    ring = np.diff(B.hspot, axis=1, append=B.hspot[:, :1] + g.C)        # sides from each harbor to the next
    usable = (B.hspot >= 0).all(1) & (ring > 0).all(1)
    ok["B5"] = usable & (ring > 1).all(1)
    if g.official is not None:
        ok["B5"] &= (B.hspot == g.official).all(1)

    a, b = g.pa, g.pb
    ok["G1"] = ~(res[:, a] == res[:, b]).any(1)
    red = (num == 6) | (num == 8)
    ok["G2"] = ~(red[:, a] & red[:, b]).any(1)
    ok["G3"] = ~((num[:, a] == num[:, b]) & (num[:, a] != 0)).any(1)
    B.per = np.stack([(B.dots * (res == k)).sum(1) for k in range(5)], 1)
    ok["G4"] = ((B.per >= box["market"][0]) & (B.per <= box["market"][1])).all(1)
    held = np.stack([np.stack([((res == k) & (num == n)).sum(1) for n in range(2, 13)], 1) for k in range(5)], 1)
    ok["G5"] = (held <= 1).all((1, 2))
    reds, ends = held[:, :, 4] + held[:, :, 6], held[:, :, [0, 10]]
    ok["G6"] = (reds <= 1).all(1) if base else ((reds >= 1) & (reds <= 2)).all(1)
    ok["G7"] = ~(ends > 0).all(2).any(1) if base else (ends.sum(2) <= 1).all(1)
    B.spot = B.dots @ g.touch
    ok["G8"] = (B.spot <= 11).all(1)
    beside = np.concatenate([res, np.full((N, 1), -10 ** 9)], 1)          # the extra column is the sea
    near = beside[np.arange(N)[:, None, None], g.harbor_tiles[B.hspot]]
    ok["G9"] = usable & ~((near == B.htype[..., None]) & (B.htype[..., None] != ANY)).any((1, 2))
    three = B.htype == ANY
    ok["G10"] = usable & ~(three & np.roll(three, -1, 1)).any(1)
    # road steps from every spot to the nearest tile of each resource: average and worst
    B.step, B.far = np.empty((N, 5)), np.empty((N, 5), dtype=int)
    for k in range(5):
        for i in range(0, N, 4000):
            d = np.where((res[i:i + 4000] == k)[:, :, None], g.steps, 99).min(1)
            B.step[i:i + 4000, k], B.far[i:i + 4000, k] = d.mean(1), d.max(1)
    ok["G11"] = (B.far <= FAR).all(1)
    return ok


def measure(B):
    """Per-board measurements. Needs judge() to have run; only for boards with sound box contents."""
    g = B.g
    m = {"dots": B.per, "step": B.step, "far": B.far}
    pull = [B.dots * (B.res == k) for k in range(5)]
    m["lean"] = np.array([np.hypot(*((w @ g.xy) / np.maximum(w.sum(1), 1)[:, None]).T) for w in pull]).T
    m["gap"] = B.per.max(1) - B.per.min(1)
    m["best"], m["rich"] = B.spot.max(1), (B.spot >= 10).sum(1)
    m["hist"] = np.stack([(B.spot == k).sum(1) for k in range(16)], 1)
    hood = (B.dots @ g.hood) / 7
    m["heat"], m["hot"], m["cold"] = hood.max(1) - hood.min(1), hood.max(1), hood.min(1)
    return m


# ------------------------------------------------------------------ variety and placement
def chi2_tail(x, df):
    """P(chi-square with df degrees of freedom >= x)."""
    a, x = df / 2, x / 2
    if x <= 0:
        return 1.0
    front = math.exp(-x + a * math.log(x) - math.lgamma(a))
    if x < a + 1:
        term = total = 1 / a
        n = a
        while term > total * 1e-14:
            n += 1
            term *= x / n
            total += term
        return max(0.0, 1 - total * front)
    b, c = x + 1 - a, 1e300
    d = h = 1 / b
    for i in range(1, 5000):
        an = -i * (i - a)
        b += 2
        d = 1 / (an * d + b or 1e-300)
        c = b + an / c or 1e-300
        h *= d * c
        if abs(d * c - 1) < 1e-14:
            break
    return front * h


def placement(labels, kinds):
    """How often each kind lands on each place, against an even spread.
    Each board uses every kind a fixed number of times, so the usual chi-square runs a factor
    T/(T-1) too high; it is scaled back, which makes chi2/df = 1.00 for boards with no habit.
    chi2/df grows with the number of boards, skew (Cramer's V, noise taken out) does not:
    0 = no habit at all, 1 = everything always in the same place."""
    N, T = labels.shape
    seen = np.stack([(labels == k).sum(0) for k in kinds], 1).astype(float)       # place x kind
    fair = np.broadcast_to(seen.sum(0) / T, seen.shape)
    chi = ((seen - fair) ** 2 / fair).sum() * (T - 1) / T
    df = (T - 1) * (len(kinds) - 1)
    return seen, fair, chi / df, chi2_tail(chi, df), math.sqrt(max(0.0, chi / df - 1) / N)


def variety(B):
    g, N = B.g, len(B.boards)
    out = {}
    code = B.res * 13 + B.num
    whole = np.concatenate([code, B.hspot, B.htype], 1)
    out["copies"] = N - len(np.unique(whole, axis=0))
    out["copies_map"] = N - len(np.unique(code, axis=0))
    table = np.random.default_rng(12345).integers(0, 2 ** 63, (g.T, 6 * 13), dtype=np.uint64)
    turned = np.stack([table[p, code].sum(1, dtype=np.uint64) for p in g.syms], 1)
    out["copies_turned"] = N - len(np.unique(turned.min(1)))
    if N > 1:
        same = lambda lab, kinds: sum(float((c * (c - 1)).sum()) for c in
                                      ((lab == k).sum(0).astype(float) for k in kinds)) / (N * (N - 1) * g.T)
        out["same_res"] = same(B.res, range(6))
        out["same_num"] = same(B.num, range(0, 13))
        pick = np.arange(N) if N <= 4000 else np.sort(np.random.default_rng(1).choice(N, 4000, replace=False))
        hot = np.stack([B.res[pick] == k for k in range(6)], 2).reshape(len(pick), -1).astype(np.float32)
        close = hot @ hot.T
        np.fill_diagonal(close, -1)
        out["closest"], out["closest_n"] = int(close.max()), len(pick)
    return out


# ------------------------------------------------------------------ printing
def show(b):
    g_rows = {}
    for q, r, k, n in b.tiles:
        g_rows.setdefault(r, []).append((q, k, n))
    left = min(q + r / 2 for q, r, _, _ in b.tiles)
    print(f"  board {b.id} ({b.mode})")
    for r in sorted(g_rows):
        row = sorted(g_rows[r])
        pad = round((row[0][0] + r / 2 - left) * 10)
        print("   " + " " * pad + "".join(f"{(RES[k] if 0 <= k <= 5 else '?') + (' ' + str(n) if n else ''):<10}"
                                         for _, k, n in row))
    print("   harbors: " + ", ".join(f"{'3:1' if t == ANY else RES[t] if 0 <= t < 5 else t} ({q},{r}) {SPOKEN.get(s, s)}"
                                     for q, r, s, t in b.harbors))


def sd(a):
    return np.std(a, ddof=1 if len(a) > 1 else 0)


def hex_map(g, share, title):
    lines, left = [title], g.xy[:, 0].min()
    for r in sorted({t[1] for t in g.tiles}):
        row = [i for i, t in enumerate(g.tiles) if t[1] == r]
        lines.append(" " * round((g.xy[row[0], 0] - left) * 6) + "".join(f"{100 * share[i]:<6.1f}" for i in row).rstrip())
    return lines


def side_by_side(blocks, width):
    for row in zip(*blocks):
        print("  " + "".join(f"{c:<{width}}" for c in row).rstrip())


def report(name, mode, boards, opt):
    """Prints the tables for all boards of one mode in one file. Returns (failures, referee_ok)."""
    g, text = geo(mode), rule_text(mode)
    print(f"\n=== {name} | {mode} | {len(boards)} boards " + "=" * max(3, 60 - len(name)))
    square = [k for k, b in enumerate(boards) if len(b.tiles) == g.T and len(b.harbors) == g.H]
    ok = {r: np.zeros(len(boards), dtype=bool) for r in RULES}
    batch = None
    if square:
        batch = Batch(mode, [boards[k] for k in square])
        fast = judge(batch)
        for r in RULES:
            ok[r][square] = fast[r]
    # the plain version judges odd-shaped boards, and double-checks the quick one on the rest
    in_batch = np.zeros(len(boards), dtype=bool)
    if square:
        in_batch[np.array(square)[batch.shape]] = True
    todo = range(len(boards))
    if len(boards) > opt["double"]:
        todo = sorted(set(random.Random(1).sample(range(len(boards)), opt["double"])) | set(np.flatnonzero(~in_batch).tolist()))
    clash = []
    for k in todo:
        slow = plain_check(boards[k])
        for r in RULES:
            if not in_batch[k]:
                ok[r][k] = not slow[r]
            elif bool(ok[r][k]) != (not slow[r]):
                clash.append((boards[k].id, r))

    print(f"{'rule':<42}{'pass':>7}{'fail':>7}  failing ids")
    for r in RULES:
        bad = np.flatnonzero(~ok[r])
        few = len(bad) if opt["all_ids"] or len(bad) <= 20 else 6
        ids = " ".join(boards[k].id for k in bad[:few]) + (f" (+{len(bad) - few} more)" if len(bad) > few else "")
        print(f"{r:<4}{text[r]:<38}{len(boards) - len(bad):>7}{len(bad):>7}  {ids}".rstrip())
    every = np.all([ok[r] for r in RULES], axis=0)
    guar = np.all([ok[r] for r in RULES if r[0] == "G"], axis=0)
    print(f"{'    boards that pass everything':<42}{every.sum():>7}{(~every).sum():>7}"
          f"  ({100 * every.mean():.1f}%; G rules alone {100 * guar.mean():.1f}%)")
    if clash:
        print(f"!! REFEREE BUG: my two implementations disagree on {len(clash)} results, first {clash[:5]}")
    else:
        print(f"    double-checked by the second implementation: {len(todo)} boards, no disagreement")
    if not every.all():
        print("first failure of each rule, in words")
        for r in RULES:
            bad = np.flatnonzero(~ok[r])
            if len(bad):
                why = plain_check(boards[bad[0]])[r]
                print(f"  {r:<4}{boards[bad[0]].id}: {why[0] if why else '?'}" + (f" (+{len(why) - 1} more)" if len(why) > 1 else ""))

    # measurements need sound hexes, resources and numbers
    sound = [k for k in square if ok["B1"][k] and ok["B2"][k] and ok["B3"][k]]
    if not sound:
        print("no board with sound box contents, so nothing to measure")
        if opt["csv"] is not None:
            write_csv(opt["csv"], name, boards, ok, {}, [])
        return int((~every).sum()), not clash
    B = Batch(mode, [boards[k] for k in sound])
    judge(B)
    m, N = measure(B), len(sound)
    if N < len(boards):
        print(f"measuring the {N} boards with sound box contents")
    print(f"\n{'by resource':<27}" + "".join(f"{r:<13}" for r in RES[:5]) + "worst of 5")
    for key, label, d in (("dots", "dots", 0), ("lean", "lean to one side (hexes)", 2),
                          ("step", "road steps, average", 2), ("far", "road steps, worst spot", 0)):
        a = m[key]
        cols = [a[:, k] for k in range(5)] + ([] if key == "dots" else [a.max(1)])
        print((f"{label:<27}" + "".join(f"{f'{c.mean():.2f} ±{sd(c):.2f}':<13}" for c in cols)).rstrip())
        print((f"{'   min..max':<27}" + "".join(f"{f'{c.min():.{d}f}..{c.max():.{d}f}':<13}" for c in cols)).rstrip())
    print(f"\n{'by board':<44}{'mean':>7}{'sd':>7}{'min':>7}{'max':>7}")
    for label, a, d in (("market gap, richest minus poorest (dots)", m["gap"], 0),
                        ("best settlement spot (dots)", m["best"], 0),
                        ("settlement spots with 10+ dots", m["rich"], 0),
                        ("hottest minus coldest area (avg dots)", m["heat"], 2),
                        ("   hottest area", m["hot"], 2), ("   coldest area", m["cold"], 2)):
        print(f"{label:<44}{a.mean():>7.2f}{sd(a):>7.2f}{a.min():>7.{d}f}{a.max():>7.{d}f}")
    h = m["hist"].mean(0)
    print(f"spots per board by dots ({g.V} spots; {B.spot.mean():.2f} dots on average, sd {B.spot.std():.2f})")
    print("  dots  " + "".join(f"{k:>5}" for k in range(16)))
    print("  spots " + "".join(f"{x:>5.1f}" if x else "    -" for x in h))
    show_variety(B, ok, sound, opt)
    if opt["csv"] is not None:
        write_csv(opt["csv"], name, boards, ok, m, sound)
    return int((~every).sum()), not clash


def show_variety(B, ok, sound, opt):
    g, N, box = B.g, len(B.boards), BOX[B.mode]
    sane = np.array([ok["B4"][k] and ok["B5"][k] for k in sound])
    frames, count = np.unique(B.hspot[sane], axis=0, return_counts=True)
    if g.official is None and sane.any():
        print(f"\nharbor spots, {len(frames)} different set{'s' if len(frames) > 1 else ''} seen (q,r,side clockwise)")
        for f, n in sorted(zip(frames.tolist(), count.tolist()), key=lambda x: -x[1])[:3]:
            print(f"  {n:>6} x  " + " ".join("({},{},{})".format(*g.coast[k][0], g.coast[k][1]) for k in f))
        if len(frames) > 3:
            print(f"         and {len(frames) - 3} more")

    v = variety(B)
    print(f"\nvariety over {N} boards")
    print(f"  repeats: {v['copies']} whole boards, {v['copies_map']} ignoring harbors, "
          f"{v['copies_turned']} counting turned/mirrored maps as the same")
    if N < 2:
        return
    luck = lambda counts: sum((n / g.T) ** 2 for n in counts)
    nums = Counter(box["tokens"] + (0,) * box["tiles"][DESERT])
    print(f"  two random boards agree on {100 * v['same_res']:.1f}% of resources (pure chance {100 * luck(box['tiles']):.1f}%)"
          f" and {100 * v['same_num']:.1f}% of numbers (chance {100 * luck(nums.values()):.1f}%)")
    print(f"  most alike pair{'' if v['closest_n'] == N else ' (sample of 4000)'}: {v['closest']} of {g.T} resources in the same place")
    print(f"  {'does anything favour a place?':<31}{'chi2/df':>8}{'p':>7}{'skew*':>7}  furthest above / below its even share")
    maps = []
    hexes = [f"({q},{r})" for q, r in g.tiles]
    tests = [("resources on hexes", B.res, range(6), RES, hexes),
             ("numbers on hexes", B.num, sorted(nums), [str(n) if n else "desert" for n in sorted(nums)], hexes)]
    if len(frames) == 1 and sane.sum() > 1:
        tests.append(("harbor types on harbor spots", B.htype[sane], range(6), (*RES[:5], "3:1"),
                      ["({},{}) {}".format(*g.coast[k][0], SPOKEN[g.coast[k][1]]) for k in frames[0]]))
    for label, lab, kinds, names, places in tests:
        seen, fair, ratio, p, skew = placement(lab, list(kinds))
        n, rel = len(lab), seen / fair
        up, down = (np.unravel_index(f(rel), rel.shape) for f in (np.argmax, np.argmin))
        say = lambda c: f"{names[c[1]]} {places[c[0]]} {100 * seen[c] / n:.1f}% vs {100 * fair[c] / n:.1f}%"
        print(f"  {label:<31}{ratio:>8.2f}{p:>7.3f}{skew:>7.2f}  {say(up)} / {say(down)}"
              + ("  (few boards, rough)" if fair.min() < 5 else ""))
        never = [f"{names[k]} at {places[t]}" for t in range(len(places)) for k in range(len(names))
                 if seen[t, k] == 0 and fair[t, k] >= 10]
        if never:
            print("    NEVER seen: " + ", ".join(never[:8]) + (f" (+{len(never) - 8} more)" if len(never) > 8 else ""))
        if places is hexes:
            maps += [(names[k], seen[:, k] / n, fair[0, k] / n) for k in range(len(names)) if lab is B.res or names[k] != "desert"]
    print("  * 0 = no habit, 1 = always the same place; unlike chi2 and p it does not depend on the number of boards")
    inland = np.isin(np.arange(g.T), g.inner)
    print("  share of its tiles inland (even = {:.0f}%): ".format(100 * inland.mean()) +
          ", ".join(f"{RES[k]} {100 * (B.res[:, inland] == k).sum() / (B.res == k).sum():.0f}%" for k in range(6)))
    print(f"  % of boards with a desert on each hex (even = {100 * box['tiles'][DESERT] / g.T:.1f}%)")
    for line in hex_map(g, (B.res == DESERT).mean(0), "")[1:]:
        print("      " + line)
    if opt["maps"]:
        print("\n% of boards with each thing on each hex (even share in brackets)")
        per_row, width = (4, 34) if g.mode == "base" else (3, 40)
        for i in range(0, len(maps), per_row):
            side_by_side([hex_map(g, x, f"{n} ({100 * f:.1f})") for n, x, f in maps[i:i + per_row]], width)


def write_csv(f, name, boards, ok, m, sound):
    out = csv.writer(f, lineterminator="\n")
    cols = [("dots", "dots"), ("lean", "lean"), ("step", "steps_avg"), ("far", "steps_worst")]
    if f.tell() == 0:
        out.writerow(["file", "id", "mode", "pass", *RULES, "market_gap", "best_spot", "spots_10plus", "area_spread",
                      *(f"{lab}_{r}" for _, lab in cols for r in RES[:5]), *(f"spots_{k}" for k in range(16))])
    row_of = {k: i for i, k in enumerate(sound)}
    for k, b in enumerate(boards):
        row = [name, b.id, b.mode, int(all(ok[r][k] for r in RULES)), *(int(ok[r][k]) for r in RULES)]
        if k in row_of:
            i = row_of[k]
            row += [m["gap"][i], m["best"][i], m["rich"][i], round(float(m["heat"][i]), 4),
                    *(round(float(m[key][i, c]), 4) for key, _ in cols for c in range(5)), *m["hist"][i].tolist()]
        out.writerow(row)


# ------------------------------------------------------------------ my own unbalanced boards
# Harbor spots for my own big boards: evenly spread and made up, NOT the official ones.
MY_BIG_SPOTS = tuple(np.cumsum((0, 3, 4, 3, 4, 3, 4, 3, 4, 3, 4)).tolist())


def make_random(mode, n, rng, typical=False, tag="r"):
    """Every tile, number and harbor shuffled blindly. typical=True redraws until no 6/8 touch."""
    g, box = geo(mode), BOX[mode]
    spots = [g.coast[k] for k in (g.official if g.official is not None else MY_BIG_SPOTS)]
    pile = lambda counts: np.repeat(np.arange(6), counts)
    out = []
    while len(out) < n:
        k = max(200, n)
        res = rng.permuted(np.tile(pile(box["tiles"]), (k, 1)), axis=1)
        num = np.zeros_like(res)
        num[res != DESERT] = rng.permuted(np.tile(box["tokens"], (k, 1)), axis=1).ravel()
        har = rng.permuted(np.tile(pile(box["harbors"]), (k, 1)), axis=1)
        if typical:
            red = (num == 6) | (num == 8)
            fine = ~(red[:, g.pa] & red[:, g.pb]).any(1)
            res, num, har = res[fine], num[fine], har[fine]
        for a, b, c in zip(res.tolist(), num.tolist(), har.tolist()):
            if len(out) == n:
                break
            out.append(Board(f"{tag}{len(out) + 1}", mode, [(*t, x, y) for t, x, y in zip(g.tiles, a, b)],
                             [(*t, s, x) for (t, s), x in zip(spots, c)]))
    return out


# ------------------------------------------------------------------ command line
def check_files(paths, opt):
    failed = usable = unread = 0
    healthy, nothing = True, []
    for path in paths:
        name = path.rsplit("/", 1)[-1]
        try:
            boards, junk = read_file(path)
        except OSError as e:
            print(f"\n{name}: cannot be read ({e.strerror})")
            nothing.append(name)
            continue
        if junk:
            print(f"\n{name}: {len(junk)} unreadable lines, counted as failures: " +
                  "; ".join(f"line {n} ({i}): {why}" for n, i, why in (junk if opt["all_ids"] else junk[:5])))
            unread += len(junk)
        if not boards:
            print(f"\n{name}: no boards in this file")
            nothing.append(name)
        twice = [i for i, k in Counter((b.mode, b.id) for b in boards).items() if k > 1]
        if twice:
            print(f"\n{name}: note, {len(twice)} ids are used more than once, e.g. {twice[0][1]}")
        for mode in BOX:
            mine = [b for b in boards if b.mode == mode]
            if mine:
                f, h = report(name, mode, mine, opt)
                failed, usable, healthy = failed + f, usable + len(mine), healthy and h
        for b in boards:
            if b.id in opt["show"]:
                print()
                show(b)
                for r, why in plain_check(b).items():
                    if why:
                        print(f"   {r} {rule_text(b.mode)[r]}: " + "; ".join(why))
    good = healthy and not failed and not unread and not nothing
    print(f"\nVERDICT: {'PASS' if good else 'FAIL'}, {usable} boards checked, {failed} broken"
          + (f", {unread} unreadable lines" if unread else "")
          + (f", nothing to check in {', '.join(nothing)}" if nothing else "")
          + ("" if healthy else ", and the referee disagrees with itself: fix the referee first"))
    return 3 if not healthy else 1 if failed or unread else 2 if nothing else 0


def main(argv):
    opt = dict(all_ids=False, maps=False, csv=None, show=set(), double=20000)
    args, paths = list(argv), []
    if not args or args[0] in ("-h", "--help"):
        print(__doc__.strip())
        return 0 if args else 2
    if args[0] == "--selftest":
        import selftest
        return selftest.run()
    if args[0] == "--make":
        try:
            kind, mode, n = args[1], args[2], int(args[3])
            seed = int(args[4]) if len(args) > 4 else 1
            assert kind in ("random", "typical") and mode in BOX
        except (IndexError, ValueError, AssertionError):
            print("use: --make random|typical base|big COUNT [SEED]", file=sys.stderr)
            return 2
        for b in make_random(mode, n, np.random.default_rng(seed), kind == "typical", kind[0]):
            print(to_line(b))
        return 0
    try:
        while args:
            a = args.pop(0)
            if a == "--all-ids":
                opt["all_ids"] = True
            elif a == "--maps":
                opt["maps"] = True
            elif a == "--csv":
                opt["csv"] = open(args.pop(0), "w")
            elif a == "--show":
                opt["show"].add(args.pop(0))
            elif a.startswith("--"):
                raise ValueError(f"unknown option {a}")
            else:
                paths.append(a)
        if not paths:
            raise ValueError("no board file given")
    except (IndexError, ValueError, OSError) as e:
        print(f"{e if not isinstance(e, IndexError) else 'option needs a value'}; see --help", file=sys.stderr)
        return 2
    try:
        return check_files(paths, opt)
    finally:
        if opt["csv"]:
            opt["csv"].close()


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
