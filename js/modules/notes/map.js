import { $, esc, plain, plural, chip } from '../../core/util.js';
import { S, canEdit, link } from '../../core/store.js';
import { SH, openEditor, renderEditor, render, toast } from '../../core/ui.js';
import { RELS, REL_TYPES, edgeExcerpt, setRel, unrelate, kindLabel } from '../../core/links.js';
import { groupOf, groupName, groupsOf, colorsOf, allGroups, nameOfNote } from './groups.js';

// ---------------------------------------------------------------------------
// Cartes de points : toutes les notes par groupe (vue « Carte »), ou ce qui entoure une note (« Liens » au pied du texte).
// Un point = une note, plus gros quand elle a plus de liens. Le toucher montre un aperçu.
// ---------------------------------------------------------------------------
const W = 366, COL = 121, ROW = 86, DROP = 26; // une colonne sur deux est décalée : les traits évitent les titres
const RING = 6, NEAR = 14, FAR = 24;
const nameOf = nameOfNote;
const isIdea = x => x?.kind === 'note' || x?.kind === 'bookmark';
const otherOf = (e, id) => S.items.get(e.from === id ? e.to : e.from);
const wordOf = (e, id) => RELS[e.type][e.from === id ? 0 : 1];
// Grand écran : la fiche s'ouvre à droite de la liste, l'aperçu ne servirait à rien
export const isWide = () => innerWidth >= 1100;
// Largeur de la carte sur grand écran, mêmes mesures que --dock-list avec .np-map dans styles.css (dessin agrandi de 10 %)
const wideMap = () => (innerWidth - 308 - Math.min(420, Math.max(320, innerWidth * .26)) - 42) / 1.1;

function twoLines(s, max = 16) {
  const out = [''];
  for (const w of s.split(/\s+/)) {
    const cur = out.at(-1);
    if (!cur || (cur + ' ' + w).length <= max) out[out.length - 1] = (cur + ' ' + w).trim();
    else out.push(w);
  }
  const two = out.slice(0, 2).map(l => (l.length > max ? l.slice(0, max - 1) + '…' : l));
  if (out.length > 2 && !two[1].endsWith('…')) two[1] = two[1].slice(0, max - 1) + '…';
  return two;
}
const dot = (x, [cx, cy], r, color, cls = '') => {
  const name = nameOf(x), act = cls === 'me' ? 'role="img"' : `data-act="${isWide() ? 'edit' : 'note-peek'}" data-id="${x.id}" role="button" tabindex="0"`;
  return `<g class="nd ${cls}" ${act} aria-label="${esc(name)}"><circle class="hit" cx="${cx}" cy="${cy}" r="22"/><circle cx="${cx}" cy="${cy}" r="${r}" style="fill:${color}"/>${twoLines(name).map((l, i) => `<text x="${cx}" y="${cy + r + 14 + i * 14}">${esc(l)}</text>`).join('')}</g>`;
};
const lines = (edges, pos, me) => edges.filter(e => pos.has(e.from) && pos.has(e.to)).map(e => `<path class="${e.from === me || e.to === me ? 'on' : ''}" d="M${pos.get(e.from)}L${pos.get(e.to)}"/>`).join('');

// Place les points en colonnes (trois sur téléphone), puis échange leurs places tant que cela raccourcit les traits.
// Toujours le même dessin pour les mêmes notes, et jamais deux titres l'un sur l'autre.
function place(ids, edges, pin = null, cols = 3) {
  const rows = Math.ceil(ids.length / cols), slots = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) slots.push([62 + c * COL, 24 + r * ROW + (c % 2 ? DROP : 0)]);
  const fixed = pin ? Math.floor((rows - 1) / 2) * cols + 1 : -1, at = slots.map(() => null);
  if (pin) at[fixed] = pin;
  let s = 0;
  for (const id of ids) { if (id === pin) continue; while (s === fixed) s++; at[s++] = id; }
  const known = new Set(ids), own = edges.filter(e => known.has(e.from) && known.has(e.to));
  const near = new Map(ids.map(i => [i, []]));
  for (const e of own) { near.get(e.from).push(e.to); near.get(e.to).push(e.from); }
  const where = new Map(at.map((id, i) => [id, i]));
  const cost = id => (id ? near.get(id).reduce((t, o) => t + Math.hypot(slots[where.get(id)][0] - slots[where.get(o)][0], slots[where.get(id)][1] - slots[where.get(o)][1]) ** 1.5, 0) : 0);
  const swap = (a, b) => { [at[a], at[b]] = [at[b], at[a]]; if (at[a]) where.set(at[a], a); if (at[b]) where.set(at[b], b); };
  for (let turn = 0, moved = own.length > 0; moved && turn < 8; turn++) {
    moved = false;
    for (let a = 0; a < at.length; a++) for (let b = a + 1; b < at.length; b++) {
      const [x, y] = [at[a], at[b]];
      if (a === fixed || b === fixed || (!x && !y)) continue;
      const was = cost(x) + cost(y);
      swap(a, b);
      if (cost(x) + cost(y) < was - .01) moved = true; else swap(a, b);
    }
  }
  const pos = new Map(at.map((id, i) => [id, slots[i]]).filter(([id]) => id));
  return { pos, h: Math.max(...[...pos.values()].map(p => p[1])) + 58 };
}

