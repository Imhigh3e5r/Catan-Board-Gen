// node export_boards.js out.txt seats n [harbors] [desert] [seed0] [tiles] [dots]   -> one board per line in the shared text format
// tiles and dots are the two sliders, 0 to 10. Write crazy instead of tiles for crazy mode
const E = require('../src/engine.js')(),
  fs = require('fs');
const [, , out, seats, n, harbors = 'shuffled', desert = 'any', seed0 = '1', tiles = '0', dots = '0'] = process.argv;
const mode = +seats < 5 ? 'base' : 'big',
  g = E.G[mode],
  L = [];
for (let i = 0; i < +n; i++) {
  const r = E.generate(
      mode,
      { seats: +seats, harbors, desert, tiles: +tiles || 0, dots: +dots, crazy: tiles === 'crazy' },
      +seed0 * 100000 + i
    ),
    b = r.board;
  L.push(
    [
      `${mode}${seats}-${harbors[0]}${desert[0]}${tiles}.${dots}-${i}`,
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
