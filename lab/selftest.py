"""
Self-test for referee.py. Run it with: python3 referee.py --selftest

1. two good boards (one per size, checked by eye) must pass everything
2. boards broken on purpose, nearly all by a single swap, must trip exactly the named rules and
   nothing else, in both implementations, for the reason written next to them
3. thousands of random, nearly good and corrupted boards: both implementations must agree
4. measurements against numbers worked out by hand, and against the second implementation
5. repeated, turned and always-in-the-same-place boards must be noticed
6. unreadable files and exit codes
"""
import math
import os
import subprocess
import sys
import tempfile

import numpy as np

import referee as R

# base                                    big (harbor spots made up)
#          sheep2 brick3 sheep4                         wheat6 desert sheep2
#      wheat8 wood10 wheat11 ore6                   wood9 brick11 wheat4 wood5
#   ore9 desert brick9 wood3 wheat5             sheep11 ore8 wood3 ore10 wheat9
#      sheep10 ore4 wheat12 sheep8          wood2 wheat3 sheep5 brick8 sheep4 brick3
#          wood11 brick6 wood5                  ore5 brick6 wood11 ore12 wheat10
#                                                   wheat12 desert sheep10 wood8
#                                                       sheep6 ore9 brick4
GOOD = {
    "base": "good base 19 0 -2 2 2 1 -2 1 3 2 -2 2 4 -1 -1 3 8 0 -1 0 10 1 -1 3 11 2 -1 4 6 -2 0 4 9 -1 0 5 0 0 0 "
            "1 9 1 0 0 3 2 0 3 5 -2 1 2 10 -1 1 4 4 0 1 3 12 1 1 2 8 -2 2 0 11 -1 2 1 6 0 2 0 5 9 0 -2 4 5 1 -2 5 "
            "0 2 -1 5 3 2 0 0 5 1 1 1 4 -1 2 1 5 -2 2 2 2 -2 1 3 5 -1 -1 3 1",
    "big": "good big 30 0 -3 3 6 1 -3 5 0 2 -3 2 2 -1 -2 0 9 0 -2 1 11 1 -2 3 4 2 -2 0 5 -2 -1 2 11 -1 -1 4 8 0 "
           "-1 0 3 1 -1 4 10 2 -1 3 9 -3 0 0 2 -2 0 3 3 -1 0 2 5 0 0 1 8 1 0 2 4 2 0 1 3 -3 1 4 5 -2 1 1 6 -1 1 "
           "0 11 0 1 4 12 1 1 3 10 -3 2 3 12 -2 2 5 0 -1 2 2 10 0 2 0 8 -3 3 2 6 -2 3 4 9 -1 3 1 4 11 0 -3 3 2 1 "
           "-3 4 5 2 -3 0 4 2 -1 5 5 2 0 1 0 0 2 0 1 -1 3 2 5 -3 3 1 3 -3 2 3 5 -3 0 2 2 -2 -1 4 5",
}

