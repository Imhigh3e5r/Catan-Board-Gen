// usage: node calibrate.js N [passes] [boards] -> random shuffles (cached per metric) + tuned boards, writes the scale into engine.js
const fs = require('fs'),
  N = +process.argv[2] || 200000,
  PASS = +process.argv[3] || 2,
  NB = +process.argv[4] || 60,
  P = require('path'),
  path = P.join(__dirname, '../src/engine.js'),
  cache = P.join(__dirname, 'cache');
fs.mkdirSync(cache, { recursive: true });
const W = JSON.parse(fs.readFileSync(P.join(__dirname, 'weights.json'), 'utf8'));
const keys = Object.values(W).flatMap(o => Object.keys(o)),
  r4 = x => +x.toPrecision(4);
const q = (a, p) => {
  const s = Float64Array.from(a).sort();
  return s[Math.round(p * (s.length - 1))];
};
function load(scale, hist) {
  let s = fs.readFileSync(path, 'utf8');
  const a = s.indexOf('/*SCALE*/'),
    b = s.indexOf('/*END*/');
  s =
    s.slice(0, a) +
    `/*SCALE*/\n  // prettier-ignore\n  const SCALE = ${JSON.stringify({ ...E0.SCALE, ...scale })};\n  // prettier-ignore\n  const HIST = ${JSON.stringify({ ...E0.HIST, ...hist })};\n  ` +
    s.slice(b);
  fs.writeFileSync(path, s);
  delete require.cache[require.resolve('../src/engine.js')];
  return require('../src/engine.js')();
}
const E0 = require('../src/engine.js')(),
  oldHist = E0.HIST;
// fingerprints: a metric is re-measured only when the code behind it changed
const crypto = require('crypto'),
  fp = x => crypto.createHash('md5').update(x).digest('hex').slice(0, 10);
const code = {
  fast: fp([E0.measure, E0.stacking, E0.echo, E0.harborPower, E0.harborCost, E0.randomBoard].map(String).join()),
  open: fp(fs.readFileSync(path, 'utf8').split('/* ---------- opening draft')[1].split('/* ---------- harbors')[0])
};
const group = k => (k === 'seatGap' || k === 'within' || k === 'inplay' ? 'open' : 'fast');
const raws = {},
  med = {};
for (const seats of [3, 4, 5, 6]) {
  const mode = seats < 5 ? 'base' : 'big',
    g = E0.G[mode],
    A = {};
  const file = k => P.join(cache, `${N}-${group(k) === 'open' ? seats : mode}-${k}-${code[group(k)]}.f32`);
  const miss = keys.filter(k => !fs.existsSync(file(k)));
  if (miss.length) {
    const R = E0.rng(777),
      needOpen = miss.some(k => group(k) === 'open'),
      needFast = miss.some(k => group(k) === 'fast'),
      M = Object.fromEntries(miss.map(k => [k, new Float32Array(N)]));
    for (let i = 0; i < N; i++) {
      const b = E0.randomBoard(mode, R),
        o = {};
      if (needFast) {
        E0.measure(g, b.res, b.num, o);
        o.stack = E0.stacking(mode, b.res, b.num);
        o.echo = E0.echo(g, b.num);
        Object.assign(o, E0.harborCost(g, E0.harborPower(g, b.res, b.num), b.harb));
      }
      if (needOpen) Object.assign(o, E0.draft(g, b.res, b.num, b.harb, seats));
      for (const k of miss) M[k][i] = o[k];
    }
    for (const k of miss) fs.writeFileSync(file(k), Buffer.from(M[k].buffer));
  }
  for (const k of keys) {
    const b = fs.readFileSync(file(k));
    A[k] = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  }
  raws[seats] = A;
  med[seats] = Object.fromEntries(keys.map(k => [k, q(A[k], 0.5)]));
  console.log(seats, 'typical shuffle', keys.map(k => k + ' ' + r4(med[seats][k])).join('  '));
}
const zero = ['stack', 'clump', 'red', 'same', 'over', 'own', 'side'];
let lo = Object.fromEntries(
  [3, 4, 5, 6].map(s => [s, Object.fromEntries(keys.map(k => [k, zero.includes(k) ? 0 : q(raws[s][k], 0.002)]))])
);
const mk = () =>
  Object.fromEntries(
    [3, 4, 5, 6].map(s => [
      s,
      Object.fromEntries(
        Object.entries(W).map(([g, o]) => [
          g,
          Object.fromEntries(Object.entries(o).map(([m, w]) => [m, [r4(lo[s][m]), r4(med[s][m]), w]]))
        ])
      )
    ])
  );
for (let pass = 0; pass < PASS; pass++) {
  const E = load(mk(), oldHist);
  for (const s of [3, 4, 5, 6]) {
    const mode = s < 5 ? 'base' : 'big',
      C = Object.fromEntries(keys.map(k => [k, []]));
    for (let i = 0; i < NB; i++) {
      const o = E.generate(mode, { seats: s }, 5000 + pass * 1000 + i).raw;
      for (const k of keys) C[k].push(o[k]);
    }
    for (const k of keys) if (!zero.includes(k)) lo[s][k] = q(C[k], 0.15);
  }
  console.log('pass', pass + 1, 'done');
}
const scale = mk(),
  E = load(scale, oldHist),
  hist = {};
for (const seats of [3, 4, 5, 6]) {
  const Z = scale[seats],
    A = raws[seats],
    bins = Array(50).fill(0),
    T = new Float32Array(N);
  let max = 0;
  for (let i = 0; i < N; i++) {
    let t = 0;
    for (const g in Z) {
      let u = 0;
      for (const k in Z[g]) {
        const [l, m, w] = Z[g][k];
        u += w * Math.max(0, (A[k][i] - l) / (m - l));
      }
      t += E.WEIGHTS[g] * Math.max(0, 100 - 50 * u);
    }
    T[i] = t;
    if (t > max) max = t;
    bins[Math.min(49, (t / 2) | 0)]++;
  }
  hist[seats] = { n: N, mid: r4(q(T, 0.5)), max: r4(max), bins: bins.map(c => Math.round((c / N) * 1e4)) };
  console.log(seats, 'random shuffles: middle', hist[seats].mid, 'best', hist[seats].max);
}
load(scale, hist);
