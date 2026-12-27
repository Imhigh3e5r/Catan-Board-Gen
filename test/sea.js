// npm test, part 2: the Seafarers maps. Everything is read off the finished map, the way it is drawn on the page.
// What belongs where is typed in here again from the rulebooks, on purpose not taken from src/sea.js.
const E = require('../src/sea.js')(require('../src/engine.js')());
const PER_MAP = +process.argv[2] || 4;

const DOTS = [0, 0, 1, 2, 3, 4, 5, 0, 5, 4, 3, 2, 1];
const NAMES = ['wood', 'brick', 'sheep', 'wheat', 'ore', 'desert', 'gold', 'sea'];
// New Shores, row by row: B = the big island, i = small islands or open sea, s = always sea
const shores3 = `iiii sssii sBBsii BBBsi BBBBsi BBBsi BBsi`,
  shores4 = `iiiii ssssii sBBBsii BBBBsi BBBBBsi BBBBsi BBBsi`,
  shores6 = `isBBBsi isBBBBsi isBBBBBsi sBBBBBBs isBBBBBsi isBBBBsi isBBBsi`;
const box = (wood, brick, sheep, wheat, ore, desert, gold, sea) => ({
  wood,
  brick,
  sheep,
  wheat,
  ore,
  desert,
  gold,
  sea
});
const HARBORS = { small: '0 1 2 3 4 5 5 5', normal: '0 1 2 3 4 5 5 5 5', big: '0 1 2 2 3 4 5 5 5 5 5' };
const base4 = '2 3 3 4 4 5 5 6 6 8 8 9 9 10 10 11 11 12',
  base6 = '2 2 3 3 3 4 4 4 5 5 5 6 6 6 8 8 8 9 9 9 10 10 10 11 11 11 12 12';
const OFFICIAL = {
  shores3: {
    plan: shores3,
    big: [box(3, 2, 4, 3, 2, 0, 0, 0), '2 3 4 5 5 6 6 8 8 9 10 10 11 11'],
    small: [box(0, 2, 1, 1, 2, 0, 2, 4), '3 4 4 5 8 9 10 12'],
    harbors: HARBORS.small
  },
  shores4: {
    plan: shores4,
    big: [box(4, 3, 4, 4, 3, 1, 0, 0), base4],
    small: [box(1, 2, 1, 1, 2, 0, 2, 4), '2 3 4 5 6 8 9 10 11'],
    harbors: HARBORS.normal
  },
  shores6: {
    plan: shores6,
    big: [box(6, 5, 6, 6, 5, 2, 0, 0), base6],
    small: [box(1, 2, 1, 1, 2, 0, 3, 2), '2 3 4 5 6 8 9 10 11 12'],
    harbors: HARBORS.big
  },
  world4: {
    rows: '5 6 7 6 7 6 5',
    all: [box(5, 4, 5, 5, 4, 0, 0, 19), '2 3 3 3 4 4 4 5 5 5 6 6 8 8 9 9 9 10 10 10 11 11 12'],
    harbors: HARBORS.normal,
    islands: [3, 4]
  },
  world6: {
    rows: '8 9 10 9 10 9 8',
    all: [
      box(7, 7, 7, 7, 7, 3, 4, 21),
      '2 2 3 3 3 4 4 4 4 5 5 5 5 5 6 6 6 6 6 8 8 8 8 8 9 9 9 9 9 10 10 10 10 11 11 11 11 12 12'
    ],
    harbors: HARBORS.big,
    islands: [4, 6]
  }
};
const official = b => OFFICIAL[b.sea + (b.seats === 3 && b.sea === 'shores' ? 3 : b.seats < 5 ? 4 : 6)];
const sorted = l => [...l].sort((a, b) => a - b).join(' ');
const AROUND = [
  [2, 0],
  [1, 3],
  [-1, 3],
  [-2, 0],
  [-1, -3],
  [1, -3]
]; // the six neighbors of a tile, clockwise

