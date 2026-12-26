#!/usr/bin/env python3
"""Independent referee: replays games logged by `sim --log` with its own geometry and rules.

  ./sim boards.txt 5 1 [players] --log /tmp/games.log > /dev/null
  python3 replay_check.py boards.txt /tmp/games.log

Shares no code with sim.c. Stops at the first illegal event, wrong payout or wrong score.
"""
import sys
from collections import Counter, defaultdict

NAMES = "wood brick sheep wheat ore".split()
CORNER = [(0, -2), (1, -1), (1, 1), (0, 2), (-1, 1), (-1, -1)]          # N NE SE S SW NW
SIDE = {0: (1, 2), 1: (2, 3), 2: (3, 4), 3: (4, 5), 4: (5, 0), 5: (0, 1)}  # E SE SW W NW NE
ROAD, SETT, CITY, DEV = Counter({0: 1, 1: 1}), Counter({0: 1, 1: 1, 2: 1, 3: 1}), Counter({3: 2, 4: 3}), Counter({2: 1, 3: 1, 4: 1})


class Bad(Exception):
    pass


def need(c, msg):
    if not c:
        raise Bad(msg)


def read_boards(path):
    out = []
    for line in open(path):
        t = line.split()
        if not t or t[0].startswith("#"):
            continue
        mode, n = t[1], int(t[2])
        v = list(map(int, t[3:]))
        hexes = {(v[4 * i], v[4 * i + 1]): (v[4 * i + 2], v[4 * i + 3]) for i in range(n)}
        k = 4 * n
        harb = {}
        for i in range(v[k]):
            q, r, s, ty = v[k + 1 + 4 * i : k + 5 + 4 * i]
            for c in SIDE[s]:
                harb[(2 * q + r + CORNER[c][0], 3 * r + CORNER[c][1])] = ty
        at = defaultdict(list)
        nb = defaultdict(set)
        for (q, r) in hexes:
            cs = [(2 * q + r + a, 3 * r + b) for a, b in CORNER]
            for i, c in enumerate(cs):
                at[c].append((q, r))
                nb[c].add(cs[(i + 1) % 6])
                nb[c].add(cs[i - 1])
        out.append((t[0], mode, hexes, harb, at, nb))
    return out


