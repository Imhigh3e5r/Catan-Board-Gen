// node export_boards.js out.txt seats n [harbors] [desert] [seed0]   -> one board per line in the shared text format
const E = require('../src/engine.js')(),
  fs = require('fs');
const [, , out, seats, n, harbors = 'shuffled', desert = 'any', seed0 = '1'] = process.argv;
const mode = +seats < 5 ? 'base' : 'big',
  g = E.G[mode],
  L = [];
for (let i = 0; i < +n; i++) {
  const r = E.generate(mode, { seats: +seats, harbors, desert }, +seed0 * 100000 + i),
    b = r.board;
  L.push(
    [
      `${mode}${seats}-${harbors[0]}${desert[0]}-${i}`,
      mode,
      g.N,
      ...g.hexes.flatMap((h, k) => [h.q, h.r, b.res[k], b.num[k]]),
      g.spots.length,
      ...g.spots.flatMap((s, k) => [s.q, s.r, s.side, b.harb[k]])
    ].join(' ')
  );
}
fs.writeFileSync(out, L.join('\n') + '\n');
console.log(out, L.length);