function look(board) {
  // the map as people see it: rows of tiles, who touches whom, islands
  const cells = E.view(board).cells.map(c => ({ ...c, name: NAMES[c.res] })),
    at = new Map(cells.map(c => [`${c.X},${c.Y}`, c]));
  for (const c of cells) c.next = AROUND.map(([x, y]) => at.get(`${c.X + x},${c.Y + y}`));
  const land = cells.filter(c => c.name !== 'sea'),
    group = (list, same) => {
      const seen = new Set(),
        out = [];
      for (const s of list) {
        if (seen.has(s)) continue;
        const l = [s];
        seen.add(s);
        for (const c of l) for (const n of c.next) if (n && !seen.has(n) && same(n)) seen.add(n) && l.push(n);
        out.push(l);
      }
      return out;
    };
  return {
    cells,
    land,
    rows: [-3, -2, -1, 0, 1, 2, 3].map(r => cells.filter(c => c.Y === 3 * r && !c.end)),
    islands: group(land, c => c.name !== 'sea'),
    seas: group(
      cells.filter(c => c.name === 'sea'),
      c => c.name === 'sea'
    )
  };
}
function contents(board) {
  // is every tile, number and harbor from the box there, and in the right part of the map?
  const o = official(board),
    { cells, land, rows } = look(board),
    out = [];
  const same = (list, [tiles, numbers], where) => {
    for (const n of NAMES)
      if (list.filter(c => c.name === n).length !== tiles[n])
        out.push(`${list.filter(c => c.name === n).length} ${n} ${where}, should be ${tiles[n]}`);
    if (sorted(list.map(c => c.num).filter(n => n)) !== numbers) out.push(`wrong number tokens ${where}`);
  };
  if (cells.filter(c => c.end).length !== 2) out.push('the two sea ends of the frame are missing');
  if (o.plan) {
    const plan = o.plan.split(' ');
    if (rows.map(r => r.length).join() !== plan.map(p => p.length).join()) out.push('wrong row lengths');
    const part = k => rows.flatMap((r, i) => r.filter((_, j) => plan[i][j] === k));
    same(part('B'), o.big, 'on the big island');
    same(part('i'), o.small, 'around it');
    if (part('s').some(c => c.name !== 'sea')) out.push('land where there should always be sea');
  } else {
    if (rows.map(r => r.length).join(' ') !== o.rows) out.push('wrong row lengths');
    same(rows.flat(), o.all, 'on the map');
  }
  for (const c of cells)
    if (!c.num !== ['desert', 'sea'].includes(c.name)) out.push('a number is missing or in the wrong place');
  if (sorted(board.harb) !== o.harbors) out.push('wrong harbors');
  // harbors: two corners of one coast edge, never sharing a corner with another harbor
  const v = E.view(board),
    used = new Set(),
    water = new Set();
  v.g.spots.forEach(s => {
    const ends = [s.a, s.b].map(i => [v.g.verts[i].X + v.dx, v.g.verts[i].Y + v.dy]),
      mid = [(ends[0][0] + ends[1][0]) / 2, (ends[0][1] + ends[1][1]) / 2],
      by = cells.filter(
        c =>
          Math.abs(c.X - mid[0]) + Math.abs(c.Y - mid[1]) / 1.7321 < 2.1 &&
          Math.hypot(c.X - mid[0], (c.Y - mid[1]) / 1.7321) < 1.01
      ),
      shore = by.filter(c => c.name !== 'sea');
    if (shore.length !== 1) out.push('a harbor is not on a coast');
    for (const e of ends) {
      if (used.has(e.join())) out.push('two harbors share a corner');
      used.add(e.join());
    }
    const sea = by.find(c => c.name === 'sea');
    if (sea && board.sea === 'world') {
      if (water.has(sea)) out.push('two harbors on one sea tile');
      water.add(sea);
    }
    if (o.plan && shore[0] && !land.includes(shore[0])) out.push('a harbor is off the big island');
    s.tiles = land.filter(c => ends.some(([x, y]) => Math.hypot(c.X - x, (c.Y - y) / 1.7321) < 1.2));
  });
  return out;
}
function fairness(board) {
  // the promises of Easy
  const { land, islands, seas } = look(board),
    big = board.sea === 'shores' ? land.filter(c => c.id < 100) : land,
    out = [],
    red = c => c.num === 6 || c.num === 8,
    dots = [0, 0, 0, 0, 0];
  for (const c of big) if (c.res < 5) dots[c.res] += DOTS[c.num];
  if (Math.max(...dots) - Math.min(...dots) > 1) out.push(`uneven market ${dots}`);
  for (const c of land) {
    if (c.name === 'gold' && red(c)) out.push('a gold field has a 6 or 8');
    c.next.forEach((n, side) => {
      if (!n || n.name === 'sea') return;
      if (n.res === c.res) out.push('matching tiles touch');
      if (red(c) && red(n)) out.push('a 6 or 8 touches another');
      if (c.num && c.num === n.num) out.push('matching numbers touch');
      if (c.num === 2 && n.num === 12) out.push('a 2 touches a 12');
      const m = c.next[(side + 1) % 6];
      if (!m || m.name === 'sea') return;
      const spot = [c, n, m].map(x => DOTS[x.num]);
      if (big.includes(c) && spot[0] + spot[1] + spot[2] > 11) out.push('a spot is too strong');
      if (big.includes(c) && Math.max(...spot) < 3) out.push('a dead pocket');
    });
  }
  E.view(board).g.spots.forEach((s, i) => {
    if (board.harb[i] < 5 && s.tiles.some(c => c.res === board.harb[i]))
      out.push('a 2:1 harbor sits on its own resource');
  });
  const count = islands.length - (board.sea === 'shores' ? 1 : 0),
    [least, most] = official(board).islands || [3, 4];
  if (count < least || count > most) out.push(`${count} islands`);
  if (islands.some(l => l.length === 1)) out.push('an island of one tile');
  if (board.sea === 'world' && seas.length > 1) out.push('a sea that ships cannot leave'); // the big island of New Shores splits it on purpose
  return out;
}
function variety(board) {
  const { land } = look(board),
    big = board.sea === 'shores' ? land.filter(c => c.id < 100) : land,
    dots = [0, 0, 0, 0, 0];
  let pairs = 0;
  for (const c of big) {
    if (c.res < 5) dots[c.res] += DOTS[c.num];
    pairs += c.next.filter(n => n && n.res === c.res).length / 2;
  }
  return { pairs, gap: Math.max(...dots) - Math.min(...dots) };
}
const code = board => {
  const c = E.encode(board),
    back = E.decode(c),
    text = b =>
      JSON.stringify([
        b.sea,
        b.seats,
        b.harb.join(),
        look(b).cells.map(x => [x.X, x.Y, x.res, x.num]),
        E.view(b).g.spots.map(s => [s.q, s.r, s.side])
      ]);
  if (!back || text(back) !== text(board)) return ['the board code does not lead back to the board'];
  if (E.decode(c.replace(/.$/, x => (x === '7' ? '8' : '7')))) return ['a mistyped code was accepted'];
  return [];
};

