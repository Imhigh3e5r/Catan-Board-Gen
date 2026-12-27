{
  const E = makeSea(makeEngine()),
    V = makeAdvice(E),
    A = makeArt(DIG),
    $ = id => document.getElementById(id);
  const NAME = ['Wood', 'Brick', 'Sheep', 'Wheat', 'Ore', 'Desert', 'Gold', 'Sea', 'Face down'],
    low = r => NAME[r].toLowerCase(),
    KEY = 'catan-board-generator',
    NB = '\u00a0';
  const SEAT = [
    ['#d62f2f', '#fff'],
    ['#1c63c4', '#fff'],
    ['#f08a1c', '#2b1a00'],
    ['#ffffff', '#10333b'],
    ['#2f8f4e', '#fff'],
    ['#7a4a26', '#fff']
  ];
  const CHECK = [
    ['market', 'Market'],
    ['spread', 'Spread over the island'],
    ['openings', 'Fair starts'],
    ['numbers', 'No hot or dead corners'],
    ['harbors', 'Harbors'],
    ['isles', 'Small islands']
  ];
  const MAPS = {
    shores:
      'Everyone starts on the big island. Your first settlement on each small island is worth 2 extra points, and 14 points win.',
    deans:
      'Everyone starts on the left. There is gold in both right corners, and everything on the way there is face down until a ship explores it. For 5 or 6 players.',
    world:
      'Random islands, start on one or two of them. Every new island you settle is worth 1 extra point, and 12 points win.'
  };
  // Bots played full games on plain random boards, on boards with only 6s and 8s kept apart, and on boards from this page, for every
  // player count. dry: % of games in which one resource paid less than half of the average resource. seat: extra wins per 100 games for
  // the best seat of a board over its worst, dice luck removed.
  const BOTS = /*BOTS*/ {
    games: 1110000,
    3: { dry: [44, 42, 15], seat: [16, 14, 6] },
    4: { dry: [34, 32, 8], seat: [15, 14, 7] },
    5: { dry: [24, 22, 3], seat: [13, 12, 5] },
    6: { dry: [18, 17, 2], seat: [12, 11, 5] }
  }; /*END*/
  const site = !window.claude; // true on the website, false when the same page runs as an artifact inside Claude
  const S = {
    seats: 4,
    sea: '', // Seafarers map: shores, world or deans, empty without Seafarers
    map: 'shores', // the one the boat button turns on
    desert: 'any',
    harbors: 'printed', // the sea frame as it comes in the box
    tiles: 0,
    dots: 0,
    crazy: false,
    hist: [],
    at: -1,
    lit: -1,
    pins: false,
    swap: false,
    pick: -1,
    mark: null, // tiles that a line of the verdict is about
    spot: null, // the corner that is being looked at
    step: -1 // where the setup helper is
  }; // tiles, dots: the two sliders, 0-10. hist: { c: board code, t: boards tested, v: [tiles, dots] it was made with }
  let board = null,
    score = null,
    busy = false,
    again = false,
    drop = false,
    doom = false,
    trouble = []; // again: an option changed during a search; drop: another board was opened during it
  const fmt = n => n.toLocaleString('en-US'),
    calm = matchMedia('(prefers-reduced-motion: reduce)'),
    small = matchMedia('(max-width: 999px)'); // the menu covers the map here instead of sitting next to it
  const printed = b => !b.sea && E.G[b.mode].spots.every((s, i) => b.harb[i] === s.printed);

  /* ---------- search, off the main thread when the browser allows it ---------- */
  let worker = null,
    job = 0,
    dog = 0;
  const wait = {};
  const dead = () => {
    clearTimeout(dog);
    worker?.terminate();
    worker = null;
    for (const id in wait) {
      const w = wait[id];
      delete wait[id];
      w.here();
    }
  }; // no answer: carry on without it
  const feed = () => {
    clearTimeout(dog);
    dog = setTimeout(dead, 8000);
  };
  try {
    worker = new Worker(
      URL.createObjectURL(
        new Blob(
          [
            `const E=(${makeSea})((${makeEngine})());onmessage=m=>{const{id,opt,seed}=m.data,it=E.hunt(opt,seed);for(;;){const s=it.next();if(s.done){postMessage({id,code:E.encode(s.value.board),tested:s.value.tested});return}postMessage({id,n:s.value})}}`
          ],
          { type: 'text/javascript' }
        )
      )
    );
    worker.onmessage = m => {
      clearTimeout(dog);
      const w = wait[m.data.id];
      if (!w) return;
      if (m.data.code) {
        delete wait[m.data.id];
        w.done(m.data);
      } else {
        w.tick(m.data.n);
        feed();
      }
    };
    worker.onerror = dead;
  } catch {
    worker = null;
  }
  function search(tick) {
    const { sea, seats, desert, harbors, tiles, dots, crazy } = S,
      opt = { sea, seats, desert, harbors, tiles, dots, crazy },
      id = ++job;
    let seed;
    try {
      seed = crypto.getRandomValues(new Uint32Array(1))[0];
    } catch {
      seed = (Math.random() * 4294967296) >>> 0;
    }
    return new Promise((done, fail) => {
      const here = () => {
        // no worker: search on the page itself, one small step at a time so taps and scrolling keep working
        const it = E.hunt(opt, seed),
          go = () => {
            try {
              const s = it.next();
              if (!s.done) {
                tick(s.value);
                setTimeout(go);
                return;
              }
              done({ code: E.encode(s.value.board), tested: s.value.tested });
            } catch (e) {
              fail(e);
            }
          };
        setTimeout(go, 40);
      };
      if (worker) {
        wait[id] = { done, tick, here };
        worker.postMessage({ id, opt, seed });
        feed();
      } else here();
    });
  }

  /* ---------- drawing the map ---------- */
  const U = 173.205, // width of a tile
    r1 = x => Math.round(x * 10) / 10,
    spot = (v, X, Y) => {
      const x = ((X - v.mx) / 2) * U,
        y = (Y - v.my) * 50;
      return v.turn ? [-y, x] : [x, y];
    },
    corner = (v, i) => spot(v, v.g.verts[i].X + v.dx, v.g.verts[i].Y + v.dy);
  const DEFS = `<defs><clipPath id="hexclip"><path d="${A.HEX}"/></clipPath>${A.TILE.map((t, i) => `<g id="tile${i}" clip-path="url(#hexclip)">${t}</g>`).join('')}<path id="tile7" d="${A.HEX}" transform="scale(.955)" fill="#fff" fill-opacity=".08" stroke="#fff" stroke-opacity=".3" stroke-width="2.500"/></defs>`;
  // for a map that is turned a quarter: the outline turns, the pictures stay upright. The last one is a tile nobody has flipped yet
  const TURNED = `<defs><clipPath id="hexturn"><path d="${A.HEX}" transform="rotate(90)"/></clipPath>${A.TILE.map((t, i) => `<g id="turn${i}" clip-path="url(#hexturn)"><g transform="scale(1.17)">${t}</g></g>`).join('')}<g id="turn8"><path d="${A.HEX}" transform="rotate(90) scale(.95)" fill="#08262d" fill-opacity=".34" stroke="#fff" stroke-opacity=".34" stroke-width="2.500"/><path d="M-17-15a17 17 0 1 1 26 14.500q-9 5.500-9 15.500" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="8" stroke-linecap="round"/><circle cy="31" r="5.500" fill="#fff" fill-opacity=".5"/></g></defs>`;
  const BOX = { base: [-497, -478, 1033, 956], big: [-592, -628, 1216, 1256] };
  // where a harbor sign goes: in the sea, right in front of its two corners
  function signAt(v, s) {
    const h = v.g.hexes[s.hex],
      [ax, ay] = corner(v, s.a),
      [bx, by] = corner(v, s.b),
      [hx, hy] = spot(v, h.X + v.dx, h.Y + v.dy),
      mx = (ax + bx) / 2,
      my = (ay + by) / 2,
      L = Math.hypot(mx - hx, my - hy);
    return { ax, ay, bx, by, cx: mx + ((mx - hx) / L) * 62, cy: my + ((my - hy) / L) * 62 };
  }
  function boxOf(b) {
    if (!b.sea) return BOX[b.mode];
    const v = E.view(b),
      x = [],
      y = [];
    v.cells.forEach(c => {
      if (c.end && b.out) return;
      const [X, Y] = spot(v, c.X, c.Y);
      const [w, h] = v.turn ? [100, U / 2] : [U / 2, 100];
      x.push(X - w - 34, X + w + 34); // room for the beach
      y.push(Y - h - 34, Y + h + 34);
    });
    for (const s of v.g.spots) {
      const { cx, cy } = signAt(v, s);
      x.push(cx - 46, cx + 46);
      y.push(cy - 46, cy + 46);
    }
    if (!b.out) y.push(-625, 625); // harbors of New World can be anywhere, the size of the map should not change with them
    const X = Math.min(...x),
      Y = Math.min(...y);
    return [X, Y, Math.max(...x) - X, Math.max(...y) - Y].map(Math.round);
  }
  function harborSign(v, s, t, live) {
    const { ax, ay, bx, by, cx, cy } = signAt(v, s);
    const pier = (x, y) => {
      const l = `M${r1(x)} ${r1(y)}L${r1(cx)} ${r1(cy)}`;
      return `<path d="${l}" stroke="#5b3a1f" stroke-width="14" stroke-linecap="round"/><path d="${l}" stroke="#d3a467" stroke-width="9" stroke-dasharray="6 2.500"/>`;
    };
    const c = t === 5 ? '#4a3220' : A.INK[t],
      icon = t < 5 && A.ICON[t](A.ON[t]);
    return `<g>${pier(ax, ay)}${pier(bx, by)}<g transform="translate(${r1(cx)} ${r1(cy)})"><rect x="-33" y="-29" width="70" height="68" rx="13" fill="#08262d" opacity=".35"/><rect x="-35" y="-34" width="70" height="68" rx="13" fill="${c}" stroke="#fffaf0" stroke-width="4"/>${t === 5 ? A.text('3:1', 41, '#fffaf0') : `<g class="hfull"><g transform="translate(0 -10)">${icon}</g>${A.text('2:1', 25, A.ON[t], 0, 20)}</g>${live ? `<g class="hbig" transform="scale(1.45)">${icon}</g>` : ''}`}</g></g>`;
  }
  function pinShape(i) {
    const [c, t] = SEAT[i];
    return `<path d="M-19 17V-5L0-23L19-5V17Z" fill="#08262d" opacity=".4" transform="translate(2 4)"/><path d="M-19 17V-5L0-23L19-5V17Z" fill="${c}" stroke="#10262c" stroke-width="3.500" stroke-linejoin="round"/>${A.text(String(i + 1), 28, t, 0, 3)}`;
  }
  function draw(b, live) {
    const v = E.view(b),
      line = l =>
        'M' +
        l
          .map(p =>
            spot(v, ...p)
              .map(r1)
              .join(' ')
          )
          .join('L') +
        'Z',
      coast = v.coasts.map(line).join(''),
      ring = (w, c, o = 1) =>
        `<path d="${coast}" fill="${c}" fill-rule="evenodd" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" opacity="${o}"/>`,
      at = c => {
        const [x, y] = spot(v, c.X, c.Y);
        return `transform="translate(${r1(x)} ${r1(y)})"`;
      },
      kind = v.turn ? 'turn' : 'tile',
      hex = v.turn ? `d="${A.HEX}" transform="rotate(90)"` : `d="${A.HEX}"`,
      tiles = v.cells.filter(c => c.res < E.SEA),
      water = b.sea ? v.cells.filter(c => c.res >= E.SEA && !(c.end && b.out)) : [],
      shallow = b.sea
        ? ring(62, '#fff', 0.26)
        : ring(168, '#fff', 0.07) + ring(112, '#fff', 0.1) + ring(62, '#fff', 0.34),
      delay = c => Math.round(Math.hypot(...spot(v, c.X, c.Y)) * 0.55);
    return `${v.turn ? TURNED : DEFS}${water.map(c => `<use href="#${kind + c.res}" ${at(c)}${c.end ? ' opacity=".45"' : ''}/>`).join('')}<g>${shallow}</g>${ring(30, '#f4dfac')}${v.g.spots.map((s, i) => harborSign(v, s, b.harb[i], live)).join('')}${tiles
      .map(
        c =>
          `<g class="hx" data-h="${c.id}" data-r="${c.res}" ${at(c)}><g class="tile" style="--d:${delay(c)}"><use href="#${kind + c.res}"/>${c.num ? A.token(c.num, E.PIP[c.num]) : ''}${live ? `<g class="ring" fill="none"><path ${hex} stroke="#fff" stroke-width="20"/><path class="in" ${hex} stroke-width="11"/></g>` : ''}</g></g>`
      )
      .join('')}<g class="pins" id="pinlayer"></g><g class="pins" id="spotmark"></g>`;
  }
  function pinLayer() {
    const el = $('pinlayer');
    if (!el) return;
    if (!S.pins) {
      el.innerHTML = '';
      return;
    }
    const view = E.view(board);
    el.innerHTML = E.showDraft(view.g, board.res, board.num, board.harb, board.seats)
      .map((p, i) =>
        [p.a, p.b]
          .map(v => {
            const [x, y] = corner(view, v);
            return `<g transform="translate(${r1(x)} ${r1(y)}) scale(1.3)">${pinShape(i)}</g>`;
          })
          .join('')
      )
      .join('');
  }

  /* ---------- the panel ---------- */
  // the numbers of every resource: on the island where everyone starts, and on the small islands of New Shores
  function hands(b) {
    const l = NAME.map(() => ({ near: [], far: [] }));
    for (const c of E.view(b).cells) if (c.num) l[c.res][c.id < E.ISLE ? 'near' : 'far'].push(c.num);
    for (const x of l) for (const k in x) x[k].sort((p, q) => E.PIP[q] - E.PIP[p] || p - q);
    return l;
  }
  const pays = l => l.reduce((s, n) => s + E.PIP[n], 0);
  // the lowest slider positions that explain a board, for boards that came in through a link or a code
  function guess(b, raw) {
    const w = E.WILD[b.mode],
      first = ok => {
        let i = 0;
        while (i < E.STOPS && !ok(i)) i++;
        return i;
      };
    return [
      first(i => raw.clump <= w.pairs[i] && raw.far <= w.reach[i]),
      first(
        i => raw.gap <= w.gap[i] && raw.red <= w.red[i] && raw.top <= w.top[i] && (i > 3 || (!raw.same && !raw.low))
      )
    ];
  }
  function isleText(i) {
    const lo = Math.round(Math.min(...i.best)),
      hi = Math.round(Math.max(...i.best)),
      n = i.size.length;
    return `${n} island${n > 1 ? 's' : ''}, the best spot on ${n > 1 ? 'each is worth' : 'it is worth'} ${lo === hi ? lo : `${lo} to ${hi}`} dots. No 6 or 8 on gold`;
  }
  const touching = n => `${n} pair${n > 1 ? 's' : ''} of matching tiles touch${n > 1 ? '' : 'es'}`;
  function panel() {
    const b = board,
      sc = score,
      v = E.view(b),
      g = v.g,
      raw = sc.raw,
      own = printed(b),
      hs = hands(b),
      five = [0, 1, 2, 3, 4],
      dots = five.map(r => pays(hs[r].near)), // the balance is about the island where everyone starts
      most = Math.max(...dots),
      least = Math.min(...dots),
      all = hs.map(x => pays(x.near) + pays(x.far)),
      full = Math.max(...all),
      bad = E.broken(b.mode, b, own),
      gap = most - least,
      [vt, vd] = b.v,
      may = E.WILD[b.mode],
      roads = b.sea === 'world' ? 'roads or ships' : 'roads',
      tested = S.hist[S.at].t;
    $('total').textContent = Math.round(sc.total);
    $('mh').textContent = gap > 1 ? 'Market' : 'Even market';
    $('of').textContent = tested ? `${doom ? 'worst' : 'best'} of ${fmt(tested)} tested` : 'out of 100';
    $('far').hidden = !b.out;
    $('far').textContent =
      ` Outlined numbers are ${b.sea === 'deans' ? 'in the two far corners' : 'on the small islands'}.`;
    const token = (n, k) =>
      `<span class="${k}${E.PIP[n] === 5 ? ' r' : ''}" style="flex:${E.PIP[n]} 1 0"><i>${n}</i></span>`;
    $('market').innerHTML = five
      .concat(all[E.GOLD] ? E.GOLD : [])
      .map(
        r =>
          `<button data-r="${r}" aria-pressed="${S.lit === r}" style="--c:${A.INK[r]};--o:${A.ON[r]}"><svg class="ic" viewBox="-28 -28 56 56" aria-hidden="true">${A.ICON[r](A.ON[r])}</svg><span class="nm">${NAME[r]} <i>${all[r]} dots</i></span><span class="bars" style="width:${(all[r] / full) * 100}%">${['near', 'far'].map(k => hs[r][k].map(n => token(n, k)).join('')).join('')}</span></button>`
      )
      .join('');
    const wrong = {
        market:
          (gap > may.gap[vd] &&
            `${NAME[dots.indexOf(most)]} pays ${most} dots, ${low(dots.indexOf(least))} only ${least}`) ||
          (!vd && bad.includes('stack') && 'One resource has the same number twice, or too many 6s and 8s'),
        spread:
          (raw.clump > may.pairs[vt] && touching(raw.clump)) ||
          (raw.far > may.reach[vt] && `Some spots are ${raw.far} ${roads} away from a resource`),
        numbers:
          (raw.gild && 'A gold field has a 6 or 8') ||
          (raw.red > may.red[vd] &&
            (raw.red > 1 ? `6s and 8s touch in ${raw.red} places` : 'A 6 or 8 touches another 6 or 8')) ||
          (vd < 4 && raw.same && 'Two matching numbers touch') ||
          (raw.top > may.top[vd] && `One spot is worth ${raw.top} dots, too strong`) ||
          (vd < 4 && raw.low && 'A 2 and a 12 touch, that corner is dead'),
        harbors:
          (raw.own && 'A 2:1 harbor sits on its own resource') ||
          (raw.side && !own && 'Two matching harbors sit side by side') ||
          (raw.port && 'One harbor only touches weak tiles'),
        isles:
          sc.isles &&
          ((sc.isles.gild && 'A gold field has a 6 or 8') ||
            (!vt && sc.isles.clump && 'Matching tiles touch on a small island') ||
            (!vd && sc.isles.hot && 'Numbers that should stay apart touch on a small island'))
      },
      fine = {
        market: `Richest and poorest resource are ${gap ? `${gap} dot${gap > 1 ? 's' : ''} apart` : 'equal'} on the ${b.out ? 'big island' : 'map'}, and players collect them ${raw.inplay < 0.08 ? 'evenly' : raw.inplay < 0.16 ? 'almost evenly' : raw.inplay < 0.3 ? 'a bit unevenly' : 'unevenly'}`,
        spread: `${raw.clump ? touching(raw.clump) : 'No matching tiles touch'}. Every resource is within ${raw.far} ${roads} of any spot`,
        openings:
          sc.part.openings >= 85
            ? 'First and last pick start about equally strong'
            : sc.part.openings >= 60
              ? 'One seat starts a little stronger'
              : 'One seat starts clearly stronger',
        numbers: `${raw.red ? `6s and 8s touch in ${raw.red} place${raw.red > 1 ? 's' : ''}` : raw.same ? 'No 6 or 8 touching' : 'No 6 or 8 touching, no matching numbers touching'}. Best spot is ${raw.top} dots${raw.pocket ? ', and one spot only touches weak tiles' : ''}`,
        harbors: 'No 2:1 harbor touches its own resource',
        isles: sc.isles && isleText(sc.isles)
      },
      wild = { market: vd, numbers: vd, spread: vt, isles: vd || vt };
    trouble = ['spread', 'numbers', 'harbors', 'isles', 'market'].map(k => wrong[k]).filter(Boolean);
    $('checks').innerHTML = CHECK.filter(([k]) => k in sc.part)
      .map(
        ([k, t]) =>
          `<li class="${wrong[k] ? 'bad low' : sc.part[k] < 50 && !wild[k] ? 'low' : ''}"><b>${title(k, t, b.sea)}</b><em>${Math.round(sc.part[k])}</em><span class="tr"><i style="width:${sc.part[k]}%"></i></span><small>${wrong[k] || fine[k]}</small></li>`
      )
      .join('');
    hist();
    const st = E.showDraft(g, b.res, b.num, b.harb, b.seats),
      top = Math.max(...st.map(p => p.worth));
    $('starts').innerHTML =
      '<li class="cap">1 picks first. Longer bar, stronger start. Gray means that resource is missing.</li>' +
      st
        .map(
          (p, i) =>
            `<li><svg width="34" height="34" viewBox="-24 -26 48 48" role="img" aria-label="Player ${i + 1}">${pinShape(i)}</svg><span class="kinds" role="img" aria-label="${p.byRes
              .map((d, r) => (d ? NAME[r] : ''))
              .filter(Boolean)
              .join(
                ', '
              )}">${p.byRes.map((d, r) => `<i class="${d ? '' : 'no'}" style="--c:${A.INK[r]}"><svg viewBox="-26 -26 52 52">${d ? A.ICON[r](A.ON[r]) : ''}</svg></i>`).join('')}</span><span class="pw" role="img" aria-label="Strength ${Math.round((p.worth / top) * 100)} percent of the best" style="width:${(p.worth / top) * 100}%"></span></li>`
        )
        .join('');
    const rows = [];
    for (const c of v.cells) {
      if (c.end) continue;
      const at = v.turn ? 3 - c.row : c.row + 3, // turned: the bottom row is the first column
        row = (rows[at] = rows[at] || []),
        last = row[row.length - 1],
        blank = c.res >= E.SEA;
      if (blank && last?.blank) last.blank++;
      else row.push(blank ? { blank: 1, n: low(c.res) } : { t: NAME[c.res] + (c.num ? NB + c.num : '') });
    }
    const list = rows
        .filter(Boolean)
        .map(l => l.map(x => x.t || (x.n === 'sea' && x.blank < 2 ? 'Sea' : x.blank + NB + x.n)).join(', ')),
      big = b.seats > 4,
      deans = b.sea === 'deans',
      pile = deans && E.pile(b.out.num, b),
      corner = s => signAt(v, s).cx + signAt(v, s).cy,
      first = deans
        ? g.spots.indexOf(g.spots.reduce((x, y) => (corner(y) < corner(x) ? y : x)))
        : g.spots.findIndex(s => s.hex === 0), // the top left harbor. Without one there, it is the last on the way round (-1)
      round = g.spots
        .map((_, i) => b.harb[(first + i + g.spots.length) % g.spots.length])
        .map(t => (t === 5 ? '3:1' : low(t)))
        .join(', '),
      tip = t => `<li class="tipline">${t}</li>`;
    $('howto').textContent = `Set it up ${deans ? 'column by column' : 'row by row'}`;
    $('rows').innerHTML =
      (b.sea
        ? tip(
            (big ? 'Needs Catan, Seafarers and the 5-6 player extension of both.' : 'Needs Catan and Seafarers.') +
              (deans
                ? ' Lay the frame with a long side on the left. Columns go from left to right, each one from top to bottom. The middle one starts and ends with sea that is printed on the frame.'
                : ' Row 4 starts and ends with sea that is printed on the frame, so only lay the tiles in between.')
          )
        : big
          ? tip('Needs the 5-6 player extension. Use all 30 tiles, and only the 28 number tokens from the extension.')
          : '') +
      list.map((l, i) => `<li><b>${deans ? 'Column' : 'Row'} ${i + 1}</b><span>${l}</span></li>`).join('') +
      (pile
        ? `<li><b>Pile</b><span>Mix these ${pile.tiles.reduce((x, y) => x + y)} face down: ${pile.tiles
            .map((n, r) => n && `${n}${NB}${low(r)}`)
            .filter(Boolean)
            .join(', ')}</span></li><li><b>Its numbers</b><span>${pile.nums.join(', ')}</span></li>`
        : '') +
      `<li><b>Harbors</b><span>${b.sea === 'world' ? 'Put each one on the edge where the map shows it.' : `${round}. That is clockwise from the top left${b.sea ? ' of the big island' : ''}.`}</span></li>` +
      (b.sea
        ? ''
        : tip(
            `Join the frame by its numbers${big ? ', with joint 1-1 at the top right' : ''}. ${own ? 'Turn it until its harbors match the map.' : 'Turn it until its harbor spots match the map, then lay the loose harbor pieces on top. No loose pieces? Pick As printed on frame.'}`
          ));
    $('board').setAttribute(
      'aria-label',
      'Board map. ' + list.map((l, i) => `${deans ? 'Column' : 'Row'} ${i + 1}: ${l}.`).join(' ')
    );
    $('back').disabled = S.at <= 0;
    $('fwd').disabled = S.at >= S.hist.length - 1;
    $('starts').hidden = !S.pins;
    marks();
    $('pins').setAttribute('aria-pressed', S.pins);
    $('pins').textContent = S.pins ? 'Hide spots' : 'Show spots';
    formula();
  }
  function marks() {
    for (const k of ['seats', 'desert', 'harbors'])
      for (const x of $(k).children) x.setAttribute('aria-pressed', String(S[k]) === x.dataset.v);
    for (const x of $('map').children) x.setAttribute('aria-pressed', S.sea === x.dataset.v);
    for (const x of $('seats').children) x.disabled = S.sea === 'deans' && +x.dataset.v < 5; // that setup needs the big frame
    $('boat').setAttribute('aria-pressed', !!S.sea);
    $('voy').hidden = !S.sea;
    $('mapsay').textContent = MAPS[S.sea] || '';
    $('rowh').hidden = !!S.sea; // Seafarers comes with loose harbors, and its other maps have no desert to place
    $('rowd').hidden = S.sea === 'world' || (S.sea && S.seats === 3);
    const w = E.WILD[E.modeOf(S.sea, S.seats)],
      n = w.pairs[S.tiles],
      say = {
        tiles: n ? `${n} matching pair${n > 1 ? 's touch' : ' touches'}` : 'No matching tiles touch',
        dots: S.dots ? `Resources up to ${w.gap[S.dots]} dots apart` : 'Resources within 1 dot'
      };
    for (const k in say) {
      const at = S.crazy ? E.STOPS : S[k],
        t = S.crazy ? 'Off the charts' : say[k];
      $(k).value = at;
      $(k).disabled = S.crazy;
      $(k).style.setProperty('--at', at / E.STOPS);
      $(k).setAttribute('aria-valuetext', t);
      $(k + 'v').textContent = t;
    }
    $('crazy').setAttribute('aria-pressed', S.crazy);
    $('crazy').textContent = S.crazy ? 'Turn off' : 'Turn on';
    for (const x of $('level').children)
      x.setAttribute('aria-pressed', !S.crazy && S.tiles === +x.dataset.v && S.dots === +x.dataset.v);
  }
  function hist() {
    const el = $('hist'),
      w = el.clientWidth || 360,
      h = 92,
      H = E.HIST[board.sea + board.seats],
      top = Math.max(...H.bins),
      x = v => 9 + (v / 100) * (w - 18),
      base = h - 22,
      at = Math.max(0, Math.min(100, score.total)),
      left = at < 40;
    const pts = H.bins.map((c, i) => `L${r1(x(i * 2 + 1))} ${r1(base - (c / top) * 52)}`).join('');
    el.setAttribute('viewBox', `0 0 ${w} ${h}`);
    el.setAttribute(
      'aria-label',
      `Random boards score around ${Math.round(H.mid)} out of 100. This board scores ${Math.round(at)}.`
    );
    el.innerHTML = `<path d="M${x(0)} ${base}${pts}L${x(100)} ${base}Z" fill="var(--hump)"/><path d="M${x(0)} ${base}H${x(100)}" stroke="var(--ink)" stroke-width="2"/><path d="M${r1(x(at))} ${base}V26" stroke="var(--ink)" stroke-width="4"/><circle cx="${r1(x(at))}" cy="26" r="7" fill="var(--sun)" stroke="var(--ink)" stroke-width="3"/>
      <text x="${r1(x(at))}" y="13" text-anchor="${left ? 'start' : 'end'}" dx="${left ? (at < 3 ? -9 : -8) : 8}" font-size="15" font-weight="700" fill="var(--ink)">This board: ${Math.round(at)}</text><text x="${r1(x(H.mid))}" y="${h - 4}" text-anchor="middle" font-size="15" fill="var(--dim)">Random boards: about ${Math.round(H.mid)}</text>`;
  }
  const title = (k, t, sea) => (k === 'spread' && sea === 'world' ? t + 's' : t); // New World has more than one island
  function formula() {
    const { sea, seats, mode } = board,
      H = E.HIST[sea + seats],
      bot = BOTS[seats],
      share = sea === 'shores' ? 1 - E.SHARE : 1,
      pc = k => `${Math.round((k === 'isles' ? E.SHARE : E.WEIGHTS[k] * share) * 100)}%`,
      say = {
        market: `All five resources get the same number of dots, within one. ${mode === 'world6' ? 'Gold fields get what is left, but never a 6 or 8.' : 'Brick and ore have fewer tiles, so they get stronger numbers.'} Then it checks what players really end up holding on their first spots and evens that out too.`,
        spread:
          sea === 'world'
            ? 'Matching tiles never touch. Every resource is spread over all the islands, at most 6 roads or ships from any spot, with a mix of neighbors.'
            : 'Matching tiles never touch. Every resource is spread around the island, at most 4 roads from any spot, with a mix of neighbors.',
        openings:
          '60 practice drafts with four kinds of players. The closer first and last pick come out, the higher the score.',
        numbers:
          'No 6 or 8 touching, no matching numbers touching, no 2 next to a 12, no spot above 11 dots, and no dead pocket where every tile around a spot is weak.',
        harbors: `No 2:1 harbor on its own resource, and the desert never kills a harbor. ${sea === 'world' ? 'Every island gets its share of them.' : 'Shuffled 3:1 harbors never sit side by side.'}`,
        isles:
          'Three or four islands, none of them a single tile, all about equally worth the trip. No 6 or 8 on gold, and nothing matching touches.'
      },
      first = {
        deans:
          'The island on the left is made exactly like a normal board: numbers are dealt out evenly, then the search tries thousands of layouts. Both gold corners pay the same and are equally far away. What is in the pile is up to luck.',
        '': 'Numbers are dealt out evenly first. Then the search tries thousands of layouts and keeps the best one.',
        shores:
          'The big island is made exactly like a normal board: numbers are dealt out evenly, then the search tries thousands of layouts. The small islands are picked to go with it, so the resources stay even when you add them up.',
        world:
          'The land comes first: a few islands of a decent size, with open sea between them and enough good spots inland. Then numbers are dealt out evenly and the search tries thousands of layouts on many different sets of islands.'
      };
    $('formula').innerHTML = `<ul class="fx">${CHECK.filter(([k]) => k !== 'isles' || sea === 'shores')
      .map(([k, t]) => `<li><b>${pc(k)}</b><p><strong>${title(k, t, sea)}.</strong> ${say[k]}</p></li>`)
      .join('')}</ul>
      <div class="fx"><p>${first[sea]} Random boards score about ${Math.round(H.mid)}, and the luckiest of ${fmt(H.n)} got ${Math.round(H.max)}.</p>
      <p><strong>Easy, Medium, Hard.</strong> These are the rules on Easy, with both sliders all the way left. Medium puts them in the middle and Hard all the way right. Slide right and the search aims for that much variety instead, while fair starts and harbors still count in full.${sea ? '' : ' In 4-player bot games the best seat won 9 more games per 100 than the worst with both sliders on the mark, and 11 more all the way right. On random shuffles it was 15.'}</p>
      <p><strong>Crazy mode.</strong> The same formula upside down. The search keeps the worst board it can find, using exactly the tiles in the box.${sea ? '' : ' Bots hated it: one resource dried up in 93% of games.'}</p>
      ${
        sea
          ? '<p><strong>Does it play better?</strong> The bots that tested normal boards cannot sail, so Seafarers maps are only checked by the formula.</p>'
          : `<p><strong>Does it play better?</strong> Bots played ${fmt(BOTS.games)} full games to find out, with both sliders left and shuffled harbors. Here are the ${seats}-player results. Shorter is fairer.</p>
      ${[
        ['Games where one resource paid under half the average', bot.dry, '%'],
        ['Extra wins for the best seat over the worst, per 100 games', bot.seat, '']
      ]
        .map(
          ([t, v, u]) =>
            `<div><h3>${t}</h3><ul class="bt">${['Random shuffle', 'Only 6s and 8s kept apart', 'This generator'].map((n, i) => `<li><span>${n}</span><b>${v[i]}${u}</b><u style="width:${(v[i] / v[0]) * 100}%"></u></li>`).join('')}</ul></div>`
        )
        .join('')}`
      }</div>`;
  }

  /* ---------- showing, saving, history ---------- */
  function light() {
    const el = $('board'),
      bang = new Set();
    el.classList.toggle('lit', S.lit >= 0 || !!S.mark);
    el.classList.toggle('steps', S.step >= 0);
    el.classList.toggle('swap', S.swap);
    if (S.swap) {
      const v = E.view(board),
        may = E.WILD[board.mode],
        [vt, vd] = board.v,
        i = score.isles,
        over = { tiles: score.raw.clump > may.pairs[vt], same: vd < 4, red: score.raw.red > may.red[vd] },
        rule = i ? { tiles: !vt && i.clump, same: !vd, red: !vd } : over; // the small islands
      for (const c of v.cells) if (c.res === E.GOLD && E.PIP[c.num] === 5) bang.add(c.id);
      for (const [a, c] of v.pairs) {
        const o = a.id < E.ISLE ? over : rule;
        if (
          (o.tiles && a.res === c.res) ||
          (o.same && a.num && a.num === c.num) ||
          (o.red && E.PIP[a.num] === 5 && E.PIP[c.num] === 5)
        )
          bang.add(a.id).add(c.id);
      }
    }
    el.querySelectorAll('.hx').forEach(t => {
      const h = +t.dataset.h,
        r = +t.dataset.r;
      t.classList.toggle('on', S.mark ? S.mark.includes(h) : r === S.lit);
      t.classList.toggle('done', S.step >= 0 && steps.findIndex(x => x.ids.includes(h)) < S.step);
      t.classList.toggle('now', S.step >= 0 && !!steps[S.step]?.ids.includes(h));
      t.classList.toggle('pick', h === S.pick);
      t.classList.toggle('oops', bang.has(h) && h !== S.pick);
      if (S.swap) {
        t.setAttribute('tabindex', '0');
        t.setAttribute('role', 'button');
        t.setAttribute('aria-pressed', h === S.pick);
        t.setAttribute('aria-label', NAME[r] + (board.num[h] ? ' ' + board.num[h] : ''));
      } else for (const k of ['tabindex', 'role', 'aria-pressed', 'aria-label']) t.removeAttribute(k);
    });
    $('market')
      .querySelectorAll('button')
      .forEach(x => x.setAttribute('aria-pressed', +x.dataset.r === S.lit));
    const tip = $('tip');
    tip.hidden = !S.swap;
    tip.className = trouble.length && S.pick < 0 ? 'bad' : '';
    tip.textContent = S.pick >= 0 ? 'Now tap the tile to swap it with' : trouble[0] || 'Tap two tiles to swap them';
    if (!busy) $('go').textContent = goText();
    $('swap').setAttribute('aria-pressed', S.swap);
    $('swap').textContent = S.swap ? 'Done swapping' : 'Swap tiles';
  }
  const goText = () => (S.swap ? 'Done' : S.crazy ? 'New disaster' : 'New board');
  function show(deal) {
    const now = S.hist[S.at],
      b = now && E.decode(now.c);
    if (!b) return;
    S.seats = b.seats;
    S.sea = b.sea;
    if (b.sea) S.map = b.sea;
    board = b;
    S.mark = S.spot = null;
    S.step = -1;
    score = E.evaluate(b);
    doom = score.total < 10; // only crazy mode gets this low
    b.v = now.v = now.v || (doom ? [0, 0] : guess(b, score.raw));
    document.body.classList.toggle('doom', doom);
    document.querySelectorAll('meta[name="theme-color"]').forEach(m => {
      m.dataset.calm = m.dataset.calm || m.content;
      m.content = doom ? '#7c1d18' : m.dataset.calm;
    });
    const el = $('board');
    el.setAttribute('viewBox', boxOf(b).join(' '));
    el.classList.toggle('chart', !!b.sea);
    el.classList.remove('deal');
    el.innerHTML = draw(b, true);
    if (deal) {
      void el.getBoundingClientRect();
      el.classList.add('deal');
    }
    document.body.classList.add('ready');
    panel();
    pinLayer();
    light();
    card();
    judge(now);
    save();
    try {
      if (location.protocol !== 'about:' && location.hash !== '#b-' + now.c) location.replace('#b-' + now.c);
    } catch {}
  }
  // p: this board came from a photo. 1: harbors are a guess, 2: somebody looked at them
  function push(c, t = 0, v, p) {
    S.hist = S.hist
      .slice(0, S.at + 1)
      .concat({ c, t, v, p })
      .slice(-40);
    S.at = S.hist.length - 1;
    S.pick = -1;
  }
  const state = () => ({
    v: 2, // since 2 the harbors stay as printed unless someone picks Shuffled
    seats: S.seats,
    sea: S.sea,
    map: S.map,
    desert: S.desert,
    harbors: S.harbors,
    tiles: S.tiles,
    dots: S.dots,
    crazy: S.crazy,
    hist: S.hist,
    at: S.at
  });
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state()));
    } catch {}
  }
  function menu(open) {
    document.documentElement.classList.toggle('open', open);
    $('menu').inert = !open;
    $('gear').setAttribute('aria-expanded', open);
    $('gear').setAttribute('aria-label', open ? 'Close settings' : 'Settings');
  }
  const isOpen = () => document.documentElement.classList.contains('open');
  // something is about to happen on the map: on a phone the menu gets out of the way first
  const toMap = () => {
    if (small.matches && isOpen()) menu(false);
    const r = $('board').getBoundingClientRect();
    if (r.top < -40 || r.top > innerHeight / 2) scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' });
  };
  const nap = ms => new Promise(f => setTimeout(f, ms));
  async function fresh() {
    if (busy) {
      if (drop) again = true;
      return;
    }
    busy = true;
    drop = false;
    const go = $('go'),
      t0 = performance.now();
    let r, v;
    $('tip').hidden = true;
    S.lit = S.pick = -1;
    S.swap = false;
    if (board) light();
    go.setAttribute('aria-busy', 'true');
    go.setAttribute('aria-label', 'Searching');
    go.textContent = 'Testing boards';
    do {
      again = drop = false;
      v = S.crazy ? [0, 0] : [S.tiles, S.dots];
      try {
        r = await search(n => {
          go.textContent = `${fmt(n)} tested`;
        });
      } catch {
        r = null;
      }
      const left = 420 - (performance.now() - t0);
      if (left > 0) await nap(left);
    } while (again);
    busy = false;
    go.setAttribute('aria-busy', 'false');
    go.removeAttribute('aria-label');
    go.textContent = goText();
    if (drop) {
      light();
      return;
    }
    if (!r) {
      note('The search stopped. Tap New board to try again.', true);
      return;
    }
    push(r.code, r.tested, v);
    show(true);
    $('live').textContent = `New board, balance ${Math.round(score.total)} out of 100`;
  }
  const instead = () => {
    if (busy) {
      drop = true;
      again = false;
    }
  }; // the person opened another board, so the running search no longer counts
  function step(d) {
    const n = S.at + d;
    if (n < 0 || n >= S.hist.length) return;
    instead();
    S.at = n;
    S.pick = -1;
    show(true);
  }
  function note(t, bad) {
    const m = board && isOpen() ? $('msg') : $('tip');
    m.hidden = false;
    clearTimeout(note.t);
    m.className = bad ? (m.id === 'msg' ? 'err' : 'bad') : '';
    m.textContent = t;
    if (t && m.id === 'msg') m.scrollIntoView({ block: 'nearest', behavior: calm.matches ? 'auto' : 'smooth' });
    if (!bad)
      note.t = setTimeout(() => {
        m.textContent = '';
        if (m.id === 'tip') light();
      }, 5000);
  }

  /* ---------- controls ---------- */
  function swapMode(on) {
    S.mark = null;
    if (S.spot) look(null);
    if (S.step >= 0) guide(-1);
    S.swap = on;
    S.pick = S.lit = -1;
    light();
    if (on) toMap();
  }
  $('go').onclick = () => {
    if (S.swap) swapMode(false);
    else fresh();
  };
  $('back').onclick = () => step(-1);
  $('fwd').onclick = () => step(1);
  for (const k of ['seats', 'desert', 'harbors'])
    $(k).onclick = e => {
      const v = e.target.closest('button')?.dataset.v;
      if (!v || String(S[k]) === v) return;
      S[k] = k === 'seats' ? +v : v;
      marks();
      if (busy) {
        again = true;
        drop = false;
      } else fresh();
    };
  for (const k of ['tiles', 'dots']) {
    $(k).oninput = () => {
      S[k] = +$(k).value;
      marks();
    };
    $(k).onchange = () => {
      S[k] = +$(k).value;
      marks();
      if (busy) {
        again = true;
        drop = false;
      } else fresh();
    };
  }
  // Easy, Medium and Hard put both sliders left, in the middle or right
  $('level').onclick = e => {
    const v = e.target.closest('button')?.dataset.v;
    if (v === undefined) return;
    S.tiles = S.dots = +v;
    S.crazy = false;
    marks();
    if (busy) {
      again = true;
      drop = false;
    } else fresh();
  };
  $('gear').onclick = () => menu(!isOpen());
  function sail(to) {
    // Seafarers on (which map) or off
    S.sea = to;
    if (to) S.map = to;
    if (to === 'deans' && S.seats < 5) S.seats = 6;
    marks();
    if (busy) {
      again = true;
      drop = false;
    } else fresh();
  }
  $('boat').onclick = () => sail(S.sea ? '' : S.map);
  $('map').onclick = e => {
    const v = e.target.closest('button')?.dataset.v;
    if (v && v !== S.sea) sail(v);
  };
  $('crazy').onclick = () => {
    S.crazy = !S.crazy;
    marks();
    if (busy) {
      again = true;
      drop = false;
    } else fresh();
  };
  $('market').onclick = e => {
    const x = e.target.closest('button');
    if (!x) return;
    const r = +x.dataset.r;
    S.mark = null;
    S.lit = S.lit === r ? -1 : r;
    light();
    if (S.lit >= 0) toMap();
  };
  function tapTile(x) {
    const h = +x.dataset.h;
    if (!S.swap) {
      const r = +x.dataset.r;
      S.lit = r === E.DESERT || S.lit === r ? -1 : r;
      light();
      return;
    }
    if (busy) return;
    if (S.pick < 0 || S.pick === h) {
      S.pick = S.pick === h ? -1 : h;
      light();
      return;
    }
    const a = S.pick;
    if (a < E.ISLE !== h < E.ISLE) {
      S.pick = h;
      light();
      $('tip').textContent =
        board.sea === 'deans'
          ? 'The gold stays in the corners. Pick two tiles on the big island'
          : 'The small islands have their own tiles. Pick another one there, or two on the big island';
      return;
    }
    const swap = (l, m) => {
      const c = { ...l, res: l.res.slice(), num: l.num.slice() };
      [c.res[a % E.ISLE], c.res[m]] = [c.res[m], c.res[a % E.ISLE]];
      [c.num[a % E.ISLE], c.num[m]] = [c.num[m], c.num[a % E.ISLE]];
      return c;
    };
    const b = h < E.ISLE ? swap(board, h) : { ...board, out: swap(board.out, h - E.ISLE) };
    push(E.encode(b), 0, board.v, S.hist[S.at].p); // still measured against the sliders it was made with
    show(false);
    $('board').querySelector(`[data-h="${h}"]`)?.focus({ preventScroll: true });
  }
  document.querySelector('.sea').addEventListener(
    'click',
    e => {
      // a tap on the strip of map next to an open menu closes it
      if (small.matches && isOpen() && !e.target.closest('.tools')) {
        e.stopPropagation();
        menu(false);
      }
    },
    true
  );
  /* ---------- the spot checker: tap a corner of the map ---------- */
  function cornerAt(e) {
    const m = $('board').getScreenCTM();
    if (!m || S.swap || S.step >= 0) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()),
      v = E.view(board),
      reach = Math.max(30, Math.min(48, 16 / m.a)); // about a fingertip, but never most of the tile
    let best = null,
      d = reach;
    for (const c of V.corners(board)) {
      const [x, y] = spot(v, c.X, c.Y),
        z = Math.hypot(x - p.x, y - p.y);
      if (z < d) {
        d = z;
        best = c;
      }
    }
    return best;
  }
  const GRADE = ['Great spot', 'Good spot', 'Okay spot', 'Weak spot'],
    sign = r =>
      `<svg class="ic" viewBox="-28 -28 56 56" style="background:${A.INK[r]}" aria-hidden="true">${r === E.DESERT ? '<circle r="10" fill="#3d2900"/>' : r < E.SEA ? A.ICON[r](A.ON[r]) : ''}</svg>`,
    chipOf = (r, n) =>
      `<span class="tc">${sign(r)}<b class="${E.PIP[n] === 5 ? 'r' : ''}">${n || ''}</b><span class="sr">${NAME[r]} ${n || ''}</span></span>`,
    shut =
      '<button class="x" data-card="close" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg></button>';
  function look(c) {
    S.spot = c;
    S.lit = -1;
    S.mark = null;
    light();
    card();
  }

  /* ---------- the setup helper: one tile after the other ---------- */
  let steps = [],
    awake = null;
  function plan() {
    const v = E.view(board),
      turned = v.turn,
      l = [],
      sea = board.sea,
      at = {};
    if (sea)
      l.push({
        ids: [],
        t: 'Start with the frame',
        s: turned
          ? 'Lay the big frame with a long side on the left.'
          : 'Build the sea frame. The middle row starts and ends with sea that is printed on it.'
      });
    const cells = turned ? v.cells.slice().sort((x, y) => y.Y - x.Y || x.X - y.X) : v.cells;
    for (const c of cells) {
      if (c.end) continue;
      const row = turned ? 4 - c.row : c.row - v.cells[0].row + 1,
        n = (at[row] = (at[row] || 0) + 1),
        last = l[l.length - 1],
        where = `${turned ? 'Column' : 'Row'} ${row}, ${turned ? 'from the top' : 'from the left'}: tile `;
      if (c.res < E.SEA)
        l.push({ ids: [c.id], res: c.res, num: c.num, t: NAME[c.res] + (c.num ? ' ' + c.num : ''), s: where + n });
      else if (last?.blank && last.row === row) {
        last.blank++;
        last.s = where.replace('tile', 'tiles') + (n - last.blank + 1) + ' to ' + n;
        last.t = `${last.blank} ${c.res === E.SEA ? 'sea tiles' : 'spots stay empty'}`;
      } else
        l.push({ ids: [], blank: 1, row, res: c.res, t: c.res === E.SEA ? 'Sea' : '1 spot stays empty', s: where + n });
    }
    if (sea || !printed(board))
      l.push({
        ids: [],
        t: 'Harbors',
        s: sea
          ? 'Lay each one on the edge where the map shows it.'
          : 'Lay the loose harbor pieces where the map shows them.'
      });
    else
      l.push({
        ids: [],
        t: 'The sea frame',
        s: 'Put it around the tiles and turn it until the harbors match the map.'
      });
    if (sea === 'deans')
      l.push({ ids: [], t: 'The pile', s: 'Mix the other tiles face down. The list in the menu says which ones.' });
    l.push({ ids: [], t: 'All set', s: 'Have a good game!' });
    return l;
  }
  function guide(to) {
    if (to < 0 || !board) {
      S.step = -1;
      awake?.release?.().catch(() => {});
      awake = null;
    } else {
      if (S.step < 0) {
        steps = plan();
        if (S.swap) swapMode(false);
        if (S.pins) $('pins').onclick();
        S.lit = -1;
        S.mark = S.spot = null;
        navigator.wakeLock?.request('screen').then(
          w => (S.step >= 0 ? (awake = w) : w.release()),
          () => {}
        );
      }
      S.step = Math.min(steps.length - 1, to);
    }
    light();
    card();
  }

  // the little card over the bar: the corner that was tapped, or the next step of the setup
  function card() {
    const el = $('card'),
      m = $('spotmark'),
      c = S.spot;
    if (m) m.innerHTML = '';
    el.hidden = !c && S.step < 0;
    document.body.classList.toggle('carded', !el.hidden);
    document.body.classList.toggle('guided', S.step >= 0);
    $('board').style.transform = '';
    if (S.step >= 0) {
      const s = steps[S.step],
        end = S.step === steps.length - 1;
      el.innerHTML = `${shut}<div class="ct">${s.res >= 0 && s.res < E.SEA ? `<span class="tc">${sign(s.res)}</span>` : ''}<div><b>${s.t}</b><span>${s.s}</span></div></div><div class="cb"><button class="btn" data-card="prev" ${S.step ? '' : 'disabled'}>Back</button><i class="tr"><i style="width:${(S.step / (steps.length - 1)) * 100}%"></i></i><button class="btn on" data-card="${end ? 'close' : 'next'}">${end ? 'Done' : 'Next'}</button></div>`;
      return;
    }
    if (!c) return;
    const [x, y] = spot(E.view(board), c.X, c.Y),
      few = c.dots ? `pays on ${Math.round(c.chance * 100)}% of rolls` : 'never pays';
    if (m)
      m.innerHTML = `<circle cx="${r1(x)}" cy="${r1(y)}" r="27" fill="none" stroke="#10262c" stroke-width="17"/><circle cx="${r1(x)}" cy="${r1(y)}" r="27" fill="#ffc233" fill-opacity=".35" stroke="#ffc233" stroke-width="10"/>`;
    el.innerHTML = `${shut}<div class="ct"><div><b class="g${c.grade}">${GRADE[c.grade]}</b><span>${c.start ? `Number ${c.rank} of ${c.of}` : 'Not for your first settlement'}</span></div><div class="tcs">${c.tiles.map(t => chipOf(t.res, t.num)).join('')}</div></div><p>${c.dots} dot${c.dots === 1 ? '' : 's'}, ${few}${c.harbor === 5 ? '. On a 3:1 harbor' : c.harbor >= 0 ? `. On the 2:1 ${low(c.harbor)} harbor` : ''}</p>`;
    // a corner under the card: push the map up a little
    const box = el.getBoundingClientRect(),
      m2 = $('board').getScreenCTM(),
      q = m2 && new DOMPoint(x, y).matrixTransform(m2);
    if (q && q.x > box.left - 20 && q.x < box.right + 20 && q.y > box.top - 24)
      $('board').style.transform = `translateY(${Math.round(box.top - 24 - q.y)}px)`;
  }
  $('card').onclick = e => {
    const d = e.target.closest('button')?.dataset.card;
    if (d === 'next' || d === 'prev') {
      guide(S.step + (d === 'next' ? 1 : -1));
      $('card')
        .querySelector(`[data-card="${d}"]:not(:disabled), [data-card="close"].btn, [data-card="next"]`)
        ?.focus({ preventScroll: true });
    } else if (d) {
      if (S.step >= 0) guide(-1);
      else look(null);
    }
  };
  $('help').onclick = () => {
    if (!busy) guide(S.step >= 0 ? -1 : 0);
  };

  /* ---------- boards from a photo ---------- */
  let thinking = 0;
  function judge(now) {
    const me = ++thinking;
    $('verdict').hidden = !now.p;
    if (!now.p) return;
    const v = V.verdict(board, now.p === 2),
      items = (l, k) =>
        l
          .map((x, i) => `<li><button data-v="${k}${i}" ${x.ids.length ? '' : 'disabled'}>${x.t}</button></li>`)
          .join('');
    say = v;
    $('vsum').textContent =
      `${Math.round(v.total)} out of 100. Boards that were just shuffled get about ${Math.round(E.HIST[board.sea + board.seats].mid)}.${now.p === 1 ? ' The harbors weren’t checked.' : ''}`;
    $('vbad').innerHTML = items(v.bad, 'b');
    $('vgood').innerHTML = items(v.good, 'g');
    $('vbest').innerHTML = v.best
      .map(
        (c, i) =>
          `<button class="btn" data-v="t${i}" aria-label="Number ${i + 1}">${c.tiles.map(t => chipOf(t.res, t.num)).join('')}</button>`
      )
      .join('');
    $('vfix').hidden = true;
    const it = V.improve(board),
      go = () => {
        if (me !== thinking) return;
        const s = it.next();
        if (!s.done) return setTimeout(go);
        better = s.value;
        if (!better) return;
        const n = c => (better.nums ? `the ${c.num} on ${low(c.res)}` : `${low(c.res)}${c.num ? ' ' + c.num : ''}`);
        $('vfixt').innerHTML =
          `<b>Best quick fix</b>Swap ${n(better.a)} with ${n(better.b)}: ${Math.round(v.total)} becomes ${Math.round(better.total)}`;
        $('vfix').hidden = false;
      };
    setTimeout(go, 300);
  }
  let say = null,
    better = null;
  $('verdict').onclick = e => {
    const x = e.target.closest('button'),
      d = x?.dataset.v;
    if (x === $('vswap') && better) {
      push(E.encode(better.board), 0, board.v, S.hist[S.at].p);
      show(false);
      return;
    }
    if (!d) return;
    if (d[0] === 't') {
      look(say.best[+d.slice(1)]);
      toMap();
      return;
    }
    const it = (d[0] === 'b' ? say.bad : say.good)[+d.slice(1)];
    if (it.spot) look(it.spot);
    S.lit = -1;
    S.mark = it.ids;
    light();
    toMap();
  };
  let photo = null;
  $('cam').onclick = () => {
    photo =
      photo ||
      makePhoto({
        E,
        A,
        net: NET,
        seats: () => S.seats,
        done(b, checked) {
          instead();
          S.crazy = false;
          push(E.encode(b), 0, undefined, checked ? 2 : 1);
          show(true);
          menu(true);
          $('menu').scrollTop = 0;
        }
      });
    guide(-1);
    photo.open();
  };

  $('board').onclick = e => {
    const c = cornerAt(e);
    if (c) {
      look(S.spot === c ? null : c);
      return;
    }
    const x = e.target.closest('.hx');
    if (S.step >= 0) return;
    S.mark = null;
    if (S.spot) look(null);
    if (x) tapTile(x);
    else {
      S.lit = -1;
      light();
    }
  };
  $('board').onkeydown = e => {
    const x = e.target.closest('.hx');
    if (x && S.swap && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      tapTile(x);
    }
  };
  $('pins').onclick = () => {
    S.pins = !S.pins;
    panel();
    pinLayer();
    light();
    if (S.pins) toMap();
  };
  $('swap').onclick = () => swapMode(!S.swap);
  $('copy').onclick = async () => {
    const c = S.hist[S.at].c,
      text = site ? location.href.split('#')[0] + '#b-' + c : c,
      done = site ? 'Link copied. It opens this exact board' : 'Board code copied',
      f = $('code');
    try {
      await navigator.clipboard.writeText(text);
      note(done);
      return;
    } catch {}
    f.value = text;
    f.focus();
    f.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {}
    if (ok) {
      f.value = '';
      $('copy').focus();
      note(done);
    } else note(`Copy the ${site ? 'link' : 'code'} from the box`);
  };
  if (site) {
    $('copy').textContent = 'Copy link';
    $('code').placeholder = 'Paste a link or code';
    $('code').setAttribute('aria-label', 'Board link or code');
  }
  function load() {
    const v = $('code').value.trim().split(/#b-/i).pop(),
      b = E.decode(v);
    if (matchMedia('(hover:none)').matches) $('code').blur();
    if (!b) {
      note(
        v ? 'That code has a typo or a missing letter' : site ? 'Paste a link or code first' : 'Paste a code first',
        true
      );
      return;
    }
    instead();
    push(E.encode(b));
    $('code').value = '';
    note('Board loaded');
    show(true);
    toMap();
  }
  $('load').onclick = load;
  $('code').onkeydown = e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      load();
    }
  };
  $('code').oninput = () => note('');
  addEventListener('keydown', e => {
    if (e.target.closest?.('input') || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
    if (e.key === 'Escape') {
      if (S.swap) swapMode(false);
      else if (S.step >= 0) guide(-1);
      else if (S.spot) look(null);
      else if (isOpen()) {
        menu(false);
        $('gear').focus();
      }
    }
  });
  addEventListener('hashchange', () => {
    const b = E.decode(location.hash),
      c = b && E.encode(b);
    if (b && c !== S.hist[S.at]?.c) {
      instead();
      push(c);
      show(true);
    }
  });
  let wide = 0;
  const sizeWatch = new ResizeObserver(l => {
    const w = Math.round(l[0].contentRect.width);
    if (score && w !== wide) {
      wide = w;
      hist();
    }
  });
  sizeWatch.observe($('hist'));

  /* ---------- save picture ---------- */
  // phones get the share sheet, which can save to Photos; everything else gets a normal download
  async function keep({ filename, data }) {
    const file = new File([data], filename, { type: 'image/png' });
    if (matchMedia('(hover:none)').matches && navigator.canShare?.({ files: [file] }))
      try {
        await navigator.share({ files: [file] });
        return { shared: true };
      } catch (e) {
        if (e.name === 'AbortError') return null;
      }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(data);
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return {};
  }
  function picture() {
    const [x, y, w, h] = boxOf(board),
      pad = 26,
      foot = 74,
      W = w + pad * 2,
      H = h + pad * 2 + foot;
    return {
      W,
      H,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${x - pad} ${y - pad} ${W} ${H}"><rect x="${x - pad}" y="${y - pad}" width="${W}" height="${H}" fill="${doom ? '#8f221c' : '#1d7687'}"/>${draw(board, false)}<text x="${x + w / 2}" y="${y + h + pad + 34}" text-anchor="middle" font-family="sans-serif" font-size="30" font-weight="700" fill="#fff">Balance ${Math.round(score.total)}   Code ${S.hist[S.at].c}</text></svg>`
    };
  }
  async function pictureBlob() {
    const p = picture(),
      img = new Image(),
      k = 2000 / p.W;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(p.svg);
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 2000;
    c.height = Math.round(p.H * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return new Promise(f => c.toBlob(f, 'image/png'));
  }
  (async () => {
    try {
      const dl = site ? { save: keep } : await window.claude.use?.('downloads');
      if (!dl) return;
      const b = $('save');
      let saving = false;
      b.hidden = false;
      b.onclick = async () => {
        if (!board || saving) return;
        saving = true;
        b.textContent = 'Saving picture';
        try {
          const r = await dl.save({
            filename: `catan-board-${S.hist[S.at].c.slice(0, 6)}.png`,
            data: await pictureBlob()
          });
          note(r === null ? 'Picture not saved' : r?.shared ? '' : 'Picture saved');
        } catch {
          note('Picture not saved. A screenshot works too.');
        }
        saving = false;
        b.textContent = 'Save picture';
      };
    } catch {}
  })();

  /* ---------- start: a linked board first, then the last one shown here, then a new one ---------- */
  function start(old) {
    let s = old;
    if (!s?.hist?.length)
      try {
        s = JSON.parse(localStorage.getItem(KEY) || 'null');
      } catch {}
    if (s && typeof s === 'object') {
      if ([3, 4, 5, 6].includes(s.seats)) S.seats = s.seats;
      if (s.sea in MAPS) S.sea = s.sea;
      if (s.map in MAPS) S.map = s.map;
      if (S.sea === 'deans' && S.seats < 5) S.seats = 6;
      if (['any', 'center', 'coast'].includes(s.desert)) S.desert = s.desert;
      if (s.v === 2 && ['shuffled', 'printed'].includes(s.harbors)) S.harbors = s.harbors;
      const stop = x => (Number.isInteger(x) && x >= 0 && x <= E.STOPS ? x : 0);
      S.tiles = stop(s.tiles);
      S.dots = stop(s.dots);
      S.crazy = s.crazy === true;
      for (const x of Array.isArray(s.hist) ? s.hist.slice(-40) : []) {
        const c = typeof x?.c === 'string' && E.tidy(x.c, x.s);
        if (c)
          S.hist.push({
            c,
            t: Number.isFinite(x.t) ? x.t : 0,
            v: Array.isArray(x.v) ? [stop(x.v[0]), stop(x.v[1])] : undefined,
            p: x.p === 1 || x.p === 2 ? x.p : undefined
          });
      } // x.s: older saves kept the player count beside the code
      S.at = Math.min(S.hist.length - 1, Number.isInteger(s.at) && s.at >= 0 ? s.at : S.hist.length - 1);
    }
    marks();
    const linked = E.decode(location.hash),
      c = linked && E.encode(linked);
    if (c) {
      if (c !== S.hist[S.at]?.c) push(c);
      show(!old);
    } else if (S.hist.length) show(!old);
    else fresh();
  }
  const hot = window.claude?.hot;
  hot?.snapshot?.(state);
  if (hot?.ready) hot.ready(d => start(d));
  else start(hot?.data);
}
