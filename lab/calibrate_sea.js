/* The score for Seafarers maps. Same idea as calibrate.js: random setups say what is typical, tuned boards what is possible.
   node calibrate_sea.js sample KIND N   measures N random setups (KIND: shores3, world6, ...) into lab/cache
   node calibrate_sea.js fit [passes] [boards] [map]   writes the scales into src/engine.js and src/sea.js */
const fs = require('fs'),
  P = require('path'),
  ENGINE = P.join(__dirname, '../src/engine.js'),
  SEAFILE = P.join(__dirname, '../src/sea.js'),
  CACHE = P.join(__dirname, 'cache');
fs.mkdirSync(CACHE, { recursive: true });
const W = JSON.parse(fs.readFileSync(P.join(__dirname, 'weights.json'), 'utf8')),
  WI = { clump: 0.15, shape: 0.2, hot: 0.2, pull: 0.25, gap: 0.2 }, // the small islands of New Shores
  keys = Object.values(W).flatMap(o => Object.keys(o)),
  ikeys = Object.keys(WI),
  KINDS = ['shores', 'world']
    .flatMap(sea => [3, 4, 5, 6].map(seats => ({ id: sea + seats, sea, seats })))
    .concat([5, 6].map(seats => ({ id: 'deans' + seats, sea: 'deans', seats }))),
  r4 = x => +x.toPrecision(4),
  q = (a, p) => {
    const s = Float64Array.from(a).sort();
    return s[Math.round(p * (s.length - 1))];
  };