// Deans Way, as it lies on the table in the photo: long side on the left, columns from left to right.
// B = the starting island, g = gold, ? = face down. All of it has to add up to the tiles and numbers of the big box.
const DEANS = 'BBBBBBBB ?BBBBBBB? ??BBBBBB?? ???BBB??? ?????????? ????????? g??????g'.split(' ');
function deans(board, easy) {
  const out = [],
    v = E.view(board),
    cells = v.cells.map(c => ({ ...c, name: NAMES[c.res] || '?' })),
    columns = [3, 2, 1, 0, -1, -2, -3].map(r => cells.filter(c => c.Y === 3 * r && !c.end)),
    at = new Map(cells.map(c => [`${c.X},${c.Y}`, c])),
    shape = columns.map(l => l.map(c => (c.name === '?' ? '?' : c.name === 'gold' ? 'g' : 'B')).join(''));
  if (shape.join() !== DEANS.join()) out.push('wrong shape ' + shape);
  const land = cells.filter(c => c.id >= 0 && c.id < 100),
    gold = cells.filter(c => c.name === 'gold'),
    rest = E.pile(board.out.num),
    full = OFFICIAL.world6.all,
    count = n => land.filter(c => c.name === n).length;
  for (const [i, n] of NAMES.entries())
    if (count(n) + gold.filter(c => c.name === n).length + rest.tiles[i] !== full[0][n])
      out.push(`${n} does not add up`);
  if (
    sorted(
      [...land, ...gold]
        .map(c => c.num)
        .filter(n => n)
        .concat(rest.nums)
    ) !== full[1]
  )
    out.push('numbers do not add up');
  if (rest.tiles.reduce((a, b) => a + b) !== cells.filter(c => c.name === '?').length)
    out.push('the pile does not fill the map');
  if (rest.nums.length !== rest.tiles.reduce((a, b) => a + b) - rest.tiles[5] - rest.tiles[7])
    out.push('the pile has too few numbers');
  if (land.some(c => !c.num !== (c.name === 'desert'))) out.push('a number is missing');
  if (sorted(board.harb) !== HARBORS.big) out.push('wrong harbors');
  const used = v.g.spots.flatMap(s => [s.a, s.b]);
  if (new Set(used).size !== used.length) out.push('two harbors share a corner');
  if (!easy) return out;
  const dots = [0, 0, 0, 0, 0];
  for (const c of land) {
    if (c.res < 5) dots[c.res] += DOTS[c.num];
    AROUND.forEach(([x, y], side) => {
      const n = at.get(`${c.X + x},${c.Y + y}`);
      if (!land.includes(n)) return;
      if (n.res === c.res) out.push('matching tiles touch');
      if (DOTS[c.num] === 5 && DOTS[n.num] === 5) out.push('a 6 or 8 touches another');
      if (c.num === n.num) out.push('matching numbers touch');
      const [x2, y2] = AROUND[(side + 1) % 6],
        m = at.get(`${c.X + x2},${c.Y + y2}`);
      if (land.includes(m) && DOTS[c.num] + DOTS[n.num] + DOTS[m.num] > 11) out.push('a spot is too strong');
    });
  }
  if (Math.max(...dots) - Math.min(...dots) > 1) out.push(`uneven market ${dots}`);
  if (DOTS[gold[0].num] !== DOTS[gold[1].num] || DOTS[gold[0].num] === 5) out.push('the gold corners are not equal');
  v.g.spots.forEach((s, i) => {
    if ([s.a, s.b].some(p => v.g.verts[p].hexes.some(h => board.res[h] === board.harb[i]) && board.harb[i] < 5))
      out.push('a 2:1 harbor sits on its own resource');
  });
  return out;
}