// Vue « Carte » : une zone par groupe, les notes sans groupe à la fin
export function carteHTML(list, edges) {
  const groups = groupsOf(list), colors = colorsOf(allGroups().keys()), loose = list.filter(n => n.kind === 'note' && !groupOf(n));
  if (loose.length) groups.set('', loose);
  const cur = groups.has(S.ui.mapGroup) ? S.ui.mapGroup : null, count = new Map();
  for (const e of edges) for (const i of [e.from, e.to]) count.set(i, (count.get(i) || 0) + 1);
  const label = (k, max = 24) => { const t = k ? groupName(k) : 'À ranger'; return esc(t.length > max ? t.slice(0, max - 1) + '…' : t); };
  const wide = isWide(), full = wide ? Math.max(4, Math.floor(wideMap() / COL)) : 3;
  const shown = [...groups].filter(([k]) => cur === null || cur === k);
  // grand écran : les groupes côte à côte, les plus gros d'abord, chacun là où il monte le plus haut
  if (wide) shown.sort(([a, x], [b, y]) => !a - !b || y.length - x.length);
  const pos = new Map(), tops = Array(full).fill(0);
  let back = '', heads = '', dots = '';
  for (const [k, notes] of shown) {
    const cols = wide ? Math.min(full, shown.length > 1 ? Math.max(2, Math.ceil(Math.sqrt(notes.length * 1.4))) : full) : 3;
    const { pos: own, h } = place(notes.map(n => n.id), edges, null, cols), c = colors.get(k) || 'var(--muted)';
    let at = 0, y = Infinity;
    for (let i = 0; i + cols <= full; i++) { const t = Math.max(...tops.slice(i, i + cols)); if (t < y) { y = t; at = i; } }
    const x = at * COL;
    tops.fill(y + h + 28 + (wide ? 12 : 0), at, at + cols);
    if (wide) back += `<rect x="${x + 4}" y="${y + 2}" width="${cols * COL - 4}" height="${h + 28}" rx="14" style="fill:${c}"/>`;
    heads += `<text class="nd-g" x="${x + (wide ? 16 : 6)}" y="${y + (wide ? 25 : 18)}">${label(k, wide ? cols * 14 - 2 : 40)}</text>`;
    for (const n of notes) {
      const [px, py] = own.get(n.id), p = [px + x + (wide ? 2 : 0), py + y + (wide ? 34 : 28)];
      pos.set(n.id, p);
      dots += dot(n, p, 8 + Math.min(5, count.get(n.id) || 0) * 1.4, c);
    }
  }
  return `${groups.size > 1 ? `<div class="chips scroll">${chip('Tout', cur === null, 'map-group', '*')}${[...groups.keys()].map(k => chip(label(k), cur === k, 'map-group', k)).join('')}</div>` : ''}
    <div class="np-g np-map"><svg class="dots" viewBox="0 0 ${wide ? full * COL + 4 : W} ${Math.max(...tops)}">${back}${lines(edges, pos)}${heads}${dots}</svg></div>`;
}

// Autour d'une note : ses liens directs, ou un pas plus loin (les notes liées à ses notes liées)
export function aroundHTML(it, direct, all) {
  const near = [...new Set(direct.map(e => otherOf(e, it.id)))].slice(0, NEAR), shown = new Set([it.id, ...near.map(x => x.id)]);
  const next = [];
  for (const x of near.filter(isIdea)) for (const e of all) {
    if (e.from !== x.id && e.to !== x.id) continue;
    const o = otherOf(e, x.id);
    if (isIdea(o) && !shown.has(o.id)) { shown.add(o.id); next.push(o); }
  }
  const far = S.ui.noteFar && next.length > 0, extra = far ? next.slice(0, FAR - near.length) : [];
  const items = [it, ...near, ...extra], ids = new Set(items.map(x => x.id));
  const edges = all.filter(e => ids.has(e.from) && ids.has(e.to));
  let pos, h;
  if (!far && near.length <= RING) {
    pos = new Map([[it.id, [183, 135]]]);
    near.forEach((x, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / near.length + (near.length % 2 ? 0 : .5); pos.set(x.id, [183 + Math.cos(a) * 122, 135 + Math.sin(a) * 105]); });
    h = 292;
  } else ({ pos, h } = place([...ids], edges, it.id));
  const colors = colorsOf(allGroups().keys()), fill = x => (isIdea(x) ? colors.get(groupOf(x)) || 'var(--muted)' : 'var(--surface)');
  const rest = direct.length - near.length;
  return `${next.length ? `<div class="chips">${chip('Liens directs', !far, 'note-far', '')}${chip('Un pas plus loin', far, 'note-far', '1', ` <small>+${next.length}</small>`)}</div>` : ''}
    <svg class="dots" viewBox="0 0 ${W} ${h}">${lines(edges, pos, it.id)}${near.map(x => dot(x, pos.get(x.id), 11, fill(x), isIdea(x) ? '' : 'oth')).join('')}${extra.map(x => dot(x, pos.get(x.id), 7, fill(x), 'far')).join('')}${dot(it, pos.get(it.id), 16, fill(it), 'me')}</svg>
    ${rest > 0 ? `<p class="muted small">${plural(rest, 'autre lien', 'autres liens')} dans « Phrases ».</p>` : ''}
    ${far && next.length > extra.length ? `<p class="muted small">${plural(next.length - extra.length, 'note plus loin n’est pas montrée', 'notes plus loin ne sont pas montrées')}.</p>` : ''}`;
}

