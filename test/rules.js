// npm test: makes boards with every option and checks each one against the rules of the game box and of the formula.
// The checks here are written separately from src/engine.js on purpose, so one can catch a mistake in the other.
const E = require('../src/engine.js')();
const PER_OPTION = +process.argv[2] || 3;

const DOTS = [0, 0, 1, 2, 3, 4, 5, 0, 5, 4, 3, 2, 1];
const NAMES = ['wood', 'brick', 'sheep', 'wheat', 'ore', 'desert'];
const STEPS = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1]
];
const BOX = {
  base: {
    tiles: { wood: 4, brick: 3, sheep: 4, wheat: 4, ore: 3, desert: 1 },
    numbers: '2 3 3 4 4 5 5 6 6 8 8 9 9 10 10 11 11 12',
    harbors: '0 1 2 3 4 5 5 5 5'
  },
  big: {
    tiles: { wood: 6, brick: 5, sheep: 6, wheat: 6, ore: 5, desert: 2 },
    numbers: '2 2 3 3 3 4 4 4 5 5 5 6 6 6 8 8 8 9 9 9 10 10 10 11 11 11 12 12',
    harbors: '0 1 2 2 3 4 5 5 5 5 5'
  }
};
const sorted = list => [...list].sort((a, b) => a - b).join(' ');

function problems(board, printed) {
  const g = E.G[board.mode],
    box = BOX[board.mode],
    out = [];
  const at = new Map(g.hexes.map((h, i) => [`${h.q},${h.r}`, i]));
  const red = i => board.num[i] === 6 || board.num[i] === 8;

  const count = {};
  board.res.forEach(r => (count[NAMES[r]] = (count[NAMES[r]] || 0) + 1));
  if (NAMES.some(n => count[n] !== box.tiles[n])) out.push('wrong tiles');
  if (sorted([...board.num].filter(n => n)) !== box.numbers) out.push('wrong number tokens');
  if (sorted(board.harb) !== box.harbors) out.push('wrong harbors');
  board.res.forEach((r, i) => {
    if ((r === 5) !== (board.num[i] === 0)) out.push('desert and number do not go together');
  });

  const dots = [0, 0, 0, 0, 0];
  board.res.forEach((r, i) => {
    if (r < 5) dots[r] += DOTS[board.num[i]];
  });
  if (Math.max(...dots) - Math.min(...dots) > 1) out.push(`uneven market ${dots}`);

  g.hexes.forEach((h, i) => {
    STEPS.forEach(([q, r], side) => {
      const j = at.get(`${h.q + q},${h.r + r}`);
      if (j === undefined) return;
      if (j > i) {
        if (board.res[i] === board.res[j]) out.push('matching tiles touch');
        if (red(i) && red(j)) out.push('a 6 or 8 touches another');
        if (board.num[i] && board.num[i] === board.num[j]) out.push('matching numbers touch');
        if ([board.num[i], board.num[j]].sort().join() === '12,2') out.push('a 2 touches a 12');
      }
      const [q2, r2] = STEPS[(side + 1) % 6],
        k = at.get(`${h.q + q2},${h.r + r2}`);
      if (k === undefined || i > j || i > k) return;
      const spot = [i, j, k].map(x => DOTS[board.num[x]]);
      if (spot[0] + spot[1] + spot[2] > 11) out.push('a spot is too strong');
      if (Math.max(...spot) < 3) out.push('a dead pocket');
    });
  });

  g.spots.forEach((s, i) => {
    const t = board.harb[i],
      next = board.harb[(i + 1) % g.spots.length];
    const touching = new Set([...g.verts[s.a].hexes, ...g.verts[s.b].hexes]);
    if (t < 5 && [...touching].some(h => board.res[h] === t)) out.push('a 2:1 harbor sits on its own resource');
    if (!printed && t === next) out.push('two matching harbors side by side');
  });
  return out;
}

let boards = 0,
  broken = 0,
  lowest = 100;