# (board, changes, rules that must fire and no others, what the referee has to say)
#   tile/number/harbor A B  = swap what is at A and B;  set... / move... = change one thing
BROKEN = [
    ("base", "tile 0,-2 1,-2", "G1", "sheep (1,-2) touches sheep (2,-2)"),
    ("base", "number 2,-1 -2,0", "G2", "8 at (-1,-1) touches 6 at (-2,0)"),
    ("base", "number 0,-2 -2,1", "G3", "10 at (0,-2) touches 10 at (0,-1)"),
    ("base", "number 1,1 0,2", "G2 G3", "6 at (-1,2) touches 8 at (0,2)"),
    ("base", "number 2,-2 1,-1", "G4", "wheat has 13 dots"),
    ("base", "number 0,-1 0,0", "G4", "brick has 10 dots"),
    ("base", "number 2,-2 0,-1", "G5", "sheep has 2 tiles with 10"),
    ("base", "number 0,0 1,1", "G6", "brick has 2 red numbers"),
    ("base", "number 1,-1 0,-2; number 2,-2 1,-2", "G7", "wheat has 1 x 2 and 1 x 12"),
    ("base", "number 1,-1 2,0", "G8", "spot between (2,-2) (1,-1) (2,-1) is worth 12"),
    ("base", "tile -2,1 -2,2", "G9", "sheep harbor (-2,2) side SW touches sheep (-2,2)"),
    ("base", "tile 1,-2 -2,0", "G9", "brick harbor (-1,-1) side W touches brick (-2,0)"),    # next tile, one corner
    ("base", "harbor 1,-2 1,1", "G9", "wood harbor (1,1) side SE touches wood (0,2)"),       # the other corner
    ("base", "harbor 0,-2 2,-1", "G10", "3:1 at (2,-1) side NE is next to 3:1 at (2,0) side E"),
    ("base", "harbor -2,1 -1,-1", "G10", "3:1 at (-1,-1) side W is next to 3:1 at (0,-2) side NW"),   # last and first
    ("base", "tile 0,0 1,1", "G11", "brick is 5 roads away from 2 spot(s)"),
    ("big", "tile 0,-3 1,-3", "G1", "wheat (1,-3) touches wheat (1,-2)"),
    ("big", "tile 1,-3 -2,3", "G1", "desert (-2,2) touches desert (-2,3)"),
    ("big", "number 0,-3 1,1", "G2", "6 at (1,1) touches 8 at (0,2)"),
    ("big", "number 2,-3 -2,-1", "G3", "2 at (-2,-1) touches 2 at (-3,0)"),
    ("big", "number 1,-2 2,-2", "G4", "wheat has 19 dots"),
    ("big", "number 2,0 0,1", "G4", "brick has 16 dots"),
    ("big", "number 0,-3 0,0", "G5", "brick has 2 tiles with 6"),
    ("big", "number -3,3 -2,3", "G6", "sheep has 0 red numbers"),
    ("big", "number 0,-1 0,1", "G7", "wood has 1 x 2 and 1 x 12"),
    ("big", "number -2,0 0,1", "G5 G7", "wheat has 0 x 2 and 2 x 12"),
    ("big", "number 0,-3 1,-2", "G8", "spot between (1,-2) (2,-2) (1,-1) is worth 12"),
    ("big", "tile 2,-2 2,0", "G9", "wood harbor (2,0) side SE touches wood (2,0)"),
    ("big", "harbor 0,-3 2,0", "G9", "wood harbor (0,-3) side W touches wood (-1,-2)"),
    ("big", "harbor 2,-3 2,0", "G9", "wood harbor (2,-3) side E touches wood (2,-2)"),
    ("big", "harbor 1,-3 2,-3", "G10", "3:1 at (2,-3) side E is next to 3:1 at (2,-1) side NE"),
    ("big", "harbor 0,-3 1,-3", "G10", "3:1 at (-2,-1) side NW is next to 3:1 at (0,-3) side W"),
    ("big", "tile 2,-3 0,-2", "G11", "brick is 5 roads away from 1 spot(s)"),
    # the box itself
    ("base", "movehex 0,0 3,-3", "B1 G11", "hex (0, 0) missing"),
    ("base", "movehex 0,0 1,0", "B1 G8 G11", "hex (1, 0) given 2 times"),
    ("big", "movehex -3,0 3,-3", "B1 B5 G1 G3 G9 G10 G11", "hex (3, -3) is not on this island"),
    ("base", "setnumber 0,0 5", "B3", "number 9 used 1 times, box has 2"),
    ("base", "number -1,0 0,0", "B3 G3 G4 G8", "desert (-1,0) carries a 9"),
    ("big", "setnumber 0,1 2", "B3", "number 2 used 3 times, box has 2"),
    ("base", "setresource 1,0 5; setnumber 1,0 0", "B2 B3 G4", "2 desert tiles, box has 1"),
    ("base", "setharbor 2,-1 5", "B4 G10", "0 harbors of type 3, box has 1"),
    ("big", "setharbor 0,-3 1", "B4", "1 harbors of type 2, box has 2"),
    ("base", "moveharbor 1,-2 2,-2,4", "B5", "harbor (2, -2, 4) is not an official spot"),     # one side along
    ("base", "moveharbor 0,-2 0,-2,0", "B5 G9 G10", "harbor (0,-2) side 0 is inland"),
    ("big", "moveharbor 1,-3 0,-3,4", "B5", "two harbors share a corner"),
    ("big", "moveharbor 2,-3 1,-3,4", "B5 G9 G10", "two harbors on the same side"),
    ("big", "moveharbor 2,-3 0,0,0", "B5 G9 G10", "harbor (0,0) side 0 is inland"),
]


