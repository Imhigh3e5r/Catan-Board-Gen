/* Reads a photo of a board: finds the number tokens, fits the grid of tiles through them, straightens it out, then tells tiles
   by their color and numbers with a small neural network. Everything runs in the browser, the photo is never sent anywhere.
   Pure functions, no DOM. A picture is { data: RGBA bytes, width, height }. A grid is a list of 9 numbers (a homography) that turns
   places on the flat board into pixels. On the flat board two neighboring tiles are 2 apart. */
function makeScan(NET) {
  'use strict';
  const NUMS = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12],
    H3 = Math.sqrt(3);
  const flat = c => [c.X, c.Y / H3]; // from the engine's half steps to the flat board
  const via = (m, x, y) => {
    const w = m[6] * x + m[7] * y + m[8];
    return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
  };
  const times = (a, b) => {
    const c = [];
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) c.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]);
    return c;
  };
  // the grid that takes every place in `from` as close as possible to its pixel in `to`, null when the points do not work
  function fit(from, to) {
    const norm = l => {
        const mx = l.reduce((s, p) => s + p[0], 0) / l.length,
          my = l.reduce((s, p) => s + p[1], 0) / l.length,
          d = l.reduce((s, p) => s + Math.hypot(p[0] - mx, p[1] - my), 0) / l.length || 1;
        return [mx, my, 1.414 / d];
      },
      [ax, ay, as] = norm(from),
      [bx, by, bs] = norm(to),
      A = Array.from({ length: 8 }, () => new Float64Array(9));
    from.forEach(([x0, y0], i) => {
      const x = (x0 - ax) * as,
        y = (y0 - ay) * as,
        u = (to[i][0] - bx) * bs,
        v = (to[i][1] - by) * bs;
      for (const r of [
        [x, y, 1, 0, 0, 0, -u * x, -u * y, u],
        [0, 0, 0, x, y, 1, -v * x, -v * y, v]
      ])
        for (let a = 0; a < 8; a++) if (r[a]) for (let b = 0; b < 9; b++) A[a][b] += r[a] * r[b];
    });
    for (let i = 0; i < 8; i++) {
      let p = i;
      for (let r = i + 1; r < 8; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      if (Math.abs(A[p][i]) < 1e-10) return null;
      [A[i], A[p]] = [A[p], A[i]];
      for (let r = 0; r < 8; r++)
        if (r !== i) {
          const f = A[r][i] / A[i][i];
          if (f) for (let c = i; c < 9; c++) A[r][c] -= f * A[i][c];
        }
    }
    const h = A.map((r, i) => r[8] / r[i]).concat(1);
    return times(times([1 / bs, 0, bx, 0, 1 / bs, by, 0, 0, 1], h), [as, 0, -as * ax, 0, as, -as * ay, 0, 0, 1]);
  }

  /* ---------- step 1: spots that could be number tokens: small round things, lighter and less colorful than what is around them ---------- */
  function tokens(pic) {
    const { data, width: W, height: H } = pic,
      I = new Float64Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) {
      let row = 0;
      for (let x = 0; x < W; x++) {
        const p = (y * W + x) * 4,
          r = data[p],
          g = data[p + 1],
          b = data[p + 2],
          hi = Math.max(r, g, b),
          lo = Math.min(r, g, b);
        row += 0.35 * hi + 0.65 * lo; // pale and bright counts most
        I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row;
      }
    }
    const mean = (x, y, r) => {
      const x0 = Math.max(0, Math.round(x - r)),
        x1 = Math.min(W, Math.round(x + r)),
        y0 = Math.max(0, Math.round(y - r)),
        y1 = Math.min(H, Math.round(y + r)),
        n = (x1 - x0) * (y1 - y0);
      return n > 0
        ? [(I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0]) / n, n]
        : [0, 0];
    };
    const found = [];
    for (let r = Math.max(3, Math.max(W, H) * 0.007); r < Math.max(W, H) * 0.075; r *= 1.27) {
      const step = Math.max(1, Math.round(r / 4)),
        gw = Math.floor(W / step),
        gh = Math.floor(H / step),
        S = new Float32Array(gw * gh);
      for (let j = 0; j < gh; j++)
        for (let i = 0; i < gw; i++) {
          const [a, na] = mean(i * step, j * step, r * 0.8),
            [b, nb] = mean(i * step, j * step, r * 1.5),
            // the ring on its four sides: a token is lighter than all of them, a line or an edge is not
            d = r * 1.25,
            side = Math.max(
              mean(i * step - d, j * step, r * 0.28)[0],
              mean(i * step + d, j * step, r * 0.28)[0],
              mean(i * step, j * step - d, r * 0.28)[0],
              mean(i * step, j * step + d, r * 0.28)[0]
            ),
            ring = nb > na ? (b * nb - a * na) / (nb - na) : a;
          S[j * gw + i] = (a - ring + 0.6 * Math.min(a - side, a - ring)) / (ring + 40);
        }
      for (let j = 2; j < gh - 2; j++)
        for (let i = 2; i < gw - 2; i++) {
          const s = S[j * gw + i];
          if (s < 0.09) continue;
          let top = true;
          for (let b = -2; b <= 2 && top; b++)
            for (let a = -2; a <= 2; a++) if (S[(j + b) * gw + i + a] > s) top = false;
          if (top) found.push({ x: i * step, y: j * step, r, s });
        }
    }
    found.sort((a, b) => b.s - a.s);
    const keep = [];
    for (const t of found) {
      if (keep.every(k => Math.hypot(k.x - t.x, k.y - t.y) > 0.9 * Math.max(k.r, t.r))) keep.push(t);
      if (keep.length > 220) break;
    }
    return keep;
  }

  /* ---------- step 2: the grid. Three tokens next to each other suggest one, the best is the one that most other tokens agree with ---------- */
  const spin = k => {
    const a = (k * Math.PI) / 3;
    return [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
  };
  const near = (list, x, y, d) => {
    let best = null;
    for (const t of list) {
      const e = Math.hypot(t.x - x, t.y - y);
      if (e < d) {
        d = e;
        best = t;
      }
    }
    return best;
  };
  const AROUND = [];
  for (let r = -10; r <= 10; r++)
    for (let q = -14; q <= 14; q++)
      if (Math.abs(2 * q + r) <= 22) AROUND.push([2 * q + r, r * H3, Math.hypot(2 * q + r, r * H3)]);
  AROUND.sort((a, b) => a[2] - b[2]);
  // tokens that sit where the grid expects one: [flat place, token]
  function agree(list, m, places, slack = 0.52) {
    const out = [],
      used = new Set();
    for (const p of places) {
      const [x, y] = via(m, p[0], p[1]),
        [x1, y1] = via(m, p[0] + 2, p[1]),
        [x2, y2] = via(m, p[0] + 1, p[1] + H3),
        gap = Math.min(Math.hypot(x1 - x, y1 - y), Math.hypot(x2 - x, y2 - y));
      if (!(gap > 8)) continue;
      const t = near(list, x, y, (gap * slack) / 2);
      if (t && !used.has(t) && t.r / gap > 0.09 && t.r / gap < 0.28) {
        used.add(t);
        out.push([p, t, t.r / gap]);
      }
    }
    // all tokens are the same size: throw out what does not match the rest
    const size = out.map(o => o[2]).sort((a, b) => a - b)[out.length >> 1];
    return out.filter(o => o[2] / size < 1.4 && size / o[2] < 1.4);
  }
  const refit = pairs =>
    fit(
      pairs.map(p => p[0]),
      pairs.map(p => [p[1].x, p[1].y])
    );
  // how far the tokens lie from the middle of their tiles, 1 = one tile. Boards that are really there stay under 0.07,
  // grids that only seem to fit something are above 0.1
  const TIGHT = 0.085;
  const loose = (grid, spots, list) => {
    const hits = agree(list, grid, spots);
    return hits.length
      ? hits.reduce((s, [p, t, r]) => {
          const [x, y] = via(grid, p[0], p[1]);
          return s + (Math.hypot(t.x - x, t.y - y) * r) / t.r;
        }, 0) / hits.length
      : 1;
  };
  // cells: the tiles of the board, { X, Y }. Gives { grid, hits, sure } or null
  function findGrid(pic, cells, list = tokens(pic)) {
    const ideas = [],
      top = list.slice(0, 90);
    for (const a of top) {
      const by = top
        .filter(t => t !== a && t.r / a.r < 1.7 && a.r / t.r < 1.7)
        .map(t => ({ t, x: t.x - a.x, y: t.y - a.y, d: Math.hypot(t.x - a.x, t.y - a.y) }))
        .filter(t => a.r / t.d > 0.08 && a.r / t.d < 0.33)
        .sort((x, y) => x.d - y.d)
        .slice(0, 9);
      for (const b of by)
        for (const c of by) {
          const cross = b.x * c.y - b.y * c.x;
          if (
            cross < 0.45 * b.d * c.d ||
            b.x * c.x + b.y * c.y < -0.1 * b.d * c.d ||
            b.d / c.d > 1.9 ||
            c.d / b.d > 1.9
          )
            continue;
          const m = [b.x / 2, (c.x - b.x / 2) / H3, a.x, b.y / 2, (c.y - b.y / 2) / H3, a.y, 0, 0, 1],
            n = agree(list, m, AROUND.slice(0, 19), 0.6);
          if (n.length > 6) ideas.push({ m, n: n.reduce((s, p) => s + 0.6 + Math.min(0.8, 1.6 * p[1].s), 0) });
        }
    }
    ideas.sort((x, y) => y.n - x.n);
    const spots = cells.map(flat),
      inside = new Map(spots.map(p => [Math.round(p[0]) + ',' + Math.round(p[1] / H3), 1]));
    let best = null;
    for (const idea of ideas.slice(0, 40)) {
      let m = idea.m,
        hits = agree(list, m, AROUND.slice(0, 19), 0.6);
      for (const reach of [19, 37, 61, 91, 169, 169]) {
        const g = hits.length > 3 && refit(hits);
        if (!g) break;
        const h = agree(list, g, AROUND.slice(0, reach));
        if (h.length < hits.length - 2) break;
        m = g;
        hits = h;
      }
      if (hits.length < 6) continue;
      // which of the matched places are the board? try every shift and turn
      const row = hits.map(([p, t]) => [p, t]);
      for (let k = 0; k < 6; k++) {
        const s = spin(k),
          turned = row.map(([p, t]) => [via(s, p[0], p[1]), t]),
          tried = new Set();
        for (const [p] of turned)
          for (const c of spots) {
            const dx = c[0] - p[0],
              dy = c[1] - p[1],
              key = Math.round(dx) + ',' + Math.round(dy / H3);
            if (tried.has(key)) continue;
            tried.add(key);
            const on = turned.filter(([q]) => inside.has(Math.round(q[0] + dx) + ',' + Math.round((q[1] + dy) / H3))),
              score =
                on.reduce((s, q) => s + 0.6 + Math.min(0.8, 1.6 * q[1].s), 0) - 0.35 * (turned.length - on.length);
            if (best && score < best.score - 0.8) continue;
            const g = refit(on.map(([q, t]) => [[q[0] + dx, q[1] + dy], t]));
            if (!g) continue;
            const [x0, y0] = via(g, 0, 0),
              [x1, y1] = via(g, 0, -2),
              tilt = Math.abs(Math.atan2(x1 - x0, y0 - y1)), // how far from upright it lies in the photo
              cut = spots.filter(q => {
                const [x, y] = via(g, q[0], q[1]);
                return x < 0 || y < 0 || x > pic.width || y > pic.height;
              }).length,
              total = score - 0.25 * tilt - cut;
            if (!best || total > best.score) best = { grid: g, hits: on.length, score: total };
          }
      }
    }
    if (best) best.sure = best.hits >= cells.length * 0.5 && loose(best.grid, spots, list) < TIGHT;
    return best;
  }
  // after somebody moved the corners by hand: let the tokens pull the grid into place, if enough of them agree
  function snap(pic, grid, cells, list = tokens(pic)) {
    const spots = cells.map(flat);
    let m = grid,
      hits = [];
    for (let i = 0; i < 4; i++) {
      hits = agree(list, m, spots, 0.6);
      if (hits.length < Math.max(7, cells.length * 0.4)) return i ? { grid: m, hits: hits.length } : null;
      m = refit(hits) || m;
    }
    if (loose(m, spots, list) > TIGHT) return null;
    // only a nudge: never carry the grid off to somewhere else
    for (const [x, y] of spots) {
      const a = via(grid, x, y),
        b = via(m, x, y),
        c = via(m, x + 2, y);
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.6 * Math.hypot(c[0] - b[0], c[1] - b[1])) return null;
    }
    return { grid: m, hits: hits.length };
  }

  /* ---------- step 3: look at one place on the flat board ---------- */
  function peek(pic, m, cx, cy, size, span, sub = 2) {
    // a straightened square, `span` wide on the flat board, size x size, RGB
    const { data, width: W, height: H } = pic,
      out = new Float32Array(size * size * 3),
      n = size * sub;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const [x, y] = via(m, cx + ((i + 0.5) / n - 0.5) * span, cy + ((j + 0.5) / n - 0.5) * span),
          u = Math.max(0, Math.min(W - 1.001, x - 0.5)),
          v = Math.max(0, Math.min(H - 1.001, y - 0.5)),
          a = u | 0,
          b = v | 0,
          fx = u - a,
          fy = v - b,
          p = (b * W + a) * 4,
          o = (((j / sub) | 0) * size + ((i / sub) | 0)) * 3;
        for (let c = 0; c < 3; c++)
          out[o + c] +=
            ((data[p + c] * (1 - fx) + data[p + 4 + c] * fx) * (1 - fy) +
              (data[p + W * 4 + c] * (1 - fx) + data[p + W * 4 + 4 + c] * fx) * fy) /
            (sub * sub);
      }
    return out;
  }

  /* ---------- the number reader: three small layers of filters, trained on 320,000 made-up tokens ---------- */
  const conv = (x, ci, s, k, w, at, co) => {
    // filters, then keep the strongest answer of every 2 x 2 block
    const y = new Float32Array(s * s),
      h = s / 2,
      out = new Float32Array(co * h * h),
      p = k >> 1;
    for (let o = 0; o < co; o++) {
      const base = at + o * (ci * k * k + 1);
      y.fill(w[base + ci * k * k]);
      for (let c = 0; c < ci; c++)
        for (let a = 0; a < k; a++)
          for (let d = 0; d < k; d++) {
            const v = w[base + c * k * k + a * k + d],
              dy = a - p,
              dx = d - p,
              y0 = Math.max(0, -dy),
              y1 = Math.min(s, s - dy),
              x0 = Math.max(0, -dx),
              x1 = Math.min(s, s - dx);
            for (let r = y0; r < y1; r++) {
              const q = r * s,
                z = c * s * s + (r + dy) * s + dx;
              for (let t = x0; t < x1; t++) y[q + t] += v * x[z + t];
            }
          }
      for (let r = 0; r < h; r++)
        for (let t = 0; t < h; t++) {
          const b = 2 * r * s + 2 * t;
          out[o * h * h + r * h + t] = Math.max(0, y[b], y[b + 1], y[b + s], y[b + s + 1]);
        }
    }
    return out;
  };
  const LAYERS = [
    [2, 32, 5, 12],
    [12, 16, 5, 24],
    [24, 8, 3, 32]
  ];
  let weights = null;
  function unpack() {
    // one byte per weight, with a scale for every filter
    const bytes = Uint8Array.from(atob(NET.w), c => c.charCodeAt(0)),
      w = new Float32Array(bytes.length);
    let at = 0;
    for (const [n, s] of NET.s) for (let i = 0; i < n; i++, at++) w[at] = (bytes[at] - 128) * s;
    return w;
  }
  function brain(x) {
    const w = weights || (weights = unpack());
    let at = 0;
    for (const [ci, s, k, co] of LAYERS) {
      x = conv(x, ci, s, k, w, at, co);
      at += co * (ci * k * k + 1);
    }
    const full = (n, cut) => {
      const y = new Float32Array(n),
        m = x.length;
      for (let i = 0; i < n; i++) {
        let v = w[at + m];
        for (let j = 0; j < m; j++) v += w[at + j] * x[j];
        at += m + 1;
        y[i] = cut ? Math.max(0, v) : v;
      }
      x = y;
    };
    full(48, true);
    full(11);
    const hi = Math.max(...x),
      e = Array.from(x, v => Math.exp(v - hi)),
      z = e.reduce((a, b) => a + b);
    return e.map(v => v / z);
  }
  function digest(rgb) {
    // 32 x 32 colors -> how dark and how red, compared with the paper of the token. Same sums as in the training
    const n = 1024,
      L = new Float32Array(n),
      red = new Float32Array(n),
      inside = [],
      rin = [];
    for (let i = 0; i < n; i++) L[i] = rgb[i * 3] * 0.299 + rgb[i * 3 + 1] * 0.587 + rgb[i * 3 + 2] * 0.114;
    for (let i = 0; i < n; i++) if (((i & 31) - 15.5) ** 2 + ((i >> 5) - 15.5) ** 2 < 156.25) inside.push(i);
    const white = inside.map(i => L[i]).sort((a, b) => a - b)[Math.floor(inside.length * 0.8)] + 1e-3;
    for (let i = 0; i < n; i++) red[i] = (rgb[i * 3] - (rgb[i * 3 + 1] + rgb[i * 3 + 2]) / 2) / white;
    for (const i of inside) rin.push(red[i]);
    const mid = rin.sort((a, b) => a - b)[rin.length >> 1],
      out = new Float32Array(2 * n);
    for (let i = 0; i < n; i++) {
      out[i] = Math.min(1, Math.max(0, 1 - L[i] / white));
      out[n + i] = Math.min(1, Math.max(0, (red[i] - mid) * 1.6));
    }
    return out;
  }

  // where on a tile is the token? tokens are never laid down perfectly
  function locate(pic, m, cx, cy) {
    const N = 48,
      SPAN = 2.1,
      rgb = peek(pic, m, cx, cy, N, SPAN, 2),
      v = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) {
      const [r, g, b] = [rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]];
      v[i] = 0.4 * Math.max(r, g, b) + 0.6 * Math.min(r, g, b);
    }
    const u = N / SPAN,
      out = [];
    for (const r of [0.25, 0.29, 0.33, 0.38, 0.43])
      for (let y = -0.4; y <= 0.41; y += 0.05)
        for (let x = -0.4; x <= 0.41; x += 0.05) {
          const px = N / 2 + x * u,
            py = N / 2 + y * u,
            R = r * u * 1.5,
            rim = [],
            ring = [];
          for (let k = 0; k < 24; k++) {
            const c = Math.cos((k * Math.PI) / 12),
              s = Math.sin((k * Math.PI) / 12),
              at = d => v[Math.round(py + s * d * r * u - 0.5) * N + Math.round(px + c * d * r * u - 0.5)] || 0;
            rim.push((at(0.8) + at(0.9)) / 2);
            ring.push((at(1.15) + at(1.3)) / 2);
          }
          rim.sort((a, b) => a - b);
          ring.sort((a, b) => a - b);
          // the paper along the rim is even and lighter than all around it
          const s = (rim[6] + rim[12] - ring[12] - ring[17]) / (rim[12] + 30) - 0.12 * Math.hypot(x, y);
          if (R) out.push({ x: cx + x, y: cy + y, r, s });
        }
    out.sort((a, b) => b.s - a.s);
    const keep = [];
    for (const t of out) {
      if (keep.every(k => Math.hypot(k.x - t.x, k.y - t.y) > 0.13 || Math.abs(k.r - t.r) > 0.06)) keep.push(t);
      if (keep.length === 3) break;
    }
    return keep;
  }
  function readToken(pic, m, cx, cy) {
    const odds = new Array(11).fill(0);
    let sum = 0,
      best = null;
    for (const t of locate(pic, m, cx, cy)) {
      const p = new Array(11).fill(0),
        looks = [0.94, 1.06];
      for (const z of looks) {
        const x = digest(peek(pic, m, t.x, t.y, 32, t.r * 2 * 1.23 * z, 3));
        brain(x).forEach((v, i) => (p[i] += v / looks.length));
      }
      const w = Math.exp(6 * t.s) * (1.02 - p[10]);
      p.forEach((v, i) => (odds[i] += w * v));
      sum += w;
      if (!best || w > best.w) best = { ...t, w, sure: Math.max(...p.slice(0, 10)) };
    }
    return { odds: odds.map(v => v / sum), at: best };
  }

  /* ---------- step 4: the color of a tile ---------- */
  const lab = (r, g, b) => {
    const f = v => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 0.13793),
      l = v => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4),
      R = l(r),
      G = l(g),
      B = l(b),
      y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
    return [
      116 * y - 16,
      500 * (f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.9505) - y),
      200 * (y - f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.089))
    ];
  };
  const middle = l => l.sort((a, b) => a - b)[l.length >> 1];
  const PAPER = [236, 222, 184]; // what the paper of a token looks like in neutral light
  function paper(pic, m, seen) {
    // the color the light gives to the paper of the tokens: takes out yellow lamps and blue screens
    const c = [[], [], []];
    for (const t of seen) {
      if (!t.at || t.odds[10] > 0.6) continue;
      const rgb = peek(pic, m, t.at.x, t.at.y, 12, t.at.r * 1.5, 1),
        l = [];
      for (let i = 0; i < 144; i++) l.push([rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]]);
      l.sort((a, b) => a[1] - b[1]);
      l[100].forEach((v, k) => c[k].push(v));
    }
    if (c[0].length < 4) return [1, 1, 1];
    return c.map((l, k) => Math.min(4, PAPER[k] / Math.max(20, middle(l))));
  }
  function ground(pic, m, cx, cy, gain, at) {
    const N = 26,
      rgb = peek(pic, m, cx, cy, N, 2, 2),
      l = [[], [], []];
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const x = ((i + 0.5) / N - 0.5) * 2,
          y = ((j + 0.5) / N - 0.5) * 2;
        if (Math.max(Math.abs(x), Math.abs(x) / 2 + (Math.abs(y) * H3) / 2) > 0.7) continue; // without the sandy rim
        if (at && Math.hypot(cx + x - at.x, cy + y - at.y) < at.r * 1.3) continue;
        const o = (j * N + i) * 3;
        lab(...[0, 1, 2].map(k => Math.min(255, rgb[o + k] * gain[k]))).forEach((v, k) => l[k].push(v));
      }
    const spread = l[0].slice().sort((a, b) => a - b);
    return [...l.map(middle), (spread[(spread.length * 0.85) | 0] - spread[(spread.length * 0.15) | 0]) / 2];
  }
  // wood, brick, sheep, wheat, ore, desert, gold: lightness, green-red, blue-yellow, how patchy
  const LOOKS = [
    [36, -10, 14, 8],
    [48, 15, 25, 9],
    [60, -17, 32, 5],
    [68, 5, 46, 9],
    [50, 0, 1, 12],
    [76, 2, 28, 5]
  ];
  const TELL = [13, 7, 9, 9]; // how much each of the four may differ

  // hand out the cards so that the total cost is lowest (Hungarian method). cost[i][j], at least as many columns as rows
  function assign(cost) {
    const n = cost.length,
      m = cost[0].length,
      u = new Float64Array(n + 1),
      v = new Float64Array(m + 1),
      p = new Int32Array(m + 1),
      way = new Int32Array(m + 1);
    for (let i = 1; i <= n; i++) {
      p[0] = i;
      let j0 = 0;
      const low = new Float64Array(m + 1).fill(1e18),
        used = new Uint8Array(m + 1);
      do {
        used[j0] = 1;
        const i0 = p[j0];
        let d = 1e18,
          j1 = 0;
        for (let j = 1; j <= m; j++)
          if (!used[j]) {
            const c = cost[i0 - 1][j - 1] - u[i0] - v[j];
            if (c < low[j]) {
              low[j] = c;
              way[j] = j0;
            }
            if (low[j] < d) {
              d = low[j];
              j1 = j;
            }
          }
        for (let j = 0; j <= m; j++)
          if (used[j]) {
            u[p[j]] += d;
            v[j] -= d;
          } else low[j] -= d;
        j0 = j1;
      } while (p[j0]);
      while (j0) {
        const j1 = way[j0];
        p[j0] = p[j1];
        j0 = j1;
      }
    }
    const out = new Array(n);
    for (let j = 1; j <= m; j++) if (p[j]) out[p[j] - 1] = j - 1;
    return out;
  }

  // small differences count little, big ones more and more, but one odd value never drowns the rest
  const apart = d => ((d = Math.abs(d)) < 2 ? d * d : 4 * d - 4);

  // the whole board. box: { tiles: how many of each kind, nums: all number tokens } that can be there
  function read(pic, grid, cells, box) {
    const at = cells.map(flat),
      seen = at.map(([x, y]) => readToken(pic, grid, x, y)),
      gain = paper(pic, grid, seen),
      look = at.map(([x, y], i) => ground(pic, grid, x, y, gain, seen[i].odds[10] < 0.75 && seen[i].at)),
      kinds = box.tiles.slice(0, 6).flatMap((n, r) => Array(n).fill(r)),
      bare = i => Math.max(0.02, Math.min(0.98, seen[i].odds[10]));
    let proto = LOOKS.map(p => p.slice()),
      res,
      cost;
    for (let round = 0; round < 8; round++) {
      // sort the tiles, look what the piles have in common, sort again: gets used to other editions and lamps
      cost = look.map((l, i) =>
        proto.map(
          (p, r) =>
            l.reduce((s, v, k) => s + apart((v - p[k]) / TELL[k]) * (k === 3 ? 0.4 : 1), 0) / 2 -
            1.5 * Math.log(r === 5 ? bare(i) : 1 - bare(i))
        )
      );
      res = assign(cost.map(c => kinds.map(r => c[r]))).map(j => kinds[j]);
      proto = LOOKS.map((p, r) => {
        const own = look.filter((_, i) => res[i] === r),
          keep = 1.5 / (1.5 + own.length); // a pile of many tiles knows its own color best
        return own.length ? p.map((v, k) => v * keep + (1 - keep) * middle(own.map(l => l[k]))) : p;
      });
    }
    const land = cells.map((_, i) => i).filter(i => res[i] !== 5),
      num = new Array(cells.length).fill(0),
      pick = assign(land.map(i => box.nums.map(n => -Math.log(seen[i].odds[NUMS.indexOf(n)] + 2e-3))));
    land.forEach((i, k) => (num[i] = box.nums[pick[k]]));
    return {
      res,
      num,
      // how sure: tile by the distance to the next best kind, number by its share of the odds
      sureTile: res.map((r, i) => Math.min(...cost[i].filter((_, k) => k !== r)) - cost[i][r]),
      sureNum: num.map((n, i) => (n ? seen[i].odds[NUMS.indexOf(n)] : 1)),
      cost, // what every kind of tile would cost here, to find the best partner when somebody corrects one
      odds: seen.map(s => s.odds),
      look,
      gain,
      seen
    };
  }
  // the straightened photo, to compare with what was read. view: [left, top, width, height] on the flat board
  function flatten(pic, grid, view, width) {
    const w = Math.round(width),
      h = Math.round((width * view[3]) / view[2]),
      { data, width: W, height: H } = pic,
      out = new Uint8ClampedArray(w * h * 4);
    for (let j = 0, o = 0; j < h; j++)
      for (let i = 0; i < w; i++, o += 4) {
        const [x, y] = via(grid, view[0] + ((i + 0.5) / w) * view[2], view[1] + ((j + 0.5) / h) * view[3]);
        out[o + 3] = 255;
        if (!(x >= 0 && y >= 0 && x < W - 1 && y < H - 1)) {
          out[o] = out[o + 1] = out[o + 2] = 40;
          continue;
        }
        const a = x | 0,
          b = y | 0,
          fx = x - a,
          fy = y - b,
          p = (b * W + a) * 4;
        for (let c = 0; c < 3; c++)
          out[o + c] =
            (data[p + c] * (1 - fx) + data[p + 4 + c] * fx) * (1 - fy) +
            (data[p + W * 4 + c] * (1 - fx) + data[p + W * 4 + 4 + c] * fx) * fy;
      }
    return { data: out, width: w, height: h };
  }
  return { flatten, readToken, NUMS, fit, via, flat, tokens, findGrid, snap, peek, brain, digest, read, assign };
}
if (typeof module !== 'undefined') module.exports = makeScan;