const load = () => {
  for (const f of [ENGINE, SEAFILE]) delete require.cache[require.resolve(f)];
  return require(SEAFILE)(require(ENGINE)());
};
const write = (file, a, b, text) => {
  let s = fs.readFileSync(file, 'utf8');
  const i = s.indexOf(a),
    j = s.indexOf(b, i);
  fs.writeFileSync(file, s.slice(0, i) + a + text + s.slice(j));
};
const [, , job, ...rest] = process.argv;
if (job === 'sample') {
  const K = KINDS.find(k => k.id === rest[0]),
    N = +rest[1],
    X = load(),
    R = X.rng(4242 + KINDS.indexOf(K)),
    A = Object.fromEntries(keys.concat(ikeys.map(k => 'isle_' + k)).map(k => [k, new Float32Array(N)]));
  let g;
  for (let i = 0; i < N; i++) {
    const b = X.randomBoard(K.sea, K.seats, R, i % 5 && g); // five shuffles on every set of random islands
    g = b.g;
    const o = X.evaluate(b).raw;
    for (const k of keys) A[k][i] = o[k];
    if (K.sea === 'shores') {
      const l = X.isles(b.seats, b.out.res, b.out.num, X.income(b));
      for (const k of ikeys) A['isle_' + k][i] = l[k];
    }
  }
  for (const k in A) fs.writeFileSync(P.join(CACHE, `sea-${K.id}-${k}.f32`), Buffer.from(A[k].buffer));
  console.log(K.id, 'done');
}
if (job === 'fit') {
  const PASS = +rest[0] || 2,
    NB = +rest[1] || 40,
    USE = KINDS.filter(k => !rest[2] || k.sea === rest[2]);
  const read = (id, k) => {
    const b = fs.readFileSync(P.join(CACHE, `sea-${id}-${k}.f32`));
    return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  };
  let X = load();
  const scale = structuredClone(X.SCALE),
    hist = structuredClone(X.HIST),
    small = structuredClone(X.ISLES),
    zero = ['stack', 'clump', 'red', 'same', 'over', 'own', 'side'],
    raw = {};
  const name = K => ({ shores: 'i', world: 'w', deans: 'd' })[K.sea] + K.seats;
  for (const K of USE) {
    raw[K.id] = Object.fromEntries(keys.map(k => [k, read(K.id, k)]));
    if (K.id === 'shores4') continue; // plays on the normal island
    scale[name(K)] = Object.fromEntries(
      Object.entries(W).map(([grp, o]) => {
        const use = Object.keys(o).filter(m => m !== 'ring' || X.SPEC[X.modeOf(K.sea, K.seats)].ring), // only a round island has a ring
          all = use.reduce((s, m) => s + o[m], 0);
        return [
          grp,
          Object.fromEntries(
            use.map(m => {
              let md = q(raw[K.id][m], 0.5);
              if (zero.includes(m) && !md) md = 1; // a rule that random setups often keep by luck
              return [m, [zero.includes(m) ? 0 : r4(q(raw[K.id][m], 0.002)), r4(md), r4(o[m] / all)]];
            })
          )
        ];
      })
    );
  }
  for (const s of rest[2] && rest[2] !== 'shores' ? [] : [3, 4, 6]) {
    const A = Object.fromEntries(ikeys.map(k => [k, read('shores' + s, 'isle_' + k)]));
    small[s] = Object.fromEntries(
      ikeys.map(k => [k, [k === 'gap' ? 1 : 0, r4(Math.max(q(A[k], 0.5), k === 'pull' ? 0.05 : 1)), WI[k]]])
    );
  }
  const save = () => {
    write(
      ENGINE,
      '/*SCALE*/',
      '/*END*/',
      `\n  // prettier-ignore\n  const SCALE = ${JSON.stringify(scale)};\n  // prettier-ignore\n  const HIST = ${JSON.stringify(hist)};\n  `
    );
    write(SEAFILE, '/*ISLES*/', '/*END*/', `\n  // prettier-ignore\n  const ISLES = ${JSON.stringify(small)};\n  `);
    X = load();
  };
  save();
  for (let pass = 0; pass < PASS; pass++) {
    for (const K of USE) {
      if (K.id === 'shores4') continue;
      const C = Object.fromEntries(keys.map(k => [k, []])),
        Z = scale[name(K)];
      for (let i = 0; i < NB; i++) {
        const { board } = X.generate(K, 5000 + pass * 1000 + i, { ...X.LEVEL, cap: 1e9, rounds: 1 }),
          o = X.evaluate(board).raw;
        for (const k of keys) C[k].push(o[k]);
      }
      for (const grp in Z) for (const k in Z[grp]) if (!zero.includes(k)) Z[grp][k][0] = r4(q(C[k], 0.15));
      console.log('pass', pass + 1, K.id);
    }
    save();
  }
  for (const K of USE) {
    const Z = X.scaleOf(X.modeOf(K.sea, K.seats), K.seats),
      A = raw[K.id],
      N = A.clump.length,
      bins = Array(50).fill(0),
      T = new Float32Array(N),
      I = K.sea === 'shores' && Object.fromEntries(ikeys.map(k => [k, read(K.id, 'isle_' + k)]));
    for (let i = 0; i < N; i++) {
      let t = 0;
      for (const grp in Z) {
        let u = 0;
        for (const k in Z[grp])
          u += Z[grp][k][2] * Math.max(0, (A[k][i] - Z[grp][k][0]) / (Z[grp][k][1] - Z[grp][k][0]));
        t += X.WEIGHTS[grp] * Math.max(0, 100 - 50 * u);
      }
      if (I) t = (1 - X.SHARE) * t + X.SHARE * X.isleGrade(K.seats, Object.fromEntries(ikeys.map(k => [k, I[k][i]])));
      T[i] = t;
      bins[Math.min(49, (t / 2) | 0)]++;
    }
    hist[K.id] = {
      n: N,
      mid: r4(q(T, 0.5)),
      max: r4(T.reduce((a, b) => Math.max(a, b), 0)),
      bins: bins.map(c => Math.round((c / N) * 1e4))
    };
    console.log(K.id, 'random setups: middle', hist[K.id].mid, 'best', hist[K.id].max);
  }
  save();
}