class Game:
    def __init__(s, board, players):
        s.id, s.mode, s.hexes, s.harb, s.at, s.nb = board
        s.n = players
        s.total = 24 if s.mode == "big" else 19
        s.bank = Counter({r: s.total for r in range(5)})
        s.hand = [Counter() for _ in range(players)]
        s.build = {}   # corner -> (player, 1|2)
        s.road = {}    # frozenset(corner, corner) -> player
        s.deck = Counter({0: 20, 1: 5, 2: 3, 3: 3, 4: 3} if s.mode == "big" else {0: 14, 1: 5, 2: 2, 3: 2, 4: 2})
        s.old = [Counter() for _ in range(players)]
        s.new = [Counter() for _ in range(players)]
        s.kn = [0] * players
        s.army = s.long = -1
        des = [h for h, (r, _) in s.hexes.items() if r == 5]
        s.robber = des[-1] if des else None
        s.turn, s.nturn, s.phase = None, 0, "setup"
        s.free = 0
        s.devplayed = s.rolled = False
        s.moverob = False
        s.setup = []
        s.pend = None      # expected payouts still to be logged
        s.disc = Counter()
        s.actor = None
        s.over = False
        s.lcache = (None, None)

    # -- helpers
    def size(s, p):
        return sum(s.hand[p].values())

    def pay(s, p, cost):
        for r, k in cost.items():
            need(s.hand[p][r] >= k, f"player {p} cannot pay {NAMES[r]}")
            s.hand[p][r] -= k
            s.bank[r] += k

    def longest(s, p):
        adj = defaultdict(list)
        for e, o in s.road.items():
            if o == p:
                a, b = tuple(e)
                adj[a].append((b, e))
                adj[b].append((a, e))

        def go(v, used):
            best = 0
            for u, e in adj[v]:
                if e in used:
                    continue
                stop = u in s.build and s.build[u][0] != p
                best = max(best, 1 + (0 if stop else go(u, used | {e})))
            return best

        return max((go(v, frozenset()) for v in list(adj)), default=0)

    def who_long(s):
        key = (len(s.road), len(s.build))
        if s.lcache[0] != key:
            s.lcache = (key, [s.longest(p) for p in range(s.n)])
        L = s.lcache[1]
        m = max(L)
        if m < 5:
            return -1
        if s.long >= 0 and L[s.long] == m:
            return s.long
        return L.index(m) if L.count(m) == 1 else -1

    def visible(s, p):
        return sum(k for o, k in s.build.values() if o == p) + 2 * (s.army == p) + 2 * (s.long == p)

    def points(s, p):
        return s.visible(p) + s.old[p][1] + s.new[p][1]

    def ratio(s, p, r):
        best = 4
        for v, (o, _) in s.build.items():
            if o == p and v in s.harb:
                best = min(best, 3 if s.harb[v] == 5 else 2 if s.harb[v] == r else 4)
        return best

    def payouts(s, num):
        due = defaultdict(Counter)
        for h, (res, n) in s.hexes.items():
            if n == num and h != s.robber:
                for v in ((2 * h[0] + h[1] + a, 3 * h[1] + b) for a, b in CORNER):
                    if v in s.build:
                        o, k = s.build[v]
                        due[res][o] += k
        out = Counter()
        for res, d in due.items():
            tot = sum(d.values())
            if tot <= s.bank[res]:
                for o, k in d.items():
                    out[(o, res)] = k
            elif len(d) == 1 and s.bank[res] > 0:
                out[(next(iter(d)), res)] = s.bank[res]
        return out

    def settled(s):
        """nothing may be left open before the next free action"""
        need(not s.pend, f"payout missing {dict(s.pend or {})}")
        need(not +s.disc, "discard missing")
        need(not s.moverob, "robber was not moved")
        need(s.who_long() == s.long, "longest road holder is wrong")

    def conserve(s):
        for r in range(5):
            need(s.bank[r] >= 0 and s.bank[r] + sum(h[r] for h in s.hand) == s.total, f"{NAMES[r]} cards not conserved")

    # -- events
    def ev(s, t):
        k, a = t[0], list(map(int, t[1:]))
        need(not s.over, "event after the end")
        if s.phase == "play" and k not in "ZL" and s.turn is not None and s.actor == s.turn and k not in ("A",):
            need(k == "f" or s.free or not (s.rolled and s.points(s.turn) >= 10 and not s.moverob and not s.pend and not +s.disc and k not in "RTP"), "a win was missed")
        if s.moverob:
            need(k in "BXA", "robber must be moved first")
        if k == "S":
            p, v = a[0], (a[1], a[2])
            need(v in s.at and v not in s.build and all(u not in s.build for u in s.nb[v]), "illegal settlement spot")
            need(sum(1 for o, c in s.build.values() if o == p and c == 1) < 5, "out of settlements")
            if s.phase == "setup":
                order = list(range(s.n)) + list(range(s.n))[::-1]
                need(len(s.setup) < 2 * s.n and order[len(s.setup)] == p, "draft order")
                need(len(s.road) == len(s.setup), "road missing in the draft")
                s.setup.append((p, v))
                if len(s.setup) > s.n:
                    s.pend = Counter((p, s.hexes[h][0]) for h in s.at[v] if s.hexes[h][0] != 5)
            else:
                s.settled()
                need(p == s.actor and s.rolled, "not this player's turn")
                need(any(s.road.get(frozenset((v, u))) == p for u in s.nb[v]), "no road to the settlement")
                s.pay(p, SETT)
            s.build[v] = (p, 1)
        elif k == "R":
            p, u, v = a[0], (a[1], a[2]), (a[3], a[4])
            e = frozenset((u, v))
            need(v in s.nb[u] and e not in s.road, "illegal road spot")
            need(sum(1 for o in s.road.values() if o == p) < 15, "out of roads")
            if s.phase == "setup":
                need(not s.pend, "starting cards missing")
                need(s.setup[-1][0] == p and s.setup[-1][1] in e, "first road must touch the new settlement")
            else:
                need(p == s.actor and s.rolled, "not this player's turn")
                ok = any(
                    (x in s.build and s.build[x][0] == p)
                    or (x not in s.build and any(s.road.get(frozenset((x, y))) == p for y in s.nb[x]))
                    for x in (u, v)
                )
                need(ok, "road is not connected")
                if s.free:
                    s.free -= 1
                else:
                    s.settled()
                    s.pay(p, ROAD)
            s.road[e] = p
        elif k == "G":
            need(s.pend and s.pend[(a[0], a[1])] > 0, "wrong starting card")
            s.pend[(a[0], a[1])] -= 1
            s.pend = +s.pend
            s.hand[a[0]][a[1]] += 1
            s.bank[a[1]] -= 1
        elif k == "U":
            if s.phase == "setup":
                need(len(s.setup) == 2 * s.n and len(s.road) == 2 * s.n, "draft incomplete")
                s.phase = "play"
            else:
                need(s.rolled, "turn without a roll")
                need(s.points(s.turn) < 10, "a win was missed")
            s.settled()
            s.conserve()
            need(a[0] == s.nturn % s.n, "turn order")
            for p in range(s.n):
                s.old[p] += s.new[p]
                s.new[p] = Counter()
            s.turn = s.actor = a[0]
            s.nturn += 1
            s.devplayed = s.rolled = False
        elif k == "Q":
            need(s.n >= 5 and s.points(s.turn) < 10, "special building phase only with 5-6 players")
            s.settled()
            for p in (s.actor,):
                s.old[p] += s.new[p]
                s.new[p] = Counter()
            s.actor = a[0]
        elif k == "D":
            need(not s.rolled and s.actor == s.turn and all(1 <= x <= 6 for x in a), "bad roll")
            s.settled()
            s.rolled = True
            if sum(a) == 7:
                s.disc = Counter({p: s.size(p) // 2 for p in range(s.n) if s.size(p) > 7})
                s.moverob = True
            else:
                s.pend = s.payouts(sum(a))
            return sum(a)
        elif k == "P":
            need(s.pend and s.pend.get((a[0], a[1])) == a[2], "wrong payout")
            del s.pend[(a[0], a[1])]
            s.hand[a[0]][a[1]] += a[2]
            s.bank[a[1]] -= a[2]
        elif k == "X":
            need(s.disc[a[0]] > 0 and s.hand[a[0]][a[1]] > 0, "wrong discard")
            s.disc[a[0]] -= 1
            s.hand[a[0]][a[1]] -= 1
            s.bank[a[1]] += 1
        elif k == "B":
            h = (a[1], a[2])
            need(s.moverob and not +s.disc and a[0] == s.turn and h in s.hexes and h != s.robber, "illegal robber move")
            s.robber, s.moverob = h, False
            s.steal = {
                s.build[v][0]
                for v in ((2 * h[0] + h[1] + x, 3 * h[1] + y) for x, y in CORNER)
                if v in s.build and s.build[v][0] != s.turn and s.size(s.build[v][0]) > 0
            }
            return "B"
        elif k == "T":
            need(s.last == "B" and a[1] in s.steal and s.hand[a[1]][a[2]] > 0, "illegal steal")
            s.hand[a[1]][a[2]] -= 1
            s.hand[a[0]][a[2]] += 1
            s.steal = set()
        elif k == "K":
            s.usedev(a[0], 0)
            s.kn[a[0]] += 1
            s.moverob = True
        elif k == "A":
            need(s.kn[a[0]] >= 3 and s.kn[a[0]] > max(x for p, x in enumerate(s.kn) if p != a[0]), "largest army")
            s.army = a[0]
        elif k == "L":
            need(a[0] == s.who_long(), "longest road holder is wrong")
            s.long = a[0]
        elif k == "C":
            s.settled()
            v = (a[1], a[2])
            need(a[0] == s.actor and s.rolled and s.build.get(v) == (a[0], 1), "illegal city")
            need(sum(1 for o, c in s.build.values() if o == a[0] and c == 2) < 4, "out of cities")
            s.pay(a[0], CITY)
            s.build[v] = (a[0], 2)
        elif k == "V":
            s.settled()
            need(a[0] == s.actor and s.rolled and s.deck[a[1]] > 0, "illegal dev card")
            s.pay(a[0], DEV)
            s.deck[a[1]] -= 1
            s.new[a[0]][a[1]] += 1
        elif k == "N":
            s.settled()
            p, g, n, r = a
            need(p == s.turn and s.actor == s.turn and s.rolled and g != r and n == s.ratio(p, g) and s.hand[p][g] >= n and s.bank[r] > 0, "illegal bank trade")
            s.hand[p][g] -= n
            s.bank[g] += n
            s.hand[p][r] += 1
            s.bank[r] -= 1
        elif k == "W":
            s.settled()
            p, q, g, r = a
            need(p == s.turn and s.actor == s.turn and s.rolled and p != q and g != r and s.hand[p][g] > 0 and s.hand[q][r] > 0, "illegal trade")
            need(max(s.visible(p), s.visible(q)) < 8, "traded with a player at 8+ points")
            for x, y, c in ((p, q, g), (q, p, r)):
                s.hand[x][c] -= 1
                s.hand[y][c] += 1
        elif k == "Y":
            s.usedev(a[0], 3)
            for r in a[1:]:
                need(s.bank[r] > 0, "year of plenty from an empty bank")
                s.bank[r] -= 1
                s.hand[a[0]][r] += 1
        elif k == "M":
            s.usedev(a[0], 4)
            for p in range(s.n):
                if p != a[0]:
                    s.hand[a[0]][a[1]] += s.hand[p][a[1]]
                    s.hand[p][a[1]] = 0
        elif k == "F":
            s.usedev(a[0], 2)
            s.free = 2
        elif k == "f":
            s.free = 0
        elif k == "Z":
            s.settled()
            s.conserve()
            pts = [s.points(p) for p in range(s.n)]
            need(pts == a[2:], f"final points {a[2:]} but referee counts {pts}")
            need(a[1] == s.nturn, "turn count")
            if a[0] >= 0:
                need(a[0] == s.turn == s.actor and pts[a[0]] >= 10, "winner is wrong")
            s.over = True
        else:
            raise Bad("unknown event")
        return k

    def usedev(s, p, t):
        s.settled()
        need(p == s.turn == s.actor and not s.devplayed and s.old[p][t] > 0, "illegal dev card play")
        need(t == 0 or s.rolled, "only knights are played before the roll")
        s.old[p][t] -= 1
        s.devplayed = True


def main():
    boards = read_boards(sys.argv[1])
    g, games, events, dice, devs, robs = None, 0, 0, Counter(), Counter(), 0
    for no, line in enumerate(open(sys.argv[2]), 1):
        t = line.split()
        if t[0] == "#":
            need(g is None or g.over, "game cut short")
            g = Game(boards[int(t[1])], int(t[3]))
            g.last = None
            games += 1
            continue
        try:
            if g.last == "B" and t[0] != "T":
                need(not g.steal, "robber did not steal although it could")
            r = g.ev(t)
            g.last = t[0]
        except Bad as e:
            sys.exit(f"ILLEGAL at line {no}: {line.strip()!r}: {e} (board {g.id}, game {games})")
        events += 1
        if t[0] == "D":
            dice[r] += 1
        if t[0] == "V":
            devs[int(t[2])] += 1
    need(g.over, "last game cut short")
    n = sum(dice.values())
    chi = sum((dice[k] - n * (6 - abs(7 - k)) / 36) ** 2 / (n * (6 - abs(7 - k)) / 36) for k in range(2, 13))
    print(f"{games} games, {events} events: every one legal, all payouts and final scores agree")
    print(f"dice: {n} rolls, chi-square {chi:.1f} on 10 df (95% limit 18.3); dev cards drawn {dict(sorted(devs.items()))}")


if __name__ == "__main__":
    main()
