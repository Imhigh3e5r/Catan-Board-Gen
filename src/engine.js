/* Board engine: geometry, scoring formula, search, board codes. Pure functions, no DOM.
   Runs in the page, in a Web Worker and in Node. */
function makeEngine() {
  'use strict';
  const WOOD = 0,
    BRICK = 1,
    SHEEP = 2,
    WHEAT = 3,
    ORE = 4,
    DESERT = 5,
    ANY = 5;
  const PIP = [0, 0, 1, 2, 3, 4, 5, 0, 5, 4, 3, 2, 1];
  const DIRS = [
    [1, 0],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [0, -1],
    [1, -1]
  ]; // E SE SW W NW NE
  const SIDE = [
    [1, 2],
    [2, 3],
    [3, 4],
    [4, 5],
    [5, 0],
    [0, 1]
  ]; // corner pairs per side
  const rep = (v, n) => Array(n).fill(v);

  const SPEC = {
    base: {
      r0: -2,
      r1: 2,
      inside: (q, r) => Math.abs(q) <= 2 && Math.abs(r) <= 2 && Math.abs(q + r) <= 2,
      tiles: [4, 3, 4, 4, 3, 1],
      nums: [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12],
      harbors: [0, 1, 2, 3, 4, 5, 5, 5, 5],
      spots: [
        [0, -2, 4],
        [1, -2, 5],
        [2, -1, 5],
        [2, 0, 0],
        [1, 1, 1],
        [-1, 2, 1],
        [-2, 2, 2],
        [-2, 1, 3],
        [-1, -1, 3]
      ],
      printed: [5, 3, 4, 5, 2, 5, 5, 1, 0],
      dots: [11, 12],
      reds: [0, 1],
      cap: 11,
      reach: 4,
      two: 2,
      redTwo: 0,
      ring: [15, 22],
      good: 5,
      seats: 4
    },
    big: {
      r0: -3,
      r1: 3,
      inside: (q, r) => q >= -3 && q <= 2 && Math.abs(r) <= 3 && q + r >= -3 && q + r <= 2,
      tiles: [6, 5, 6, 6, 5, 2],
      nums: [2, 2, 12, 12].concat(...[3, 4, 5, 6, 8, 9, 10, 11].map(n => rep(n, 3))),
      harbors: [0, 1, 2, 2, 3, 4, 5, 5, 5, 5, 5],
      spots: [
        [0, -3, 4],
        [1, -3, 5],
        [2, -2, 5],
        [2, 0, 0],
        [1, 1, 1],
        [-1, 3, 0],
        [-2, 3, 1],
        [-3, 3, 2],
        [-3, 2, 3],
        [-3, 0, 2],
        [-2, -1, 3]
      ],
      printed: [5, 2, 5, 5, 1, 2, 0, 5, 3, 5, 4],
      dots: [17, 18],
      reds: [1, 2],
      cap: 11,
      reach: 4,
      two: 6,
      redTwo: 1,
      ring: [25, 34],
      good: 8,
      seats: 6
    }
  };

  /* ---------- geometry ---------- */
  function geometry(mode) {
    const S = SPEC[mode],
      hexes = [],
      hid = new Map();
    for (let r = S.r0; r <= S.r1; r++)
      for (let q = -4; q <= 4; q++)
        if (S.inside(q, r)) {
          hid.set(q + ',' + r, hexes.length);
          hexes.push({ q, r, X: 2 * q + r, Y: 3 * r });
        }
    const N = hexes.length,
      vid = new Map(),
      verts = [],
      hv = [];
    const cornersOf = h => [
      [h.X, h.Y - 2],
      [h.X + 1, h.Y - 1],
      [h.X + 1, h.Y + 1],
      [h.X, h.Y + 2],
      [h.X - 1, h.Y + 1],
      [h.X - 1, h.Y - 1]
    ];
    hexes.forEach((h, i) => {
      hv.push(
        cornersOf(h).map(([x, y]) => {
          const k = x + ',' + y;
          if (!vid.has(k)) {
            vid.set(k, verts.length);
            verts.push({ X: x, Y: y, hexes: [], nb: [] });
          }
          const v = vid.get(k);
          verts[v].hexes.push(i);
          return v;
        })
      );
    });
    const link = (a, b) => {
      if (!verts[a].nb.includes(b)) {
        verts[a].nb.push(b);
        verts[b].nb.push(a);
      }
    };
    hv.forEach(c => {
      for (let k = 0; k < 6; k++) link(c[k], c[(k + 1) % 6]);
    });
    const nb = hexes.map(h => DIRS.map(([dq, dr]) => hid.get(h.q + dq + ',' + (h.r + dr))));
    const pairs = [];
    nb.forEach((l, a) =>
      l.forEach(b => {
        if (b !== undefined && a < b) pairs.push(a, b);
      })
    );
    // coast, clockwise from the top
    const next = new Map();
    hexes.forEach((h, i) =>
      nb[i].forEach((b, s) => {
        if (b === undefined) next.set(hv[i][SIDE[s][0]], { to: hv[i][SIDE[s][1]], hex: i, side: s });
      })
    );
    const coast = [];
    {
      const st = [...next.keys()].sort((a, b) => verts[a].Y - verts[b].Y || verts[a].X - verts[b].X)[0];
      let p = st;
      do {
        const e = next.get(p);
        coast.push(e);
        p = e.to;
      } while (p !== st);
    }
    const spots = S.spots
      .map(([q, r, s], i) => {
        const h = hid.get(q + ',' + r),
          a = hv[h][SIDE[s][0]],
          b = hv[h][SIDE[s][1]];
        return {
          q,
          r,
          side: s,
          printed: S.printed[i],
          hex: h,
          a,
          b,
          at: coast.findIndex(e => e.hex === h && e.side === s)
        };
      })
      .sort((x, y) => x.at - y.at);
    const V = verts.length,
      vdist = verts.map((_, s) => {
        const d = new Uint8Array(V).fill(99);
        d[s] = 0;
        const Q = [s];
        for (let i = 0; i < Q.length; i++)
          for (const w of verts[Q[i]].nb)
            if (d[w] === 99) {
              d[w] = d[Q[i]] + 1;
              Q.push(w);
            }
        return d;
      });
    const hexReach = hexes.map((_, h) =>
      Uint8Array.from({ length: V }, (_, v) => Math.min(...hv[h].map(c => vdist[c][v])))
    );
    const hexDist = hexes.map(a =>
      Uint8Array.from(hexes, b => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2)
    );
    const mx = hexes.reduce((s, h) => s + h.X, 0) / N,
      my = hexes.reduce((s, h) => s + h.Y, 0) / N;
    const px = Float64Array.from(hexes, h => (h.X - mx) / 2),
      py = Float64Array.from(hexes, h => (h.Y - my) / 2 / Math.sqrt(3)); // hex widths
    const inner = hexes.map((_, i) => i).filter(i => nb[i].every(b => b !== undefined));
    const shell = inner.filter(i => nb[i].some(b => !inner.includes(b))),
      pairs2 = [];
    hexes.forEach((a, i) =>
      hexes.forEach((b, j) => {
        if (i < j && hexDist[i][j] === 2) pairs2.push(i, j);
      })
    );
    const docks = new Set(
      spots.filter(s => verts[s.a].hexes.length === 1 && verts[s.b].hexes.length === 1).map(s => s.hex)
    ); // tiles that feed a harbor all alone
    const hoods = hexes.map((_, i) => [i, ...nb[i].filter(b => b !== undefined)]);
    const off = hexes.map((_, i) => Math.hypot(px[i], py[i])),
      center = hexes.map((_, i) => i).filter(i => off[i] < (mode === 'base' ? 0.1 : 1.35));
    const v0 = new Int8Array(V),
      v1 = new Int8Array(V),
      v2 = new Int8Array(V);
    verts.forEach((v, i) => {
      v0[i] = v.hexes[0];
      v1[i] = v.hexes[1] ?? -1;
      v2[i] = v.hexes[2] ?? -1;
    });
    return {
      mode,
      S,
      N,
      V,
      mx,
      my,
      hexes,
      verts,
      hv,
      nb,
      pairs: Uint8Array.from(pairs),
      coast,
      spots,
      vdist,
      hexReach,
      hexDist,
      px,
      py,
      inner,
      shell,
      pairs2: Uint8Array.from(pairs2),
      docks,
      hoods,
      center,
      v0,
      v1,
      v2
    };
  }
  const G = { base: geometry('base'), big: geometry('big') };

  /* ---------- random ---------- */
  function rng(seed) {
    // sfc32
    let a = seed >>> 0,
      b = (seed ^ 0x9e3779b9) >>> 0,
      c = (seed * 0x85ebca6b) >>> 0,
      d = 1;
    const f = () => {
      a |= 0;
      b |= 0;
      c |= 0;
      d |= 0;
      const t = (((a + b) | 0) + d) | 0;
      d = (d + 1) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      c = (c + t) | 0;
      return (t >>> 0) / 4294967296;
    };
    for (let i = 0; i < 16; i++) f();
    return f;
  }
  const shuffle = (a, R) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = (R() * (i + 1)) | 0,
        t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  };

  /* ---------- step 1: deal an even market ----------
     Every resource gets its number tokens first: all different, dots within one of each other,
     red numbers split up, never both a 2 and a 12. */
  const SUBSETS = {};
  function subsets(mode, k) {
    const key = mode + k;
    if (SUBSETS[key]) return SUBSETS[key];
    const S = SPEC[mode],
      all = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12],
      out = [];
    (function go(i, set) {
      if (set.length === k) {
        const dots = set.reduce((s, n) => s + PIP[n], 0),
          red = set.filter(n => PIP[n] === 5).length,
          low = set.filter(n => PIP[n] === 1).length;
        if (dots >= S.dots[0] && dots <= S.dots[1] && red >= S.reds[0] && red <= S.reds[1] && low <= 1)
          out.push(set.slice());
        return;
      }
      for (let j = i; j < all.length; j++) {
        set.push(all[j]);
        go(j + 1, set);
        set.pop();
      }
    })(0, []);
    return (SUBSETS[key] = out);
  }
  function dealMarket(mode, R) {
    const S = SPEC[mode],
      left = new Uint8Array(13);
    S.nums.forEach(n => left[n]++);
    const order = shuffle([0, 1, 2, 3, 4], R),
      hand = [];
    const ok = m => {
      for (let n = 2; n < 13; n++) if (left[n] > m) return false;
      return true;
    };
    (function go(i) {
      if (i === 5) return true;
      const list = subsets(mode, S.tiles[order[i]]),
        start = (R() * list.length) | 0,
        step = 1 + ((R() * 6) | 0) * 2;
      let g = list.length,
        a = step,
        b = g;
      while (b) {
        [a, b] = [b, a % b];
      }
      const st = a === 1 ? step : 1;
      for (let k = 0; k < g; k++) {
        const set = list[(start + k * st) % g];
        if (set.some(n => !left[n])) continue;
        set.forEach(n => left[n]--);
        if (ok(4 - i)) {
          hand[order[i]] = set;
          if (go(i + 1)) return true;
        }
        set.forEach(n => left[n]++);
      }
      return false;
    })(0);
    return hand;
  }

  /* ---------- measurements ---------- */
  const W = 5,
    XP = Float64Array.from({ length: 120 }, (_, i) => Math.exp((i / 5 - 14) / 2.2));
  function scratch(g) {
    return {
      vp: new Float64Array(g.V),
      vq: new Float64Array(g.V),
      reach: Array.from({ length: W }, () => new Uint8Array(g.V)),
      mix: new Float64Array(36),
      p: new Float64Array(6),
      sx: new Float64Array(6),
      sy: new Float64Array(6),
      cx: new Float64Array(6),
      cy: new Float64Array(6),
      sup: new Float64Array(6),
      good: new Uint8Array(6)
    };
  }
  const tmp = { base: scratch(G.base), big: scratch(G.big) };

  function measure(g, res, num, out) {
    const t = tmp[g.mode],
      { N, V, pairs, px, py, v0, v1, v2, hexReach, hoods, shell, pairs2, spots, S } = g;
    const { vp, vq, reach, mix, p, sx, sy, cx, cy, sup, good } = t;
    p.fill(0);
    sx.fill(0);
    sy.fill(0);
    cx.fill(0);
    cy.fill(0);
    sup.fill(0);
    mix.fill(0);
    // neighbours
    let clump = 0,
      red = 0,
      same = 0,
      low = 0,
      two = 0,
      redTwo = 0;
    for (let i = 0; i < pairs.length; i += 2) {
      const a = pairs[i],
        b = pairs[i + 1],
        ra = res[a],
        rb = res[b];
      if (ra === rb) clump++;
      else mix[ra < rb ? ra * 6 + rb : rb * 6 + ra]++;
      if (num[a] === num[b]) {
        if (num[a]) same++;
      }
      if (PIP[num[a]] === 5 && PIP[num[b]] === 5) red++;
      else if (PIP[num[a]] === 1 && PIP[num[b]] === 1) low++;
    }
    for (let i = 0; i < pairs2.length; i += 2) {
      const n = num[pairs2[i]];
      if (n && n === num[pairs2[i + 1]]) {
        two++;
        if (PIP[n] === 5) redTwo++;
      }
    }
    // centres of mass
    let tx = 0,
      ty = 0,
      tp = 0;
    for (let h = 0; h < N; h++) {
      const r = res[h],
        w = PIP[num[h]];
      p[r] += w;
      sx[r] += w * px[h];
      sy[r] += w * py[h];
      cx[r] += px[h];
      cy[r] += py[h];
      tx += w * px[h];
      ty += w * py[h];
      tp += w;
    }
    let lean = 0,
      leanMax = 0;
    for (let r = 0; r < W; r++) {
      const n = g.S.tiles[r],
        l = Math.hypot(sx[r], sy[r]) / (p[r] || 1),
        c = Math.hypot(cx[r], cy[r]) / n,
        m = 0.6 * l + 0.4 * c;
      lean += m;
      if (m > leanMax) leanMax = m;
    }
    // spots
    let over = 0,
      top = 0,
      pocket = 0;
    good.fill(0); // pocket: an inland spot where all three tiles are weak (desert, 2, 3, 11, 12)
    for (let v = 0; v < V; v++) {
      const a = v0[v],
        b = v1[v],
        c = v2[v],
        ra = res[a];
      let s = PIP[num[a]],
        d = ra < 5 ? 1 : 0;
      if (b >= 0) {
        const rb = res[b];
        s += PIP[num[b]];
        if (rb < 5 && rb !== ra) d++;
        if (c >= 0) {
          const rc = res[c];
          s += PIP[num[c]];
          if (rc < 5 && rc !== ra && rc !== rb) d++;
        }
      }
      vp[v] = s;
      if (s > top) top = s;
      if (s > S.cap) over += s - S.cap;
      if (c >= 0 && PIP[num[a]] < 3 && PIP[num[b]] < 3 && PIP[num[c]] < 3) pocket++;
      if (s > 8 && b >= 0) {
        good[ra]++;
        if (res[b] !== ra) good[res[b]]++;
        if (c >= 0 && res[c] !== ra && res[c] !== res[b]) good[res[c]]++;
      }
      vq[v] = s + 1.2 * d;
    }
    // supply on the spots people really fight over
    for (let v = 0; v < V; v++) {
      const w = XP[Math.round(vq[v] * 5)],
        a = v0[v],
        b = v1[v],
        c = v2[v];
      sup[res[a]] += w * PIP[num[a]];
      if (b >= 0) {
        sup[res[b]] += w * PIP[num[b]];
        if (c >= 0) sup[res[c]] += w * PIP[num[c]];
      }
    }
    let sm = 0,
      sv = 0,
      pm = 0,
      pv = 0,
      pmin = 99,
      pmax = 0;
    for (let r = 0; r < W; r++) {
      sm += sup[r];
      pm += p[r];
      if (p[r] < pmin) pmin = p[r];
      if (p[r] > pmax) pmax = p[r];
    }
    sm /= W;
    pm /= W;
    for (let r = 0; r < W; r++) {
      sv += (sup[r] - sm) ** 2;
      pv += (p[r] - pm) ** 2;
    }
    // how far is each resource from anywhere
    let rsum = 0,
      far = 0,
      rworst = 0;
    for (let r = 0; r < W; r++) reach[r].fill(99);
    for (let h = 0; h < N; h++) {
      const r = res[h];
      if (r < 5) {
        const m = reach[r],
          d = hexReach[h];
        for (let v = 0; v < V; v++) if (d[v] < m[v]) m[v] = d[v];
      }
    }
    for (let r = 0; r < W; r++) {
      const m = reach[r];
      let s = 0;
      for (let v = 0; v < V; v++) {
        s += m[v];
        if (m[v] > far) far = m[v];
      }
      s /= V;
      rsum += s;
      if (s > rworst) rworst = s;
    }
    // who sits next to whom
    let mixv = 0,
      mtot = 0,
      wtot = 0;
    for (let a = 0; a < W; a++)
      for (let b = a + 1; b < W; b++) {
        mtot += mix[a * 6 + b];
        wtot += g.S.tiles[a] * g.S.tiles[b];
      }
    for (let a = 0; a < W; a++)
      for (let b = a + 1; b < W; b++) {
        const e = (mtot * g.S.tiles[a] * g.S.tiles[b]) / wtot;
        mixv += (mix[a * 6 + b] - e) ** 2 / e;
      }
    // hot and cold neighbourhoods
    let fmin = 99,
      fmax = 0,
      fm = 0,
      f2 = 0;
    for (let i = 0; i < N; i++) {
      const f = hoods[i];
      let x = 0;
      for (let k = 0; k < f.length; k++) x += PIP[num[f[k]]];
      x /= f.length;
      fm += x;
      f2 += x * x;
      if (x < fmin) fmin = x;
      if (x > fmax) fmax = x;
    }
    fm /= N;
    const fsd = Math.sqrt(Math.max(0, f2 / N - fm * fm));
    out.clump = clump;
    out.red = red;
    out.same = same;
    out.over = over;
    out.top = top;
    out.gap = pmax - pmin;
    out.pcv = Math.sqrt(pv / W) / pm;
    out.scv = Math.sqrt(sv / W) / sm;
    out.lean = lean / W;
    out.leanMax = leanMax;
    out.reach = rsum / W;
    out.reachWorst = rworst;
    out.far = far;
    out.mix = mixv / 10;
    out.fsd = fsd;
    out.frange = fmax - fmin;
    out.tilt = Math.hypot(tx, ty) / tp;
    // finer rules: how far a board is from passing them all (0 = passes)
    let ring = 0;
    for (const h of shell) ring += PIP[num[h]];
    const fair = (tp * shell.length) / N;
    out.ring = Math.abs(ring - fair) / fair;
    let port = 0;
    for (const s of spots) {
      const m = vp[s.a] > vp[s.b] ? vp[s.a] : vp[s.b];
      if (m < 2) port += 2 - m;
    }
    let few = 0,
      gm = 0,
      gl = 99;
    for (let r = 0; r < W; r++) {
      if (good[r] > gm) gm = good[r];
      if (good[r] < gl) gl = good[r];
      if (good[r] < S.good) few += S.good - good[r];
    }
    few += Math.max(0, gm / 2 - gl);
    out.low = low;
    out.few = few;
    out.pocket = pocket;
    out.two = two;
    out.port = port;
    out.goodLeast = gl;
    out.fine =
      low +
      Math.max(0, redTwo - S.redTwo) +
      0.5 * Math.max(0, two - S.two) +
      0.5 * (Math.max(0, S.ring[0] - ring) + Math.max(0, ring - S.ring[1])) +
      0.5 * port +
      0.3 * few +
      0.5 * pocket;
    return out;
  }
  // one roll should not flood a resource: repeated numbers, stacked reds, 2 and 12 together
  function stacking(mode, res, num) {
    const c = new Uint8Array(6 * 13),
      red = [0, 0, 0, 0, 0, 0],
      low = [0, 0, 0, 0, 0, 0];
    let s = 0;
    for (let h = 0; h < res.length; h++) {
      const r = res[h],
        n = num[h];
      if (!n) continue;
      s += c[r * 13 + n]++ * PIP[n];
      if (PIP[n] === 5) red[r]++;
      if (PIP[n] === 1) low[r]++;
    }
    for (let r = 0; r < W; r++) {
      s +=
        4 * Math.max(0, red[r] - SPEC[mode].reds[1]) +
        4 * Math.max(0, SPEC[mode].reds[0] - red[r]) +
        2 * Math.max(0, low[r] - 1);
    }
    return s;
  }
  // the two or three tiles sharing a number should pay different parts of the island
  function echo(g, num) {
    let s = 0;
    for (let a = 0; a < g.N; a++)
      if (num[a])
        for (let b = a + 1; b < g.N; b++)
          if (num[a] === num[b]) {
            const d = g.hexDist[a][b];
            if (d === 1) s += 3 * PIP[num[a]];
            else if (d === 2) s += PIP[num[a]];
          }
    return s;
  }

  /* ---------- opening draft: play out 1-2-3-4-4-3-2-1 ----------
     What an opening is worth, in dots, was fitted on bot games played on boards like these: wheat, sheep and ore
     dots win more than wood and brick dots, wheat+ore and wood+brick pairs help, so do 4 or 5 different resources,
     harbors, and the cards the second settlement starts with. Four kinds of player share that view but lean
     different ways, each with a few fixed "taste" variations, so the result is about the board, not one line of play. */
  const VALUE = {
    w: [0.82, 0.83, 1, 1.24, 1.13],
    kinds: [0, 0, 3, 5.5, 6.7, 7.6],
    h3: 1.4,
    h2: 0.33,
    co: 0.6,
    br: 0.53,
    start: 1.15
  };
  const STYLES = [
    VALUE,
    { ...VALUE, w: [1, 1, 1, 1, 1], kinds: [0, 0, 1, 2, 2.5, 3], co: 0, br: 0 }, // dot chaser
    { ...VALUE, w: [0.65, 0.65, 1.05, 1.4, 1.35], co: 0.9, br: 0.2 }, // city builder
    { ...VALUE, w: [1.1, 1.1, 1, 1.1, 0.75], co: 0.2, br: 1 }
  ]; // road builder
  const LINES = [24, 12, 12, 12],
    ALL = 60; // drafts played per kind of player. Few drafts would let the search tune boards to exactly those
  const TOP = { base: 32, big: 48 },
    LOOK = 0.6,
    PICKY = 0.5; // spots considered; weight on planning ahead; how loosely near-equal spots are chosen
  const TASTE = { base: taste(54, 1), big: taste(80, 2) }; // line, player, first or second pick, spot
  function taste(V, seed) {
    const R = rng(9000 + seed),
      a = new Float32Array(ALL * 6 * 2 * V);
    for (let i = 0; i < a.length; i++) a[i] = -PICKY * Math.log(-Math.log(0.0005 + 0.999 * R()));
    return a;
  }
  const BITS = new Uint8Array(32);
  for (let i = 1; i < 32; i++) BITS[i] = BITS[i >> 1] + (i & 1);

  function harborMap(g, harb) {
    const m = new Int8Array(g.V).fill(-1);
    if (harb)
      g.spots.forEach((s, i) => {
        m[s.a] = m[s.b] = harb[i];
      });
    return m;
  }
  const dtmp = {};
  for (const m of ['base', 'big']) {
    const V = G[m].V,
      M = TOP[m];
    dtmp[m] = {
      kinds: new Uint8Array(V),
      tiles: new Uint8Array(V),
      dots: new Uint8Array(V * 5),
      wd: STYLES.map(() => new Float64Array(V)),
      solo: new Float64Array(V),
      ord: new Uint8Array(V),
      pos: new Int8Array(V),
      pair: new Float32Array(M * M),
      nlo: new Int32Array(M),
      nhi: new Int32Array(M),
      memo: new Float32Array(M * (M + 1)),
      seen: new Uint8Array(M * (M + 1)),
      first: new Int16Array(6),
      second: new Int16Array(6)
    };
  }
  function spotTable(g, res, num) {
    const t = dtmp[g.mode];
    t.kinds.fill(0);
    t.tiles.fill(0);
    t.dots.fill(0);
    for (let v = 0; v < g.V; v++) {
      const l = g.verts[v].hexes;
      for (let i = 0; i < l.length; i++) {
        const h = l[i],
          r = res[h];
        if (r > 4) continue;
        t.kinds[v] |= 1 << r;
        t.tiles[v]++;
        t.dots[v * 5 + r] += PIP[num[h]];
      }
    }
    for (let s = 0; s < STYLES.length; s++) {
      const w = STYLES[s].w,
        o = t.wd[s];
      for (let v = 0; v < g.V; v++) {
        const d = v * 5;
        o[v] =
          t.dots[d] * w[0] + t.dots[d + 1] * w[1] + t.dots[d + 2] * w[2] + t.dots[d + 3] * w[3] + t.dots[d + 4] * w[4];
      }
    }
    return t;
  }
  // value of one settlement a, or of the pair a+b (the cards that the second one starts with come on top)
  function worth(t, hm, si, a, b) {
    const st = STYLES[si],
      D = t.dots,
      p = a * 5,
      q = b * 5;
    let v = t.wd[si][a],
      k = t.kinds[a],
      wo = D[p],
      br = D[p + 1],
      wh = D[p + 3],
      or = D[p + 4];
    if (b >= 0) {
      v += t.wd[si][b];
      k |= t.kinds[b];
      wo += D[q];
      br += D[q + 1];
      wh += D[q + 3];
      or += D[q + 4];
    }
    v += st.kinds[BITS[k]] + st.co * (wh < or ? wh : or) + st.br * (wo < br ? wo : br);
    const x = hm[a],
      y = b >= 0 ? hm[b] : -1;
    if (x === ANY || y === ANY) v += st.h3;
    if (x >= 0 && x < 5) v += st.h2 * (D[p + x] + (b >= 0 ? D[q + x] : 0));
    if (y >= 0 && y < 5 && y !== x) v += st.h2 * (D[p + y] + D[q + y]);
    return v;
  }
  // rank the spots for one kind of player, price every pair of the best ones, note which spots block each other (as bit masks)
  function prepare(g, t, hm, si) {
    const { V, verts } = g,
      M = TOP[g.mode],
      { solo, ord, pos, pair, nlo, nhi, tiles } = t,
      start = STYLES[si].start;
    let n = 0;
    pos.fill(-1);
    t.seen.fill(0);
    for (let v = 0; v < V; v++) {
      const x = (solo[v] = worth(t, hm, si, v, -1));
      let i = n < M ? n++ : x > solo[ord[M - 1]] ? M - 1 : -1;
      if (i < 0) continue;
      while (i > 0 && solo[ord[i - 1]] < x) {
        ord[i] = ord[i - 1];
        i--;
      }
      ord[i] = v;
    }
    for (let i = 0; i < M; i++) pos[ord[i]] = i;
    for (let i = 0; i < M; i++) {
      let lo = 0,
        hi = 0;
      const l = verts[ord[i]].nb;
      for (let k = -1; k < l.length; k++) {
        const j = k < 0 ? i : pos[l[k]];
        if (j >= 32) hi |= 1 << (j - 32);
        else if (j >= 0) lo |= 1 << j;
      }
      nlo[i] = ~lo;
      nhi[i] = ~hi;
    }
    for (let i = 0; i < M; i++)
      for (let j = i + 1; j < M; j++) {
        const x = worth(t, hm, si, ord[i], ord[j]);
        pair[i * M + j] = x + start * tiles[ord[j]];
        pair[j * M + i] = x + start * tiles[ord[i]];
      }
  }
  function playDraft(g, t, seats, line) {
    const M = TOP[g.mode],
      V = g.V,
      T = TASTE[g.mode],
      { ord, solo, pair, nlo, nhi, memo, seen, first, second } = t,
      calm = line < 0,
      last = seats - 1;
    let lo = -1,
      hi = M > 32 ? (M === 64 ? -1 : (1 << (M - 32)) - 1) : 0;
    const row = (p, k) => ((line * 6 + p) * 2 + k) * V;
    for (let p = 0; p < last; p++) {
      // first settlements, thinking ahead to what will be left for the second
      const J = calm ? 0 : row(p, 0),
        key = p === 0 ? 0 : p === 1 ? (first[0] + 1) * M : -1;
      let best = -99,
        pick = 0,
        a = lo,
        b = hi;
      for (let n = 0; n < 9 && a | b; n++) {
        let i;
        if (a) {
          i = 31 - Math.clz32(a & -a);
          a &= a - 1;
        } else {
          i = 63 - Math.clz32(b & -b);
          b &= b - 1;
        }
        let mate = -99;
        if (key >= 0 && seen[key + i]) mate = memo[key + i];
        else {
          let c = lo & nlo[i],
            d = hi & nhi[i];
          for (let m = 2 * (last - p); m && c | d; m--) {
            const j = c ? 31 - Math.clz32(c & -c) : 63 - Math.clz32(d & -d);
            c &= nlo[j];
            d &= nhi[j];
          }
          const r = i * M;
          for (; c; c &= c - 1) {
            const x = pair[r + 31 - Math.clz32(c & -c)];
            if (x > mate) mate = x;
          }
          for (; d; d &= d - 1) {
            const x = pair[r + 63 - Math.clz32(d & -d)];
            if (x > mate) mate = x;
          }
          if (key >= 0) {
            seen[key + i] = 1;
            memo[key + i] = mate;
          }
        }
        const x = (1 - LOOK) * solo[ord[i]] + LOOK * mate + (calm ? 0 : T[J + ord[i]]);
        if (x > best) {
          best = x;
          pick = i;
        }
      }
      first[p] = pick;
      lo &= nlo[pick];
      hi &= nhi[pick];
    }
    {
      // last seat takes two spots in a row
      const J = calm ? 0 : row(last, 0),
        K = calm ? 0 : row(last, 1);
      let best = -99,
        a = lo,
        b = hi,
        pi = 0,
        pj = 0;
      for (let n = 0; n < 12 && a | b; n++) {
        let i;
        if (a) {
          i = 31 - Math.clz32(a & -a);
          a &= a - 1;
        } else {
          i = 63 - Math.clz32(b & -b);
          b &= b - 1;
        }
        const r = i * M,
          own = calm ? 0 : T[J + ord[i]];
        let c = lo & nlo[i],
          d = hi & nhi[i];
        for (; c | d;) {
          let j;
          if (c) {
            j = 31 - Math.clz32(c & -c);
            c &= c - 1;
          } else {
            j = 63 - Math.clz32(d & -d);
            d &= d - 1;
          }
          const x = pair[r + j] + own + (calm ? 0 : T[K + ord[j]]);
          if (x > best) {
            best = x;
            pi = i;
            pj = j;
          }
        }
      }
      first[last] = pi;
      second[last] = pj;
      lo &= nlo[pi] & nlo[pj];
      hi &= nhi[pi] & nhi[pj];
    }
    for (let p = last - 1; p >= 0; p--) {
      const K = calm ? 0 : row(p, 1),
        r = first[p] * M;
      let best = -99,
        pick = 0,
        c = lo,
        d = hi;
      for (; c | d;) {
        let j;
        if (c) {
          j = 31 - Math.clz32(c & -c);
          c &= c - 1;
        } else {
          j = 63 - Math.clz32(d & -d);
          d &= d - 1;
        }
        const x = pair[r + j] + (calm ? 0 : T[K + ord[j]]);
        if (x > best) {
          best = x;
          pick = j;
        }
      }
      second[p] = pick;
      lo &= nlo[pick];
      hi &= nhi[pick];
    }
    for (let p = 0; p < seats; p++) {
      first[p] = ord[first[p]];
      second[p] = ord[second[p]];
    }
  }
  const opening = (t, hm, p) => worth(t, hm, 0, t.first[p], t.second[p]) + VALUE.start * t.tiles[t.second[p]];
  // seatGap: how far apart the seats end up on average, checked separately for every kind of table; within: the same inside one draft;
  // inplay: how unevenly the five resources reach the players' starting spots, whatever the map says
  function draft(g, res, num, harb, seats) {
    seats = seats || g.S.seats;
    const hm = harborMap(g, harb),
      t = spotTable(g, res, num),
      D = t.dots,
      mean = new Array(seats).fill(0),
      got = [0, 0, 0, 0, 0];
    let within = 0,
      n = 0,
      seatGap = 0;
    for (let si = 0; si < STYLES.length; si++) {
      prepare(g, t, hm, si);
      const sum = new Array(seats).fill(0);
      for (let l = 0; l < LINES[si]; l++) {
        playDraft(g, t, seats, n);
        let lo = 999,
          hi = -999;
        for (let p = 0; p < seats; p++) {
          const x = opening(t, hm, p),
            a = t.first[p] * 5,
            b = t.second[p] * 5;
          sum[p] += x;
          mean[p] += x;
          if (x < lo) lo = x;
          if (x > hi) hi = x;
          for (let r = 0; r < 5; r++) got[r] += D[a + r] + D[b + r];
        }
        within += hi - lo;
        n++;
      }
      seatGap += ((si ? 0.5 / 3 : 0.5) * (Math.max(...sum) - Math.min(...sum))) / LINES[si];
    }
    const m = (got[0] + got[1] + got[2] + got[3] + got[4]) / 5;
    let v = 0;
    for (let r = 0; r < 5; r++) v += (got[r] - m) ** 2;
    for (let p = 0; p < seats; p++) mean[p] /= n;
    return { mean, seatGap, within: within / n, inplay: Math.sqrt(v / 5) / m, got: got.map(x => x / n / seats) };
  }
  // the plain best-play draft, for showing on the board
  function showDraft(g, res, num, harb, seats) {
    seats = seats || g.S.seats;
    const hm = harborMap(g, harb),
      t = spotTable(g, res, num);
    prepare(g, t, hm, 0);
    playDraft(g, t, seats, -1);
    return Array.from({ length: seats }, (_, p) => {
      const a = t.first[p],
        b = t.second[p],
        d = [0, 0, 0, 0, 0];
      for (let r = 0; r < 5; r++) d[r] = t.dots[a * 5 + r] + t.dots[b * 5 + r];
      return {
        a,
        b,
        dots: d.reduce((x, y) => x + y, 0),
        byRes: d,
        kinds: BITS[t.kinds[a] | t.kinds[b]],
        worth: opening(t, hm, p)
      };
    });
  }

  /* ---------- harbors ---------- */
  const FEED = [1, 0.6, 0.35, 0.2, 0.1, 0.05, 0.03, 0.02];
  // power of harbor type t at spot i: how good the two corners are, plus how much of t is close enough to feed it
  function harborPower(g, res, num) {
    const P = g.spots.map(s => {
      const dots = v => g.verts[v].hexes.reduce((x, h) => x + PIP[num[h]], 0),
        site = Math.max(dots(s.a), dots(s.b)),
        near = [0, 0, 0, 0, 0],
        own = [0, 0, 0, 0, 0];
      for (let h = 0; h < g.N; h++) {
        const r = res[h];
        if (r > 4) continue;
        const d = Math.min(g.hexReach[h][s.a], g.hexReach[h][s.b]);
        if (!d) own[r] += PIP[num[h]];
        near[r] += PIP[num[h]] * (d < 8 ? FEED[d] : 0.01);
      }
      return { site, near, own };
    });
    return P;
  }
  function harborCost(g, P, harb) {
    let own = 0,
      side = 0,
      n = 0,
      m = 0,
      s2 = 0,
      wool = 0;
    const k = g.spots.length;
    for (let i = 0; i < k; i++) {
      const t = harb[i],
        u = harb[(i + 1) % k];
      if (t === ANY && u === ANY) side++;
      if (t < 5 && t === u) wool++;
      if (t < 5) {
        if (P[i].own[t]) own += P[i].own[t];
        const x = P[i].near[t] + 0.25 * P[i].site;
        m += x;
        s2 += x * x;
        n++;
      }
    }
    m /= n;
    return { own, side: side + wool, sd: Math.sqrt(Math.max(0, s2 / n - m * m)) / m };
  }
  function placeHarbors(g, res, num, R, tries = 260) {
    const P = harborPower(g, res, num),
      k = g.spots.length,
      types = g.S.harbors;
    let best = null,
      bc = 1e9;
    for (let i = 0; i < tries; i++) {
      // 3:1 harbors never side by side: choose a gap pattern, then shuffle the rest
      const start = (R() * k) | 0,
        harb = new Uint8Array(k).fill(9),
        any = types.filter(t => t === ANY).length;
      let gapAt = (R() * any) | 0,
        p = start;
      for (let j = 0; j < any; j++) {
        harb[p % k] = ANY;
        p += j === gapAt ? 3 : 2;
      }
      const rest = shuffle(
        types.filter(t => t !== ANY),
        R
      );
      let q = 0;
      for (let j = 0; j < k; j++) if (harb[j] === 9) harb[j] = rest[q++];
      const c = harborCost(g, P, harb),
        x = c.own * 3 + c.side * 4 + c.sd;
      if (x < bc) {
        bc = x;
        best = harb;
      }
    }
    return best;
  }

  /* ---------- the score ----------
     Every measurement is rescaled so that 1 = a typical random shuffle and 0 = as good as it gets.
     [best, typical shuffle, weight inside its group]. Typical values come from 200,000 random boards per size. */
  /*SCALE*/
  // prettier-ignore
  const SCALE = {"3":{"market":{"pcv":[0.04223,0.2287,0.3],"inplay":[0.06457,0.3473,0.5],"scv":[0.07565,0.4469,0.1],"stack":[0,8,0.1]},"spread":{"clump":[0,6,0.2],"lean":[0.3271,0.7396,0.2],"leanMax":[0.4651,1.162,0.15],"reach":[1.041,1.422,0.15],"reachWorst":[1.259,1.833,0.1],"far":[4,6,0.05],"mix":[0.1127,0.5792,0.15]},"openings":{"seatGap":[0.4991,2.333,0.65],"within":[1.86,3.8,0.35]},"numbers":{"red":[0,1,0.15],"same":[0,2,0.1],"over":[0,6,0.1],"fsd":[0.2893,0.539,0.3],"tilt":[0.03448,0.1532,0.1],"ring":[0.01724,0.1264,0.1],"echo":[2,29,0.15]},"harbors":{"own":[0,5,0.4],"side":[0,2,0.2],"sd":[0.08081,0.4386,0.4]}},"4":{"market":{"pcv":[0.04223,0.2287,0.3],"inplay":[0.04938,0.3194,0.5],"scv":[0.07157,0.4469,0.1],"stack":[0,8,0.1]},"spread":{"clump":[0,6,0.2],"lean":[0.3375,0.7396,0.2],"leanMax":[0.4825,1.162,0.15],"reach":[1.022,1.422,0.15],"reachWorst":[1.222,1.833,0.1],"far":[4,6,0.05],"mix":[0.1102,0.5792,0.15]},"openings":{"seatGap":[0.8062,2.802,0.65],"within":[2.68,4.69,0.35]},"numbers":{"red":[0,1,0.15],"same":[0,2,0.1],"over":[0,6,0.1],"fsd":[0.3101,0.539,0.3],"tilt":[0.02986,0.1532,0.1],"ring":[0.01724,0.1264,0.1],"echo":[3,29,0.15]},"harbors":{"own":[0,5,0.4],"side":[0,2,0.2],"sd":[0.08835,0.4386,0.4]}},"5":{"market":{"pcv":[0.02784,0.1746,0.3],"inplay":[0.04425,0.2748,0.5],"scv":[0.07155,0.3744,0.1],"stack":[0,22,0.1]},"spread":{"clump":[0,11,0.2],"lean":[0.2906,0.7428,0.2],"leanMax":[0.4495,1.169,0.15],"reach":[0.9775,1.39,0.15],"reachWorst":[1.125,1.75,0.1],"far":[4,6,0.05],"mix":[0.1036,0.6055,0.15]},"openings":{"seatGap":[0.8316,2.902,0.65],"within":[3.118,5.199,0.35]},"numbers":{"red":[0,2,0.15],"same":[0,4,0.1],"over":[0,10,0.1],"fsd":[0.3258,0.5814,0.3],"tilt":[0.03409,0.1674,0.1],"ring":[0.01136,0.09091,0.1],"echo":[11,62,0.15]},"harbors":{"own":[0,6,0.4],"side":[0,2,0.2],"sd":[0.09735,0.4609,0.4]}},"6":{"market":{"pcv":[0.02784,0.1746,0.3],"inplay":[0.0445,0.2591,0.5],"scv":[0.0642,0.3744,0.1],"stack":[0,22,0.1]},"spread":{"clump":[0,11,0.2],"lean":[0.3082,0.7428,0.2],"leanMax":[0.4488,1.169,0.15],"reach":[0.9775,1.39,0.15],"reachWorst":[1.137,1.75,0.1],"far":[4,6,0.05],"mix":[0.08008,0.6055,0.15]},"openings":{"seatGap":[1.006,3.13,0.65],"within":[3.619,5.663,0.35]},"numbers":{"red":[0,2,0.15],"same":[0,4,0.1],"over":[0,10,0.1],"fsd":[0.3234,0.5814,0.3],"tilt":[0.03007,0.1674,0.1],"ring":[0.01136,0.09091,0.1],"echo":[12,62,0.15]},"harbors":{"own":[0,6,0.4],"side":[0,2,0.2],"sd":[0.1037,0.4609,0.4]}}};
  // prettier-ignore
  const HIST = {"3":{"n":200000,"mid":48.66,"max":84.47,"bins":[0,0,0,1,1,1,3,6,8,13,25,39,62,90,128,181,244,313,395,488,578,657,727,776,805,797,749,678,601,493,385,287,196,128,75,40,19,8,4,1,0,0,0,0,0,0,0,0,0,0]},"4":{"n":200000,"mid":48.75,"max":84.43,"bins":[0,0,0,0,1,1,2,4,6,12,22,35,56,82,120,174,232,305,387,485,577,669,731,789,824,807,773,703,604,504,373,277,195,121,68,35,16,7,2,1,0,0,0,0,0,0,0,0,0,0]},"5":{"n":200000,"mid":48.12,"max":81.4,"bins":[0,0,0,0,0,1,1,4,8,12,18,33,53,82,123,171,237,322,412,510,628,710,786,839,876,836,786,693,583,449,325,223,139,74,40,17,7,2,1,0,0,0,0,0,0,0,0,0,0,0]},"6":{"n":200000,"mid":48.11,"max":80.11,"bins":[0,0,0,0,0,1,2,4,7,11,19,32,51,78,117,178,238,328,408,522,615,713,783,844,865,845,784,683,574,461,324,226,141,77,39,18,7,3,1,0,0,0,0,0,0,0,0,0,0,0]}};
  /*END*/
  const WEIGHTS = { market: 0.3, spread: 0.3, openings: 0.2, numbers: 0.1, harbors: 0.1 };
  const HARD = 6;
  const FAST = {}; // flat list for the search: name, best, 1/(typical-best), weight
  for (const m of ['base', 'big']) {
    FAST[m] = [];
    const Z = SCALE[SPEC[m].seats];
    for (const grp of ['market', 'spread', 'numbers'])
      for (const k in Z[grp]) {
        if (k === 'stack' || k === 'pcv' || k === 'inplay') continue;
        let [lo, md, w] = Z[grp][k];
        if (k === 'scv') w = 0.5;
        FAST[m].push([k, lo, 1 / (md - lo), w * WEIGHTS[grp]]);
      }
  }

  /* ---------- the two sliders ----------
     0 is the even board. 6 is about as varied as a plain random shuffle, 10 is as wild as the wildest of 20,000 of them.
     Resources: pairs of matching tiles that touch, and how many roads away a resource may be.
     Dots: gap between the richest and the poorest resource, heat (how much one part of the map differs from another),
     how many 6s and 8s may touch, and the strongest spot allowed. Whatever the sliders say, the search still wants fair starts. */
  const STOPS = 10;
  const WILD = {
    base: {
      pairs: [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 14],
      reach: [4, 4, 4, 5, 5, 6, 9, 9, 9, 9, 9],
      gap: [1, 2, 3, 4, 5, 6, 7, 9, 11, 13, 15],
      heat: [0.34, 0.37, 0.4, 0.43, 0.46, 0.5, 0.54, 0.62, 0.7, 0.79, 0.88],
      red: [0, 0, 0, 0, 0, 1, 1, 2, 3, 4, 5],
      top: [11, 11, 12, 12, 13, 13, 13, 14, 15, 15, 15]
    },
    big: {
      pairs: [0, 2, 4, 6, 8, 9, 11, 14, 17, 20, 23],
      reach: [4, 4, 4, 5, 5, 6, 9, 9, 9, 9, 9],
      gap: [1, 2, 3, 4, 6, 7, 8, 11, 14, 17, 20],
      heat: [0.37, 0.4, 0.44, 0.47, 0.51, 0.545, 0.58, 0.66, 0.74, 0.82, 0.9],
      red: [0, 0, 0, 0, 0, 1, 2, 3, 5, 7, 9],
      top: [11, 11, 12, 12, 13, 13, 14, 14, 15, 15, 15]
    }
  };
  /* ---------- crazy mode ----------
     The formula upside down. Everything it normally avoids now earns points, counted in steps of one normal random shuffle. */
  const NORMAL = {
    base: { clump: 6, gap: 7, fsd: 0.54, red: 1.5, same: 2, far: 6, over: 6, seatGap: 2.33, sd: 0.44 },
    big: { clump: 11, gap: 8, fsd: 0.58, red: 2.5, same: 4, far: 6, over: 10, seatGap: 3, sd: 0.44 }
  };
  function ruin(g, o) {
    const n = NORMAL[g.mode];
    return (
      1.6 * (o.clump / n.clump) + // every resource in one big lump
      1.4 * (o.gap / n.gap) + // one resource pays all the time, another one never
      1.6 * (o.fsd / n.fsd) + // one corner glows, the opposite one is dead
      0.5 * (o.red / n.red) +
      0.3 * (o.same / n.same) +
      0.3 * (o.over / n.over) +
      0.5 * (o.far / n.far) +
      0.15 * o.pocket +
      0.2 * o.low
    );
  }
  // the parts that need the harbors and the practice drafts: a harbor that only helps the leader, and starts as unequal as possible
  const ruinLate = (g, o) =>
    0.8 * (o.sd / NORMAL[g.mode].sd) + 0.05 * o.own + 0.15 * o.side + 1.6 * (o.seatGap / NORMAL[g.mode].seatGap);

  function aimFor(mode, seats, tiles = 0, dots = 0, crazy = false) {
    // what the search should hit, or null for the even board
    if (crazy) return { crazy, dots: 1 };
    if (!tiles && !dots) return null;
    const w = WILD[mode],
      Z = SCALE[seats],
      left = { market: 1, spread: 1, openings: 1, numbers: 1, harbors: 1 }, // the more a slider asks for, the less the matching part of the score counts
      gone = [],
      scale = {},
      fast = [];
    if (tiles) {
      left.spread = Math.max(0, 1 - tiles / 6);
      gone.push('clump');
    }
    if (dots) {
      left.market = left.numbers = Math.max(0, 1 - dots / 6);
      gone.push('pcv', 'stack', 'red', 'same', 'over', 'fsd');
    }
    for (const grp in Z) {
      scale[grp] = {};
      for (const k in Z[grp]) {
        const [lo, md, x] = Z[grp][k];
        if (gone.includes(k) || !left[grp]) continue;
        scale[grp][k] = [lo, md, x * left[grp]];
        if (['market', 'spread', 'numbers'].includes(grp) && !['stack', 'pcv', 'inplay'].includes(k))
          fast.push([k, lo, 1 / (md - lo), (k === 'scv' ? 0.5 : x) * left[grp] * WEIGHTS[grp]]);
      }
    }
    const at = k => w[k][k === 'pairs' || k === 'reach' ? tiles : dots];
    return {
      tiles,
      dots,
      scale,
      fast,
      pairs: at('pairs'),
      reach: at('reach'),
      gap: at('gap'),
      heat: at('heat'),
      red: at('red'),
      top: at('top')
    };
  }
  function miss(g, o, aim) {
    // how far a board is from what the sliders ask for, 0 = exactly that
    let x = Math.max(0, o.far - aim.reach) + 0.5 * o.port;
    x += aim.tiles ? Math.abs(o.clump - aim.pairs) : o.clump;
    if (aim.dots) {
      x += 0.7 * Math.abs(o.gap - aim.gap) + 12 * Math.max(0, Math.abs(o.fsd - aim.heat) - 0.03);
      x += Math.max(0, o.red - aim.red) + Math.max(0, o.top - aim.top);
      if (aim.dots < 4) x += o.same + o.low;
    } else x += o.red + o.same + o.over + o.fine - 0.5 * o.port - 0.3 * o.few;
    return x;
  }

  const scr = {};
  function fastCost(g, res, num, ban, aim) {
    const o = measure(g, res, num, scr),
      F = aim ? aim.fast : FAST[g.mode];
    if (aim?.crazy) return -0.35 * ruin(g, o);
    let e =
      HARD *
      (aim
        ? 0.5 * miss(g, o, aim)
        : o.clump * 0.5 +
          o.red * 0.5 +
          o.same * 0.4 +
          o.over * 0.3 +
          Math.max(0, o.far - g.S.reach) * 0.3 +
          o.fine * 0.4);
    o.echo = echo(g, num);
    if (ban) for (let i = 0; i < ban.length; i += 2) if (res[ban[i]] === ban[i + 1]) e += HARD * 0.4;
    for (let i = 0; i < F.length; i++) {
      const f = F[i],
        u = (o[f[0]] - f[1]) * f[2];
      if (u > 0) e += f[3] * u;
    }
    return e;
  }
  const load = (Z, raw, k) => {
      const [lo, md, w] = Z[k];
      return w * Math.max(0, (raw[k] - lo) / (md - lo));
    },
    LATE = ['inplay', 'seatGap', 'within'];
  const grade = (Z, raw, skip) => {
    let u = 0;
    for (const k in Z) if (!skip || !LATE.includes(k)) u += load(Z, raw, k);
    return Math.max(0, 100 - 50 * u);
  };
  function evaluate(mode, b, seats = SPEC[mode].seats, floor = -1e9, raw, dock, Z = SCALE[seats]) {
    // floor: give up (null) when even a perfect draft could not lift the total this high; raw, dock: measurements the caller already has
    const g = G[mode],
      part = {};
    raw = raw || measure(g, b.res, b.num, {});
    raw.stack = stacking(mode, b.res, b.num);
    raw.echo = echo(g, b.num);
    Object.assign(raw, dock || harborCost(g, harborPower(g, b.res, b.num), b.harb));
    let hope = 0;
    for (const grp in Z) hope += WEIGHTS[grp] * grade(Z[grp], raw, true);
    if (hope < floor) return null;
    const d = draft(g, b.res, b.num, b.harb, seats);
    raw.seatGap = d.seatGap;
    raw.within = d.within;
    raw.inplay = d.inplay;
    raw.seatMean = d.mean;
    raw.got = d.got;
    let total = 0;
    for (const grp in Z) {
      part[grp] = grade(Z[grp], raw);
      total += WEIGHTS[grp] * part[grp];
    }
    return { total, part, raw };
  }
  // rules a generated board may never break; with a slider up, missing what it asks for counts instead
  function broken(mode, b, fixed, aim) {
    const g = G[mode],
      S = g.S,
      o = measure(g, b.res, b.num, {}),
      out = [];
    if (aim) {
      if (miss(g, o, aim) > 1e-9) out.push('aim');
    } else {
      if (o.clump) out.push('clump');
      if (o.red) out.push('red');
      if (o.same) out.push('same');
      if (o.over) out.push('over');
      if (o.far > S.reach) out.push('far');
      if (o.fine > 1e-9) out.push('fine');
    }
    if (!aim?.dots) {
      if (o.gap > 1) out.push('market');
      if (stacking(mode, b.res, b.num)) out.push('stack');
    }
    if (b.harb) {
      const c = harborCost(g, harborPower(g, b.res, b.num), b.harb);
      if (c.own) out.push('own');
      if (c.side && !fixed) out.push('side');
    }
    return out;
  }

  /* ---------- step 2: the search ---------- */
  function desertSpots(g, where) {
    return where === 'center'
      ? g.center
      : g.hexes.map((_, i) => i).filter(i => !g.docks.has(i) && (where !== 'coast' || !g.inner.includes(i)));
  }
  function pickDesert(g, where, R) {
    const l = shuffle(desertSpots(g, where).slice(), R);
    if (g.S.tiles[5] === 1) return [l[0]];
    for (const a of l) {
      const b = l.filter(h => g.hexDist[a][h] > 1);
      if (b.length) return [a, b[(R() * b.length) | 0]];
    }
  }
  function valid(mode, res, num, r) {
    // is resource r still a legal, even hand?
    const S = SPEC[mode];
    let dots = 0,
      red = 0,
      low = 0,
      seen = 0;
    for (let h = 0; h < res.length; h++)
      if (res[h] === r) {
        const n = num[h],
          p = PIP[n];
        if ((seen >> n) & 1) return false;
        seen |= 1 << n;
        dots += p;
        if (p === 5) red++;
        if (p === 1) low++;
      }
    return dots >= S.dots[0] && dots <= S.dots[1] && red >= S.reds[0] && red <= S.reds[1] && low <= 1;
  }
  // tiles that would touch a printed 2:1 harbor of their own resource: flat list of hex, resource
  function bans(g) {
    const l = [];
    g.spots.forEach(s => {
      if (s.printed < 5) for (const h of new Set([...g.verts[s.a].hexes, ...g.verts[s.b].hexes])) l.push(h, s.printed);
    });
    return l;
  }
  function anneal(g, opt, R, steps) {
    const ban = opt.harbors === 'printed' ? bans(g) : null;
    const { S, N, mode } = g,
      aim = opt.aim,
      free = aim && aim.dots, // uneven resources are wanted, so the even deal does not have to hold
      roam = aim?.crazy && opt.desert === 'any', // crazy mode also looks for the worst place for the desert
      tiles = [];
    if (free) {
      const nums = shuffle(S.nums.slice(), R);
      S.tiles.forEach((c, r) => {
        if (r !== DESERT) for (let i = 0; i < c; i++) tiles.push([r, nums.pop()]);
      });
    } else dealMarket(mode, R).forEach((l, r) => l.forEach(n => tiles.push([r, n])));
    shuffle(tiles, R);
    const res = new Uint8Array(N),
      num = new Uint8Array(N).fill(99);
    opt.at.forEach(h => {
      res[h] = DESERT;
      num[h] = 0;
    });
    for (let h = 0, i = 0; h < N; h++)
      if (num[h] === 99) {
        res[h] = tiles[i][0];
        num[h] = tiles[i++][1];
      }
    let e = fastCost(g, res, num, ban, aim),
      be = e,
      tried = 1;
    const br = res.slice(),
      bn = num.slice(),
      T0 = 0.5,
      k = Math.log(0.012 / T0) / steps;
    for (let i = 0; i < steps; i++) {
      const T = T0 * Math.exp(k * i),
        a = (R() * N) | 0,
        b = (R() * N) | 0,
        ra = res[a],
        rb = res[b],
        na = num[a],
        nb = num[b];
      if (a === b) continue;
      const onlyNum = R() < 0.25 && ra < 5 && rb < 5 && ra !== rb && na !== nb;
      if (onlyNum) {
        num[a] = nb;
        num[b] = na;
        if (!free && (!valid(mode, res, num, ra) || !valid(mode, res, num, rb))) {
          num[a] = na;
          num[b] = nb;
          continue;
        }
      } else {
        if ((ra === DESERT || rb === DESERT) && !roam) continue;
        res[a] = rb;
        res[b] = ra;
        num[a] = nb;
        num[b] = na;
      }
      const e2 = fastCost(g, res, num, ban, aim);
      tried++;
      if (e2 <= e || R() < Math.exp((e - e2) / T)) {
        e = e2;
        if (e < be) {
          be = e;
          br.set(res);
          bn.set(num);
        }
      } else {
        res[a] = ra;
        res[b] = rb;
        num[a] = na;
        num[b] = nb;
      }
    }
    return { res: br, num: bn, cost: be, tried };
  }
  function polish(g, b, opt, R, steps) {
    // small moves judged by the full score; broken rules cost far more than any gain
    const { N, mode } = g,
      aim = opt.aim,
      fixed = opt.harbors === 'printed';
    const res = b.res.slice(),
      num = b.num.slice(),
      harb = b.harb.slice(),
      B = { res, num, harb },
      K = harb.length,
      keep = { res: b.res, num: b.num, harb: b.harb, bad: 99, total: -1e9 };
    let tiles = 0,
      bad = 0,
      tried = 0;
    const judge = floor => {
      // null = clearly worse, skip the slow part
      tried++;
      if (aim?.crazy) {
        const o = measure(g, res, num, scr),
          fast = ruin(g, o),
          h = harborCost(g, harborPower(g, res, num), harb);
        if (10 * (fast + 6) < floor) return null; // too tame, whatever the drafts say
        const e = evaluate(mode, B, opt.seats, -1e9, o, h);
        return { t: 0, n: 0, v: 10 * (fast + ruinLate(g, e.raw)) - 2 * e.total }; // and the normal score has to hit rock bottom
      }
      const o = measure(g, res, num, scr),
        t = aim ? miss(g, o, aim) : o.clump + o.red + o.same + o.over + Math.max(0, o.far - g.S.reach) + o.fine;
      if (t > tiles + 1e-9) return null;
      const h = harborCost(g, harborPower(g, res, num), harb),
        n = t + (h.own ? 1 : 0) + (fixed ? 0 : h.side);
      if (n > bad + 1e-9) return null;
      const e = evaluate(mode, B, opt.seats, floor + 15 * n, o, h, aim?.scale);
      return e && { t, n, v: e.total - 15 * n };
    };
    tiles = bad = 99;
    let cur = judge(-1e9);
    tiles = cur.t;
    bad = cur.n;
    const save = () => {
      keep.res = res.slice();
      keep.num = num.slice();
      keep.harb = harb.slice();
      keep.bad = cur.n;
      keep.total = cur.v;
    };
    save();
    for (let i = 0; i < steps; i++) {
      const T = 1.2 * Math.pow(0.04, i / steps),
        kind = R();
      let undo;
      if (kind < 0.2 && !fixed) {
        const x = (R() * K) | 0,
          y = (R() * K) | 0;
        if (harb[x] === harb[y]) continue;
        const t = harb[x];
        harb[x] = harb[y];
        harb[y] = t;
        undo = () => {
          harb[y] = harb[x];
          harb[x] = t;
        };
      } else {
        const a = (R() * N) | 0,
          c = (R() * N) | 0,
          ra = res[a],
          rc = res[c],
          na = num[a],
          nc = num[c];
        if (a === c || (ra === rc && na === nc)) continue;
        undo = () => {
          res[a] = ra;
          res[c] = rc;
          num[a] = na;
          num[c] = nc;
        };
        if (kind < 0.45) {
          if (ra > 4 || rc > 4 || ra === rc || na === nc) continue;
          num[a] = nc;
          num[c] = na;
          if (!aim?.dots && (!valid(mode, res, num, ra) || !valid(mode, res, num, rc))) {
            undo();
            continue;
          }
        } else {
          if (ra === DESERT || rc === DESERT) continue;
          res[a] = rc;
          res[c] = ra;
          num[a] = nc;
          num[c] = na;
        }
      }
      const q = judge(cur.v - 3 * T);
      if (q && (q.v >= cur.v || R() < Math.exp((q.v - cur.v) / T))) {
        cur = q;
        tiles = q.t;
        bad = q.n;
        if (cur.v > keep.total) save();
      } else undo();
    }
    keep.tried = tried;
    return keep;
  }
  const LEVEL = {
    swarm: 8,
    steps: { base: 2200, big: 3000 },
    finalists: 3,
    polish: { base: 1200, big: 1200 },
    target: 94.5,
    rounds: 2,
    cap: 1500
  }; // cap: after this many ms a slow phone settles for the best board so far
  function generate(mode, opt, seed, level, tell) {
    const it = hunt(mode, opt, seed, level);
    for (;;) {
      const s = it.next();
      if (s.done) return s.value;
      if (tell) tell(s.value);
    }
  }
  function* hunt(mode, opt = {}, seed = (Math.random() * 4294967296) >>> 0, level = LEVEL) {
    // hands control back after every small step, so the page stays alive even without a worker
    const g = G[mode],
      R = rng(seed),
      t0 = Date.now(),
      late = () => Date.now() - t0 > level.cap;
    opt = { desert: 'any', harbors: 'shuffled', seats: g.S.seats, ...opt };
    const fixed = opt.harbors === 'printed',
      printed = Uint8Array.from(g.spots, s => s.printed);
    let tested = 0,
      best = null,
      spare = null;
    opt.at = pickDesert(g, opt.desert, R);
    const aim = (opt.aim = aimFor(mode, opt.seats, opt.tiles, opt.dots, opt.crazy));
    for (let round = 0; round < (aim ? 4 : 40); round++) {
      const pool = [];
      for (let i = 0; i < level.swarm && (i < 4 || !late()); i++) {
        // a swarm of separate searches, each from its own market deal
        const b = anneal(g, opt, R, level.steps[mode]);
        tested += b.tried;
        b.harb = fixed ? printed.slice() : placeHarbors(g, b.res, b.num, R);
        b.total = aim?.crazy
          ? -b.cost
          : evaluate(mode, b, opt.seats, -1e9, null, null, aim?.scale).total - 15 * broken(mode, b, fixed, aim).length;
        pool.push(b);
        yield tested;
      }
      pool.sort((a, b) => b.total - a.total);
      for (const b of pool.slice(0, level.finalists)) {
        if (best && late()) break;
        const p = polish(g, b, opt, R, level.polish[mode]);
        tested += p.tried;
        yield tested;
        if (aim?.crazy || (!p.bad && !broken(mode, p, fixed, aim).length)) {
          if (!best || p.total > best.total) best = p;
        } else if (!spare || p.bad < spare.bad) spare = p;
      }
      if (best && (aim?.crazy || best.total >= level.target || round >= level.rounds || late())) break;
      if (!best && round % 3 === 2) opt.at = pickDesert(g, opt.desert, R);
    }
    best = best || spare;
    const board = { mode, res: best.res, num: best.num, harb: best.harb };
    return { board, seed, tested, ...evaluate(mode, board, opt.seats) };
  }
  function randomBoard(mode, R) {
    // a plain shuffle, only used to calibrate the score
    const S = SPEC[mode],
      N = G[mode].N,
      bag = [];
    S.tiles.forEach((c, r) => {
      for (let i = 0; i < c; i++) bag.push(r);
    });
    shuffle(bag, R);
    const nums = shuffle(S.nums.slice(), R);
    let j = 0;
    return {
      mode,
      res: Uint8Array.from(bag),
      num: Uint8Array.from(bag, r => (r === DESERT ? 0 : nums[j++])),
      harb: Uint8Array.from(shuffle(S.harbors.slice(), R))
    };
  }

  /* ---------- board codes: player count, the whole board and a check letter, 22 characters (3-4 players) or 34 (5-6) ---------- */
  const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ',
    SIZE = { base: 20, big: 32 };
  const fact = n => {
    let f = 1n;
    for (let i = 2n; i <= BigInt(n); i++) f *= i;
    return f;
  };
  const ways = c => c.reduce((f, x) => f / fact(x), fact(c.reduce((a, b) => a + b, 0)));
  function rank(seq, counts) {
    const c = counts.slice();
    let n = 0n;
    for (const t of seq) {
      for (let u = 0; u < t; u++)
        if (c[u]) {
          c[u]--;
          n += ways(c);
          c[u]++;
        }
      c[t]--;
    }
    return n;
  }
  function unrank(n, counts) {
    const c = counts.slice(),
      out = [],
      L = c.reduce((a, b) => a + b, 0);
    for (let i = 0; i < L; i++)
      for (let t = 0; t < c.length; t++) {
        if (!c[t]) continue;
        c[t]--;
        const w = ways(c);
        if (n < w) {
          out.push(t);
          break;
        }
        n -= w;
        c[t]++;
      }
    return out;
  }
  const tally = (list, len) => {
    const c = Array(len).fill(0);
    list.forEach(x => c[x]++);
    return c;
  };
  function sizes(mode) {
    const S = SPEC[mode];
    return { t: S.tiles.slice(), n: tally(S.nums, 13), h: tally(S.harbors, 6) };
  }
  const checkOf = digits => {
    let sum = 0;
    for (let i = digits.length - 1; i >= 0; i--) sum = (sum * 7 + digits[i] + 3) % 31;
    return sum;
  };
  function encode(b, seats = SPEC[b.mode].seats) {
    const c = sizes(b.mode),
      d = [];
    let n = rank([...b.res], c.t);
    n =
      n * ways(c.n) +
      rank(
        [...b.num].filter(x => x),
        c.n
      );
    n = n * ways(c.h) + rank([...b.harb], c.h);
    for (let i = 0; i < SIZE[b.mode]; i++) {
      d.unshift(Number(n % 32n));
      n /= 32n;
    }
    d.unshift(seats);
    return d
      .concat(checkOf(d))
      .map(x => ABC[x])
      .join('')
      .match(/.{1,6}/g)
      .join('-');
  }
  function decode(text) {
    // board with its player count, or null when the code is mistyped
    const s = String(text)
        .toUpperCase()
        .replace(/^#?B-/, '')
        .replace(/[^0-9A-Z]/g, '')
        .replace(/O/g, '0')
        .replace(/[IL]/g, '1'),
      old = s.length === 21 || s.length === 33,
      len = s.length - (old ? 1 : 2),
      mode = len === 20 ? 'base' : len === 32 ? 'big' : null;
    if (!mode) return null;
    const d = [...s].map(ch => ABC.indexOf(ch));
    if (d.includes(-1)) return null;
    const check = d.pop();
    if (checkOf(d) !== check) return null;
    const seats = old ? SPEC[mode].seats : d.shift();
    if (mode === 'base' ? seats !== 3 && seats !== 4 : seats !== 5 && seats !== 6) return null;
    let n = 0n;
    for (const x of d) n = n * 32n + BigInt(x);
    const c = sizes(mode),
      H = ways(c.h),
      M = ways(c.n),
      T = ways(c.t),
      h = n % H;
    n /= H;
    const m = n % M;
    n /= M;
    if (n >= T) return null;
    const res = Uint8Array.from(unrank(n, c.t)),
      nums = unrank(m, c.n),
      harb = Uint8Array.from(unrank(h, c.h));
    let j = 0;
    return { mode, seats, res, num: Uint8Array.from(res, r => (r === DESERT ? 0 : nums[j++])), harb };
  }

  return {
    encode,
    decode,
    HIST,
    STYLES,
    LINES,
    SCALE,
    WEIGHTS,
    LEVEL,
    harborMap,
    draft,
    showDraft,
    harborPower,
    harborCost,
    placeHarbors,
    evaluate,
    broken,
    anneal,
    polish,
    generate,
    hunt,
    STOPS,
    WILD,
    aimFor,
    miss,
    randomBoard,
    desertSpots,
    pickDesert,
    SPEC,
    G,
    PIP,
    SIDE,
    WOOD,
    BRICK,
    SHEEP,
    WHEAT,
    ORE,
    DESERT,
    ANY,
    rng,
    shuffle,
    dealMarket,
    subsets,
    measure,
    stacking,
    echo
  };
}
if (typeof module !== 'undefined') module.exports = makeEngine;
