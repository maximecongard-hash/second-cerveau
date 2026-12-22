import { NW, NH } from './graph.js';

// ---------------------------------------------------------------------------
// Carte rangée à la main, sans rien d'affiché : positions choisies, puis tracé des liens.
// Tout est calé sur un quadrillage. Deux notes gardent toujours un passage entre elles :
// un lien trouve donc toujours un chemin qui les contourne.
// Une position = [centre x, haut y], comme dans graph.js.
// ---------------------------------------------------------------------------
const G = 10, MINW = 343, DX = NW + 20, DY = NH + 24, X0 = NW / 2 + G, Y0 = G, FAR = 3000;
const snap = v => Math.round(v / G) * G;
const clash = (x, y, others) => others.some(o => Math.abs(o[0] - x) < DX && Math.abs(o[1] - y) < DY);

// Place libre la plus proche de [x, y] ; les autres notes bornent la recherche, pour ne pas étirer la carte sans fin
export function nearest([x, y], others) {
  const maxX = Math.max(260, ...others.map(o => o[0] + DX)), maxY = Math.max(Y0, ...others.map(o => o[1] + 2 * DY));
  const wx = Math.min(maxX, Math.max(X0, snap(x))), wy = Math.min(maxY, Math.max(Y0, snap(y)));
  if (!clash(wx, wy, others)) return [wx, wy];
  let best = null, dist = Infinity;
  for (let b = Y0; b <= maxY; b += G) {
    for (let a = X0; a <= maxX; a += G) {
      const d = Math.hypot(a - x, b - y);
      if (d < dist && !clash(a, b, others)) { best = [a, b]; dist = d; }
    }
  }
  return best;
}

// Position de chaque note. saved : { id: [x, y] } ; une note absente va sous une note liée, sinon en bas.
export function place(ids, edges, saved) {
  const pos = new Map(), all = () => [...pos.values()];
  const known = i => Array.isArray(saved[i]) && saved[i].length === 2 && saved[i].every(v => Number.isFinite(v) && Math.abs(v) <= FAR);
  ids.filter(known).sort((a, b) => saved[a][1] - saved[b][1] || saved[a][0] - saved[b][0]).forEach(i => {
    const p = [Math.max(X0, snap(saved[i][0])), Math.max(Y0, snap(saved[i][1]))];
    pos.set(i, clash(...p, all()) ? nearest(p, all()) : p);
  });
  ids.filter(i => !known(i)).forEach(i => {
    const e = edges.find(l => (l.from === i && pos.has(l.to)) || (l.to === i && pos.has(l.from)));
    const by = e && pos.get(e.from === i ? e.to : e.from);
    pos.set(i, nearest(by ? [by[0], by[1] + 2 * DY] : [X0, Math.max(Y0, ...all().map(p => p[1] + DY))], all()));
  });
  return pos;
}

// ---------------------------------------------------------------------------
// Tracé : chemin le moins cher sur le quadrillage (longueur, virages, cases déjà prises par un autre lien)
// ---------------------------------------------------------------------------
const DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]], TURN = 5, BUSY = 4;
// Sorties possibles d'une note : point sur le bord, case voisine, sens, coût (le milieu d'un côté d'abord)
const ports = ([x, y]) => [
  ...[0, -20, 20, -40, 40].flatMap(o => [
    { at: [x + o, y + NH], cell: [x + o, y + NH + 4], d: 1, cost: Math.abs(o) / 20 },
    { at: [x + o, y], cell: [x + o, y - G], d: 3, cost: Math.abs(o) / 20 }]),
  { at: [x - NW / 2, y + 20], cell: [x - NW / 2 - G, y + 20], d: 2, cost: 2 },
  { at: [x + NW / 2, y + 20], cell: [x + NW / 2 + G, y + 20], d: 0, cost: 2 }
];