// ---------------------------------------------------------------------------
// Aperçu d'un point : titre, début du texte, « Ouvrir ». Par-dessus la page ou la note, qui restent en place.
// ---------------------------------------------------------------------------
function closePeek() { $('#peek')?.remove(); }
function openPeek(id) {
  const x = S.items.get(id);
  closePeek();
  if (!x) return;
  const text = plain(x.body), k = isIdea(x) && groupOf(x), box = document.createElement('div');
  box.id = 'peek';
  box.innerHTML = `<div class="peek-back" data-act="peek-close"></div><div class="peek" role="dialog" aria-label="Aperçu"><h2 class="note-title">${esc(nameOf(x))}</h2><p class="muted small">${esc(isIdea(x) ? (k ? groupName(k) : 'Sans groupe') : kindLabel(x.kind))}</p>
    ${text ? `<p class="peek-text">${esc(text.length > 240 ? text.slice(0, 239) + '…' : text)}</p>` : ''}<div class="btn-row"><button class="btn primary" data-act="peek-open" data-id="${x.id}">Ouvrir</button><button class="btn" data-act="peek-close">Fermer</button></div></div>`;
  document.body.appendChild(box);
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('#peek')) { e.stopImmediatePropagation(); closePeek(); }
  const g = (e.key === 'Enter' || e.key === ' ') && e.target.closest?.('.nd[data-act]');
  if (g) { e.preventDefault(); g.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
}, true);
addEventListener('hashchange', closePeek);

// Vue « Phrases » : chaque lien, son sens et la phrase où il est écrit
export function listHTML(it, edges) {
  return `<div class="nl">${edges.map(e => {
    const x = otherOf(e, it.id), mine = e.from === it.id, side = mine ? 0 : 1, ex = edgeExcerpt(e);
    // le sens est porté par la note qui dépend de l'autre : il faut pouvoir la modifier
    const can = canEdit(S.items.get(e.from)), open = can && S.ui.relOpen === x.id;
    const types = [e.text ? 'cite' : 'link', ...REL_TYPES];
    return `<div class="nl-row"><div class="nl-top"><button type="button" class="nl-rel" data-act="rel-open" data-id="${x.id}" aria-expanded="${open}" ${can ? '' : 'disabled'}>${wordOf(e, it.id)}${can ? ' ▾' : ''}</button>
        ${e.type === 'cite' || !can ? '' : `<button type="button" class="x" data-act="rel-del" data-id="${x.id}" aria-label="Retirer ce lien">×</button>`}</div>
      ${open ? `<div class="chips wrap">${types.map(t => `<button type="button" class="chip ${t === e.type ? 'on' : ''}" data-act="rel-set" data-from="${e.from}" data-to="${e.to}" data-v="${t}">${RELS[t][side]}</button>`).join('')}</div>` : ''}
      <button type="button" class="nl-go" data-act="edit" data-id="${x.id}">${x.kind === 'note' ? '' : `<span class="link-kind">${esc(kindLabel(x.kind))}</span>`}${esc(nameOf(x))}</button>
      ${ex ? `<div class="cite-text">${ex}</div>` : ''}</div>`;
  }).join('')}</div>`;
}

export const mapActs = {
  'links-view': el => { S.ui.noteLinks = el.dataset.v; renderEditor(); },
  'note-far': el => { S.ui.noteFar = !!el.dataset.v; renderEditor(); },
  'note-view': el => { S.ui.noteView = el.dataset.v; render(); },
  'map-group': el => { S.ui.mapGroup = el.dataset.v === '*' ? null : el.dataset.v; render(); },
  'note-peek': el => openPeek(el.dataset.id),
  'peek-close': closePeek,
  'peek-open': el => { closePeek(); openEditor(el.dataset.id); },
  'rel-open': el => { S.ui.relOpen = S.ui.relOpen === el.dataset.id ? null : el.dataset.id; renderEditor(); },
  'rel-set': el => {
    const { from, to, v } = el.dataset;
    if (v === 'link') link(from, to); // sans précision ni citation, le lien simple doit exister
    setRel(from, to, REL_TYPES.includes(v) ? v : null);
    S.ui.relOpen = null;
    renderEditor();
  },
  'rel-del': el => {
    const id = SH.editingId, undo = unrelate(id, el.dataset.id);
    renderEditor();
    toast('Lien retiré', () => { undo(); if (SH.mode === 'editor' && SH.editingId === id) renderEditor(); });
  }
};
