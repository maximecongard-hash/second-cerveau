// Les décors du fond d'écran : quatre dessinés, un en couleurs seules, deux en 3D (dessin seul, sans état de l'app).
// t = état de la semaine, de 0 (mauvaise) à 1 (bonne). T = temps en secondes.
// V = zone visible en unités du dessin : largeur w, haut y0, bas y1, repères L (gauche) et R (droite) ; nuit : app en mode sombre.
// Un téléphone fait 390 de large ; le sol utile se termine vers y = 690.
// Chaque décor est une suite de plans : « fix » est gardé en image, « anim » est redessiné à chaque image.

const clamp = v => Math.max(0, Math.min(1, v));
const R = i => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const mod = (a, n) => ((a % n) + n) % n;
const hx = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
// Couleur selon la semaine : mauvaise, moyenne, bonne
function col(bad, mid, good, t) {
  const [p, q, u] = t < .5 ? [bad, mid, t * 2] : [mid, good, (t - .5) * 2];
  const x = hx(p), y = hx(q);
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * u)).join(',')})`;
}
// Combien d'éléments semés (pluie, neige, étoiles) selon la surface visible
const many = (V, n) => Math.round(n * Math.max(1, Math.min(2.4, V.w * (V.y1 - V.y0) / (390 * 760))));

// ---------------------------------------------------------------------------
// Formes
// ---------------------------------------------------------------------------
function shape(c, path, fill) { c.beginPath(); path(c); c.fillStyle = fill; c.fill(); }
const poly = pts => c => { pts.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); };
const disc = (x, y, r) => c => c.arc(x, y, r, 0, 7);
const oval = (x, y, rx, ry, a = 0) => c => c.ellipse(x, y, rx, ry, a, 0, 7);
const box = (x, y, w, h) => c => c.rect(x, y, w, h);
function line(c, pts, color, w) {
  c.strokeStyle = color; c.lineWidth = w; c.lineCap = 'round';
  c.beginPath(); pts.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke();
}
function glow(c, x, y, r, rgb, a) {
  if (a <= 0) return;
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
  c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r);
}
// Relief sur toute la largeur, fermé sous le bas de l'écran
const ridge = (V, y0, amp, seed) => q => {
  q.moveTo(-5, V.y1 + 5);
  for (let x = -5; x <= V.w + 13; x += 13) q.lineTo(x, y0 + Math.sin(x * .011 + seed) * amp + Math.sin(x * .031 + seed * 3) * amp * .45);
  q.lineTo(V.w + 13, V.y1 + 5); q.closePath();
};

// ---------------------------------------------------------------------------
// Ciel et temps
// ---------------------------------------------------------------------------
function sky(c, V, stops) {
  const g = c.createLinearGradient(0, V.y0, 0, 550);
  stops.forEach(([p, color]) => g.addColorStop(p, color));
  c.fillStyle = g; c.fillRect(0, V.y0, V.w, V.y1 - V.y0);
}
function cloud(c, x, y, s, fill, a) {
  c.save(); c.globalAlpha = a;
  shape(c, k => { k.moveTo(x - 46 * s, y); k.arc(x - 26 * s, y, 20 * s, Math.PI, Math.PI * 1.7); k.arc(x, y - 9 * s, 27 * s, Math.PI * 1.15, Math.PI * 1.9); k.arc(x + 28 * s, y, 21 * s, Math.PI * 1.4, 0); k.closePath(); }, fill);
  c.restore();
}
// Nuage clair qui dérive, seulement par beau temps
function fairCloud(c, V, t, T, from, x, y, s, speed, fill = '#ffffff') {
  if (t > from) cloud(c, mod(x + T * speed, V.w + 80) - 40, y, s, fill, Math.min(1, (t - from) * 1.8));
}
function stormSky(c, V, t, T, dark) {
  const n = clamp((.6 - t) / .6); if (!n) return;
  const span = V.w + 250, top = Math.min(0, V.y0);
  for (let i = 0; i < Math.round(14 * Math.max(1, V.w / 390)); i++) {
    const s = 1.3 + R(i + 3) * 1.7, x = mod(R(i) * span * 1.4 + T * (4 + R(i + 1) * 9), span) - 120;
    cloud(c, x, top + 20 + R(i + 2) * (190 - top), s, i % 2 ? dark : '#565e6b', n * .85);
  }
}
function rain(c, V, t, T, max, slant) {
  const n = many(V, clamp((.45 - t) / .45) * max), h = V.y1 - V.y0;
  if (!n) return;
  c.strokeStyle = 'rgba(205,218,235,.5)'; c.lineWidth = 1; c.lineCap = 'butt'; c.beginPath();
  for (let i = 0; i < n; i++) {
    const y = V.y0 + mod(R(i + 40) * h + T * (430 + R(i + 41) * 180), h), x = mod(R(i + 42) * (V.w + 200) - y * slant, V.w + 40) - 20;
    c.moveTo(x, y); c.lineTo(x - 16 * slant, y + 16);
  }
  c.stroke();
}
function lightning(c, V, t, T, x) {
  if (t > .22) return;
  const p = mod(T, 4.5); if (p > .35 || (p > .12 && p < .2)) return;
  c.fillStyle = 'rgba(225,235,255,.24)'; c.fillRect(0, V.y0, V.w, V.y1 - V.y0);
  c.strokeStyle = '#fdfbe6'; c.lineWidth = 2.5; c.beginPath();
  c.moveTo(x, 60); [[-18, 130], [6, 150], [-26, 235], [-8, 240], [-34, 320]].forEach(([dx, y]) => c.lineTo(x + dx, y)); c.stroke();
}
function sunDisc(c, x, y, r, a) {
  if (a <= 0) return;
  c.save(); c.globalAlpha = a; glow(c, x, y, r * 5, '255,226,150', .75);
  shape(c, disc(x, y, r), '#ffe7a3');
  for (let i = 0; i < 12; i++) { const g = i * Math.PI / 6; line(c, [[x + Math.cos(g) * r * 1.35, y + Math.sin(g) * r * 1.35], [x + Math.cos(g) * r * 1.75, y + Math.sin(g) * r * 1.75]], '#ffd873', 2.5); }
  c.restore();
}
function birds(c, V, t, T, color) {
  if (t < .55) return;
  for (let i = 0; i < 4; i++) {
    const x = mod(R(i + 9) * V.w + T * (9 + i * 3), V.w + 60) - 30, y = 120 + R(i + 10) * 110 + Math.sin(T + i) * 4, f = Math.sin(T * 5 + i * 2) * 4;
    line(c, [[x - 9, y - f], [x, y + 2], [x + 9, y - f]], color, 1.8);
  }
}

// ---------------------------------------------------------------------------
// Arbres et feu
// ---------------------------------------------------------------------------
function pine(c, x, y, h, fill, lean = 0) {
  line(c, [[x, y], [x + lean * h * .3, y - h * .2]], '#3b2718', h * .07);
  for (let i = 0; i < 3; i++) {
    const b = y - h * (.14 + i * .24), w = h * (.27 - i * .055), o = lean * h * (.2 + i * .25);
    shape(c, poly([[x - w + o * .7, b], [x + o + lean * h * .15, b - h * .42], [x + w + o * .7, b]]), fill);
  }
}
function deadTree(c, x, y, h) {
  const s = h / 100;
  [[[0, 0], [2, -55], [-3, -100]], [[1, -40], [24, -62], [28, -78]], [[1, -55], [-22, -74], [-24, -90]], [[2, -68], [16, -86]], [[-10, -66], [-28, -68]]]
    .forEach((b, i) => line(c, b.map(([a, d]) => [x + a * s, y + d * s]), '#2b2422', (i ? 3 : 7) * s));
}
function fire(c, x, y, k, t, T) {
  const f = clamp((t - .18) / .82);
  glow(c, x, y - 20, 260 * f, '255,140,45', .6 * f);
  for (let i = 0; i < 9; i++) shape(c, disc(x - 36 * k + i * 9 * k, y + 3, 5 * k), col('#6e6c69', '#736a60', '#83725f', t));
  [-.26, .26].forEach(a => shape(c, q => { q.save(); q.translate(x, y - 5 * k); q.rotate(a); q.rect(-30 * k, -5 * k, 60 * k, 10 * k); q.restore(); }, col('#3a3836', '#4a2f1e', '#6b3a1c', t)));
  if (f) ['#e84f1c', '#ff9a2a', '#ffe27a'].forEach((color, L) => {
    c.save(); c.globalAlpha = .85;
    for (let i = 0; i < 5; i++) {
      const fx = x + (i - 2) * 9 * k * (1 - L * .2), fh = 105 * k * f * (1 - L * .27) * (.65 + .35 * Math.sin(T * (5 + L) + i * 1.9)) * (1 - Math.abs(i - 2) * .14);
      shape(c, q => { q.moveTo(fx - 10 * k, y - 6); q.quadraticCurveTo(fx - 8 * k + Math.sin(T * 3 + i) * 6, y - 6 - fh * .6, fx + Math.sin(T * 4.3 + i) * 6, y - 6 - fh); q.quadraticCurveTo(fx + 9 * k, y - 6 - fh * .45, fx + 10 * k, y - 6); q.closePath(); }, color);
    }
    c.restore();
  });
  for (let i = 0; i < Math.round(f * 45); i++) {
    const p = mod(R(i + 70) + T * (.12 + R(i + 71) * .16), 1);
    c.fillStyle = `rgba(255,190,60,${1 - p})`;
    c.fillRect(x + (R(i + 72) - .5) * 44 * k + Math.sin(T * 2 + i) * p * 30, y - 20 - p * 260 * k, 2.6, 2.6);
  }
  const s = clamp((.45 - t) / .45);
  for (let i = 0; i < Math.round(s * 12); i++) {
    const p = mod(R(i + 80) + T * .09, 1);
    c.fillStyle = `rgba(175,178,184,${.34 * (1 - p)})`;
    c.beginPath(); c.arc(x + p * 75 + Math.sin(T + i) * 8 * p, y - 12 - p * 190, 5 + p * 20, 0, 7); c.fill();
  }
}

// ---------------------------------------------------------------------------
// Bivouac
// ---------------------------------------------------------------------------
function tent(c, x, y, t) {
  if (t > .28) {
    shape(c, poly([[x - 62, y], [x, y - 82], [x + 62, y]]), col('#6b6a66', '#b1613a', '#f0642f', t));
    shape(c, poly([[x, y - 82], [x + 62, y], [x + 24, y]]), col('#55544f', '#8f4a2c', '#c4441f', t));
    glow(c, x - 4, y - 24, 58, '255,210,110', clamp((t - .5) * 1.6));
    shape(c, poly([[x - 22, y], [x - 4, y - 56], [x + 14, y]]), col('#22231f', '#5a3320', '#ffd479', t));
  } else { // tente affaissée
    shape(c, q => { q.moveTo(x - 68, y); q.quadraticCurveTo(x - 30, y - 46, x - 8, y - 24); q.quadraticCurveTo(x + 24, y - 30, x + 70, y); q.closePath(); }, '#5d5b56');
    line(c, [[x - 8, y - 24], [x + 14, y - 62]], '#2a2a28', 3);
  }
}
const bivouac = [
  { fix: (c, t, T, V) => {
    sky(c, V, [[0, col('#1b1f29', '#5d6f8d', '#3a3280', t)], [.55, col('#3b414d', '#a9a4b4', '#e4698a', t)], [1, col('#545a63', '#d3c2b0', '#ffc25c', t)]]);
    sunDisc(c, V.R + 5, 390, 34, clamp((t - .45) * 2));
  } },
  { anim: (c, t, T, V) => {
    fairCloud(c, V, t, T, .55, 230, 70, 1, 4, '#ffd3c2');
    fairCloud(c, V, t, T, .55, 370, 130, 1.3, 4, '#ffd3c2');
    stormSky(c, V, t, T, '#1f242d');
  } },
  { fix: (c, t, T, V) => {
    const peak = (x, y, w, fill) => {
      shape(c, poly([[x - w, 520], [x, y], [x + w, 520]]), fill);
      const d = 520 - y;
      shape(c, poly([[x - w * .24, y + d * .24], [x, y], [x + w * .24, y + d * .24], [x + w * .1, y + d * .18], [x, y + d * .28], [x - w * .12, y + d * .18]]), col('#9aa3ae', '#f0f0f0', '#ffd9c8', t));
    };
    for (let x = 0; x < V.w; x += 410) {
      peak(x + 95, 310, 185, col('#2c323d', '#66708a', '#8a5590', t));
      peak(x + 300, 345, 165, col('#262c36', '#59627a', '#6f437c', t));
    }
    shape(c, ridge(V, 505, 16, 2), col('#20262b', '#40584f', '#3f3a5e', t));
    for (let i = 0; i * 27 < V.w + 20; i++) pine(c, i * 27 + R(i) * 14 - 8, 525 + R(i + 1) * 16, 36 + R(i + 2) * 30, col('#14191b', '#2c473a', '#2a2a48', t));
    shape(c, ridge(V, 560, 7, 4), col('#2b2c2b', '#5f6a46', '#6e5a3a', t));
    tent(c, V.L, 645, t);
  } },
  { anim: (c, t, T, V) => {
    birds(c, V, t, T, '#2b1c3a');
    if (t <= .28) line(c, [[V.L + 40, 631], [V.L + 88, 609 + Math.sin(T * 8) * 9]], '#77746c', 5); // toile qui claque
    fire(c, V.R, 648, 1.15, t, T);
    rain(c, V, t, T, 300, .35);
    lightning(c, V, t, T, V.R + 40);
  } }
];

// ---------------------------------------------------------------------------
// Bord de mer : le phare est à V.R, le bateau et la plage à V.L
// ---------------------------------------------------------------------------
const LAMP_Y = 352;
function wave(c, V, T, y0, amp, fill, speed, foam) {
  const yAt = x => y0 + Math.sin(x * .025 + T * speed) * amp + Math.sin(x * .061 - T * speed * 1.4) * amp * .4;
  shape(c, q => { q.moveTo(-5, V.y1 + 5); for (let x = -5; x <= V.w + 8; x += 7) q.lineTo(x, yAt(x)); q.lineTo(V.w + 8, V.y1 + 5); q.closePath(); }, fill);
  if (!foam) return;
  c.strokeStyle = `rgba(235,242,246,${foam})`; c.lineWidth = 3; c.beginPath();
  let pen = false;
  for (let x = -5; x <= V.w + 8; x += 5) {
    const top = Math.sin(x * .025 + T * speed) < -.45;
    if (top) pen ? c.lineTo(x, yAt(x) + 1) : c.moveTo(x, yAt(x) + 1);
    pen = top;
  }
  c.stroke();
}
function beach(c, V, t) {
  const x = V.L - 40;
  c.save(); c.globalAlpha = clamp((t - .5) * 4);
  const shore = q => { q.moveTo(-5, 610); q.bezierCurveTo(V.w * .23, 590, V.w * .41, 660, V.w + 5, 650); };
  shape(c, q => { shore(q); q.lineTo(V.w + 5, V.y1 + 5); q.lineTo(-5, V.y1 + 5); q.closePath(); }, col('#8a7c62', '#cdb78d', '#f2d699', t));
  c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 4; c.beginPath(); shore(c); c.stroke();
  shape(c, poly([[x - 50, 672], [x + 24, 664], [x + 34, 690], [x - 40, 698]]), '#4a90c4');
  shape(c, q => { q.arc(x, 618, 42, Math.PI, 0); q.closePath(); }, '#ef5b46');
  shape(c, q => { q.moveTo(x, 576); q.arc(x, 618, 42, Math.PI * 1.35, Math.PI * 1.65); q.closePath(); }, '#fff4e0');
  line(c, [[x, 618], [x, 674]], '#6b4a30', 3);
  c.restore();
}
const mer = [
  { fix: (c, t, T, V) => {
    sky(c, V, [[0, col('#10151f', '#647f99', '#2f8fd6', t)], [.6, col('#2b3542', '#a9bccb', '#8fd0f0', t)], [1, col('#475360', '#dcd8cc', '#ffedc4', t)]]);
    sunDisc(c, V.L - 22, 190, 30, clamp((t - .5) * 2.2));
  } },
  { anim: (c, t, T, V) => {
    const storm = clamp((.55 - t) / .55), lx = V.R;
    fairCloud(c, V, t, T, .5, 270, 130, 1.1, 5);
    fairCloud(c, V, t, T, .5, 60, 290, .8, 3);
    stormSky(c, V, t, T, '#171d28');
    if (t < .65) { // faisceau du phare
      const a = Math.sin(T * .9) * 1.35 - 1.75, len = 420;
      c.save(); c.globalAlpha = (.65 - t) * .85; shape(c, poly([[lx, LAMP_Y], [lx + Math.cos(a - .13) * len, LAMP_Y + Math.sin(a - .13) * len * .55], [lx + Math.cos(a + .13) * len, LAMP_Y + Math.sin(a + .13) * len * .55]]), '#ffeea8'); c.restore();
    }
    wave(c, V, T, 470, 2 + storm * 14, col('#18222c', '#4b7285', '#1f87b8', t), 1.1, storm * .7);
    if (t > .5) for (let i = 0; i < 40; i++) {
      const y = 478 + R(i) * 70, x = V.L - 22 + (R(i + 1) - .5) * (30 + (y - 478) * 2);
      line(c, [[x, y], [x + 6 + R(i + 2) * 14, y]], `rgba(255,240,190,${(t - .5) * 2 * (.4 + .6 * Math.abs(Math.sin(T * 2 + i)))})`, 2);
    }
    // Bateau
    c.save(); c.translate(V.L + Math.sin(T * .3) * 14, 512 + Math.sin(T * 1.6) * (2 + storm * 20)); c.rotate(Math.sin(T * 1.6 + 1) * storm * .45 + storm * .35);
    shape(c, poly([[-34, 0], [34, 0], [22, 14], [-24, 14]]), col('#5b3a30', '#a4503c', '#d8543c', t));
    line(c, [[0, 0], [0, -62]], '#4a3a2c', 2.5);
    if (storm < .5) { shape(c, poly([[3, -60], [3, -8], [32, -8]]), '#fffaf0'); shape(c, poly([[-3, -52], [-3, -8], [-24, -8]]), '#ffd9a0'); }
    else shape(c, poly([[2, -46], [2, -24], [18 + Math.sin(T * 9) * 6, -30]]), '#b9b5ac');
    c.restore();
    wave(c, V, T, 545, 3 + storm * 24, col('#121a23', '#3b6375', '#1a719f', t), 1.6, storm * .8);
  } },
  { fix: (c, t, T, V) => {
    const x = V.R, storm = clamp((.55 - t) / .55);
    shape(c, poly([[x - 96, V.y1], [x - 64, 548], [x - 30, 522], [x - 2, 508], [x + 38, 516], [x + 60, 540], [x + 110, 556], [x + 180, V.y1]]), col('#15161a', '#4a4844', '#8c7a68', t));
    if (t > .45) shape(c, poly([[x - 42, 530], [x - 2, 508], [x + 42, 518], [x + 8, 524]]), col('#3c4a3c', '#5d7a4a', '#7fb055', t));
    shape(c, poly([[x - 21, 512], [x - 14, 366], [x + 16, 366], [x + 23, 512]]), col('#8b9098', '#dcd8d0', '#fffaf2', t));
    [[388, 24], [442, 26]].forEach(([y, h]) => shape(c, poly([[x - 15 - (y - 366) * .048, y], [x + 17 + (y - 366) * .048, y], [x + 17 + (y + h - 366) * .048, y + h], [x - 15 - (y + h - 366) * .048, y + h]]), col('#59262a', '#a5403a', '#dd4438', t)));
    shape(c, box(x - 20, 362, 42, 6), '#2a2f3a');
    glow(c, x, LAMP_Y, 70, '255,232,150', storm * .9);
    shape(c, box(x - 12, 340, 26, 22), col('#ffe9a0', '#8da4b2', '#bfe4f5', t));
    shape(c, poly([[x - 16, 340], [x + 1, 322], [x + 18, 340]]), col('#59262a', '#a5403a', '#dd4438', t));
    shape(c, box(x - 5, 488, 12, 24), '#3a2c28');
    if (t > .5) beach(c, V, t);
  } },
  { anim: (c, t, T, V) => {
    const storm = clamp((.55 - t) / .55);
    if (t <= .5) { // grosse vague devant et gerbe d'écume sur le rocher
      wave(c, V, T, 622, 10 + storm * 20, col('#0e151d', '#33586a', '#1a719f', t), 2.3, storm * .9);
      const p = mod(T * .55, 1);
      c.fillStyle = `rgba(232,240,246,${(1 - p) * .85})`;
      for (let i = 0; i < Math.round(storm * 90); i++) {
        const g = -1.3 - R(i) * 2, v = 40 + R(i + 1) * 120;
        c.beginPath(); c.arc(V.R - 54 + Math.cos(g) * v * p, 552 + Math.sin(g) * v * p + 90 * p * p, 1.5 + R(i + 2) * 3, 0, 7); c.fill();
      }
    }
    birds(c, V, t, T, '#ffffff');
    rain(c, V, t, T, 360, .55);
    lightning(c, V, t, T, V.L + 10);
  } }
];

// ---------------------------------------------------------------------------
// Jardin : l'arbre est à V.R, les fleurs sur toute la largeur
// ---------------------------------------------------------------------------
function flower(c, x, y, h, kind, color, t, T, i) {
  const wilt = clamp((.75 - (t - (R(i + 4) - .5) * .35)) / .55); // chaque fleur se fane à son tour
  const sway = Math.sin(T * 1.4 + i) * 3 * (1 - wilt), droop = wilt > .6 ? h * .12 : 0;
  const hy = y - h * (1 - wilt * .45), top = x + sway + wilt * h * .42 * (R(i) > .5 ? 1 : -1);
  const stem = col('#6b5a35', '#6f8a3c', '#3f9140', 1 - wilt);
  c.strokeStyle = stem; c.lineWidth = 3; c.lineCap = 'round'; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + sway, y - h, top, hy + droop); c.stroke();
  shape(c, oval(x + 7, y - h * .3, 9, 3.6, -.5 + wilt), stem);
  const cy = hy + droop, r = (kind === 2 ? 12 : 9.5) * (1 - wilt * .3);
  const pet = wilt < .35 ? color : wilt < .7 ? '#b88a55' : '#76604a';
  if (kind === 1 && wilt < .6) { // tulipe
    shape(c, q => { q.moveTo(top - r, cy - r * 1.2); q.lineTo(top - r * .4, cy - r * .5); q.lineTo(top, cy - r * 1.35); q.lineTo(top + r * .4, cy - r * .5); q.lineTo(top + r, cy - r * 1.2); q.quadraticCurveTo(top + r * 1.2, cy + r, top, cy + r); q.quadraticCurveTo(top - r * 1.2, cy + r, top - r, cy - r * 1.2); }, pet);
    return;
  }
  const n = kind === 2 ? 11 : 6;
  for (let p = 0; p < n; p++) {
    if (wilt > .55 && p % 3 === 0) continue;
    const g = p / n * 6.283;
    shape(c, oval(top + Math.cos(g) * r * .8, cy + Math.sin(g) * r * .8 + wilt * 4, r * .72, r * (kind === 2 ? .26 : .46), g), pet);
  }
  shape(c, disc(top, cy, r * .42), wilt < .5 ? '#f6c53c' : '#4e3b2a');
}
const PETALS = ['#ff5f6d', '#ffb02e', '#c86bdd', '#ff7fb0', '#ffffff', '#5b8ff0'];
// Deux massifs de part et d'autre de l'allée, répétés sur les grands écrans
function beds(V) {
  const out = [], n = Math.round(46 * Math.max(1, Math.min(2.4, V.w / 390)));
  for (let i = 0; i < n; i++) {
    const u = R(i + 20), x = V.w <= 450 ? (i % 2 ? 6 + u * 130 : V.w - 140 + u * 135) : 6 + u * (V.w - 12);
    out.push([x, 598 + R(i + 21) * 90, i]);
  }
  return out.sort((a, b) => a[1] - b[1]);
}
const jardin = [
  { fix: (c, t, T, V) => {
    sky(c, V, [[0, col('#4a4a4e', '#8fa6b8', '#4aa8ea', t)], [.6, col('#6f6c69', '#c3cdd0', '#a8dcf5', t)], [1, col('#8a837a', '#e4ddc8', '#fff3cf', t)]]);
    sunDisc(c, V.R - 5, 150, 32, clamp((t - .45) * 2));
  } },
  { anim: (c, t, T, V) => {
    fairCloud(c, V, t, T, .45, 110, 190, 1.2, 4);
    fairCloud(c, V, t, T, .45, 340, 280, .85, 3);
    stormSky(c, V, t, T, '#4a4a50');
  } },
  { fix: (c, t, T, V) => {
    shape(c, ridge(V, 470, 16, 1), col('#57554a', '#8aa075', '#94cf7a', t));
    for (let i = 0; i * 34 < V.w + 30; i++) shape(c, disc(i * 34, 520 + R(i) * 8, 27 + R(i + 1) * 8), col('#4b4636', '#5d7a4a', '#3f9150', t));
    const tx = V.R;
    if (t > .3) {
      line(c, [[tx, 600], [tx - 4, 470]], '#6b4a30', 15); line(c, [[tx - 3, 500], [tx - 34, 452]], '#6b4a30', 7); line(c, [[tx - 2, 490], [tx + 34, 440]], '#6b4a30', 7);
      [[0, 420, 52], [-46, 448, 38], [46, 440, 40], [-18, 388, 38], [28, 392, 36]].forEach(([dx, y, r]) => shape(c, disc(tx + dx, y, r * (.55 + .45 * t)), col('#7a6a3a', '#98a24a', '#4fae55', t)));
      if (t > .55) for (let i = 0; i < 46; i++) { const g = R(i) * 6.28, d = Math.sqrt(R(i + 1)) * 72; shape(c, disc(tx + Math.cos(g) * d, 418 + Math.sin(g) * d * .72, 4.2 * clamp((t - .55) * 3)), i % 3 ? '#ffc4d6' : '#ffffff'); }
    } else deadTree(c, tx, 600, 230);
    // Clôture
    const broken = t < .3;
    line(c, [[-5, 552], [broken ? V.w * .4 : V.w + 5, broken ? 558 : 552]], col('#5d554a', '#c8bca4', '#fffaf0', t), 6);
    for (let i = 0; 6 + i * 24 < V.w + 10; i++) {
      const a = broken && [6, 7, 12].includes(i % 17) ? (i % 17 === 7 ? .9 : -.5) : 0;
      c.save(); c.translate(6 + i * 24, 578); c.rotate(a); shape(c, poly([[-5, 0], [-5, -40], [0, -48], [5, -40], [5, 0]]), col('#6a6256', '#cfc3aa', '#fffaf0', t)); c.restore();
    }
    shape(c, ridge(V, 578, 5, 6), col('#5c5138', '#7d9048', '#62ad43', t));
    const m = V.w / 2 - 195; // allée au milieu
    shape(c, q => { q.moveTo(m + 168, 578); q.bezierCurveTo(m + 190, 620, m + 100, 660, m + 130, V.y1); q.lineTo(m + 268, V.y1); q.bezierCurveTo(m + 230, 660, m + 250, 620, m + 196, 578); q.closePath(); }, col('#4f4438', '#b39d78', '#e8d2a0', t));
    if (t < .35) [[195, 648, 34], [150, 690, 46]].forEach(([x, y, r]) => shape(c, oval(m + x, y, r, r * .28), '#6f7a86'));
  } },
  { anim: (c, t, T, V) => {
    if (t < .35) { // ronds de pluie dans les flaques
      const m = V.w / 2 - 195;
      [[195, 648, 34], [150, 690, 46]].forEach(([x, y, r]) => { const p = mod(T * .9 + x, 1); c.strokeStyle = `rgba(230,235,240,${(1 - p) * .7})`; c.lineWidth = 1; c.beginPath(); c.ellipse(m + x, y, r * p, r * .28 * p, 0, 0, 7); c.stroke(); });
    }
    beds(V).forEach(([x, y, i]) => flower(c, x, y, 22 + R(i + 22) * 34, i % 3, PETALS[i % PETALS.length], t, T, i));
    if (t > .65) for (let i = 0; i < 5; i++) { // papillons
      const x = 40 + mod(R(i + 30) * V.w + T * 14, V.w - 60), y = 520 + Math.sin(T * 1.7 + i * 2) * 38 + R(i + 31) * 60, f = Math.abs(Math.sin(T * 9 + i)) * .8 + .2;
      [-1, 1].forEach(s => shape(c, oval(x + s * 5 * f, y, 6 * f, 8, s * .5), ['#ffb02e', '#5b8ff0', '#ff5f8f'][i % 3]));
      line(c, [[x, y - 6], [x, y + 6]], '#2a2433', 1.6);
    }
    if (t < .55) for (let i = 0; i < many(V, (.55 - t) * 90); i++) { // feuilles qui tombent
      const p = mod(R(i + 50) + T * .07, 1), x = mod(R(i + 51) * V.w + p * 120 + Math.sin(T * 2 + i) * 16, V.w);
      shape(c, oval(x, 380 + p * 330, 6, 3, T * 2 + i), i % 2 ? '#a5702f' : '#7b5a2c');
    }
    birds(c, V, t, T, '#2c5a80');
    rain(c, V, t, T, 190, .15);
  } }
];

// ---------------------------------------------------------------------------
// Cabane en forêt : la cabane est à V.R
// ---------------------------------------------------------------------------
const cabane = [
  { fix: (c, t, T, V) => {
    sky(c, V, [[0, col('#141a2a', '#44618a', '#1f3f78', t)], [.55, col('#38435a', '#97aabb', '#e58a5e', t)], [1, col('#5b6678', '#d8d0bf', '#ffcf78', t)]]);
    if (t <= .55) return;
    for (let i = 0; i < many(V, 50); i++) { c.fillStyle = `rgba(255,250,225,${(t - .55) * 2 * (.3 + .7 * R(i + 2))})`; c.fillRect(R(i) * V.w, V.y0 + R(i + 1) * (260 - V.y0), 2, 2); }
    c.save(); c.globalAlpha = clamp((t - .55) * 3); glow(c, 80, 170, 90, '255,245,210', .6); shape(c, disc(80, 170, 24), '#fff4cc'); c.restore();
  } },
  { anim: (c, t, T, V) => stormSky(c, V, t, T, '#232b3d') },
  { fix: (c, t, T, V) => {
    const cold = clamp((.5 - t) / .5), snow = '#dfe7f0', x = V.R, y = 645;
    shape(c, ridge(V, 440, 26, 5), col('#2b3448', '#5c7486', '#6d4f6e', t));
    for (let i = 0; i * 23 < V.w + 20; i++) pine(c, i * 23 - 10 + R(i) * 12, 505 + R(i + 1) * 20, 70 + R(i + 2) * 45, col('#27333f', '#35604e', '#22503f', t));
    shape(c, ridge(V, 540, 8, 3), col('#aab6c6', '#6f8252', '#4f8440', t));
    [[-162, 600, 205], [176, 590, 215], [-126, 570, 140], [139, 566, 130]].forEach(([dx, b, h], i) => i > 1 && t < .25
      ? deadTree(c, x + dx, b, h * .8)
      : pine(c, x + dx, b, h, col('#1d2833', '#23503c', '#163f2e', t), cold * (i % 2 ? -.12 : -.2)));
    shape(c, box(x + 40, y - 170, 22, 46), col('#4c4b52', '#8a6a5a', '#a55e44', t));
    shape(c, box(x - 74, y - 104, 148, 104), col('#453a38', '#7d5534', '#96582c', t));
    for (let i = 1; i < 8; i++) line(c, [[x - 74, y - i * 13], [x + 74, y - i * 13]], 'rgba(40,22,10,.45)', 1.5);
    shape(c, poly([[x - 96, y - 98], [x, y - 180], [x + 96, y - 98]]), col('#3a3f4c', '#5a3b34', '#7a2e28', t));
    if (cold > .2) shape(c, q => { q.moveTo(x - 100, y - 98); q.lineTo(x, y - 184); q.lineTo(x + 100, y - 98); q.lineTo(x + 82, y - 96); for (let i = 5; i >= 0; i--) q.quadraticCurveTo(x - 80 + i * 30 + 26, y - 122 + Math.abs(i - 2.5) * 6, x - 80 + i * 30 + 6, y - 112 + Math.abs(i - 2.5) * 8); q.closePath(); }, snow);
    const lit = clamp((t - .3) * 1.8);
    [[-50, -76], [22, -76]].forEach(([dx, dy]) => {
      glow(c, x + dx + 15, y + dy + 15, 75 * lit, '255,196,90', .75 * lit);
      shape(c, box(x + dx, y + dy, 30, 30), lit ? col('#7d6a40', '#e8a850', '#ffdd7a', t) : '#161b26');
      line(c, [[x + dx + 15, y + dy], [x + dx + 15, y + dy + 30]], '#3a2418', 2.5); line(c, [[x + dx, y + dy + 15], [x + dx + 30, y + dy + 15]], '#3a2418', 2.5);
    });
    shape(c, box(x - 11, y - 52, 24, 52), col('#2a2424', '#4d3020', '#5b321a', t));
    glow(c, x, y - 4, 90 * lit, '255,190,90', .45 * lit);
    if (t > .55) {
      for (let i = 0; i < 12; i++) shape(c, disc(x - 120 + R(i + 60) * 75, y + 6 + R(i + 61) * 30, 3.5), i % 2 ? '#ff8f6b' : '#ffe27a');
      shape(c, box(x + 92, y - 16, 44, 16), '#8a5a32');
      [0, 1, 2].forEach(i => shape(c, disc(x + 100 + i * 14, y - 22, 7), '#c98d52'));
    }
    if (cold > .3) shape(c, ridge(V, 662, 6, 8), snow);
  } },
  { anim: (c, t, T, V) => {
    const cold = clamp((.5 - t) / .5), x = V.R, y = 645;
    if (t < .25) { c.save(); c.translate(x + 52, y - 74); c.rotate(.35 + Math.sin(T * 5) * .25); shape(c, box(0, 0, 14, 32), '#4a362c'); c.restore(); } // volet qui bat
    if (t > .25) for (let i = 0; i < 11; i++) { // fumée de cheminée
      const p = mod(i / 11 + T * .08, 1);
      c.fillStyle = `rgba(240,232,225,${.55 * (1 - p) * clamp((t - .25) * 2)})`;
      c.beginPath(); c.arc(x + 51 + Math.sin(T + p * 6) * 14 * p + (1 - t) * p * 90, y - 176 - p * 150, 6 + p * 17, 0, 7); c.fill();
    }
    if (t > .55) for (let i = 0; i < 16; i++) { // lucioles
      const fx = R(i + 90) * V.w + Math.sin(T * .7 + i) * 18, fy = 500 + R(i + 91) * 180 + Math.cos(T * .9 + i * 2) * 12, a = clamp((t - .55) * 2.5) * (.35 + .65 * Math.abs(Math.sin(T * 1.8 + i)));
      glow(c, fx, fy, 7, '235,255,130', a); c.fillStyle = `rgba(250,255,190,${a})`; c.fillRect(fx - 1.5, fy - 1.5, 3, 3);
    }
    const h = V.y1 - V.y0;
    c.fillStyle = 'rgba(255,255,255,.9)';
    for (let i = 0; i < many(V, cold * 320); i++) {
      const px = mod(R(i + 100) * V.w + T * (50 + R(i + 104) * 60), V.w), py = V.y0 + mod(R(i + 101) * h + T * (30 + R(i + 102) * 40), h);
      c.beginPath(); c.arc(px, py, 1 + R(i + 103) * 1.7, 0, 7); c.fill();
    }
  } }
];

// ---------------------------------------------------------------------------
// Bivouacs en 3D (au lac, nuit étoilée) : images calculées en 3D (decor/), avec flammes, braises et pluie animées par-dessus.
// Trois états de la semaine (0, 50, 100), fondus entre eux. « haut » pour un écran vertical, « large » sinon.
// ---------------------------------------------------------------------------
const images = {};
// Image chargée au premier besoin ; « decor-image » prévient scene.js qu'il faut redessiner
function image(name) {
  if (!images[name]) {
    const i = images[name] = new Image();
    i.onload = () => dispatchEvent(new Event('decor-image'));
    i.onerror = () => setTimeout(() => { delete images[name]; dispatchEvent(new Event('decor-image')); }, 30000); // hors ligne : nouvel essai plus tard
    i.src = `decor/bivouac-${name}.jpg`;
  }
  return images[name].naturalWidth ? images[name] : null;
}
// Place du feu dans chaque image
const LAC = { haut: [.6944, .7899], large: [.92, .7736] }, NUIT = { haut: [.3231, .7864], large: LAC.large };
// Couvre l'écran en gardant le bas de l'image. k = largeur d'un téléphone (390) à l'échelle de la scène
function cadre(V, feu) {
  const h = V.y1 - V.y0, format = V.w < h ? 'haut' : 'large', ratio = format === 'haut' ? 1170 / 2532 : 2560 / 1600;
  const iw = Math.max(V.w, h * ratio), ih = iw / ratio, x = (V.w - iw) / 2, y = V.y1 - ih, [fx, fy] = feu[format];
  return { format, x, y, iw, ih, fx: x + fx * iw, fy: y + fy * ih, k: iw / (format === 'haut' ? 390 : 1222) };
}
const force = t => { const u = clamp((t - .12) / .78); return u * u * (3 - 2 * u); }; // force du feu, comme dans les images
let flamme; // image de flamme du moment, 200 x 400
function flammes(c, F, t, T) {
  const f = force(t), im = f > .02 && image('feu');
  if (!f) return;
  c.globalCompositeOperation = 'screen';
  const vif = .6 + .035 * Math.sin(T * 1.7) + .025 * Math.sin(T * 2.9 + 1); // lueur : variation lente et faible, sinon le sol clignote
  glow(c, F.fx, F.fy - 22 * F.k, 170 * F.k, '255,130,45', .34 * f * vif);
  if (im) {
    // Planche de 8 x 4 images de 200 x 400, en boucle, chacune fondue dans la suivante.
    // Le fondu se fait à part, en additionnant : directement en « screen », la lumière baisserait au milieu de chaque fondu
    const n = mod(T * 10, 32), i = Math.floor(n), w = 200 / 3 * F.k * (.7 + .3 * f), h = 400 / 3 * F.k * (.4 + .8 * f) / 1.2;
    if (!flamme) { flamme = document.createElement('canvas'); flamme.width = 200; flamme.height = 400; }
    const m = flamme.getContext('2d');
    m.clearRect(0, 0, 200, 400); m.globalCompositeOperation = 'lighter';
    [[i, 1 - (n - i)], [(i + 1) % 32, n - i]].forEach(([j, a]) => { m.globalAlpha = a; m.drawImage(im, j % 8 * 200, (j >> 3) * 400, 200, 400, 0, 0, 200, 400); });
    c.globalAlpha = Math.min(1, f * 3);
    c.drawImage(flamme, F.fx - w / 2, F.fy + .19 * h - h, w, h);
    c.globalAlpha = 1;
  }
  for (let i = 0; i < Math.round(26 * f); i++) {
    const p = mod(R(i + 70) + T * (.07 + R(i + 71) * .1), 1);
    c.fillStyle = `rgba(255,${170 + Math.round(50 * R(i + 9))},80,${(1 - p) * .9})`;
    c.beginPath(); c.arc(F.fx + ((R(i + 72) - .5) * 26 + Math.sin(T * 1.6 + i) * p * 22 + p * 18) * F.k, F.fy - (18 + p * 190) * F.k, 1.3 * (1 - p * .5) * F.k, 0, 7); c.fill();
  }
  c.globalCompositeOperation = 'source-over';
}
// Lueur d'orage, sans trait d'éclair
function eclair(c, V, t, T) {
  const p = mod(T, 9); if (t > .22 || p > .4 || (p > .12 && p < .2)) return;
  c.fillStyle = `rgba(200,215,245,${.16 * (1 - p / .4)})`; c.fillRect(0, V.y0, V.w, V.y1 - V.y0);
}
// prefixe : début du nom des images. feu : place du feu. haut, bas : couleurs du temps de chargement
const camp3d = (prefixe, feu, haut, bas) => [
  { fix: (c, t, T, V) => {
    const F = cadre(V, feu);
    sky(c, V, [[0, col(...haut, t)], [1, col(...bas, t)]]); // le temps du chargement
    const pose = (n, a) => { const im = a > 0 && image(`${prefixe}${F.format}-${n}`); if (!im) return; c.globalAlpha = a; c.drawImage(im, F.x, F.y, F.iw, F.ih); c.globalAlpha = 1; };
    // Fondu resserré entre deux états : le reste du temps une seule image est visible, donc nette
    const fondu = u => { u = clamp((u - .3) / .4); return u * u * (3 - 2 * u); }, a = fondu(t * 2), b = fondu(t * 2 - 1);
    if (t < .5) { pose(0, a < 1 ? 1 : 0); pose(50, a); } else { pose(50, b < 1 ? 1 : 0); pose(100, b); }
  } },
  { anim: (c, t, T, V) => {
    flammes(c, cadre(V, feu), t, T);
    c.globalAlpha = .55; rain(c, V, t, T, 300, .16); c.globalAlpha = 1;
    eclair(c, V, t, T);
  } }
];
const bivouac3d = camp3d('', LAC, ['#2b2f3a', '#3a3a5e', '#3a3a7a'], ['#1c1d20', '#3b2a26', '#4a2c22']);
const nuit3d = camp3d('nuit-', NUIT, ['#2b2f3a', '#1b2238', '#0f1838'], ['#1c1d20', '#231f20', '#2a1f1a']);

// ---------------------------------------------------------------------------
// Ciel du bivouac : couleurs seules. Un long ruban, de la nuit au doré ; l'écran en montre un morceau, qui glisse vers la nuit quand le score baisse.
// ---------------------------------------------------------------------------
const RUBAN = [0, .2, .36, .5, .61, .74, .87, 1];
const JOUR = ['#0f0e22', '#1a1738', '#3a3280', '#944f86', '#e4698a', '#f69a75', '#ffc25c', '#ffdf9a'];
const SOMBRE = ['#040213', '#090324', '#1c005a', '#590e4e', '#910040', '#983d0f', '#995c00', '#927121']; // les mêmes, plus profondes, pour le mode sombre
const ruban = (couleurs, p) => {
  const i = Math.max(1, RUBAN.findIndex(x => x >= p)), u = (p - RUBAN[i - 1]) / (RUBAN[i] - RUBAN[i - 1]);
  const x = hx(couleurs[i - 1]), y = hx(couleurs[i]);
  return `rgb(${x.map((v, k) => Math.round(v + (y[k] - v) * u)).join(',')})`;
};
const ciel = [
  { fix: (c, t, T, V) => {
    const g = c.createLinearGradient(0, V.y0, 0, V.y1);
    for (let i = 0; i <= 24; i++) g.addColorStop(i / 24, ruban(V.nuit ? SOMBRE : JOUR, t * .37 + i / 24 * (.3 + .2 * t)));
    c.fillStyle = g; c.fillRect(0, V.y0, V.w, V.y1 - V.y0);
  } }
];

// phone : repères [gauche, droite] sur un écran de 390 de large. trois : rangé dans « Fonds 3D » des Réglages. uni : couleurs seules, sans dessin
export const DECORS = {
  bivouac: { nom: 'Bivouac', court: 'Bivouac', phone: [92, 260], plans: bivouac, mots: ['Le feu brûle bien.', 'Le feu tient.', 'Le feu faiblit.', 'L’orage a éteint le feu.'] },
  mer: { nom: 'Bord de mer', court: 'Mer', phone: [112, 292], plans: mer, mots: ['La mer est calme.', 'Un peu de houle.', 'La mer se lève.', 'C’est la tempête.'] },
  jardin: { nom: 'Jardin', court: 'Jardin', phone: [90, 310], plans: jardin, mots: ['Le jardin est en fleurs.', 'Le jardin tient.', 'Les fleurs se fanent.', 'Le jardin attend le printemps.'] },
  cabane: { nom: 'Cabane en forêt', court: 'Cabane', phone: [70, 196], plans: cabane, mots: ['Les fenêtres sont allumées.', 'La cabane tient.', 'Le temps se couvre.', 'La neige est tombée.'] },
  ciel: { nom: 'Ciel du bivouac', court: 'Ciel', uni: true, phone: [0, 390], plans: ciel, mots: ['Le ciel est doré.', 'Le soir tombe doucement.', 'La nuit descend.', 'Il fait nuit.'] },
  bivouac3d: { nom: 'Bivouac au lac', court: 'Bivouac au lac', trois: true, phone: [92, 260], plans: bivouac3d, mots: ['Le feu brûle bien.', 'Le feu tient.', 'Le feu faiblit.', 'L’orage a éteint le feu.'] },
  nuit3d: { nom: 'Nuit étoilée', court: 'Nuit étoilée', trois: true, phone: [92, 260], plans: nuit3d, mots: ['Le feu brûle bien.', 'Le feu tient.', 'Le feu faiblit.', 'L’orage a éteint le feu.'] }
};
