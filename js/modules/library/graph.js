// ---------------------------------------------------------------------------
// Placement de la carte des idées, sans rien d'affiché : des étages, l'idée de départ en haut.
// Un lien ne passe que dans les couloirs entre deux étages ; s'il en saute un, il y réserve
// une colonne étroite. Un trait ne traverse donc jamais une note.
// ---------------------------------------------------------------------------
export const NW = 140;
export const NH = 46;
const GX = 14, LANE = 10, PAD = 4, MINW = 343;

// Étage de chaque note, et liens tournés vers le bas (back : lien d'une boucle, dessiné à l'envers)
function layers(ids, edges) {
  // ordre de haut en bas : d'abord ce qui ne dépend de rien ; dans une boucle, la note dont dépendent le plus d'autres
  const left = new Set(ids), head = [], tail = [];
  while (left.size) {
    const live = edges.filter(e => left.has(e.from) && left.has(e.to));
    const deps = i => live.filter(e => e.from === i).length, uses = i => live.filter(e => e.to === i).length;
    const list = [...left], free = list.find(i => !deps(i)), end = free ? null : list.find(i => !uses(i));
    const id = free || end || list.reduce((a, c) => (uses(c) - deps(c) > uses(a) - deps(a) ? c : a));
    (end ? tail : head).push(id);
    left.delete(id);
  }
  const rank = new Map([...head, ...tail.reverse()].map((id, i) => [id, i]));
  const back = new Set(edges.filter(e => rank.get(e.from) < rank.get(e.to)));
  const links = edges.map(e => (back.has(e) ? { e, up: e.from, low: e.to, back: true } : { e, up: e.to, low: e.from, back: false }));
  const level = new Map(), ups = new Map(ids.map(i => [i, links.filter(l => l.low === i)]));
  const depth = id => { if (!level.has(id)) level.set(id, Math.max(-1, ...ups.get(id).map(l => depth(l.up))) + 1); return level.get(id); };
  ids.forEach(depth);
  return { links, level };
}

// Positions les plus proches de `want`, dans l'ordre et sans chevauchement
function spread(row, want) {
  const off = [0];
  for (let i = 1; i < row.length; i++) off.push(off[i - 1] + (row[i - 1].w + row[i].w) / 2 + GX);
  const blocks = [];
  row.forEach((_, i) => {
    let b = { sum: want[i] - off[i], n: 1 };
    while (blocks.length && blocks.at(-1).sum / blocks.at(-1).n >= b.sum / b.n) { const p = blocks.pop(); b = { sum: p.sum + b.sum, n: p.n + b.n }; }
    blocks.push(b);
  });
  let i = 0;
  for (const b of blocks) for (let k = 0; k < b.n; k++, i++) row[i].x = b.sum / b.n + off[i];
}