const started = Date.now();
for (const seats of [3, 4, 5, 6])
  for (const harbors of ['shuffled', 'printed'])
    for (const desert of ['any', 'center', 'coast'])
      for (let i = 0; i < PER_OPTION; i++) {
        const made = E.generate(seats < 5 ? 'base' : 'big', { seats, harbors, desert }, 4000 + i);
        const code = E.encode(made.board, seats),
          back = E.decode(code),
          bad = problems(made.board, harbors === 'printed');
        if (!back || back.seats !== seats || ['res', 'num', 'harb'].some(k => back[k].join() !== made.board[k].join()))
          bad.push('the board code does not lead back to the board');
        if (E.decode(code.replace(/.$/, c => (c === '7' ? '8' : '7')))) bad.push('a mistyped code was accepted');
        boards++;
        lowest = Math.min(lowest, made.total);
        if (bad.length) {
          broken++;
          console.log(
            `BROKEN ${seats} players, ${harbors} harbors, desert ${desert}, ${code}: ${[...new Set(bad)].join('; ')}`
          );
        }
      }

// the two sliders: count touching pairs and dots here, without the engine's own measuring, and compare with what was asked for
function variety(board) {
  const g = E.G[board.mode],
    at = new Map(g.hexes.map((h, i) => [`${h.q},${h.r}`, i])),
    dots = [0, 0, 0, 0, 0];
  let pairs = 0;
  board.res.forEach((r, i) => {
    if (r < 5) dots[r] += DOTS[board.num[i]];
    STEPS.forEach(([q, s]) => {
      const j = at.get(`${g.hexes[i].q + q},${g.hexes[i].r + s}`);
      if (j > i && board.res[j] === r) pairs++;
    });
  });
  return { pairs, gap: Math.max(...dots) - Math.min(...dots) };
}
let wild = 0,
  missed = 0;
for (const seats of [3, 4, 5, 6])
  for (const [tiles, dots] of [
    [1, 0],
    [6, 0],
    [10, 0],
    [0, 1],
    [0, 6],
    [0, 10],
    [3, 3],
    [6, 6],
    [10, 10]
  ])
    for (const harbors of ['shuffled', 'printed']) {
      const mode = seats < 5 ? 'base' : 'big',
        made = E.generate(mode, { seats, tiles, dots, harbors }, 5000 + tiles * 20 + dots),
        got = variety(made.board),
        bad = problems(made.board, harbors === 'printed').filter(p =>
          /wrong|desert and|2:1 harbor|side by side/.test(p)
        );
      if (got.pairs !== E.WILD[mode].pairs[tiles])
        bad.push(`${got.pairs} pairs touch, wanted ${E.WILD[mode].pairs[tiles]}`);
      if (dots ? got.gap !== E.WILD[mode].gap[dots] : got.gap > 1)
        bad.push(`dots ${got.gap} apart, wanted ${E.WILD[mode].gap[dots]}`);
      wild++;
      if (bad.length) {
        missed++;
        console.log(
          `MISSED ${seats} players, sliders ${tiles} and ${dots}, ${harbors} harbors: ${[...new Set(bad)].join('; ')}`
        );
      }
    }

// crazy mode: as bad as it gets, but still built from exactly the tiles, numbers and harbors in the box
let crazy = 0,
  tame = 0;
for (const seats of [3, 4, 5, 6])
  for (const harbors of ['shuffled', 'printed'])
    for (let i = 0; i < 2; i++) {
      const made = E.generate(seats < 5 ? 'base' : 'big', { seats, harbors, crazy: true }, 6000 + i),
        got = variety(made.board),
        bad = problems(made.board, true).filter(p => /wrong|desert and/.test(p)),
        lumps = seats < 5 ? 14 : 28;
      if (made.total >= 10) bad.push(`it scores ${made.total.toFixed(0)}`);
      if (got.pairs < lumps || got.gap < 10)
        bad.push(`only ${got.pairs} pairs touch and dots are only ${got.gap} apart`);
      crazy++;
      if (bad.length) {
        tame++;
        console.log(`TOO TAME ${seats} players, ${harbors} harbors: ${[...new Set(bad)].join('; ')}`);
      }
    }

// the checks themselves have to work: a plain random shuffle must fail nearly always
const dice = E.rng(1);
let caught = 0;
for (let i = 0; i < 200; i++) if (problems(E.randomBoard(i % 2 ? 'big' : 'base', dice), false).length) caught++;

console.log(
  `${boards} boards, ${broken} broken, lowest score ${lowest.toFixed(1)}, ${((Date.now() - started) / 1000).toFixed(0)} s. Random shuffles caught: ${caught} of 200.`
);
console.log(`${wild} boards with the sliders up, ${missed} missed what was asked for.`);
console.log(`${crazy} crazy boards, ${tame} not crazy enough.`);
if (broken || missed || tame || caught < 199 || lowest < 80) process.exit(1);
