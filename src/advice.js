/* What is good and what is not: how strong every corner is, and a plain-words verdict on a whole board. Pure functions, no DOM. */
function makeAdvice(E) {
  'use strict';
  const { PIP, GOLD, SEA, DESERT, ISLE } = E,
    NAME = ['wood', 'brick', 'sheep', 'wheat', 'ore', 'desert', 'gold'],
    WORTH = E.STYLES[0],
    AT = [
      [0, -2],
      [1, -1],
      [1, 1],
      [0, 2],
      [-1, 1],
      [-1, -1]
    ];
  const land = b => E.view(b).cells.filter(c => c.res < SEA);
  const cache = new WeakMap();
  // every corner of the map, best first within its kind. start: it can be somebody's first settlement
  function corners(b) {
    if (cache.has(b)) return cache.get(b);
    const v = E.view(b),
      at = new Map();
    for (const c of land(b))
      for (const [x, y] of AT) {
        const k = [c.X + x, c.Y + y].join();
        if (!at.has(k)) at.set(k, { X: c.X + x, Y: c.Y + y, tiles: [], harbor: -1, start: c.id < ISLE });
        at.get(k).tiles.push(c);
      }
    v.g.spots.forEach((s, i) => {
      for (const p of [s.a, s.b]) {
        const c = at.get([v.g.verts[p].X + v.dx, v.g.verts[p].Y + v.dy].join());
        if (c) c.harbor = b.harb[i];
      }
    });
    const list = [...at.values()];
    for (const c of list) {
      const paid = c.tiles.filter(t => t.num),
        by = [0, 0, 0, 0, 0];
      let gold = 0;
      for (const t of paid)
        if (t.res === GOLD) gold += PIP[t.num];
        else by[t.res] += PIP[t.num];
      c.dots = by.reduce((x, y) => x + y, gold);
      c.kinds = new Set(paid.map(t => t.res)).size;
      c.chance = [...new Set(paid.map(t => t.num))].reduce((s, n) => s + PIP[n], 0) / 36;
      c.worth =
        by.reduce((s, d, r) => s + d * WORTH.w[r], 1.3 * gold) +
        WORTH.kinds[c.kinds] +
        WORTH.co * Math.min(by[3], by[4]) +
        WORTH.br * Math.min(by[0], by[1]) +
        (c.harbor === 5 ? WORTH.h3 : c.harbor >= 0 ? WORTH.h2 * by[c.harbor] : 0);
    }
    list.sort((x, y) => y.worth - x.worth);
    let n = 0;
    for (const c of list) if (c.start) c.rank = ++n;
    for (const c of list) {
      c.of = n;
      const p = (c.start ? c.rank : 1 + list.filter(o => o.start && o.worth > c.worth).length) / n;
      c.grade = p <= 0.12 ? 0 : p <= 0.35 ? 1 : p <= 0.7 ? 2 : 3; // great, good, okay, weak
    }
    cache.set(b, list);
    return list;
  }
  const many = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`,
    word = n => ['no', 'one', 'two', 'three', 'four', 'five', 'six'][n] || n,
    cap = s => String(s)[0].toUpperCase() + String(s).slice(1),
    list = l => (l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l[0]);

  // harbors: false when nobody checked where they are
  function verdict(b, harbors = true) {
    const v = E.view(b),
      e = E.evaluate(b),
      own = land(b).filter(c => c.id < ISLE),
      ids = l => l.map(c => c.id),
      good = [],
      bad = [],
      pairs = v.pairs.filter(([x, y]) => x.id < ISLE && y.id < ISLE);
    // the market
    const dots = [0, 0, 0, 0, 0],
      of = r => own.filter(c => c.res === r);
    for (const c of own) if (c.res < 5) dots[c.res] += PIP[c.num];
    const most = Math.max(...dots),
      least = Math.min(...dots),
      poor = dots.indexOf(least),
      rich = dots.indexOf(most);
    if (most - least <= 2)
      good.push({
        t: `Every resource pays about the same (${least === most ? least : `${least} to ${most}`} dots)`,
        ids: []
      });
    else if (most - least > 4 || least < most * 0.6) {
      bad.push({
        t: `${cap(NAME[poor])} is rare: only ${least} dots, while ${NAME[rich]} pays ${most}`,
        ids: ids(of(poor))
      });
    } else
      good.push({ t: `No resource is really rare (${NAME[poor]} has the fewest dots, ${least})`, ids: ids(of(poor)) });
    // big lumps
    const lumps = [],
      seen = new Set();
    for (const c of own) {
      if (seen.has(c) || c.res === DESERT) continue;
      const l = [c];
      seen.add(c);
      for (const x of l)
        for (const [p, q] of pairs) {
          const o = p === x ? q : q === x ? p : null;
          if (o && o.res === c.res && !seen.has(o)) {
            seen.add(o);
            l.push(o);
          }
        }
      if (l.length > 1) lumps.push(l);
    }
    const twos = lumps.filter(l => l.length === 2);
    for (const l of lumps.filter(l => l.length > 2))
      bad.push({ t: `${cap(word(l.length))} ${NAME[l[0].res]} tiles in one lump`, ids: ids(l) });
    if (twos.length > 2)
      bad.push({ t: `${cap(word(twos.length))} pairs of matching tiles touch`, ids: ids(twos.flat()) });
    if (!lumps.length) good.push({ t: 'No matching tiles touch', ids: [] });
    // 6 and 8
    const hot = pairs.filter(([x, y]) => PIP[x.num] === 5 && PIP[y.num] === 5);
    if (hot.length)
      bad.push({
        t:
          hot.length > 1
            ? `6s and 8s touch in ${word(hot.length)} places`
            : `A ${hot[0][0].num} and ${hot[0][1].num === 8 ? 'an' : 'a'} ${hot[0][1].num} touch`,
        ids: ids(hot.flat())
      });
    else good.push({ t: 'No 6 or 8 next to another one', ids: ids(own.filter(c => PIP[c.num] === 5)) });
    // the same number twice on one resource
    for (let r = 0; r < 5; r++) {
      const c = {};
      for (const t of of(r)) (c[t.num] = c[t.num] || []).push(t);
      for (const n in c)
        if (c[n].length > 1 && PIP[n] > 2)
          bad.push({
            t: `${cap(NAME[r])} has ${word(c[n].length)} ${n}s: it pays double or not at all`,
            ids: ids(c[n])
          });
    }
    // corners
    const all = corners(b).filter(c => c.start),
      top = all.reduce((x, y) => (y.dots > x.dots ? y : x));
    if (top.dots > 11)
      bad.push({
        t: `One corner is worth ${top.dots} dots (${list(top.tiles.map(c => c.num).sort((x, y) => x - y))}). Whoever picks first takes it`,
        ids: ids(top.tiles),
        spot: top
      });
    const dead = all.filter(c => c.tiles.length === 3 && c.tiles.every(t => PIP[t.num] < 3));
    if (dead.length)
      bad.push({
        t: `${dead.length > 1 ? `${cap(word(dead.length))} dead corners where` : 'A dead corner where'} hardly anything ever pays`,
        ids: ids(dead.flatMap(c => c.tiles))
      });
    if (e.raw.far > 5) {
      const far = [0, 1, 2, 3, 4].filter(r => dots[r]);
      const lean = r => {
        const l = of(r),
          mx = own.reduce((s, c) => s + c.X, 0) / own.length,
          my = own.reduce((s, c) => s + c.Y, 0) / own.length;
        return Math.hypot(
          l.reduce((s, c) => s + c.X, 0) / l.length - mx,
          (l.reduce((s, c) => s + c.Y, 0) / l.length - my) / 1.732
        );
      };
      const r = far.reduce((x, y) => (lean(y) > lean(x) ? y : x));
      if (lean(r) > 1.6)
        bad.push({ t: `${cap(NAME[r])} is all on one side, so some players hardly get any`, ids: ids(of(r)) });
    }
    // seats
    const s = e.part.openings;
    if (s >= 65) good.push({ t: 'First and last pick start about equally strong', ids: [] });
    else if (s < 35) bad.push({ t: 'Some seats start clearly stronger than others', ids: [] });
    if (harbors)
      v.g.spots.forEach((h, i) => {
        const t = b.harb[i],
          by = own.filter(c => c.res === t && c.num && [h.a, h.b].some(p => v.g.verts[p].hexes.includes(c.id)));
        if (t < 5 && by.length)
          bad.push({
            t: `The ${NAME[t]} harbor sits right on ${NAME[t]}, so that corner is extra strong`,
            ids: ids(by)
          });
      });
    return { total: e.total, good, bad, best: all.slice(0, 3) };
  }

  // the one swap that helps most: { a, b, nums (only the numbers change places), total, board }, or null when nothing helps
  function* improve(b) {
    const own = land(b).filter(c => c.id < ISLE),
      now = E.evaluate(b).total;
    let best = null,
      n = 0;
    for (let i = 0; i < own.length; i++)
      for (let j = i + 1; j < own.length; j++)
        for (const nums of [false, true]) {
          const x = own[i].id,
            y = own[j].id;
          if (nums && (!b.num[x] || !b.num[y] || b.num[x] === b.num[y])) continue;
          if (b.res[x] === b.res[y] && (!nums || b.num[x] === b.num[y])) continue;
          const c = { ...b, res: b.res.slice(), num: b.num.slice() };
          if (!nums) [c.res[x], c.res[y]] = [c.res[y], c.res[x]];
          [c.num[x], c.num[y]] = [c.num[y], c.num[x]];
          const total = E.evaluate(c).total;
          if (!best || total > best.total) best = { a: own[i], b: own[j], nums, total, board: c };
          if (++n % 40 === 0) yield;
        }
    return best && best.total > now + 2 ? best : null;
  }
  return { corners, verdict, improve, NAME, many };
}
if (typeof module !== 'undefined') module.exports = makeAdvice;