const started = Date.now();
let boards = 0,
  broken = 0,
  lowest = 100;
const report = (what, bad) => {
  boards++;
  if (!bad.length) return;
  broken++;
  console.log(`BROKEN ${what}: ${[...new Set(bad)].join('; ')}`);
};
for (const sea of ['shores', 'world'])
  for (const seats of [3, 4, 5, 6]) {
    const name = `${sea} ${seats} players`,
      { WILD } = E,
      mode = E.modeOf(sea, seats);
    for (let i = 0; i < PER_MAP; i++) {
      const { board } = E.generate({ sea, seats }, 8000 + i),
        score = E.evaluate(board).total;
      lowest = Math.min(lowest, score);
      report(`${name}, easy, ${E.encode(board)}`, [...contents(board), ...fairness(board), ...code(board)]);
    }
    for (const [tiles, dots] of [
      [5, 5],
      [10, 10],
      [8, 0],
      [0, 8]
    ]) {
      const { board } = E.generate({ sea, seats, tiles, dots }, 8100 + tiles * 20 + dots),
        got = variety(board),
        bad = [...contents(board), ...code(board)];
      if (got.pairs !== WILD[mode].pairs[tiles])
        bad.push(`${got.pairs} pairs touch, wanted ${WILD[mode].pairs[tiles]}`);
      if (dots ? got.gap !== WILD[mode].gap[dots] : got.gap > 1)
        bad.push(`dots ${got.gap} apart, wanted ${WILD[mode].gap[dots]}`);
      if (look(board).land.some(c => c.name === 'gold' && DOTS[c.num] === 5)) bad.push('a gold field has a 6 or 8');
      report(`${name}, sliders ${tiles} and ${dots}`, bad);
    }
    const { board } = E.generate({ sea, seats, crazy: true }, 8300),
      score = E.evaluate(board).total;
    report(`${name}, crazy`, [
      ...contents(board),
      ...code(board),
      ...(score < 10 ? [] : [`scores ${score.toFixed(0)}`])
    ]);
  }

