const fs = require('fs'),
  X = require('../../src/scan.js')(require('../../src/reader.json')),
  S = require('../../src/engine.js')().SPEC;
const src = fs.readFileSync('evalgrid.js', 'utf8');
const small = eval(src.slice(src.indexOf('(p,max)'), src.indexOf('\nfor(const dir')).replace(/;$/, ''));
// the network against the test tokens
if (process.argv[2] === 'net') {
  const d = fs.readFileSync('test.bin');
  let ok = 0,
    n = 1500;
  for (let i = 0; i < n; i++) {
    const x = new Float32Array(2048);
    for (let j = 0; j < 2048; j++) x[j] = d[i * 2049 + 1 + j] / 255;
    const p = X.brain(x);
    if (p.indexOf(Math.max(...p)) === d[i * 2049]) ok++;
  }
  console.log('net in js', ok / n);
  process.exit();
}
const conf = {};
let T = 0,
  N = 0,
  t1 = 0,
  n1 = 0;
for (const dir of process.argv.slice(2)) {
  const M = JSON.parse(fs.readFileSync(dir + '/meta.json'));
  let tiles = 0,
    nums = 0,
    raw = 0,
    all = 0,
    an = 0,
    per = 0,
    ms = 0,
    flagged = 0,
    missed = 0;
  M.forEach((m, i) => {
    const pic = { data: new Uint8ClampedArray(fs.readFileSync(`${dir}/${i}.rgba`)), width: m.w, height: m.h },
      [s, k] = small(pic, 900),
      cells = m.hexes.map(([X, Y]) => ({ X, Y })),
      t = Date.now(),
      g = X.findGrid(s, cells);
    if (!g) return;
    const G = g.grid.map((v, j) => (j < 6 ? v / k : v)),
      r = X.read(pic, G, cells, { tiles: S[m.mode].tiles, nums: S[m.mode].nums });
    ms += Date.now() - t;
    let e = 0;
    m.res.forEach((v, j) => {
      all++;
      const good = r.res[j] === v;
      if (good) tiles++;
      else {
        conf[v + '>' + r.res[j]] = (conf[v + '>' + r.res[j]] || 0) + 1;
        e++;
      }
      if (v !== 5) {
        an++;
        const o = r.seen[j].odds;
        if ([2, 3, 4, 5, 6, 8, 9, 10, 11, 12][o.indexOf(Math.max(...o))] === m.num[j]) raw++;
        const gn = r.num[j] === m.num[j];
        if (gn) nums++;
        else e++;
        const fl = r.sureNum[j] < 0.6;
        if (fl) flagged++;
        if (!gn && !fl) missed++;
      }
    });
    if (!e) per++;
    if (e > 5) console.log('  ', dir, i, 'errors', e);
  });
  console.log(
    dir,
    'tiles',
    ((tiles / all) * 100).toFixed(1) + '%',
    'numbers alone',
    ((raw / an) * 100).toFixed(1) + '%',
    'with counts',
    ((nums / an) * 100).toFixed(1) + '%',
    'perfect boards',
    per,
    'of',
    M.length,
    'flagged',
    flagged,
    'wrong but not flagged',
    missed,
    'ms',
    (ms / M.length) | 0
  );
}
console.log(JSON.stringify(conf));
