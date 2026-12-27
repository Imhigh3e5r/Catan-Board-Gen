/* The photo screen: pick a picture, line up the grid, check what was read, done. Uses scan.js for the seeing.
   use: what the page lends (E engine, A drawings, net, done(board, checked) when the person is happy, seats() players now) */
function makePhoto({ E, A, net, done, seats }) {
  const X = makeScan(net),
    $ = q => box.querySelector(q),
    box = document.createElement('dialog'),
    WORD = ['Wood', 'Brick', 'Sheep', 'Wheat', 'Ore', 'Desert', 'Gold'],
    H3 = Math.sqrt(3);
  box.id = 'photo';
  box.setAttribute('aria-label', 'Check a real board');
  document.body.append(box);

  const KINDS = {
    base: { name: '3-4 players', mode: 'base', turns: [0, 1, 2, 3, 4, 5] },
    big: { name: '5-6 players', mode: 'big', turns: [0, 3] },
    deans: { name: 'Deans Way', mode: 'deans', turns: [0] }
  };
  let kind = 'base',
    pic = null, // the photo: full size for reading, small for finding the grid
    tiny = null,
    grid = null,
    got = null, // what was read: res, num, sure
    turn = 0,
    harb = [],
    checked = false, // somebody looked at the harbors
    pick = null,
    run = 0;
  // tiles of this kind of board. Deans Way also has the two gold corners, across the long side
  const cells = () => {
    const l = E.G[KINDS[kind].mode].hexes.map(h => ({ X: h.X, Y: h.Y }));
    return kind === 'deans' ? l.concat({ X: -7, Y: -9, gold: true }, { X: 7, Y: -9, gold: true }) : l;
  };
  const land = () => cells().filter(c => !c.gold);

  /* the seeing takes a few seconds on a phone, so it runs beside the page. Without a worker it runs right here */
  let worker = null,
    job = 0;
  const wait = {};
  try {
    worker = new Worker(
      URL.createObjectURL(
        new Blob(
          [
            `const X=(${makeScan})(${JSON.stringify(net)});onmessage=m=>{const{id,f,a}=m.data;let r=null,e;try{r=X[f](...a)}catch(x){e=String(x)}postMessage({id,r,e})}`
          ],
          { type: 'text/javascript' }
        )
      )
    );
    worker.onmessage = m => {
      const w = wait[m.data.id];
      delete wait[m.data.id];
      if (w) m.data.e ? w.no(new Error(m.data.e)) : w.yes(m.data.r);
    };
    worker.onerror = () => {
      worker = null;
      for (const id in wait) {
        const w = wait[id];
        delete wait[id];
        w.here();
      }
    };
  } catch {
    worker = null;
  }
  const see = (f, ...a) =>
    new Promise((yes, no) => {
      const here = () =>
        setTimeout(() => {
          try {
            yes(X[f](...a));
          } catch (e) {
            no(e);
          }
        }, 60);
      if (!worker) return here();
      const id = ++job;
      wait[id] = { yes, no, here };
      worker.postMessage({ id, f, a });
    });

  const head = (t, back) =>
    `<header>${back ? `<button class="round" data-go="${back}" aria-label="Back"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></button>` : ''}<h2>${t}</h2><button class="round" data-go="close" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg></button></header>`;

  /* ---------- 1: the photo ---------- */
  function first(problem) {
    run++;
    box.className = 'short';
    const touch = matchMedia('(pointer: coarse)').matches;
    box.innerHTML = `${head('Check a real board')}<div class="pad">
      <p>Take a picture of a board and see what’s good about it and what isn’t.</p>
      <div class="seg" role="group" aria-label="Kind of board">${Object.entries(KINDS)
        .map(([k, v]) => `<button data-kind="${k}" aria-pressed="${k === kind}">${v.name}</button>`)
        .join('')}</div>
      ${problem ? `<p class="oh" role="alert">${problem}</p>` : ''}
      <div class="two">${touch ? '<label class="go">Take a photo<input type="file" accept="image/*" capture="environment"></label>' : ''}<label class="${touch ? 'btn' : 'go'}">Upload a photo<input type="file" accept="image/*"></label></div>
      <ul class="tips"><li>Hold it straight above the board</li><li>Get all the tiles in, and as big as you can</li><li>Best before the first pieces are on it</li></ul>
      <p class="fine">The photo stays on this device. It isn’t uploaded anywhere.</p></div>`;
    box.querySelectorAll('input').forEach(i => (i.onchange = () => i.files[0] && open(i.files[0])));
  }
  function shrink(img, w, h, max) {
    const k = Math.min(1, max / Math.max(w, h)),
      c = document.createElement('canvas');
    c.width = Math.round(w * k);
    c.height = Math.round(h * k);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, 0, 0, c.width, c.height);
    const { data } = x.getImageData(0, 0, c.width, c.height);
    return { data, width: c.width, height: c.height, canvas: c };
  }
  const bare = p => ({ data: p.data, width: p.width, height: p.height });
  async function open(file) {
    const me = ++run;
    busy('Looking for the board');
    let img, w, h;
    try {
      img = await createImageBitmap(file, { imageOrientation: 'from-image' });
      [w, h] = [img.width, img.height];
    } catch {
      // some browsers only open certain kinds of pictures the old way
      try {
        img = new Image();
        img.src = URL.createObjectURL(file);
        await img.decode();
        [w, h] = [img.naturalWidth, img.naturalHeight];
      } catch {
        if (me === run) first('That file could not be opened as a picture. Try a normal photo or a screenshot.');
        return;
      }
    }
    if (me !== run) return;
    pic = shrink(img, w, h, 2400);
    tiny = shrink(img, w, h, 900);
    let g = null;
    try {
      g = await see('findGrid', bare(tiny), land());
    } catch {}
    if (me !== run) return;
    const found = g && g.sure;
    grid = found ? g.grid : null;
    line(found);
  }
  function busy(t) {
    box.className = '';
    box.innerHTML = `${head('Check a real board')}<div class="pad mid"><div class="spin" aria-hidden="true"></div><p role="status">${t}</p></div>`;
  }

  /* ---------- 2: line up the grid ---------- */
  const HEXAGON = [
    [0, -2 / H3],
    [1, -1 / H3],
    [1, 1 / H3],
    [0, 2 / H3],
    [-1, 1 / H3],
    [-1, -1 / H3]
  ];
  function ends() {
    // four tiles far apart, to hold on to
    const l = cells().map(c => X.flat(c)),
      best = f => l.reduce((a, b) => (f(b) > f(a) ? b : a));
    return kind === 'deans'
      ? [
          [-7, -9],
          [7, -9],
          [7, 9],
          [-7, 9]
        ].map(([x, y]) => [x, y / H3])
      : [
          best(p => -p[0] - 2 * p[1]),
          best(p => p[0] - 2 * p[1]),
          best(p => p[0] + 2 * p[1]),
          best(p => -p[0] + 2 * p[1])
        ];
  }
  function line(found) {
    const W = tiny.width,
      H = tiny.height,
      hold = ends();
    if (!grid) {
      // no luck: start with a grid over the middle of the photo
      const xs = cells().map(c => X.flat(c)),
        w = Math.max(...xs.map(p => p[0])) - Math.min(...xs.map(p => p[0])) + 3,
        h = Math.max(...xs.map(p => p[1])) - Math.min(...xs.map(p => p[1])) + 3,
        k = Math.min(W / w, H / h) * 0.9,
        my = (Math.max(...xs.map(p => p[1])) + Math.min(...xs.map(p => p[1]))) / 2;
      grid = [k, 0, W / 2, 0, k, H / 2 - my * k, 0, 0, 1];
    }
    box.innerHTML = `${head(found ? 'Found it' : 'Line it up', 'first')}
      <p class="say" role="status">${found ? 'Does every outline sit on a tile? If not, drag the yellow dots.' : `Drag the yellow dots onto the middle of these four tiles: ${kind === 'deans' ? 'both gold corners and both ends of the long row' : 'the first and last tile of the top row and the bottom row'}.`}</p>
      <div class="stage"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Your photo with the grid on top"><image width="${W}" height="${H}"/><g class="net"></g><g class="dots"></g></svg></div>
      <footer><button class="go" data-go="read">Read the board</button></footer>`;
    const svg = $('.stage svg');
    $('image').setAttribute('href', tiny.canvas.toDataURL('image/jpeg', 0.85));
    const paint = () => {
      $('.net').innerHTML = cells()
        .map(c => {
          const [x, y] = X.flat(c),
            p = HEXAGON.map(([a, b]) =>
              X.via(grid, x + a * 0.96, y + b * 0.96)
                .map(v => v.toFixed(1))
                .join(' ')
            );
          return `<path d="M${p.join('L')}Z"/>`;
        })
        .join('');
      const r = 1 / (svg.getScreenCTM()?.a || 1); // the dots stay finger sized, whatever the size of the photo
      $('.dots').innerHTML = hold
        .map(([x, y], i) => {
          const [a, b] = X.via(grid, x, y);
          return `<g data-i="${i}" transform="translate(${a} ${b}) scale(${r})"><circle r="26" class="touch"/><circle r="11"/></g>`;
        })
        .join('');
    };
    paint();
    let drag = -1,
      at = [];
    const where = e => {
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
      return [Math.max(0, Math.min(W, p.x)), Math.max(0, Math.min(H, p.y))];
    };
    svg.onpointerdown = e => {
      const d = e.target.closest('[data-i]');
      if (!d) return;
      e.preventDefault();
      drag = +d.dataset.i;
      at = hold.map(([x, y]) => X.via(grid, x, y));
      svg.setPointerCapture(e.pointerId);
    };
    svg.onpointermove = e => {
      if (drag < 0) return;
      at[drag] = where(e);
      const g = X.fit(hold, at);
      if (g) grid = g;
      paint();
    };
    svg.onpointerup = svg.onpointercancel = async () => {
      if (drag < 0) return;
      drag = -1;
      const me = run,
        was = grid;
      try {
        const g = await see('snap', bare(tiny), grid, land());
        if (g && me === run && grid === was) {
          grid = g.grid;
          paint();
        }
      } catch {}
    };
  }

  /* ---------- 3: check what was read ---------- */
  const PATH = `M${HEXAGON.map(p => p.map(v => (v * 86.6).toFixed(1)).join(' ')).join('L')}Z`,
    OUT = [
      [1, 0],
      [0.5, H3 / 2],
      [-0.5, H3 / 2],
      [-1, 0],
      [-0.5, -H3 / 2],
      [0.5, -H3 / 2]
    ]; // which way every side of a tile looks
  const spun = ([x, y], k) => {
    const a = (k * Math.PI) / 3;
    return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
  };
  async function read() {
    const me = ++run,
      S = E.SPEC[KINDS[kind].mode],
      loose = kind === 'deans', // the island can have any tiles, so everything in the boxes counts
      k = pic.width / tiny.width,
      full = grid.map((v, i) => (i < 6 ? v * k : v));
    busy('Reading tiles and numbers');
    let r;
    try {
      r = await see('read', bare(pic), full, land(), {
        tiles: loose ? [7, 7, 7, 7, 7, 3] : S.tiles,
        nums: loose ? E.SPEC.world6.nums : S.nums
      });
      if (loose)
        for (const c of cells().filter(c => c.gold)) {
          const o = (await see('readToken', bare(pic), full, ...X.flat(c))).odds.slice(0, 10),
            i = o.indexOf(Math.max(...o));
          r.res.push(6);
          r.num.push(X.NUMS[i]);
          r.sureTile.push(9);
          r.sureNum.push(o[i]);
        }
    } catch {
      if (me === run) first('That didn’t work. Try another photo, straight from above.');
      return;
    }
    if (me !== run) return;
    got = {
      cost: r.cost,
      odds: r.odds,
      res: r.res,
      num: r.num,
      ok: r.res.map(() => false),
      odd: r.res.map((_, i) => r.sureTile[i] < 1.2 || (r.num[i] && r.sureNum[i] < 0.6))
    };
    turn = 0;
    checked = false;
    pick = null;
    const g = E.G[KINDS[kind].mode];
    harb = g.spots.map((s, i) => s.printed ?? S.harbors[i]);
    const xs = cells().map(c => X.flat(c)),
      l = Math.min(...xs.map(p => p[0])) - 2,
      t = Math.min(...xs.map(p => p[1])) - 2.1,
      view = [l, t, Math.max(...xs.map(p => p[0])) + 2 - l, Math.max(...xs.map(p => p[1])) + 2.1 - t],
      flat = X.flatten(bare(pic), full, view, Math.min(1100, view[2] * 110)),
      c = document.createElement('canvas');
    c.width = flat.width;
    c.height = flat.height;
    c.getContext('2d').putImageData(new ImageData(flat.data, flat.width, flat.height), 0, 0);
    box.innerHTML = `${head('Is this right?', 'line')}<p class="say" role="status"></p>
      <div class="stage"><svg viewBox="${view.map(v => (v * 86.6).toFixed(1)).join(' ')}" role="group" aria-label="Your board, straightened"><image x="${view[0] * 86.6}" y="${view[1] * 86.6}" width="${view[2] * 86.6}" height="${view[3] * 86.6}" href="${c.toDataURL('image/jpeg', 0.85)}"/><g class="chips"></g></svg></div>
      <footer><div class="fix"></div><div class="two">${KINDS[kind].turns.length > 1 ? '<button class="btn" data-go="turn">Turn harbors</button>' : ''}<button class="go" data-go="done">What’s good?</button></div></footer>`;
    chips();
  }
  function spots() {
    // harbors on the photo: the frame can lie on the table in any direction
    const g = E.G[KINDS[kind].mode];
    return g.spots.map((s, i) => {
      const h = X.flat(g.hexes[s.hex]),
        p = [h[0] + OUT[s.side][0] * 1.5, h[1] + OUT[s.side][1] * 1.5];
      return [spun(p, turn), harb[i], i];
    });
  }
  function chips() {
    const odd = got.odd.filter((v, i) => v && !got.ok[i]).length;
    $('.say').textContent = pick
      ? pick.harbor >= 0
        ? 'What kind of harbor is it?'
        : 'Pick what is really there.'
      : `Tap anything that’s wrong.${odd ? ` I wasn’t sure about the ${odd > 1 ? `${odd} yellow ones` : 'yellow one'}.` : ''}${checked ? '' : ' Harbors are only a guess.'}`;
    $('.chips').innerHTML =
      spots()
        .map(
          ([p, t, i]) =>
            `<g class="hb${pick?.harbor === i ? ' on' : ''}" data-harbor="${i}" tabindex="0" role="button" aria-label="Harbor ${t === 5 ? '3 to 1' : WORD[t]}" transform="translate(${(p[0] * 86.6).toFixed(1)} ${(p[1] * 86.6).toFixed(1)})"><rect x="-34" y="-32" width="68" height="64" rx="13" fill="${t === 5 ? '#4a3220' : A.INK[t]}" stroke="#fffaf0" stroke-width="4"/>${t === 5 ? A.text('3:1', 38, '#fffaf0') : `<g transform="scale(1.3)">${A.ICON[t](A.ON[t])}</g>`}</g>`
        )
        .join('') +
      cells()
        .map((c, i) => {
          const [x, y] = X.flat(c),
            r = got.res[i],
            n = got.num[i];
          return `<g class="chip${got.odd[i] && !got.ok[i] ? ' odd' : ''}${pick?.tile === i ? ' on' : ''}" data-tile="${i}" tabindex="0" role="button" aria-label="${WORD[r]} ${n || ''}" transform="translate(${(x * 86.6).toFixed(1)} ${(y * 86.6).toFixed(1)})"><path class="rim" d="${PATH}" transform="scale(.93)"/><g transform="translate(-27 53)"><rect x="-25" y="-23" width="${n ? 106 : 50}" height="46" rx="12" class="lab"/><rect x="-25" y="-23" width="50" height="46" rx="12" fill="${A.INK[r]}"/>${r === 5 ? '<circle r="9" fill="#3d2900"/>' : `<g transform="scale(.95)">${A.ICON[r](A.ON[r])}</g>`}${n ? A.text(String(n), 42, n === 6 || n === 8 ? '#c9211b' : '#1c2b30', 53, 0) : ''}</g></g>`;
        })
        .join('');
    fixer();
  }
  function fixer() {
    const f = $('.fix');
    f.hidden = !pick;
    if (!pick) return;
    const tile = pick.tile;
    f.innerHTML =
      tile >= 0
        ? (got.res[tile] === 6
            ? ''
            : `<div class="ks">${[0, 1, 2, 3, 4, 5].map(r => `<button data-r="${r}" aria-pressed="${got.res[tile] === r}" aria-label="${WORD[r]}" style="--c:${A.INK[r]}"><svg viewBox="-28 -28 56 56" aria-hidden="true">${r === 5 ? '<circle r="10" fill="#3d2900"/>' : A.ICON[r](A.ON[r])}</svg><i>${WORD[r]}</i></button>`).join('')}</div>`) +
          (got.res[tile] === 5
            ? ''
            : `<div class="ns">${X.NUMS.map(n => `<button data-n="${n}" aria-pressed="${got.num[tile] === n}" class="${n === 6 || n === 8 ? 'r' : ''}">${n}</button>`).join('')}</div>`)
        : `<div class="ks">${[5, 0, 1, 2, 3, 4].map(r => `<button data-h="${r}" aria-pressed="${harb[pick.harbor] === r}" style="--c:${r === 5 ? '#4a3220' : A.INK[r]}"><svg viewBox="-28 -28 56 56" aria-hidden="true">${r === 5 ? A.text('3:1', 26, '#fff') : A.ICON[r](A.ON[r])}</svg><i>${r === 5 ? 'Any 3:1' : WORD[r]}</i></button>`).join('')}</div>`;
  }
  // A real board has exactly the tiles of the box. So when one tile was read wrong, another one was too: they change places
  function change(what, i, to) {
    const list = got[what],
      was = list[i];
    if (was === to) {
      got.ok[i] = true;
      return;
    }
    if (kind !== 'deans') {
      const n = land().length,
        S = E.SPEC[KINDS[kind].mode],
        have = list.slice(0, n).filter(v => v === to).length,
        may = what === 'res' ? S.tiles[to] : S.nums.filter(v => v === to).length;
      // the one that looks most like what this tile was taken for
      const like = (j, v) => (what === 'res' ? got.cost[j][v] : -Math.log(got.odds[j][X.NUMS.indexOf(v)] + 1e-3)),
        other =
          have >= may
            ? [...Array(n).keys()]
                .filter(j => j !== i && list[j] === to && !got.ok[j])
                .sort((a, b) => like(a, was) - like(a, to) - like(b, was) + like(b, to))[0]
            : undefined;
      if (other !== undefined) {
        list[other] = was;
        got.odd[other] = true;
        if (what === 'res' && (to === 5 || was === 5)) [got.num[i], got.num[other]] = [got.num[other], got.num[i]];
      }
    }
    list[i] = to;
    if (got.res[i] === 5) got.num[i] = 0;
    got.res.forEach((r, j) => {
      if (r !== 5 && !got.num[j]) {
        got.num[j] = 9;
        got.odd[j] = true;
      }
    });
    got.ok[i] = true;
  }
  function finish() {
    const mode = KINDS[kind].mode,
      g = E.G[mode],
      at = new Map(
        land().map((c, i) => {
          const p = X.flat(c);
          return [`${Math.round(p[0])},${Math.round((p[1] / H3) * 1)}`, i];
        })
      ),
      from = g.hexes.map(h => {
        const p = spun(X.flat(h), turn);
        return at.get(`${Math.round(p[0])},${Math.round(p[1] / H3)}`);
      }),
      now = seats(),
      b = {
        sea: kind === 'deans' ? 'deans' : '',
        seats: kind === 'base' ? (now < 5 ? now : 4) : now > 4 ? now : 6,
        mode,
        res: Uint8Array.from(from, i => got.res[i]),
        num: Uint8Array.from(from, i => got.num[i]),
        harb: Uint8Array.from(harb),
        free: true
      };
    if (kind === 'deans') b.out = { res: Uint8Array.of(6, 6), num: Uint8Array.from(got.num.slice(-2)) };
    if (E.official(b)) delete b.free;
    box.close();
    done(b, checked);
  }

  box.addEventListener('click', e => {
    const t = e.target.closest('button,[data-tile],[data-harbor]');
    if (!t) return;
    const d = t.dataset;
    if (d.kind) {
      kind = d.kind;
      first();
    } else if (d.go === 'close') box.close();
    else if (d.go === 'first') first();
    else if (d.go === 'line') line(true);
    else if (d.go === 'read') read();
    else if (d.go === 'done') finish();
    else if (d.go === 'turn') {
      const l = KINDS[kind].turns;
      turn = l[(l.indexOf(turn) + 1) % l.length];
      checked = true;
      pick = null;
      chips();
    } else if (d.tile) {
      pick = pick?.tile === +d.tile ? null : { tile: +d.tile };
      chips();
    } else if (d.harbor) {
      pick = pick?.harbor === +d.harbor ? null : { harbor: +d.harbor };
      chips();
    } else if (d.r || d.n) {
      if (d.r) change('res', pick.tile, +d.r);
      else change('num', pick.tile, +d.n);
      if (d.n || +d.r === 5) pick = null;
      chips();
    } else if (d.h) {
      harb[pick.harbor] = +d.h;
      checked = true;
      pick = null;
      chips();
    }
  });
  box.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-tile],[data-harbor]')) {
      e.preventDefault();
      e.target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }
  });
  box.addEventListener('close', () => {
    run++;
    pic = tiny = got = null;
    box.innerHTML = '';
  });
  return {
    open() {
      kind = document.body.dataset.board || 'base';
      first();
      box.showModal();
    }
  };
}