for (const seats of [5, 6])
  for (const [set, times] of [
    [{}, PER_MAP * 2],
    [{ desert: 'center' }, 1],
    [{ desert: 'coast' }, 1],
    [{ tiles: 5, dots: 5 }, 2],
    [{ tiles: 10, dots: 10 }, 2],
    [{ crazy: true }, 2]
  ])
    for (let i = 0; i < times; i++) {
      const { board } = E.generate({ sea: 'deans', seats, ...set }, 8400 + i),
        easy = !set.tiles && !set.crazy,
        score = E.evaluate(board).total,
        bad = [...deans(board, easy), ...code(board)];
      if (easy) lowest = Math.min(lowest, score);
      if (set.crazy && score >= 10) bad.push(`scores ${score.toFixed(0)}`);
      if (!set.crazy && board.out.num.some(n => DOTS[n] === 5)) bad.push('a gold field has a 6 or 8');
      report(`Deans Way, ${seats} players, ${JSON.stringify(set)}`, bad);
    }

// the checks themselves have to work: a setup shuffled by the normal rules has the right contents but is hardly ever fair
const dice = E.rng(2);
let caught = 0,
  wrong = 0;
for (let i = 0; i < 160; i++) {
  const b = E.randomBoard(i % 2 ? 'world' : 'shores', 3 + (i % 4), dice);
  if (contents(b).some(p => !/one sea tile/.test(p))) wrong++;
  if (fairness(b).length) caught++;
}
// boards from a photo: any mix of tiles gets a code of its own. And the verdict has to notice what is wrong, and stay calm when nothing is
{
  const A = require('../src/advice.js')(E),
    kinds = [
      ['', 3],
      ['', 4],
      ['', 6],
      ['deans', 5],
      ['deans', 6]
    ];
  for (let i = 0; i < 50; i++) {
    const b = E.randomBoard(...kinds[i % 5], dice),
      h = b.res.findIndex(r => r < 5);
    b.res[h] = (b.res[h] + 1) % 5;
    b.harb[2] = i % 6;
    const c = E.encode(b),
      back = E.decode(c);
    if (c[0] !== 'X' || !back || ['res', 'num', 'harb'].some(k => back[k].join() !== b[k].join()) || E.tidy(c) !== c)
      wrong++;
    if (E.decode(c.replace(/.$/, x => (x === '7' ? '8' : '7')))) wrong++;
  }
  for (const seats of [4, 6]) {
    const easy = A.verdict(E.generate({ seats }, 11).board),
      crazy = A.verdict(E.generate({ seats, crazy: true }, 11).board);
    if (easy.bad.length || easy.good.length < 3 || crazy.bad.length < 5) wrong++;
    const b = E.randomBoard('', seats, dice),
      it = A.improve(b);
    let s;
    do s = it.next();
    while (!s.done);
    if (!s.value || Math.abs(E.evaluate(E.decode(E.encode(s.value.board))).total - s.value.total) > 1e-6) wrong++;
    // every corner: dots and chance counted again
    for (const c of A.corners(b)) {
      const n = c.tiles.map(t => t.num).filter(x => x);
      if (
        c.dots !== n.reduce((x, y) => x + DOTS[y], 0) ||
        Math.abs(c.chance - [...new Set(n)].reduce((x, y) => x + DOTS[y], 0) / 36) > 1e-9
      )
        wrong++;
    }
  }
}
console.log(
  `${boards} Seafarers boards, ${broken} broken, lowest score on easy ${lowest.toFixed(1)}, ${((Date.now() - started) / 1000).toFixed(0)} s. Random setups caught: ${caught} of 160.`
);
for (let i = 0; i < 40; i++) {
  const b = E.randomBoard('deans', 5 + (i % 2), dice);
  if (deans(b, false).length || !deans(b, true).length) wrong++;
}
if (wrong) console.log(`${wrong} WRONG in the last checks`);
if (broken || wrong || caught < 158 || lowest < 80) process.exit(1);