// pos : notes affichées ; wordOf(e) : mot du lien. Renvoie les traits, leurs mots et la taille de la carte.
export function route(pos, edges, wordOf) {
  const list = [...pos.values()];
  const width = Math.max(MINW, ...list.map(p => p[0] + NW / 2 + 14)), height = Math.max(...list.map(p => p[1])) + NH + 18;
  const W = Math.floor(width / G) + 1, H = Math.floor(height / G) + 1, block = new Uint8Array(W * H), busy = new Uint8Array(W * H), used = new Set();
  const cellOf = ([x, y]) => (y / G) * W + x / G;
  for (const [x, y] of list) for (let b = y; b <= y + NH; b += G) for (let a = x - NW / 2; a <= x + NW / 2; a += G) block[cellOf([a, b])] = 1;
  const taken = p => (used.has(p.at.join()) ? 12 : 0) + p.cost;

  const path = (from, to) => {
    const cost = new Int32Array(W * H * 4 + 1).fill(1e9), prev = new Int32Array(W * H * 4 + 1).fill(-1), queue = [], END = W * H * 4;
    const starts = new Map(), ends = new Map();
    let last = null;
    const push = (k, c, p) => { if (c < cost[k]) { cost[k] = c; prev[k] = p; (queue[c] ??= []).push(k); return true; } return false; };
    for (const p of ports(pos.get(from))) { const c = cellOf(p.cell), k = c * 4 + p.d; starts.set(k, p); push(k, taken(p) + busy[c] * BUSY, -1); }
    for (const p of ports(pos.get(to))) { const c = cellOf(p.cell); ends.set(c, [...(ends.get(c) || []), p]); }
    for (let c = 0; c < queue.length; c++) for (let i = 0; i < (queue[c]?.length || 0); i++) {
      const k = queue[c][i];
      if (cost[k] !== c) continue;
      if (k === END) {
        const cells = [];
        let first = prev[END];
        for (let q = first; q >= 0; q = prev[q]) { cells.push(q >> 2); first = q; }
        const a = starts.get(first);
        used.add(a.at.join()).add(last.at.join());
        cells.forEach(q => { busy[q] = 1; });
        return [a.at, ...cells.reverse().map(q => [(q % W) * G, Math.floor(q / W) * G]), last.at];
      }
      const d = k & 3, cell = k >> 2, x = cell % W, y = (cell - x) / W;
      for (const p of ends.get(cell) || []) if (push(END, c + taken(p) + (p.d === (d + 2) % 4 ? 0 : TURN), k)) last = p;
      DIR.forEach(([dx, dy], n) => {
        const u = x + dx, v = y + dy, to2 = v * W + u;
        if (n === (d + 2) % 4 || u < 0 || v < 0 || u >= W || v >= H || block[to2]) return;
        push(to2 * 4 + n, c + 1 + (n === d ? 0 : TURN) + busy[to2] * BUSY, k);
      });
    }
    return null;
  };

  // les liens courts d'abord : ils prennent le chemin direct, les longs s'écartent
  const far = e => { const a = pos.get(e.from), b = pos.get(e.to); return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]); };
  const lines = [...edges].sort((a, b) => far(a) - far(b)).map(e => ({ e, pts: path(e.from, e.to) })).filter(l => l.pts);

  // mots : sur leur trait, près de la note qui porte le lien, jamais sur une note ni sur un autre mot
  const boxes = list.map(([x, y]) => [x - NW / 2 - 1, y - 1, x + NW / 2 + 1, y + NH + 1]);
  for (const l of lines) {
    const half = wordOf(l.e).length * 3.4 + 3;
    let best = null, score = Infinity;
    l.pts.forEach(([x, y], i) => {
      for (const o of [0, -8, 8, -16, 16, -32, 32, -48, 48, -72, 72, -96, 96]) for (const s of [0, -20, 20, -half, half]) {
        const c = Math.abs(i - 2) * 3 + Math.abs(o) + Math.abs(s), bx = [x + s - half, y + o - 7, x + s + half, y + o + 7];
        if (c >= score || bx[0] < 0 || bx[1] < 0 || bx[2] > width || bx[3] > height) continue;
        if (boxes.some(b => bx[0] < b[2] && bx[2] > b[0] && bx[1] < b[3] && bx[3] > b[1])) continue;
        best = bx; score = c;
      }
    });
    if (best) { boxes.push(best); l.word = { e: l.e, back: false, x: (best[0] + best[2]) / 2, y: (best[1] + best[3]) / 2 + 4 }; }
    // ne garder que les coins
    l.pts = l.pts.filter((p, i, a) => !i || i === a.length - 1 || !((a[i - 1][0] === p[0] && p[0] === a[i + 1][0]) || (a[i - 1][1] === p[1] && p[1] === a[i + 1][1])));
  }
  return { lines, width, height };
}
