const E = require('../../src/sea.js')(require('../../src/engine.js')());
const R = E.rng(77),
  out = [];
const n = +process.argv[2];
for (let i = 0; i < n; i++) {
  const big = i % 3 === 2,
    mode = big ? 'big' : 'base',
    b =
      i % 2 ? E.generate({ seats: big ? 6 : 4, harbors: 'printed' }, 900 + i).board : E.randomBoard('', big ? 6 : 4, R);
  out.push({ mode, res: [...b.res], num: [...b.num], hexes: E.G[mode].hexes.map(h => [h.X, h.Y]) });
}
console.log(JSON.stringify(out));