def change(b, text):
    t, h = [list(x) for x in b.tiles], [list(x) for x in b.harbors]
    for step in text.split("; "):
        what, a, z = step.split()
        a, z = tuple(map(int, a.split(","))), tuple(map(int, z.split(",")))
        pile = h if "harbor" in what else t
        i = next(k for k, x in enumerate(pile) if tuple(x[:2]) == a)
        if what in ("tile", "number", "harbor"):
            j = next(k for k, x in enumerate(pile) if tuple(x[:2]) == z)
            span = slice(2, 4) if what == "tile" else slice(3, 4)
            pile[i][span], pile[j][span] = pile[j][span], pile[i][span]
        elif what == "setresource":
            t[i][2] = z[0]
        elif what in ("setnumber", "setharbor"):
            pile[i][3] = z[0]
        elif what in ("movehex", "moveharbor"):
            pile[i][:len(z)] = z
    return R.Board(b.id, b.mode, [tuple(x) for x in t], [tuple(x) for x in h])


def verdicts(b):
    """Failing rules by the quick version (None if it leaves the board to the plain one) and the plain one."""
    slow = R.plain_check(b)
    g, fast = R.geo(b.mode), None
    if len(b.tiles) == g.T and len(b.harbors) == g.H:
        B = R.Batch(b.mode, [b])
        ok = R.judge(B)
        if B.shape[0]:
            fast = {r for r in R.RULES if not ok[r][0]}
    return fast, {r for r in R.RULES if slow[r]}, slow


def agree(boards):
    """Run both implementations over many boards; returns disagreements and pass/fail counts per rule."""
    B = R.Batch(boards[0].mode, boards)
    ok, clash, tally = R.judge(B), [], {r: [0, 0] for r in R.RULES}
    for k, b in enumerate(boards):
        slow = R.plain_check(b)
        if not B.shape[k]:
            if not slow["B1"]:
                clash.append((k, "B1"))
            continue
        for r in R.RULES:
            tally[r][bool(slow[r])] += 1
            if bool(ok[r][k]) != (not slow[r]):
                clash.append((k, r))
    return clash, tally


def shaken(good, n, rng, kinds):
    """The good board with one to three random swaps."""
    out = []
    for _ in range(n):
        t, h = [list(x) for x in good.tiles], [list(x) for x in good.harbors]
        for _ in range(rng.integers(1, 4)):
            what = kinds[rng.integers(len(kinds))]
            pile, span = (h, slice(3, 4)) if what == "harbor" else (t, dict(tile=slice(2, 4), number=slice(3, 4), resource=slice(2, 3))[what])
            i, j = rng.choice(len(pile), 2, replace=False)
            pile[i][span], pile[j][span] = pile[j][span], pile[i][span]
        out.append(R.Board("s", good.mode, [tuple(x) for x in t], [tuple(x) for x in h]))
    return out


def corrupted(good, n, rng):
    """The good board with one to three fields overwritten by junk, tiles and harbors in random order."""
    out = []
    for _ in range(n):
        t, h = [list(x) for x in good.tiles], [list(x) for x in good.harbors]
        for _ in range(rng.integers(1, 4)):
            pile = t if rng.random() < 0.5 else h
            pile[rng.integers(len(pile))][rng.integers(4)] = int(rng.integers(-4, 15))
        rng.shuffle(t)
        rng.shuffle(h)
        out.append(R.Board("c", good.mode, [tuple(x) for x in t], [tuple(x) for x in h]))
    return out


