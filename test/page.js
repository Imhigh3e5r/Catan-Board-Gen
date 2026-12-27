// npm run test:page: opens the built site in a real browser on five screen sizes and presses everything. Needs Playwright.
const http = require('http'),
  fs = require('fs'),
  path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const E = require('../src/engine.js')(),
  DIST = path.join(__dirname, '../dist');

(async () => {
  const types = {
    html: 'text/html',
    svg: 'image/svg+xml',
    png: 'image/png',
    jpg: 'image/jpeg',
    webmanifest: 'application/manifest+json'
  };
  const server = http.createServer((req, res) => {
    const file = path.join(DIST, req.url === '/' ? 'index.html' : path.basename(req.url));
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': types[file.split('.').pop()] || 'text/plain' }).end(fs.readFileSync(file));
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const site = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] });
  let fails = 0;
  const ok = (good, what) => {
    console.log((good ? '  ok    ' : '  FAIL  ') + what);
    if (!good) fails++;
  };

  for (const [width, height] of [
    [390, 700],
    [320, 568],
    [844, 390],
    [720, 900],
    [1366, 768]
  ]) {
    console.log(`${width}x${height}`);
    const phone = width < 900;
    const context = await browser.newContext({
      viewport: { width, height },
      hasTouch: phone,
      isMobile: phone,
      reducedMotion: 'reduce',
      acceptDownloads: true,
      permissions: ['clipboard-read', 'clipboard-write']
    });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => m.type() === 'error' && errors.push(m.text()));
    const ready = () =>
      page.waitForFunction(
        () =>
          /^New (board|disaster)$/.test(document.getElementById('go').textContent) &&
          document.querySelectorAll('#board .hx').length > 0,
        null,
        { timeout: 20000 }
      );
    const isOpen = () => page.evaluate(() => document.documentElement.classList.contains('open'));
    const menu = async want => {
      if ((await isOpen()) !== want) await page.click('#gear');
      await page.waitForTimeout(60);
    };
    // presses a button wherever it is: the menu opens for its own buttons and, on phones, closes for the ones on the map
    const tap = async sel => {
      const inside = await page
        .locator(sel)
        .first()
        .evaluate(x => !!x.closest('#menu'));
      await menu(inside || (!phone && (await isOpen())));
      await page.click(sel);
    };
    const code = () => page.evaluate(() => location.hash),
      tiles = () => page.locator('#board .hx').count();
    await page.goto(site);
    await ready();

    const first = await code();
    ok(/^#b-4[0-9A-Z]{5}-[0-9A-Z]{6}-[0-9A-Z]{6}-[0-9A-Z]{4}$/.test(first), 'first board ' + first);
    ok(+(await page.textContent('#total')) >= 88, 'score ' + (await page.textContent('#total')));
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
    const view = await page.evaluate(width => {
      const b = document.getElementById('board').getBoundingClientRect(),
        bar = document.querySelector('.bar');
      return {
        top: b.top,
        bottom: b.bottom,
        end: width >= 1000 || innerHeight < 520 ? innerHeight : bar.getBoundingClientRect().top
      };
    }, width);
    ok(view.top >= 0 && view.bottom <= view.end + 2, 'whole map in view');
    const shut = () =>
      page.evaluate(() => {
        const m = document.getElementById('menu').getBoundingClientRect();
        return document.getElementById('menu').inert && (m.width < 1 || m.left >= innerWidth - 1);
      });
    ok(await shut(), 'it starts with just the board');
    await page.click('#gear');
    const squares = await page.evaluate(() => {
      const r = document.querySelector('.tools').getBoundingClientRect(),
        m = document.getElementById('menu').getBoundingClientRect();
      return r.left >= 0 && r.right <= m.left + 1 && m.right <= innerWidth + 1 && m.width > 200;
    });
    ok(squares && !(await shut()), 'the gear slides the menu out and stays next to it');
    await page.click('#gear');
    ok(await shut(), 'and puts it away again');
    if (phone) {
      await page.click('#gear');
      await page.mouse.click(20, height - 160);
      ok(await shut(), 'a tap on the map next to the menu closes it too');
    }
    const small = await page.evaluate(() =>
      [...document.querySelectorAll('button,input,summary')]
        .filter(
          x => x.offsetParent && Math.min(x.getBoundingClientRect().height, x.getBoundingClientRect().width) < 43.5
        )
        .map(x => x.id || x.textContent)
        .join()
    );
    ok(!small, 'buttons are at least 44 px ' + small);

    await tap('#go');
    await ready();
    const second = await code();
    ok(second !== first, 'New board gives another board');
    await tap('#back');
    ok((await code()) === first, 'back');
    await tap('#fwd');
    ok((await code()) === second, 'forward');
    await tap('#seats [data-v="6"]');
    await ready();
    ok(
      (await tiles()) === 30 && (await page.textContent('#rows')).includes('5-6 player extension'),
      '6 players: 30 tiles, and it says which box they come from'
    );
    await tap('#back');
    ok((await tiles()) === 19 && !(await page.textContent('#rows')).includes('extension'), 'back to 4 players');
    for (const v of ['center', 'coast', 'any']) {
      await tap(`#desert [data-v="${v}"]`);
      await ready();
      const d = await page.evaluate(() =>
        [...document.querySelectorAll('#board .hx')].findIndex(x => x.dataset.r === '5')
      );
      ok(v === 'center' ? d === 9 : v === 'coast' ? ![4, 5, 8, 9, 10, 13, 14].includes(d) : true, 'desert ' + v);
    }
    ok(
      (await page.getAttribute('#harbors [data-v="printed"]', 'aria-pressed')) === 'true' &&
        (await page.textContent('#rows')).includes('until its harbors match'),
      'the sea frame stays as printed by default'
    );
    ok(!(await page.locator('#checks .bad').count()), 'printed harbors, no false warning');
    await tap('#harbors [data-v="shuffled"]');
    await ready();

    await tap('#swap');
    const other = await page.evaluate(() => {
      const l = [...document.querySelectorAll('#board .hx')];
      return l.findIndex((x, i) => i > 2 && x.dataset.r !== l[0].dataset.r);
    });
    const before = await code();
    await page.locator('#board .hx').nth(0).click();
    await page.locator('#board .hx').nth(other).click();
    ok((await code()) !== before, 'swapping two tiles changes the board, score ' + (await page.textContent('#total')));
    await page.keyboard.press('Escape');
    await tap('#back');
    ok((await code()) === before, 'back undoes the swap');
    await tap('#market button:nth-child(3)');
    ok((await page.locator('#board.lit .hx.on').count()) === 4, 'sheep lights up 4 tiles');
    await tap('#market button:nth-child(3)');
    await tap('#pins');
    ok((await page.locator('#pinlayer > g').count()) === 8, '8 first spots shown');
    await tap('#pins');

    // the two sliders
    const slide = async (id, to) => {
      await menu(true);
      await page.focus('#' + id);
      await page.keyboard.press('Home');
      for (let i = 0; i < to; i++) await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(60);
      await ready();
    };
    const says = async id => page.textContent(`#${id}v`),
      rows = async () => page.textContent('#checks');
    await slide('tiles', 6);
    ok(
      (await says('tiles')) === '6 matching pairs touch' &&
        (await rows()).includes('6 pairs of matching tiles touch') &&
        !(await page.locator('#checks .bad').count()),
      'resource slider: 6 pairs touch, no false warning'
    );
    await slide('dots', 6);
    ok(
      (await says('dots')) === 'Resources up to 7 dots apart' &&
        (await rows()).includes('7 dots apart') &&
        (await page.textContent('#mh')) === 'Market',
      'dot slider: resources 7 dots apart, score ' + (await page.textContent('#total'))
    );
    const varied = await code(),
      other2 = await browser.newPage();
    await other2.goto(site + varied);
    await other2.waitForFunction(() => document.body.classList.contains('ready'));
    ok(
      !(await other2.locator('#checks .bad').count()) && (await other2.inputValue('#tiles')) === '0',
      'a varied board opens from a link without warnings'
    );
    await other2.close();
    await page.reload();
    await ready();
    ok(
      (await page.inputValue('#tiles')) === '6' &&
        (await page.inputValue('#dots')) === '6' &&
        (await code()) === varied,
      'reload keeps the sliders'
    );
    await slide('tiles', 0);
    await slide('dots', 0);
    ok(
      (await rows()).includes('No matching tiles touch') && (await page.textContent('#mh')) === 'Even market',
      'sliders back to the left give an even board, score ' + (await page.textContent('#total'))
    );

    // Easy, Medium, Hard
    const lit = () => page.evaluate(() => document.querySelector('#level [aria-pressed=true]')?.textContent || 'none');
    ok((await lit()) === 'Easy', 'both sliders left is Easy');
    for (const [name, v] of [
      ['Hard', '10'],
      ['Medium', '5'],
      ['Easy', '0']
    ]) {
      await tap(`#level [data-v="${v}"]`);
      await ready();
      ok(
        (await lit()) === name && (await page.inputValue('#tiles')) === v && (await page.inputValue('#dots')) === v,
        `${name}: sliders at ${v}, score ${await page.textContent('#total')}`
      );
    }
    await slide('tiles', 3);
    ok((await lit()) === 'none', 'own slider settings are none of the three');
    await tap('#level [data-v="0"]');
    await ready();

    // crazy mode
    const calm = await code();
    await tap('#crazy');
    await ready();
    const doomed = () => page.evaluate(() => document.body.classList.contains('doom'));
    ok(
      (await doomed()) &&
        +(await page.textContent('#total')) < 10 &&
        (await page.textContent('#go')) === 'New disaster' &&
        (await lit()) === 'none' &&
        (await page.isDisabled('#tiles')) &&
        (await page.locator('#checks .bad').count()) >= 3,
      `crazy mode: score ${await page.textContent('#total')}, ${await page.textContent('#checks .bad:nth-child(2) small')}`
    );
    const disaster = await code(),
      third = await browser.newPage();
    await third.goto(site + disaster);
    await third.waitForFunction(() => document.body.classList.contains('ready'));
    ok(await third.evaluate(() => document.body.classList.contains('doom')), 'a link to a disaster opens as one');
    await third.close();
    await tap('#go');
    await ready();
    ok((await doomed()) && (await code()) !== disaster, 'New disaster gives another one');
    ok(
      await page.evaluate(() => {
        const s = document.getElementById('hist').getBoundingClientRect();
        return [...document.querySelectorAll('#hist text')].every(t => {
          const r = t.getBoundingClientRect();
          return r.left >= s.left - 1 && r.right <= s.right + 1;
        });
      }),
      'the label at zero is not cut off'
    );
    await tap('#back');
    await tap('#back');
    ok((await code()) === calm && !(await doomed()), 'going back to a normal board turns the sea blue again');
    await tap('#crazy');
    await ready();
    ok(
      !(await doomed()) &&
        (await page.textContent('#go')) === 'New board' &&
        !(await page.isDisabled('#tiles')) &&
        +(await page.textContent('#total')) > 85,
      'crazy mode off: score ' + (await page.textContent('#total'))
    );

    // the spot checker
    const corner = (x, y) =>
      page.evaluate(
        ([x, y]) => {
          const p = new DOMPoint(x, y).matrixTransform(document.getElementById('board').getScreenCTM());
          return [p.x, p.y];
        },
        [x, y]
      );
    await menu(false);
    await page.mouse.click(...(await corner(0, 200)));
    const cardText = await page.textContent('#card');
    ok(
      /(Great|Good|Okay|Weak) spot.*Number \d+ of 54.*\d+ dots?, pays on \d+% of rolls/.test(cardText),
      'tapping a corner: ' + cardText.trim()
    );
    ok((await page.locator('#card .tcs .tc').count()) === 3, 'with its three tiles');
    await page.keyboard.press('Escape');
    ok(await page.isHidden('#card'), 'Escape puts it away');
    await page.mouse.click(...(await corner(0, 0)));
    ok(
      (await page.isHidden('#card')) && (await page.locator('#board .hx.on').count()) !== 1,
      'the middle of a tile still lights up its resource'
    );
    await page.mouse.click(...(await corner(0, 0)));

    // the setup helper
    await page.click('#help');
    const heard = [];
    for (let i = 0; i < 19; i++) {
      heard.push((await page.textContent('#card .ct b')).trim());
      const at = await page.evaluate(() => [
        document.querySelectorAll('#board .hx.now').length,
        document.querySelectorAll('#board .hx.done').length
      ]);
      if (at[0] !== 1 || at[1] !== i) heard.push('WRONG TILE ' + at);
      if (i === 18) {
        const over = await page.evaluate(() => {
          const a = document.querySelector('#board .hx.now').getBoundingClientRect(),
            b = document.getElementById('card').getBoundingClientRect();
          return a.bottom - 8 > b.top && a.right > b.left && a.left < b.right;
        });
        ok(!over, 'the last tile is not under the card');
      }
      await page.click('[data-card="next"]');
    }
    const listed = await page.evaluate(() =>
      [...document.querySelectorAll('#rows li span')]
        .slice(0, 5)
        .map(x => x.textContent.replaceAll('\u00a0', ' '))
        .join(', ')
    );
    ok(heard.join(', ') === listed, 'the helper goes through all 19 tiles in the order of the list');
    await page.click('[data-card="next"]');
    await page.click('.card .btn.on');
    ok((await page.isHidden('#card')) && !(await page.locator('#board.steps').count()), 'and ends');

    // photos of real boards
    const seenV = () => page.evaluate(() => !document.getElementById('verdict').hidden);
    for (const shot of JSON.parse(fs.readFileSync(__dirname + '/photos/answers.json'))) {
      const before = await code();
      await menu(false);
      await page.click('#cam');
      if (shot.mode === 'big') await page.click('[data-kind="big"]');
      await page.setInputFiles('#photo label:last-of-type input', __dirname + '/photos/' + shot.file);
      await page.waitForSelector('#photo .net path', { state: 'attached', timeout: 60000 });
      const title = await page.textContent('#photo h2');
      await page.click('[data-go="read"]');
      await page.waitForSelector('#photo .chip', { state: 'attached', timeout: 90000 });
      const names = ['Wood', 'Brick', 'Sheep', 'Wheat', 'Ore', 'Desert'],
        read = await page.evaluate(() =>
          [...document.querySelectorAll('#photo .chip')].map(x => x.getAttribute('aria-label').trim())
        ),
        right = shot.res.map((r, i) => names[r] + (shot.num[i] ? ' ' + shot.num[i] : '')),
        off = right.map((_, i) => i).filter(i => read[i] !== right[i]);
      ok(
        title === 'Found it' && off.length <= 3,
        `photo ${shot.file}: found by itself, ${right.length - off.length} of ${right.length} tiles read right`
      );
      // fix what is wrong, by tapping
      const i = off[0] ?? 0;
      for (const j of off) {
        await page.locator('#photo .chip').nth(j).click();
        await page.click(`#photo [data-r="${shot.res[j]}"]`);
        if (shot.num[j]) await page.click(`#photo [data-n="${shot.num[j]}"]`);
      }
      const fixed = await page.evaluate(() =>
        [...document.querySelectorAll('#photo .chip')].map(x => x.getAttribute('aria-label').trim())
      );
      ok(
        fixed.join() === right.join(),
        'and all right after ' + off.length + ' fixes' + (off.length ? ', first at tile ' + (i + 1) : '')
      );
      await page.click('[data-go="done"]');
      await page.waitForFunction(b => location.hash !== b, before);
      ok(
        !(await page.isHidden('#verdict')) &&
          (await page.locator('#verdict .vl button').count()) >= 3 &&
          /^\d+ out of 100/.test(await page.textContent('#vsum')),
        'the verdict: ' + (await page.textContent('#vsum'))
      );
      const shown = await page.evaluate(() =>
        [...document.querySelectorAll('#board .hx')].map(x => x.getAttribute('data-r')).join()
      );
      ok(shown === shot.res.join(), 'the same board is on the map');
    }
    await page.waitForSelector('#vfix:not([hidden])', { timeout: 30000 }).catch(() => {});
    if (!(await page.isHidden('#vfix'))) {
      const was = +(await page.textContent('#total'));
      await tap('#vswap');
      ok(
        +(await page.textContent('#total')) > was,
        'the quick fix helps: ' + was + ' becomes ' + (await page.textContent('#total'))
      );
    }
    const line = page.locator('#verdict .vl button:enabled').first();
    if (await line.count()) {
      await menu(true);
      await line.click();
      ok((await page.locator('#board .hx.on').count()) > 0, 'a line of the verdict lights up its tiles');
    }
    await page.reload();
    await ready();
    ok(await seenV(), 'the verdict is still there after a reload');
    await tap('#seats [data-v="4"]');
    if ((await tiles()) !== 19) await ready();
    await ready();
    ok(!(await seenV()), 'and gone on a new board');

    // Seafarers
    await tap('#boat');
    await ready();
    await tap('#map [data-v="deans"]');
    await ready();
    ok(
      (await tiles()) === 26 &&
        (await page.locator('#board use[href="#turn8"]').count()) === 37 &&
        (await page.getAttribute('#seats [data-v="6"]', 'aria-pressed')) === 'true' &&
        (await page.isDisabled('#seats [data-v="4"]')) &&
        !(await page.locator('#checks .bad').count()),
      'Deans Way from 4 players: goes to 6, 26 tiles and 37 face down, score ' + (await page.textContent('#total'))
    );
    const where = await page.evaluate(() => {
      const mid = l => l.map(x => x.getBoundingClientRect()).map(r => [r.left + r.width / 2, r.top + r.height / 2]),
        all = [...document.querySelectorAll('#board .hx')],
        gold = mid(all.filter(x => +x.dataset.h >= 100)),
        land = mid(all.filter(x => +x.dataset.h < 100));
      return (
        gold[0][0] > Math.max(...land.map(p => p[0])) &&
        Math.abs(gold[0][0] - gold[1][0]) < 2 &&
        gold[0][1] < gold[1][1]
      );
    });
    ok(where, 'the island is on the left, the gold top right and bottom right');
    ok(
      (await page.textContent('#rows')).includes('Mix these 37 face down') &&
        (await page.textContent('#howto')).includes('column'),
      'setup by columns, and what goes into the pile'
    );
    const way = await code(),
      mate = await browser.newPage();
    await mate.goto(site + way);
    await mate.waitForFunction(() => document.body.classList.contains('ready'));
    ok(
      (await mate.evaluate(() => document.getElementById('board').innerHTML)) ===
        (await page.evaluate(() => document.getElementById('board').innerHTML)),
      'a link to Deans Way shows the same map ' + way
    );
    await mate.close();
    await tap('#swap');
    await page.locator('#board [data-h="100"]').click();
    await page.locator('#board [data-h="0"]').click();
    ok(
      (await code()) === way && (await page.textContent('#tip')).startsWith('The gold stays'),
      'the gold cannot be swapped onto the island'
    );
    await page.keyboard.press('Escape');
    await tap('#map [data-v="shores"]');
    await ready();
    await tap('#seats [data-v="4"]');
    await ready();
    await tap('#boat');
    await ready();
    const plain = await code(),
      boat = () => page.getAttribute('#boat', 'aria-pressed'),
      water = () => page.locator('#board use[href="#tile7"]').count(),
      seen = sel => page.evaluate(q => !document.querySelector(q).hidden, sel),
      fits = () =>
        page.evaluate(() => {
          const b = document.getElementById('board').getBoundingClientRect();
          return b.left >= -1 && b.right <= innerWidth + 1 && document.documentElement.scrollWidth <= innerWidth;
        });
    await tap('#boat');
    await ready();
    ok(
      (await boat()) === 'true' && (await tiles()) === 28 && (await water()) === 14 && (await fits()),
      'the boat: big island and 9 small island tiles in 14 sea tiles, score ' + (await page.textContent('#total'))
    );
    ok(/^#b-B/.test(await code()), 'its code ' + (await code()));
    ok(
      (await page.locator('#market button').count()) === 6 &&
        (await page.textContent('#checks')).includes('No 6 or 8 on gold') &&
        (await page.locator('#checks li').count()) === 6 &&
        !(await page.locator('#checks .bad').count()),
      'gold is in the market list, the small islands have their own check, no warnings'
    );
    ok(
      (await page.locator('#rows b').count()) === 8 &&
        (await page.textContent('#rows')).includes('Needs Catan and Seafarers') &&
        (await seen('#voy')) &&
        (await seen('#rowd')) &&
        !(await seen('#rowh')),
      'setup list with 7 rows, no harbor option'
    );
    for (const [seats, land] of [
      ['3', 22],
      ['5', 40],
      ['6', 40]
    ]) {
      await tap(`#seats [data-v="${seats}"]`);
      await ready();
      ok(
        (await tiles()) === land && !(await page.locator('#checks .bad').count()),
        `New Shores for ${seats}: ${land} tiles`
      );
    }
    ok(
      (await page.textContent('#rows')).includes('5-6 player extension of both'),
      'it says which boxes 6 players need'
    );
    await tap('#seats [data-v="4"]');
    await ready();
    const hop = async (a, b) => {
      await page.locator(`#board [data-h="${a}"]`).click();
      await page.locator(`#board [data-h="${b}"]`).click();
    };
    const unlike = async from =>
      page.evaluate(from => {
        const l = [...document.querySelectorAll('#board .hx')].filter(
          x => +x.dataset.h >= from && +x.dataset.h < from + 100
        );
        return [l[0], l.find(x => x.dataset.r !== l[0].dataset.r)].map(x => x.dataset.h);
      }, from);
    let was = await code();
    await tap('#swap');
    await hop(...(await unlike(0)));
    ok((await code()) !== was, 'swapping on the big island');
    was = await code();
    await hop(...(await unlike(100)));
    ok((await code()) !== was, 'swapping on the small islands');
    was = await code();
    await hop((await unlike(0))[0], (await unlike(100))[0]);
    ok(
      (await code()) === was && (await page.textContent('#tip')).startsWith('The small islands have their own tiles'),
      'no swapping between them, and it says why'
    );
    await page.keyboard.press('Escape');
    await tap('#market button:nth-child(6)');
    ok((await page.locator('#board.lit .hx.on').count()) === 2, 'gold lights up 2 tiles');
    await tap('#market button:nth-child(6)');

    await tap('#map [data-v="world"]');
    await ready();
    ok(
      (await tiles()) === 23 && (await water()) === 21 && /^#b-F/.test(await code()) && (await fits()),
      'New World: 23 tiles in 19 sea tiles and the 2 on the frame, score ' + (await page.textContent('#total'))
    );
    ok(
      !(await seen('#rowd')) &&
        !(await seen('#rowh')) &&
        (await page.textContent('#mapsay')).includes('12 points') &&
        !(await page.locator('#checks .bad').count()),
      'no desert option there, no warnings'
    );
    await tap('#pins');
    ok((await page.locator('#pinlayer > g').count()) === 8, 'first spots on random islands');
    await tap('#pins');
    await tap('#seats [data-v="6"]');
    await ready();
    ok((await tiles()) === 42 && (await water()) === 23, 'New World for 6: 42 tiles');
    const voyage = await code(),
      crew = await browser.newPage();
    await crew.goto(site + voyage);
    await crew.waitForFunction(() => document.body.classList.contains('ready'));
    ok(
      (await crew.evaluate(() => document.querySelectorAll('#board .hx').length)) === 42 &&
        (await crew.getAttribute('#boat', 'aria-pressed')) === 'true' &&
        (await crew.evaluate(() => document.getElementById('board').innerHTML)) ===
          (await page.evaluate(() => document.getElementById('board').innerHTML)),
      'a link to a Seafarers board shows exactly the same map'
    );
    await crew.close();
    await tap('#level [data-v="10"]');
    await ready();
    ok(
      (await lit()) === 'Hard' && (await tiles()) === 42 && !(await page.locator('#checks .bad').count()),
      'Hard on the sea, score ' + (await page.textContent('#total'))
    );
    await tap('#crazy');
    await ready();
    ok(
      (await doomed()) && +(await page.textContent('#total')) < 10,
      'crazy mode on the sea, score ' + (await page.textContent('#total'))
    );
    await tap('#crazy');
    await ready();
    await tap('#level [data-v="0"]');
    await ready();
    await page.reload();
    await ready();
    ok((await boat()) === 'true' && (await tiles()) === 42, 'reload keeps the boat and the board');
    await tap('#boat');
    await ready();
    ok(
      (await boat()) === 'false' && (await tiles()) === 30 && !(await seen('#voy')) && (await seen('#rowh')),
      'boat off: a normal board again'
    );
    await tap('#back');
    ok((await boat()) === 'true' && (await tiles()) === 42, 'going back to a Seafarers board turns the boat on again');
    await tap('#boat');
    await ready();
    await tap('#seats [data-v="4"]');
    await ready();
    ok((await tiles()) === 19 && (await code()) !== plain, 'and off, back to 4 players');

    const now = await code();
    await tap('#copy');
    const link = await page.evaluate(() => navigator.clipboard.readText());
    ok(link === site + now && (await page.textContent('#msg')).startsWith('Link copied'), 'copied link ' + link);
    const friend = await browser.newPage();
    await friend.goto(link);
    await friend.waitForFunction(() => document.body.classList.contains('ready'));
    ok((await friend.evaluate(() => location.hash)) === now, 'the link opens the same board for someone else');
    await friend.close();
    await tap('#go');
    await ready();
    await menu(true);
    await page.fill('#code', link);
    await tap('#load');
    ok((await code()) === now, 'a pasted link loads');
    await menu(true);
    await page.fill('#code', first.slice(3).toLowerCase());
    await tap('#load');
    ok((await code()) === first, 'a typed code loads');
    await menu(true);
    await page.fill('#code', 'HELLO');
    await tap('#load');
    ok((await page.textContent('#msg')).includes('typo'), 'a wrong code is refused');

    await page.evaluate(() => (navigator.canShare = undefined));
    const [file] = await Promise.all([page.waitForEvent('download'), tap('#save')]);
    const png = fs.readFileSync(await file.path());
    ok(
      /^catan-board-.*\.png$/.test(file.suggestedFilename()) && png.length > 2e5 && png.readUInt32BE(16) === 2000,
      `picture ${file.suggestedFilename()}, ${Math.round(png.length / 1024)} KB`
    );

    await page.reload();
    await ready();
    ok((await code()) === first, 'reload keeps the board');
    await page.goto('about:blank');
    await page.goto(site);
    await ready();
    ok((await code()) === first, 'coming back later shows the last board');
    await page.evaluate(() => document.querySelector('summary').scrollIntoView({ block: 'center' }));
    await tap('summary');
    ok((await page.textContent('#formula')).includes('30%'), 'the formula opens');

    // Netlify can add a badge to the bottom right corner of free sites
    const clear = await page.evaluate(() => {
      const f = document.createElement('iframe');
      f.id = 'nl-badge-frame';
      f.style.cssText = 'position:fixed;right:8px;bottom:8px;width:170px;height:36px;border:0;z-index:99999';
      document.body.append(f);
      const b = f.getBoundingClientRect();
      return [...document.querySelectorAll('.bar button')].every(x => {
        const r = x.getBoundingClientRect();
        return r.right <= b.left || r.bottom <= b.top;
      });
    });
    ok(clear, 'the main buttons stay clear of a Netlify badge');
    ok(!errors.length, 'no script errors ' + errors.join(' | '));
    await context.close();
  }

  const heads = await (await fetch(site)).text();
  for (const f of ['icon.svg', 'icon-180.png', 'icon-192.png', 'share.jpg', 'site.webmanifest'])
    ok(heads.includes('/' + f) && (await fetch(site + f)).ok, f + ' is there');
  await browser.close();
  server.close();
  console.log(fails ? `${fails} FAILED` : 'all passed');
  process.exit(fails ? 1 : 0);
})();
