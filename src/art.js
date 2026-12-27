/* Tile, token, harbor and icon drawings. Returns SVG strings; every colour is explicit so a board can be exported as a picture. */
function makeArt(DIG) {
  const n = v => Math.round(v * 10) / 10;
  // a pine: jagged half outlines, lit on the left, shaded on the right
  function pine(x, base, h, lit, dark, tiers = 4) {
    const top = base - h,
      w = h * 0.27,
      L = [],
      R = [];
    for (let i = 1; i <= tiers; i++) {
      const y = top + (h * 0.9 * i) / tiers,
        r = w * (0.32 + (0.68 * i) / tiers);
      L.push(`L${n(x - r)} ${n(y)}`);
      R.push(`L${n(x + r)} ${n(y)}`);
      if (i < tiers) {
        L.push(`L${n(x - r * 0.5)} ${n(y - h * 0.015)}`);
        R.push(`L${n(x + r * 0.5)} ${n(y - h * 0.015)}`);
      }
    }
    return `<path d="M${n(x)} ${n(base - h * 0.12)}h${n(h * 0.05)}v${n(h * 0.14)}h${n(-h * 0.1)}v${n(-h * 0.14)}z" fill="#3b2a1b"/><path d="M${x} ${n(top)}${L.join('')}L${x} ${n(top + h * 0.88)}z" fill="${lit}"/><path d="M${x} ${n(top)}${R.join('')}L${x} ${n(top + h * 0.88)}z" fill="${dark}"/>`;
  }
  // a wheat ear: paired grains up a stem
  function ear(x, base, h, tilt, a, b, stem) {
    let g = '';
    const k = h * 0.62,
      m = 5;
    for (let i = 0; i < m; i++) {
      const y = -h + (k * (i + 0.9)) / m,
        s = h * 0.085;
      g += `<ellipse cx="${n(-s * 0.95)}" cy="${n(y)}" rx="${n(s * 0.62)}" ry="${n(s * 1.25)}" transform="rotate(-28 ${n(-s * 0.95)} ${n(y)})" fill="${a}"/><ellipse cx="${n(s * 0.95)}" cy="${n(y)}" rx="${n(s * 0.62)}" ry="${n(s * 1.25)}" transform="rotate(28 ${n(s * 0.95)} ${n(y)})" fill="${b}"/>`;
    }
    return `<g transform="translate(${x} ${base}) rotate(${tilt})"><path d="M0 0V${n(-h * 0.8)}" stroke="${stem}" stroke-width="${n(h * 0.035)}" stroke-linecap="round"/>${g}<ellipse cx="0" cy="${n(-h * 0.99)}" rx="${n(h * 0.05)}" ry="${n(h * 0.1)}" fill="${a}"/></g>`;
  }
  function sheep(x, y, s) {
    return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-19 14v20M-7 17v20M13 17v20M24 13v20" stroke="#33352f" stroke-width="6" stroke-linecap="round"/>
      <path d="M-30 12a14 14 0 0 1-3-26a17 17 0 0 1 22-13a19 19 0 0 1 30-1a17 17 0 0 1 22 13a14 14 0 0 1-3 26a16 16 0 0 1-19 9a20 20 0 0 1-30 1a16 16 0 0 1-19-9z" fill="#fffef6"/>
      <path d="M38 11a16 16 0 0 1-19 9a20 20 0 0 1-30 1a16 16 0 0 1-19-9q18 6 36 2t32-3z" fill="#d5dcc3"/>
      <path d="M-44-21q-11-3-13 3q3 6 11 4zM-28-24q8-7 13-1q-2 6-10 5z" fill="#4a4c44"/><path d="M-47-20q11-8 21 0q2 13-4 22q-6 6-13 0q-6-9-4-22z" fill="#33352f"/><circle cx="-41" cy="-11" r="2" fill="#fff"/><circle cx="-32" cy="-11" r="2" fill="#fff"/></g>`;
  }
  // a gold nugget
  const gem = (x, y, s) =>
    `<path d="M${n(x - s)} ${n(y + s * 0.3)}L${n(x - s * 0.6)} ${n(y - s * 0.6)}L${n(x + s * 0.3)} ${n(y - s * 0.8)}L${n(x + s)} ${n(y - s * 0.1)}L${n(x + s * 0.6)} ${n(y + s * 0.7)}H${n(x - s * 0.5)}z" fill="#f5b21a"/><path d="M${n(x - s * 0.6)} ${n(y - s * 0.6)}L${n(x + s * 0.3)} ${n(y - s * 0.8)}L${n(x + s * 0.2)} ${n(y)}L${n(x - s * 0.5)} ${n(y + s * 0.1)}z" fill="#ffe27a"/>`;
  const HEX =
    'M-8.7 -95Q0 -100 8.7 -95L77.9 -55Q86.6 -50 86.6 -40V40Q86.6 50 77.9 55L8.7 95Q0 100 -8.7 95L-77.9 55Q-86.6 50 -86.6 40V-40Q-86.6 -50 -77.9 -55Z';
  const R = c => `<rect x="-90" y="-102" width="180" height="204" fill="${c}"/>`;
  const treeline = (y0, amp, h, a, b, ph) => {
    let s = '';
    for (let i = 0; i < 9; i++) {
      const x = -84 + i * 21,
        y = y0 + Math.sin(i * 1.3 + ph) * amp;
      s += pine(n(x), n(y), n(h * (0.82 + (0.3 * ((i * 7 + 3) % 5)) / 5)), a, b, 3);
    }
    return s;
  };
  const TILE = [
    // wood
    R('#d3e4b4') +
      `<path d="M-90-28Q-56-60-18-44T52-52T90-38V102H-90z" fill="#a4c98d"/><path d="M-90-6Q-50-34-10-22T90-20V102H-90z" fill="#63a070"/>` +
      treeline(-2, 4, 40, '#4b8d62', '#3a7752', 0) +
      `<path d="M-90 2Q0-14 90 4V102H-90z" fill="#2f7350"/>` +
      pine(-2, 20, 96, '#3d8a5c', '#256445', 5) +
      pine(-52, 48, 108, '#2f7a50', '#1a5237', 5) +
      pine(53, 50, 102, '#2f7a50', '#1a5237', 5) +
      `<path d="M-90 38Q-30 24 0 34T90 36V102H-90z" fill="#174a33"/>`,
    // brick: red rock buttes laid in courses
    R('#fbd3a0') +
      `<circle cx="50" cy="-52" r="17" fill="#fff0cf"/><path d="M-90-8h22l8-28h30l8 28h50l9-20h26l9 20h20v110H-90z" fill="#eba873"/>
      <path d="M-58 22L-46-22L-41-22L-37-70H10V22z" fill="#d9673a"/><path d="M10-70H20L25-22L31-22L45 22H10z" fill="#a8421f"/>
      <path d="M-38.500-54H10M-40-38H10M-41.500-22H10M-49.500-6H10M-54 10H10M-22-70V-54M-6-54V-38M-28-54V-38M-18-38V-22M4-38V-22M-34-22V-6M-10-22V-6M-24-6V10M-1-6V10M-44-6V10M-34 10V22M-12 10V22" stroke="#a8421f" stroke-width="3" fill="none"/>
      <path d="M10-54H21.500M10-38H23.500M10-22H25M10-6H36M10 10H41" stroke="#86310f" stroke-width="3" fill="none"/>
      <path d="M48 20L55-20H82L90 20z" fill="#c4562b"/><path d="M70-20H82L90 20H73z" fill="#96381a"/><path d="M-90 16Q-40 4 0 14T90 12V102H-90z" fill="#b34b22"/><path d="M-90 44Q-30 28 20 42T90 38V102H-90z" fill="#8c3414"/>`,
    // sheep
    R('#cfeadf') +
      `<path d="M22-70q4-11 16-8q9-8 17 2q11 0 10 9H24q-9 0-2-3z" fill="#fff" opacity=".85"/><path d="M-90-22Q-50-54-8-36T90-40V102H-90z" fill="#bfdc7c"/><path d="M-90 4Q-40-22 10-6T90-14V102H-90z" fill="#9fca57"/>
      <path d="M-86-6V-24M-68-13V-31M56-10V-28M74-13V-31M-90-15Q-78-20-62-26M-90-8Q-78-13-62-19M50-23Q68-24 90-28M50-16Q68-17 90-21" stroke="#8a6b3f" stroke-width="3.500" fill="none"/>` +
      sheep(62, 2, 0.42) +
      sheep(4, -26, 0.98) +
      `<path d="M-90 30Q-30 8 30 22T90 20V102H-90z" fill="#7db13c"/><path d="M-90 62Q-20 40 40 56T90 54V102H-90z" fill="#64962c"/>`,
    // wheat
    R('#ffe9a8') +
      `<circle cx="0" cy="-22" r="34" fill="#ffc83d"/><path d="M-90-16Q-40-26 0-22T90-18V102H-90z" fill="#f0b935"/>
      <path d="M-4-22L-90 6V22L-2-22zM-1-22L-74 102H-34L0-22zM1-22L34 102H74L2-22zM3-22L90 22V6L5-22z" fill="#d99a22"/>` +
      ear(-44, 60, 118, -9, '#fff0b0', '#e2a52a', '#b97a18') +
      ear(44, 60, 118, 9, '#fff0b0', '#e2a52a', '#b97a18') +
      ear(0, 44, 118, 0, '#fff6cf', '#eab13a', '#b97a18') +
      `<path d="M-90 66Q0 48 90 66V102H-90z" fill="#c98a1b"/>`,
    // ore
    R('#dfe7f2') +
      `<path d="M-90-10L-62-38L-44-22L-20-50L20-14L62-44L90-20V102H-90z" fill="#b3c1d4"/>
      <path d="M8 26L52-60L90 8V60H8z" fill="#76869e"/><path d="M52-60L90 8V60H60L52 20L60-10z" fill="#56657c"/><path d="M52-60L38-32L47-36L52-28L59-36L68-31z" fill="#fff"/>
      <path d="M-84 36L-14-82L62 36z" fill="#8d9db5"/><path d="M-14-82L62 36H2L-10 6L2-20L-12-44z" fill="#5f6f87"/><path d="M-14-82L-40-38L-28-44L-20-32L-10-42L0-32L8-46z" fill="#fff"/><path d="M-14-82L8-46L0-32L-10-42L-12-44z" fill="#cfdaea"/>
      <path d="M-90 24L-58 8L-30 24L0 14L34 26L64 10L90 22V102H-90z" fill="#46546a"/><path d="M-90 52L-40 36L0 48L48 36L90 50V102H-90z" fill="#333f52"/>
      <path d="M-66 30l9-9l9 9l-9 12zM58 28l8-8l8 8l-8 11z" fill="#f2a65a"/><path d="M-57 21l9 9l-9 12zM66 20l8 8l-8 11z" fill="#c26f2a"/>`,
    // desert
    R('#fbe8bd') +
      `<circle cx="34" cy="-46" r="21" fill="#f6a93b"/><path d="M-90-6h18l7-20h26l7 20h70l6-13h20l6 13h20v108H-90z" fill="#eccb8d"/><path d="M-90 12Q-30-22 24 6T90 0V102H-90z" fill="#e6bd74"/><path d="M-90 40Q-10-4 28 30T90 28V102H-90z" fill="#d3a254"/><path d="M28 30Q-2 14-90 40V102H60Q60 50 28 30z" fill="#deb166"/>
      <path d="M-26 44V-46" stroke="#4d7d4a" stroke-width="17" stroke-linecap="round"/><path d="M-26 14H-46Q-52 14-52 6V-16M-26 0H-8Q-2 0-2-8V-26" stroke="#4d7d4a" stroke-width="12" stroke-linecap="round" fill="none"/><path d="M-30 42V-44M-54 4V-15" stroke="#7bab68" stroke-width="4" stroke-linecap="round" fill="none"/>
      <path d="M-90 70Q-30 44 20 62T90 58V102H-90z" fill="#bd8a3f"/><path d="M34 58q8-8 18-3q9-3 12 6z" fill="#8f6a33"/>`,
    // gold field: a mine in a plum-colored hill, nuggets all over the place
    R('#f6dcec') +
      `<path d="M-90-14L-58-44L-30-28L4-58L40-34L62-50L90-24V102H-90z" fill="#c9a3d1"/>
      <path d="M-90 12L-66-26L-42-60L-14-80L18-76L44-50L68-22L90 8V102H-90z" fill="#80589a"/><path d="M18-76L44-50L68-22L90 8V102H20L34 0L22-40z" fill="#5f3e78"/><path d="M-42-60L-14-80L18-76L8-66L-18-68L-34-52z" fill="#a27cb8"/>
      <path d="M-34 30V-26L-20-50H20L34-26V30z" fill="#2a1638"/><path d="M-34 30V-26L-20-50H20L34-26V30" fill="none" stroke="#d3985a" stroke-width="9" stroke-linejoin="round"/>
      <path d="M-30 6L-24-17L-9-35L4-27L15-39L26-19L30 6z" fill="#f5b21a"/><path d="M-24-17L-9-35L4-27L-6-15zM15-39L26-19L12-16L6-28z" fill="#ffe27a"/>` +
      gem(-66, 22, 13) +
      gem(66, 18, 14) +
      gem(-52, 52, 11) +
      `<path d="M-90 46Q-30 32 20 44T90 40V102H-90z" fill="#472c5a"/>` +
      gem(56, 56, 12) +
      gem(-72, 62, 9) +
      `<path d="M-58-66l3.500 8l8 3.500l-8 3.500l-3.500 8l-3.500-8l-8-3.500l8-3.500zM58-74l2.800 6.200l6.200 2.800l-6.200 2.800l-2.800 6.200l-2.800-6.200l-6.200-2.800l6.200-2.800z" fill="#ffd34d"/>`
  ];
  // small icons, 40 x 40 box centred on 0,0
  const ICON = [
    c => `<path d="M0-19L9-7H5L13 4H8L16 15H3.500V20H-3.500V15H-16L-8 4H-13L-5-7H-9z" fill="${c}"/>`,
    c =>
      `<path d="M-18-13h16v8h-16zM2-13h16v8H2zM-8-3H8v8H-8zM-18-3h7v8h-7zM11-3h7v8h-7zM-18 7h16v8h-16zM2 7h16v8H2z" fill="${c}"/>`,
    c =>
      `<path d="M-13 6a7 7 0 0 1-1-13a8.500 8.500 0 0 1 11-6a9 9 0 0 1 14 1a7.500 7.500 0 0 1 6 11a7 7 0 0 1-6 7v8H7V8H-4v6h-4V8q-3 0-5-2z" fill="${c}"/><path d="M-19-6q5-4 9 0q1 6-2 9q-3 2-5 0q-3-4-2-9z" fill="${c}" stroke="#0003" stroke-width="1"/>`,
    c =>
      `<path d="M-1.500 19V-6h3v25z" fill="${c}"/><ellipse cy="-15" rx="3.200" ry="5.500" fill="${c}"/>` +
      [-8, -0.5, 7]
        .map(
          y =>
            `<ellipse cx="-6" cy="${y}" rx="3.200" ry="6" transform="rotate(-32 -6 ${y})" fill="${c}"/><ellipse cx="6" cy="${y}" rx="3.200" ry="6" transform="rotate(32 6 ${y})" fill="${c}"/>`
        )
        .join(''),
    c =>
      `<path d="M-20 15L-5-15L1-5L6-11L20 15z" fill="${c}"/><path d="M-5-15L-10.500-4L-7-5.500L-4-2L-1-5.500L1-5z" fill="#fff" opacity=".85"/>`,
    null,
    c => `<path d="M-9-14H9L13-1H-13zM-17 1H-2L1 14H-21zM2 1H17L21 14H4z" fill="${c}"/>`
  ];
  const INK = ['#1f6b47', '#bf4d26', '#84b944', '#efb02f', '#5f6f88', '#d9b36c', '#6b4585'];
  const ON = ['#ffffff', '#ffffff', '#1a3309', '#3d2900', '#ffffff', '#3d2900', '#ffd95c']; // readable on top of INK
  // vector numerals, centred on x
  function text(str, size, fill, x = 0, y = 0) {
    const k = size / 100;
    let w = 0,
      p = '';
    for (const ch of str) {
      const [adv, d] = DIG[ch];
      p += `<path transform="translate(${n(w)})" d="${d}"/>`;
      w += adv;
    }
    return `<g transform="translate(${n(x - (w * k) / 2)} ${n(y + 35 * k)}) scale(${k})" fill="${fill}">${p}</g>`;
  }
  function token(num, pips, y = 32) {
    const red = pips === 5,
      c = red ? '#c9211b' : '#1c2b30';
    let dots = '';
    for (let i = 0; i < pips; i++)
      dots += `<circle cx="${n((i - (pips - 1) / 2) * 11)}" cy="${y + 28}" r="4.200" fill="${c}"/>`;
    return `<g class="tok"><circle cx="2" cy="${y + 5}" r="45" fill="#0a1f22" opacity=".35"/><circle cy="${y}" r="45" fill="#fffaf0"/><circle cy="${y}" r="41.500" fill="none" stroke="${red ? '#e9a79b' : '#d9d2bd'}" stroke-width="1.800"/>${text(String(num), 59, c, 0, y - 6)}${dots}</g>`;
  }
  return { HEX, TILE, ICON, INK, ON, text, token };
}
if (typeof module !== 'undefined') module.exports = makeArt;