def run():
    bad = []

    def check(name, fine, detail=""):
        if not fine:
            bad.append(name)
            print(f"  FAILED: {name} {detail}")
        return fine

    # ---- geometry, known counts for these islands and the two derivations against each other
    for mode, facts in (("base", (19, 54, 72, 30, 42, 7, 12)), ("big", (30, 80, 109, 38, 71, 14, 4))):
        g = R.geo(mode)
        cells = tuple(g.tiles)
        cs, pairs, where, roads = R.plain_geo(cells)
        check(f"{mode} counts", (g.T, g.V, len(g.roads), g.C, len(g.pa), len(g.inner), len(g.syms)) == facts)
        check(f"{mode} same hexes", sorted(cells) == sorted(R.plain_cells(mode)))
        check(f"{mode} plain counts", (len(where), sum(map(len, roads.values())) // 2, len(pairs)) == (facts[1], facts[2], facts[4]))
        check(f"{mode} touching pairs", {frozenset(p) for p in pairs} == {frozenset(p) for p in zip(g.pa.tolist(), g.pb.tolist())})
        check(f"{mode} touching = one hex width apart",
              {frozenset(p) for p in pairs} == {frozenset((i, j)) for i in range(g.T) for j in range(i)
                                                if math.dist(g.xy[i], g.xy[j]) < 1.01})
        check(f"{mode} coast is one closed loop of separate sides", len(set(g.coast)) == g.C and
              all(R.nb(t, s) not in g.at for t, s in g.coast) and
              all(R.corner(*g.coast[k][0], R.SIDE_ENDS[g.coast[k][1]][1]) ==
                  R.corner(*g.coast[(k + 1) % g.C][0], R.SIDE_ENDS[g.coast[(k + 1) % g.C][1]][0]) for k in range(g.C)))
    check("official base harbors listed in coast order", list(R.geo("base").official) ==
          [R.geo("base").coast.index(((q, r), s)) for q, r, s in R.BOX["base"]["spots"]])
    print("1. geometry: base 19 hexes, 54 spots, 72 roads; big 30 hexes, 80 spots, 109 roads: "
          + ("ok" if not bad else "FAILED"))

    # ---- good boards
    good = {m: R.parse(x) for m, x in GOOD.items()}
    n = len(bad)
    for m, b in good.items():
        fast, slow, why = verdicts(b)
        check(f"good {m} board", fast == slow == set(), f"{fast} {slow}")
        check(f"good {m} board touches the limits", max(R.plain_measure(b)["dots"]) == R.BOX[m]["market"][1]
              and min(R.plain_measure(b)["dots"]) == R.BOX[m]["market"][0] and R.plain_measure(b)["best"] == 11)
        for sym in range(3):                                # the order of tiles and harbors on the line must not matter
            rng = np.random.default_rng(sym)
            t, h = list(b.tiles), list(b.harbors)
            rng.shuffle(t)
            rng.shuffle(h)
            f, s, _ = verdicts(R.Board("x", m, [tuple(map(int, x)) for x in t], [tuple(map(int, x)) for x in h]))
            check(f"good {m} board, lines shuffled", f == s == set())
    print("2. good boards pass every rule, also with their tiles listed in another order: " + ("ok" if n == len(bad) else "FAILED"))

    # ---- broken boards
    print("3. boards broken on purpose")
    seen = {}
    for m, how, want, words in BROKEN:
        b = change(good[m], how)
        fast, slow, why = verdicts(b)
        rules = set(want.split())
        text = [x for r in rules for x in why[r]]
        fine = check(f"{m} {how}", slow == rules and fast in (None, rules) and any(words in x for x in text),
                     f"wanted {want}, quick says {fast}, plain says {slow}: {text}")
        for r in rules:
            seen.setdefault((m, r), []).append(len(rules) == 1)
        print(f"   {'ok ' if fine else 'BAD'} {m:<5}{want:<14}{how.replace('number ', 'num '):<43}{words}")
    for m in R.BOX:
        for r in R.RULES:
            if r[0] == "G":
                check(f"{m} {r} has a board that breaks only this rule", any(seen.get((m, r), [])))
            elif r != "B1":
                check(f"{r} was broken at least once", any((x, r) in seen for x in R.BOX))
    print(f"   {len(BROKEN)} boards; every guarantee G1-G11 fires on its own, base and big")

    # ---- both implementations on many boards
    n = len(bad)
    rng = np.random.default_rng(7)
    for m, b in good.items():
        piles = {
            "random": R.make_random(m, 1500, rng),
            "typical": R.make_random(m, 500, rng, typical=True),
            "nearly good": shaken(b, 4000, rng, ("tile", "number", "resource", "harbor")),
            "one kind of swap": shaken(b, 1500, rng, ("harbor",)) + shaken(b, 1500, rng, ("number",)),
            "corrupted": corrupted(b, 3000, rng),
        }
        total, tally = 0, {r: [0, 0] for r in R.RULES}
        for name, boards in piles.items():
            clash, got = agree(boards)
            total += len(boards)
            check(f"both implementations agree on {name} {m} boards", not clash, str(clash[:5]))
            for r in R.RULES:
                tally[r] = [x + y for x, y in zip(tally[r], got[r])]
        least = min((min(v), r) for r, v in tally.items() if r != "B1")
        check(f"{m}: every rule seen passing and failing often", least[0] >= 100, str(tally))
        print(f"4. {m}: quick and plain version agree on {total} random, nearly good and corrupted boards "
              f"(each rule passed and failed at least {least[0]} times)" + ("" if n == len(bad) else " FAILED"))

    # ---- measurements
    n = len(bad)
    m = R.plain_measure(good["base"])                       # worked out by hand from the drawing at the top
    check("dots by hand", m["dots"] == [11, 11, 12, 12, 12] and m["gap"] == 1)
    check("best spot and 10+ spots by hand", m["best"] == 11 and m["rich"] == 6)
    check("brick lean by hand", abs(m["lean"][1] - 3 * math.sqrt(3) / 11) < 1e-12)
    check("area spread by hand", abs(m["heat"] - 9 / 7) < 1e-12)
    check("furthest spot from brick by hand", m["far"][1] == 4)
    for mode, b in good.items():
        boards = R.make_random(mode, 400, rng) + shaken(b, 200, rng, ("tile", "number")) + [b]
        boards = [x for x in boards if not R.plain_check(x)["B3"]]
        B = R.Batch(mode, boards)
        R.judge(B)
        quick = R.measure(B)
        for k, x in enumerate(boards):
            slow = R.plain_measure(x)
            for key, v in slow.items():
                if not np.allclose(quick[key][k], v, atol=1e-9):
                    check(f"{mode} measurement {key}", False, f"{quick[key][k]} against {v}")
                    break
    print("5. measurements match numbers worked out by hand and the second implementation: " + ("ok" if n == len(bad) else "FAILED"))

    # ---- variety
    n = len(bad)
    for mode, b in good.items():
        g = R.geo(mode)
        at = {(q, r): (k, x) for q, r, k, x in b.tiles}
        turned = [R.Board("t", mode, [(*g.tiles[p[i]], *at[t]) for i, t in enumerate(g.tiles)], b.harbors) for p in g.syms]
        v = R.variety(R.Batch(mode, turned + [b]))
        check(f"{mode} repeats", (v["copies"], v["copies_map"], v["copies_turned"]) == (1, 1, len(g.syms)), str(v))
        clones = R.placement(R.Batch(mode, [b] * 50).res, list(range(6)))
        check(f"{mode} fifty clones give skew 1", 0.98 < clones[4] <= 1, str(clones[2:]))
        blind = R.make_random(mode, 1200, rng)
        v = R.variety(R.Batch(mode, blind))
        luck = sum((k / g.T) ** 2 for k in R.BOX[mode]["tiles"])
        check(f"{mode} random boards look unrelated", v["copies_turned"] == 0 and abs(v["same_res"] - luck) < 0.003, str(v))
        clean = R.placement(R.Batch(mode, blind).res, list(range(6)))
        check(f"{mode} no habit found in blind boards", clean[4] < 0.03 and clean[3] > 1e-4, str(clean[2:]))
        stuck = []
        for x in blind:                                     # the same boards with a desert always in the middle
            i = next(k for k, t in enumerate(x.tiles) if t[2] == R.DESERT)
            j = next(k for k, t in enumerate(x.tiles) if t[:2] == (0, 0))
            t = list(x.tiles)
            t[i], t[j] = (*t[i][:2], *t[j][2:]), (*t[j][:2], *t[i][2:])
            stuck.append(R.Board("d", mode, t, x.harbors))
        habit = R.placement(R.Batch(mode, stuck).res, list(range(6)))
        check(f"{mode} desert stuck in the middle is noticed", habit[2] > 20 and habit[3] < 1e-9 and habit[4] > 0.1, str(habit[2:]))
    print("6. repeats, turned copies and a desert that never moves are noticed; blind boards are not accused: "
          + ("ok" if n == len(bad) else "FAILED"))

    # ---- the command itself
    n = len(bad)
    me = os.path.join(os.path.dirname(os.path.abspath(__file__)), "referee.py")
    with tempfile.TemporaryDirectory() as d:
        def call(text, *extra):
            path = os.path.join(d, "boards.txt")
            with open(path, "w") as f:
                f.write(text)
            p = subprocess.run([sys.executable, me, path, *extra], capture_output=True, text=True)
            return p.returncode, p.stdout + p.stderr

        both = GOOD["base"] + "\n" + GOOD["big"] + "\n"
        code, out = call(both)
        check("good file: exit 0", code == 0 and "VERDICT: PASS, 2 boards" in out, out[-300:])
        for m, how, want, _ in BROKEN:
            code, out = call(both + R.to_line(change(good[m], how)).replace("good", "culprit", 1) + "\n")
            named = {ln.split()[0] for ln in out.split("\nfirst failure")[0].splitlines()
                     if ln[:1] in "BG" and ln.endswith(" culprit")}
            check(f"file with one broken board: exit 1 and named ({m} {how})", code == 1 and set(want.split()) == named
                  and "1 broken" in out, f"exit {code}, {named}")
        for label, text, want in (("empty file", "", 2), ("blank lines only", "\n\n", 2),
                                  ("cut-off line", GOOD["base"][:200], 1), ("a letter", both.replace(" 19 ", " x9 "), 1),
                                  ("one number too many", GOOD["big"] + " 3", 1), ("unknown size", both.replace(" big ", " huge "), 1),
                                  ("small board called big", GOOD["base"].replace(" base ", " big "), 1),
                                  ("no harbors at all", GOOD["base"].split(" 9 0 -2 4 ")[0] + " 0", 1)):
            code, out = call(text)
            check(f"{label}: exit {want}", code == want and "VERDICT: FAIL" in out, f"exit {code}")
        check("missing file: exit 2", subprocess.run([sys.executable, me, os.path.join(d, "none")], capture_output=True).returncode == 2)
        code, out = call(both, "--csv", os.path.join(d, "x.csv"), "--maps", "--show", "good", "--all-ids")
        with open(os.path.join(d, "x.csv")) as f:
            rows = [x.rstrip("\n").split(",") for x in f]
        check("csv, maps and drawing", code == 0 and len(rows) == 3 and len({len(x) for x in rows}) == 1 and "harbors:" in out, out[-300:])
    print("7. exit codes: good file 0, any broken board 1 (and it is named), nothing to check 2: " + ("ok" if n == len(bad) else "FAILED"))

    print(f"\nSELF-TEST {'PASSED' if not bad else f'FAILED ({len(bad)}): ' + '; '.join(bad[:10])}")
    return 1 if bad else 0
