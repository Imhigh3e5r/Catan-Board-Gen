/* Seafarers, and one set of functions for every kind of board. Pure functions, no DOM.
   New Shores: a big island where everyone starts, made with the normal formula, and small islands to sail to.
   New World: all the islands are different every time. The land is laid out first, then the same formula fills it.
   Deans Way: a house setup. One island along a long side of the frame, gold in the two far corners, the rest face down. */
function makeSea(E) {
  'use strict';
  const { DIRS, SPEC, G, PIP, DESERT, GOLD, SEA, shuffle } = E;
  const POINTS = [
    [0, -2],
    [1, -1],
    [1, 1],
    [0, 2],
    [-1, 1],
    [-1, -1]
  ]; // the corners of a tile, clockwise from the top
  const sum = l => l.reduce((a, b) => a + b, 0);
  const bagOf = tiles => tiles.flatMap((c, r) => Array(c).fill(r));

  /* ---------- the sea frame: seven rows. The middle row starts and ends with sea that is printed on the frame ---------- */
  const FRAMES = {};
  function frame(wide) {
    if (FRAMES[wide]) return FRAMES[wide];
    const a = -(wide >> 1),
      z = a + wide - 1,
      cells = [],
      ends = [],
      id = new Map(),
      points = new Map();
    for (let r = -3; r <= 3; r++)
      for (let q = Math.max(a, a - r); q <= Math.min(z, z - r); q++)
        (r === 0 && (q === a || q === z) ? ends : cells).push([q, r]);
    const all = cells.concat(ends);
    all.forEach((c, i) => id.set(c.join(), i));
    const nb = all.map(([q, r]) => DIRS.map(([x, y]) => id.get([q + x, r + y].join())).filter(i => i !== undefined));
    cells.forEach(([q, r], i) =>
      POINTS.forEach(([x, y]) => {
        const k = [2 * q + r + x, 3 * r + y].join();
        points.set(k, (points.get(k) || []).concat(i));
      })
    );
    return (FRAMES[wide] = { wide, cells, ends, id, nb, corners: [...points.values()] });
  }

  /* ---------- New Shores ----------
     tiles and nums: what goes on the small islands, sea included. shift: where the big island sits in the frame. */
  const SHORES = {
    3: {
      wide: 7,
      mode: 'isle3',
      shift: [-1, 1],
      tiles: [0, 2, 1, 1, 2, 0, 2, 4],
      nums: [3, 4, 4, 5, 8, 9, 10, 12]
    },
    4: {
      wide: 8,
      mode: 'base',
      shift: [-2, 1],
      tiles: [1, 2, 1, 1, 2, 0, 2, 4],
      nums: [2, 3, 4, 5, 6, 8, 9, 10, 11]
    },
    5: {
      wide: 10,
      mode: 'isle6',
      shift: [0, 0],
      tiles: [1, 2, 1, 1, 2, 0, 3, 2],
      nums: [2, 3, 4, 5, 6, 8, 9, 10, 11, 12]
    }
  };
  SHORES[6] = SHORES[5];
  for (const C of Object.values(SHORES)) {
    if (C.spots) continue;
    const F = frame(C.wide),
      [dq, dr] = C.shift;
    C.main = G[C.mode].hexes.map(h => F.id.get([h.q + dq, h.r + dr].join())); // cell of every big island tile
    const big = new Set(C.main);
    C.spots = F.cells.map((_, i) => i).filter(i => !big.has(i) && !F.nb[i].some(j => big.has(j))); // cells for the small islands
    const at = new Map(C.spots.map((c, i) => [c, i]));
    C.nb = C.spots.map(c => F.nb[c].filter(j => at.has(j)).map(j => at.get(j)));
    C.corners = F.corners.map(l => l.filter(c => at.has(c)).map(c => at.get(c))).filter(l => l.length);
  }
  /* ---------- Deans Way ----------
     The frame holds 63 tiles: 24 on the starting island, gold in both far corners and a face down pile of 37.
     BOX and TOKENS: all of it together, the same tiles and numbers as New World for 5-6. DOWN: a spot that nobody has explored. */
  const DOWN = 8,
    BOX = [7, 7, 7, 7, 7, 3, 4, 21],
    TOKENS = SPEC.world6.nums,
    FACES = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12],
    DEANS = { wide: 11, mode: 'deans', shift: [0, 0] };
  DEANS.main = G.deans.hexes.map(h => frame(11).id.get([h.q, h.r].join()));
  DEANS.spots = ['-2,-3', '5,-3'].map(k => frame(11).id.get(k));
  // what goes into the pile: tiles by kind, and the number tokens, or null when the gold uses a token that is not there
  function pile(gold, b) {
    const S = SPEC.deans,
      nums = TOKENS.slice(),
      used = b ? E.tally([...b.res], 8) : S.tiles;
    for (const n of [...(b ? [...b.num].filter(x => x) : S.nums), ...gold]) {
      const i = nums.indexOf(n);
      if (i < 0) return null;
      nums.splice(i, 1);
    }
    const tiles = BOX.map((c, r) => c - (used[r] || 0) - (r === GOLD ? 2 : 0));
    return tiles.some(n => n < 0) ? null : { tiles, nums };
  }
  // numbers for the two gold fields: equally good, less so with the dot slider up. Only crazy mode gives one a 6 or 8
  function corners(R, dots = 0, crazy) {
    if (crazy) return shuffle([R() < 0.5 ? 6 : 8, R() < 0.5 ? 2 : 12], R);
    const list = [];
    for (const a of FACES)
      for (const b of FACES)
        if (a !== b && PIP[a] < 5 && PIP[b] < 5 && Math.abs(PIP[a] - PIP[b]) <= dots / 3 && (dots || PIP[a] > 1))
          list.push([a, b]);
    return list[(R() * list.length) | 0];
  }
  const golden = nums => ({ res: Uint8Array.of(GOLD, GOLD), num: Uint8Array.from(nums) });

  // how good a set of small islands is. dots: what the big island pays, per resource
  function isles(seats, res, num, dots) {
    const C = SHORES[seats],
      n = res.length,
      own = new Int8Array(n).fill(-1),
      size = [],
      best = [],
      total = dots.slice(),
      here = [0, 0, 0, 0, 0];
    let clump = 0,
      red = 0,
      same = 0,
      low = 0,
      gild = 0;
    for (let i = 0; i < n; i++) {
      const r = res[i];
      if (r === SEA) continue;
      if (r === GOLD) {
        if (PIP[num[i]] === 5) gild++;
      } else {
        total[r] += PIP[num[i]];
        here[r]++;
      }
      for (const j of C.nb[i])
        if (j > i && res[j] !== SEA) {
          if (res[j] === r) clump++;
          if (num[i] === num[j]) same++;
          if (PIP[num[i]] === 5 && PIP[num[j]] === 5) red++;
          if (PIP[num[i]] === 1 && PIP[num[j]] === 1) low++;
        }
      if (own[i] < 0) {
        const id = size.length,
          todo = [i];
        own[i] = id;
        size.push(0);
        best.push(0);
        while (todo.length) {
          const a = todo.pop();
          size[id]++;
          for (const j of C.nb[a])
            if (own[j] < 0 && res[j] !== SEA) {
              own[j] = id;
              todo.push(j);
            }
        }
      }
    }
    for (const l of C.corners) {
      let v = 0,
        id = -1;
      for (const i of l)
        if (res[i] !== SEA) {
          id = own[i];
          v += PIP[num[i]] * (res[i] === GOLD ? 1.3 : 1);
        }
      if (id >= 0 && v > best[id]) best[id] = v;
    }
    const paid = total.filter((_, r) => here[r]),
      lone = size.filter(x => x === 1).length;
    return {
      clump,
      shape: lone + Math.max(0, 3 - size.length) + Math.max(0, size.length - 4) + Math.max(0, Math.max(...size) - 4),
      hot: red + same + low + gild,
      pull: (Math.max(...best) - Math.min(...best)) / (sum(best) / best.length),
      gap: Math.max(...paid) - Math.min(...paid),
      red,
      gild,
      size,
      best,
      total
    };
  }
  /* [best, typical shuffle, weight], like the scale in the engine */
  /*ISLES*/
  // prettier-ignore
  const ISLES = {"3":{"clump":[0,1,0.15],"shape":[0,3,0.2],"hot":[0,1,0.2],"pull":[0,0.8182,0.25],"gap":[1,6,0.2]},"4":{"clump":[0,1,0.15],"shape":[0,3,0.2],"hot":[0,1,0.2],"pull":[0,0.8469,0.25],"gap":[1,7,0.2]},"6":{"clump":[0,1,0.15],"shape":[0,1,0.2],"hot":[0,1,0.2],"pull":[0,1.011,0.25],"gap":[1,8,0.2]}};
  /*END*/
  const SHARE = 0.2; // of the total score
  const part = (Z, o, keys) => sum(keys.map(k => Z[k][2] * Math.max(0, (o[k] - Z[k][0]) / (Z[k][1] - Z[k][0]))));
  const isleScale = seats => ISLES[seats === 5 ? 6 : seats];
  const isleGrade = (seats, o) => Math.max(0, 100 - 50 * part(isleScale(seats), o, Object.keys(isleScale(seats))));
  const income = b => {
    const d = [0, 0, 0, 0, 0];
    b.res.forEach((r, h) => {
      if (r < 5) d[r] += PIP[b.num[h]];
    });
    return d;
  };
  // small islands to go with a finished big island: many quick climbs, each from its own shuffle
  function settle(b, opt, R) {
    const C = SHORES[b.seats],
      Z = isleScale(b.seats),
      dots = income(b),
      n = C.spots.length,
      T = ['clump', 'shape'],
      D = ['hot', 'pull', 'gap'],
      wt = sum(T.map(k => Z[k][2])),
      wd = sum(D.map(k => Z[k][2])),
      red = E.WILD.base.red[opt.dots || 0];
    const cost = () => {
      const o = isles(b.seats, res, num, dots),
        t = part(Z, o, T) / wt,
        d = part(Z, o, D) / wd; // 1 = a normal shuffle
      if (opt.crazy) return -t - d - o.gild - 0.5 * o.red;
      return (
        9 * o.gild +
        (opt.tiles ? Math.abs(t - opt.tiles / 6) : t + 9 * (o.clump + o.shape)) +
        (opt.dots ? Math.abs(d - opt.dots / 6) + 9 * Math.max(0, o.red - red) : d + 9 * o.hot)
      );
    };
    let res, num, top;
    const deal = () => {
      const nums = shuffle(C.nums.slice(), R);
      res = Uint8Array.from(shuffle(bagOf(C.tiles), R));
      num = Uint8Array.from(res, r => (r === SEA ? 0 : nums.pop()));
    };
    for (let go = 0; go < 24; go++) {
      deal();
      let c = cost();
      for (let i = 0; i < 420; i++) {
        const x = (R() * n) | 0,
          y = (R() * n) | 0,
          tiles = R() < 0.6,
          swap = () => {
            if (tiles) [res[x], res[y]] = [res[y], res[x]];
            [num[x], num[y]] = [num[y], num[x]];
          };
        if (x === y || (!tiles && (!num[x] || !num[y]))) continue;
        swap();
        const e = cost();
        if (e <= c || R() < Math.exp((c - e) * (4 + i / 10))) c = e;
        else swap();
      }
      if (!top || c < top.c) top = { c, res: res.slice(), num: num.slice() };
      if (!opt.crazy && top.c < 0.12 + 0.02 * go) break; // good enough: stopping early keeps the islands different every time
    }
    return { res: top.res, num: top.num };
  }

  /* ---------- New World ---------- */
  const WORLD = {
    4: { wide: 8, mode: 'world4', islands: [3, 4], most: 10, inland: 13 },
    6: { wide: 11, mode: 'world6', islands: [4, 5, 6], most: 13, inland: 25 }
  };
  const worldOf = seats => WORLD[seats < 5 ? 4 : 6];
  // which cells are land: a few islands of a decent size, open sea between them, enough good spots inland
  function layout(seats, R, crazy) {
    const C = worldOf(seats),
      F = frame(C.wide),
      N = F.cells.length,
      n = sum(SPEC[C.mode].tiles),
      on = new Uint8Array(N + 2),
      seen = new Uint8Array(N + 2),
      todo = [],
      want = C.islands[(R() * C.islands.length) | 0];
    const threes = F.corners.filter(l => l.length === 3);
    shuffle([...Array(N).keys()], R)
      .slice(0, n)
      .forEach(i => (on[i] = 1));
    const cost = () => {
      let count = 0,
        most = 0,
        lone = 0,
        two = 0,
        seas = 0,
        inland = 0,
        x = 0,
        y = 0;
      seen.fill(0);
      for (let s = 0; s < N + 2; s++) {
        if (seen[s]) continue;
        let size = 0;
        seen[s] = 1;
        todo.push(s);
        while (todo.length) {
          const a = todo.pop();
          size++;
          for (const b of F.nb[a])
            if (!seen[b] && on[b] === on[s]) {
              seen[b] = 1;
              todo.push(b);
            }
        }
        if (!on[s]) seas++;
        else {
          count++;
          if (size > most) most = size;
          if (size === 1) lone++;
          if (size === 2) two++;
        }
      }
      if (crazy) return -lone - 0.12 * most + 0.5 * (seas - 1); // one lump and a lot of lonely rocks
      for (const l of threes) if (on[l[0]] && on[l[1]] && on[l[2]]) inland++;
      let thin = 0; // tiles that hang on by one side
      for (let i = 0; i < N; i++)
        if (on[i]) {
          let near = 0;
          for (const b of F.nb[i]) near += on[b];
          if (near < 2) thin++;
          x += F.cells[i][0] + F.cells[i][1] / 2 + (F.wide % 2 ? 0 : 0.5);
          y += F.cells[i][1];
        }
      return (
        4 * lone +
        1.5 * two +
        3 * Math.abs(count - want) +
        Math.max(0, most - C.most) +
        3 * (seas - 1) +
        thin +
        0.8 * Math.max(0, C.inland - inland) +
        2 * Math.max(0, Math.hypot(x, y) / n - 0.35)
      );
    };
    let c = cost();
    const steps = 3000;
    for (let i = 0; i < steps && (crazy || c > 0); i++) {
      const a = (R() * N) | 0,
        b = (R() * N) | 0;
      if (on[a] === on[b]) continue;
      on[a] ^= 1;
      on[b] ^= 1;
      const e = cost();
      if (e <= c || R() < Math.exp((c - e) / (1.5 * Math.pow(0.02, i / steps)))) c = e;
      else {
        on[a] ^= 1;
        on[b] ^= 1;
      }
    }
    return on.slice(0, N);
  }
  // Harbor places: every island gets its share, spread evenly along the coast, with a free edge between two harbors
  // and never two on the same sea tile. k (0-31) slides them along, so the same islands can have different harbors.
  function quays(g, k) {
    const need = g.S.harbors.length,
      loops = g.coasts.map(l =>
        l.map(e => {
          const h = g.hexes[e.hex],
            [q, r] = DIRS[e.side];
          return {
            q: h.q,
            r: h.r,
            s: e.side,
            sea: [h.q + q, h.r + r].join(),
            x: (h.X + 0.86 * (2 * q + r)) / 2, // the middle of the harbor sign, in tile widths
            y: ((h.Y + 0.86 * 3 * r) / 2) * 0.57735
          };
        })
      ),
      size = loops.map(l => (l.length > 6 ? l.length : 0.01)), // single tiles only get one when there is nowhere else
      share = size.map(x => (x * need) / sum(size)),
      count = share.map(Math.floor);
    share
      .map((x, i) => [x - count[i], i])
      .sort((a, b) => b[0] - a[0] || a[1] - b[1])
      .slice(0, need - sum(count))
      .forEach(([, i]) => count[i]++);
    const got = [],
      used = loops.map(() => []);
    const fits = (i, j, strict) => {
      const e = loops[i][j],
        L = loops[i].length;
      if (used[i].some(u => Math.min((u - j + L) % L, (j - u + L) % L) < (strict > 0 ? 2 : 1))) return false;
      return strict < 2 || got.every(o => o.sea !== e.sea && Math.hypot(o.x - e.x, o.y - e.y) > 0.6);
    };
    const take = (i, j) => {
      used[i].push(j);
      got.push(loops[i][j]);
    };
    loops.forEach((l, i) => {
      const step = l.length / count[i],
        from = ((k / 32 + i * 0.37) % 1) * step;
      for (let c = 0; c < count[i]; c++) {
        const ideal = Math.floor(from + c * step);
        for (let d = 0; d < step; d++) {
          const j = [ideal + d, ideal - d].map(x => (x + l.length) % l.length).find(x => fits(i, x, 2));
          if (j !== undefined) {
            take(i, j);
            break;
          }
        }
      }
    });
    for (let strict = 2; got.length < need; strict--)
      loops.forEach((l, i) =>
        l.forEach((_, j) => {
          if (got.length < need && fits(i, j, strict)) take(i, j);
        })
      );
    return got.map(e => [e.q, e.r, e.s]);
  }
  function world(seats, on, k) {
    const C = worldOf(seats),
      F = frame(C.wide),
      g = E.geometry(
        C.mode,
        F.cells.filter((_, i) => on[i]),
        F.cells.filter((_, i) => !on[i]).concat(F.ends)
      );
    g.on = on;
    g.k = k;
    return E.dock(g, quays(g, k));
  }

  /* ---------- every kind of board ----------
     sea: '' for a normal board, 'shores', 'world' or 'deans'. mode, res, num and harb describe the island where everyone starts,
     out the small islands of New Shores or the two gold fields of Deans Way, g the islands of New World. */
  const modeOf = (sea, seats) =>
    sea === 'deans'
      ? 'deans'
      : sea === 'world'
        ? worldOf(seats).mode
        : sea
          ? SHORES[seats].mode
          : seats < 5
            ? 'base'
            : 'big';
  function evaluate(b) {
    const e = E.evaluate(b.mode, b, b.seats);
    if (b.sea !== 'shores') return e;
    e.isles = isles(b.seats, b.out.res, b.out.num, income(b));
    e.part.isles = isleGrade(b.seats, e.isles);
    e.total = (1 - SHARE) * e.total + SHARE * e.part.isles;
    return e;
  }
  function* hunt(opt, seed = (Math.random() * 4294967296) >>> 0, level = E.LEVEL) {
    const { sea = '', seats = 4 } = opt,
      mode = modeOf(sea, seats),
      set = { ...opt, seats };
    if (sea) set.harbors = 'shuffled';
    if (sea === 'world') {
      set.desert = 'any';
      set.map = R => world(seats, layout(seats, R, opt.crazy), (R() * 32) | 0);
    }
    const { board, tested } = yield* E.hunt(mode, set, seed, level);
    Object.assign(board, { sea, seats });
    if (sea === 'shores') board.out = settle(board, opt, E.rng(seed ^ 0x5ea));
    if (sea === 'deans') board.out = golden(corners(E.rng(seed ^ 0x5ea), opt.dots, opt.crazy));
    return { board, tested };
  }
  function generate(opt, seed, level) {
    const it = hunt(opt, seed, level);
    for (;;) {
      const s = it.next();
      if (s.done) return s.value;
    }
  }
  function randomBoard(sea, seats, R, g) {
    // a plain shuffle by the official setup rules. g: use these islands instead of new random ones
    const mode = modeOf(sea, seats),
      b = E.randomBoard(mode, R);
    b.sea = sea;
    b.seats = seats;
    if (sea === 'shores') {
      const C = SHORES[seats],
        nums = shuffle(C.nums.slice(), R),
        res = Uint8Array.from(shuffle(bagOf(C.tiles), R));
      b.out = { res, num: Uint8Array.from(res, r => (r === SEA ? 0 : nums.pop())) };
    }
    if (sea === 'deans') b.out = golden(shuffle(pile([]).nums, R).slice(0, 2));
    if (sea === 'world') {
      const N = frame(worldOf(seats).wide).cells.length,
        on = Uint8Array.from({ length: N }, (_, i) => +(i < b.res.length));
      b.g = g || world(seats, shuffle(on, R), (R() * 32) | 0);
    }
    return b;
  }

  /* ---------- codes: the first letter says which map, then the whole board and a check letter ---------- */
  const EXTRA = { shores: 1, world: 32, deans: 100 }, // room for one more number: the harbor places, or the two gold numbers
    KINDS = Object.keys(EXTRA),
    { ways, rank, unrank, tally, checkOf, ABC } = E;
  function counts(sea, seats) {
    const S = SPEC[modeOf(sea, seats)],
      nums = tally(S.nums, 13),
      harb = tally(S.harbors, 6);
    if (sea === 'shores') {
      const C = SHORES[seats];
      return [S.tiles, nums, harb, C.tiles, tally(C.nums, 13)];
    }
    if (sea === 'deans') return [S.tiles, nums, harb];
    const N = frame(worldOf(seats).wide).cells.length,
      t = Array.from({ length: 8 }, (_, i) => S.tiles[i] || 0);
    t[SEA] = N - sum(t);
    return [t, nums, harb];
  }
  function digits(all, extra) {
    let n = BigInt(extra),
      d = 0;
    for (const c of all) n *= ways(c);
    for (n -= 1n; n > 0n; n /= 32n) d++;
    return d;
  }
  const chunks = d =>
    d
      .map(x => ABC[x])
      .join('')
      .match(/.{1,6}/g)
      .join('-');
  /* Boards from a photo may not have exactly the tiles of the box (house rules, spare parts). Their code spells out every tile:
     an X, then which map, then the tiles, numbers and harbors one by one. */
  const LOOSE = [
    ['', 3],
    ['', 4],
    ['', 5],
    ['', 6],
    ['deans', 5],
    ['deans', 6]
  ];
  const looseSize = (g, sea) => 51n ** BigInt(g.N) * 6n ** BigInt(g.spots.length) * (sea ? 100n : 1n);
  function official(b) {
    // exactly the tiles, numbers and harbors of the box?
    const S = SPEC[b.mode],
      same = (l, m) =>
        [...l].sort((x, y) => x - y).join() ===
        m
          .slice()
          .sort((x, y) => x - y)
          .join();
    return (
      same(b.res, bagOf(S.tiles)) &&
      same(
        [...b.num].filter(x => x),
        S.nums
      ) &&
      same(b.harb, S.harbors) &&
      (!b.out || !!pile(b.out.num))
    );
  }
  function encodeLoose(b) {
    const g = G[b.mode],
      d = [];
    let n = 0n;
    b.res.forEach((r, i) => (n = n * 51n + BigInt(r === DESERT ? 50 : r * 10 + FACES.indexOf(b.num[i]))));
    b.harb.forEach(h => (n = n * 6n + BigInt(h)));
    if (b.sea) n = n * 100n + BigInt(FACES.indexOf(b.out.num[0]) * 10 + FACES.indexOf(b.out.num[1]));
    for (let z = looseSize(g, b.sea) - 1n; z > 0n; z /= 32n) {
      d.unshift(Number(n % 32n));
      n /= 32n;
    }
    d.unshift(
      29,
      LOOSE.findIndex(l => l[0] === b.sea && l[1] === b.seats)
    );
    return chunks(d.concat(checkOf(d)));
  }
  function decodeLoose(d) {
    const code = chunks(d),
      check = d.pop(),
      [sea, seats] = LOOSE[d[1]] || [];
    if (!seats || checkOf(d) !== check) return null;
    const mode = modeOf(sea, seats),
      g = G[mode],
      max = looseSize(g, sea);
    let n = 0n,
      len = 2;
    for (let z = max - 1n; z > 0n; z /= 32n) len++;
    for (const x of d.slice(2)) n = n * 32n + BigInt(x);
    if (d.length !== len || n >= max) return null;
    const take = m => {
      const x = Number(n % m);
      n /= m;
      return x;
    };
    const b = {
      sea,
      seats,
      mode,
      free: true,
      code,
      res: new Uint8Array(g.N),
      num: new Uint8Array(g.N),
      harb: new Uint8Array(g.spots.length)
    };
    if (sea) {
      const k = take(100n);
      b.out = golden([FACES[(k / 10) | 0], FACES[k % 10]]);
    }
    for (let i = g.spots.length - 1; i >= 0; i--) b.harb[i] = take(6n);
    for (let i = g.N - 1; i >= 0; i--) {
      const x = take(51n);
      b.res[i] = x === 50 ? DESERT : (x / 10) | 0;
      b.num[i] = x === 50 ? 0 : FACES[x % 10];
    }
    return b;
  }
  function encode(b) {
    if ((b.free || b.sea === 'deans' || !b.sea) && !b.g && !official(b)) return encodeLoose(b);
    if (!b.sea) return E.encode(b, b.seats);
    const all = counts(b.sea, b.seats),
      nums = l => [...l].filter(x => x);
    let list, n;
    if (b.out)
      list = [[...b.res], nums(b.num), [...b.harb], ...(b.sea === 'shores' ? [[...b.out.res], nums(b.out.num)] : [])];
    else {
      let j = 0;
      list = [[...b.g.on].map(x => (x ? b.res[j++] : SEA)), nums(b.num), [...b.harb]];
    }
    n = BigInt(
      b.sea === 'world' ? b.g.k : b.sea === 'deans' ? FACES.indexOf(b.out.num[0]) * 10 + FACES.indexOf(b.out.num[1]) : 0
    );
    list.forEach((l, i) => (n = n * ways(all[i]) + rank(l, all[i])));
    const d = [],
      len = digits(all, EXTRA[b.sea]);
    for (let i = 0; i < len; i++) {
      d.unshift(Number(n % 32n));
      n /= 32n;
    }
    d.unshift(10 + 4 * KINDS.indexOf(b.sea) + b.seats - 3);
    return chunks(d.concat(checkOf(d)));
  }
  function read(text) {
    // what a Seafarers code says, or null when it is mistyped
    const s = String(text)
        .toUpperCase()
        .replace(/^#?B-/, '')
        .replace(/[^0-9A-Z]/g, '')
        .replace(/O/g, '0')
        .replace(/[IL]/g, '1'),
      d = [...s].map(ch => ABC.indexOf(ch)),
      loose = d[0] === 29 && !d.includes(-1) && d.length > 9 && decodeLoose(d.slice()),
      sea = KINDS[(d[0] - 10) >> 2],
      seats = 3 + ((d[0] - 10) & 3);
    if (loose) return loose;
    if (d.includes(-1) || !(d[0] >= 10) || !sea || (sea === 'deans' && seats < 5)) return null;
    const all = counts(sea, seats),
      code = chunks(d),
      check = d.pop();
    if (d.length !== 1 + digits(all, EXTRA[sea]) || checkOf(d) !== check) return null;
    let n = 0n;
    for (const x of d.slice(1)) n = n * 32n + BigInt(x);
    const list = [];
    for (let i = all.length - 1; i >= 0; i--) {
      const w = ways(all[i]);
      list[i] = [n % w, all[i]];
      n /= w;
    }
    if (n >= BigInt(EXTRA[sea]) || (sea === 'deans' && !pile([FACES[(Number(n) / 10) | 0], FACES[Number(n) % 10]])))
      return null;
    return { sea, seats, list, k: Number(n), code };
  }
  function decode(text) {
    // the board, or null when the code is mistyped
    const old = E.decode(text);
    if (old) return Object.assign(old, { sea: '' });
    const c = read(text);
    if (!c || c.free) return c;
    const { sea, seats, k } = c,
      list = c.list.map(l => unrank(...l)),
      put = (res, nums) => {
        let j = 0;
        return Uint8Array.from(res, r => (r === DESERT || r === SEA ? 0 : nums[j++]));
      },
      b = { sea, seats, mode: modeOf(sea, seats), harb: Uint8Array.from(list[2]) };
    if (sea === 'deans') {
      b.res = Uint8Array.from(list[0]);
      b.out = golden([FACES[(k / 10) | 0], FACES[k % 10]]);
    } else if (sea === 'shores') {
      b.res = Uint8Array.from(list[0]);
      b.out = { res: Uint8Array.from(list[3]), num: put(list[3], list[4]) };
    } else {
      b.res = Uint8Array.from(list[0].filter(r => r !== SEA));
      b.g = world(
        seats,
        Uint8Array.from(list[0], r => +(r !== SEA)),
        k
      );
    }
    b.num = put(b.res, list[1]);
    return b;
  }
  // the code in its normal spelling, or null when it is mistyped. seats: for very old codes that did not say how many players
  function tidy(text, seats) {
    const old = E.decode(text);
    if (!old) return read(text)?.code || null;
    return E.encode(old, [3, 4, 5, 6].includes(seats) && modeOf('', seats) === old.mode ? seats : old.seats);
  }

  /* ---------- every tile of a map in reading order, for drawing it and for the setup list ----------
     id: the place in the board, small islands count from ISLE, sea has none. end: sea that is printed on the frame.
     dx, dy: where the starting island sits, in the same half steps as the corners. */
  const ISLE = 100,
    views = new WeakMap();
  function view(b) {
    if (views.has(b)) return views.get(b);
    const g = E.mapOf(b),
      v = { g, dx: 0, dy: 0, mx: g.mx, my: g.my },
      tile = ([q, r], res, num, id) => ({ X: 2 * q + r, Y: 3 * r, row: r, res, num, id });
    if (!b.sea) v.cells = g.hexes.map((h, i) => tile([h.q, h.r], b.res[i], b.num[i], i));
    else {
      const C = b.sea === 'world' ? worldOf(b.seats) : b.sea === 'deans' ? DEANS : SHORES[b.seats],
        F = frame(C.wide),
        cells = F.cells.map(c => tile(c, b.sea === 'deans' ? DOWN : SEA, 0, -1)),
        put = (c, res, num, id) => Object.assign(cells[c], { res, num, id });
      if (b.out) {
        C.main.forEach((c, i) => put(c, b.res[i], b.num[i], i));
        C.spots.forEach((c, i) => b.out.num[i] && put(c, b.out.res[i], b.out.num[i], ISLE + i));
        v.dx = 2 * C.shift[0] + C.shift[1];
        v.dy = 3 * C.shift[1];
      } else {
        let i = 0;
        g.on.forEach((x, c) => x && put(c, b.res[i], b.num[i], i++));
      }
      v.cells = cells
        .concat(F.ends.map(c => ({ ...tile(c, SEA, 0, -1), end: true })))
        .sort((x, y) => x.Y - y.Y || x.X - y.X);
      v.mx = F.ends[0][0] + F.ends[1][0];
      v.my = 0;
      v.turn = b.sea === 'deans'; // drawn a quarter turn clockwise: the island on the left, the gold on the right
    }
    // coasts: one closed line per island (and per lake), as corner points. pairs: land tiles that touch
    const at = new Map(v.cells.filter(c => c.res < SEA).map(c => [c.X + ',' + c.Y, c])),
      next = new Map();
    v.pairs = [];
    v.coasts = [];
    for (const c of at.values())
      DIRS.forEach(([q, r], s) => {
        const o = at.get(c.X + 2 * q + r + ',' + (c.Y + 3 * r)),
          [from, to] = E.SIDE[s].map(i => [c.X + POINTS[i][0], c.Y + POINTS[i][1]]);
        if (!o) next.set(from.join(), to);
        else if (s < 3) v.pairs.push([c, o]);
      });
    for (const start of [...next.keys()]) {
      const line = [];
      for (let p = start; next.has(p);) {
        const to = next.get(p);
        next.delete(p);
        line.push(to);
        p = to.join();
      }
      if (line.length) v.coasts.push(line);
    }
    views.set(b, v);
    return v;
  }

  return {
    ...E,
    frame,
    SHORES,
    DOWN,
    pile,
    official,
    ISLES,
    SHARE,
    WORLD,
    worldOf,
    isles,
    isleGrade,
    income,
    settle,
    layout,
    quays,
    world,
    modeOf,
    evaluate,
    hunt,
    generate,
    randomBoard,
    encode,
    decode,
    tidy,
    ISLE,
    view
  };
}
if (typeof module !== 'undefined') module.exports = makeSea;
