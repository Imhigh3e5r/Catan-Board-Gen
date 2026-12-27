const fs = require('fs'),
  X = require('../../src/scan.js')({ w: '', s: [] });
const small = (p, max) => {
  const k = Math.min(1, max / Math.max(p.width, p.height));
  if (k === 1) return [p, 1];
  const w = Math.round(p.width * k),
    h = Math.round(p.height * k),
    d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 4; c++) {
        let s = 0,
          n = 0;
        for (let b = Math.floor(y / k); b < Math.min(p.height, Math.floor((y + 1) / k)); b++)
          for (let a = Math.floor(x / k); a < Math.min(p.width, Math.floor((x + 1) / k)); a++) {
            s += p.data[(b * p.width + a) * 4 + c];
            n++;
          }
        d[(y * w + x) * 4 + c] = s / n;
      }
  return [{ data: d, width: w, height: h }, k];
};
for (const dir of process.argv.slice(2)) {
  const M = JSON.parse(fs.readFileSync(dir + '/meta.json'));
  let ok = 0,
    ms = 0;
  const bad = [];
  M.forEach((m, i) => {
    const pic = { data: new Uint8ClampedArray(fs.readFileSync(`${dir}/${i}.rgba`)), width: m.w, height: m.h },
      [s, k] = small(pic, 900),
      cells = m.hexes.map(([X, Y]) => ({ X, Y })),
      t = Date.now(),
      g = X.findGrid(s, cells);
    ms += Date.now() - t;
    if (!g) {
      bad.push(i + ':none');
      return;
    }
    const e = cells.map((c, j) => {
        const p = X.via(g.grid, ...X.flat(c));
        return Math.hypot(p[0] / k - m.at[j][0], p[1] / k - m.at[j][1]);
      }),
      w = Math.hypot(m.at[1][0] - m.at[0][0], m.at[1][1] - m.at[0][1]),
      err = Math.max(...e) / w;
    if (err < 0.15) ok++;
    else bad.push(`${i}(${cells.length}):${err.toFixed(2)} hits${g.hits}`);
  });
  console.log(dir, ok, 'of', M.length, 'ms', (ms / M.length) | 0, bad.join(' '));
}