function component(ids, edges) {
  const { links, level } = layers(ids, edges), rows = [], cell = new Map(), segs = [];
  const add = (key, l, w) => { const c = { key, l, w, ups: [], lows: [], x: 0 }; cell.set(key, c); (rows[l] ??= []).push(c); return c; };
  ids.forEach(i => add(i, level.get(i), NW));
  for (const link of links) {
    let up = cell.get(link.up);
    for (let l = level.get(link.up) + 1; l <= level.get(link.low); l++) {
      const last = l === level.get(link.low), key = `${link.up}>${l}`; // colonne commune aux liens d'une même note
      const low = last ? cell.get(link.low) : cell.get(key) || add(key, l, LANE);
      if (last || !up.lows.includes(low)) { up.lows.push(low); low.ups.push(up); segs.push({ up, low, link: last ? link : null }); }
      up = low;
    }
  }
  const mean = (list, own) => (list.length ? list.reduce((s, c) => s + c.x, 0) / list.length : own);
  rows.forEach(r => spread(r, r.map(() => 0)));
  // ordre des étages : chacun près de ses voisins
  for (let k = 0; k < 8; k++) {
    for (const r of k % 2 ? [...rows].reverse() : rows) {
      const want = new Map(r.map(c => [c, mean(k % 2 ? c.lows : c.ups, c.x)]));
      r.sort((a, b) => want.get(a) - want.get(b));
      spread(r, r.map(c => want.get(c)));
    }
  }
  for (let k = 0; k < 12; k++) for (const r of k % 2 ? rows : [...rows].reverse()) spread(r, r.map(c => mean([...c.ups, ...c.lows], c.x)));
  const left = Math.min(...[...cell.values()].map(c => c.x - c.w / 2));
  cell.forEach(c => { c.x = Math.round(c.x - left); });

  // couloirs : une hauteur par note de départ, puis la place des mots
  const drawn = [];
  let y = 0;
  rows.forEach((r, l) => {
    const mine = segs.filter(s => s.low.l === l);
    if (l) {
      let words = 1;
      for (const c of r) {
        const into = mine.filter(s => s.low === c).sort((a, b) => a.up.x - b.up.x), step = into.length > 1 ? Math.min(70, (NW - 20) / (into.length - 1)) : 0;
        const lines = Math.max(1, Math.ceil(into.length / 2));
        if (c.w === NW) words = Math.max(words, lines);
        into.forEach((s, i) => { s.x = c.x + (i - (into.length - 1) / 2) * step; s.line = i % lines; });
      }
      const groups = [...new Set(mine.map(s => s.up))].map(up => ({ up, segs: mine.filter(s => s.up === up) }));
      // un trait qui descend juste sous une note passe après celui de cette note, pour ne pas s'y confondre
      const first = (a, b) => a !== b && b.segs.some(s => Math.abs(s.x - a.up.x) < 6);
      const order = [];
      while (groups.length) { const i = Math.max(0, groups.findIndex(g => !groups.some(o => first(o, g)))); order.push(...groups.splice(i, 1)); }
      const top = y, bottom = y + 10 + order.length * 9 + words * 16 + 6;
      order.forEach((g, i) => g.segs.forEach(s => {
        const lane = top + 10 + i * 9;
        drawn.push({ pts: [[g.up.x, top], [g.up.x, lane], [s.x, lane], [s.x, bottom]], word: s.link && { e: s.link.e, back: s.link.back, x: s.x, y: bottom - 9 - s.line * 16 } });
      }));
      y = bottom;
    }
    r.forEach(c => {
      c.y = y;
      if (c.w === LANE) drawn.push({ pts: [[c.x, y], [c.x, y + NH]] });
    });
    y += NH;
  });
  return { cells: ids.map(i => cell.get(i)), drawn, w: Math.max(...[...cell.values()].map(c => c.x + c.w / 2)), h: y };
}

// ids : notes ; edges : [{ from, to, type }]. Renvoie les positions (centre x, haut y), les traits et leurs mots.
export function layout(ids, edges) {
  const near = new Map(ids.map(i => [i, []]));
  for (const e of edges) { near.get(e.from).push(e.to); near.get(e.to).push(e.from); }
  const seen = new Set(), groups = [];
  for (const id of ids) {
    if (seen.has(id) || !near.get(id).length) continue;
    const queue = [id], g = new Set(queue);
    while (queue.length) for (const n of near.get(queue.pop())) if (!g.has(n)) { g.add(n); queue.push(n); }
    g.forEach(i => seen.add(i));
    groups.push(component(ids.filter(i => g.has(i)), edges.filter(e => g.has(e.from))));
  }
  const width = Math.max(MINW, ...groups.map(g => g.w + 2 * PAD)), pos = new Map(), lines = [];
  let y = PAD;
  for (const g of groups) {
    const dx = Math.round((width - g.w) / 2);
    g.cells.forEach(c => pos.set(c.key, [c.x + dx, c.y + y]));
    g.drawn.forEach(l => lines.push({ pts: l.pts.map(([a, b]) => [a + dx, b + y]), word: l.word && { ...l.word, x: l.word.x + dx, y: l.word.y + y } }));
    y += g.h + 26;
  }
  const alone = ids.filter(i => !near.get(i).length), cols = Math.floor((width - 2 * PAD + GX) / (NW + GX));
  let label = 0;
  if (alone.length && groups.length) { label = y + 10; y += 20; }
  const used = Math.min(cols, alone.length), x0 = (width - (used * (NW + GX) - GX)) / 2;
  alone.forEach((id, i) => pos.set(id, [x0 + (i % cols) * (NW + GX) + NW / 2, y + Math.floor(i / cols) * (NH + 24)]));
  if (alone.length) y += Math.ceil(alone.length / cols) * (NH + 24) - 12;
  return { pos, lines, width, height: y + PAD, label, alone: new Set(alone) };
}
