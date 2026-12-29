import { esc } from '../../core/util.js';
import { S, canEdit, link } from '../../core/store.js';
import { SH, renderEditor, toast } from '../../core/ui.js';
import { RELS, REL_TYPES, edgeExcerpt, setRel, unrelate, kindLabel } from '../../core/links.js';

// ---------------------------------------------------------------------------
// Liens d'une note, au pied de son texte : une carte (en haut ce qu'elle cite, en bas ce qui s'appuie sur elle)
// ou une liste (sens du lien, phrase). Toucher une note l'ouvre.
// ---------------------------------------------------------------------------
const W = 358, NW = 152, NH = 50, STEP = 96, CX = W / 2, COLS = [81, 277], MAX = 6;
const nameOf = x => x.title.trim() || 'Sans titre';
const otherOf = (e, id) => S.items.get(e.from === id ? e.to : e.from);
const wordOf = (e, id) => RELS[e.type][e.from === id ? 0 : 1];

function twoLines(s, max = 19) {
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
const node = (x, cx, y, me) => {
  const t = twoLines(nameOf(x));
  return `<g class="nm-node ${me ? 'me' : ''} ${x.kind === 'project' ? 'proj' : ''}" transform="translate(${cx} ${y})" ${me ? '' : `data-act="edit" data-id="${x.id}" role="button" aria-label="Ouvrir : ${esc(nameOf(x))}"`}>
    <rect x="${-NW / 2}" width="${NW}" height="${NH}" rx="8"/>${t.map((l, i) => `<text y="${(t.length > 1 ? 21 : 30) + i * 16}">${esc(l)}</text>`).join('')}</g>`;
};

// Deux notes par rang, la dernière au centre s'il y en a un nombre impair : elle est au rang le plus éloigné,
// car les traits des rangs éloignés passent par le milieu, entre les deux colonnes.
export function mapHTML(it, edges) {
  const up = edges.filter(e => e.from === it.id && e.type !== 'link').slice(0, MAX);
  const down = edges.filter(e => e.from !== it.id || e.type === 'link').slice(0, MAX);
  const top = Math.ceil(up.length / 2) * STEP;
  let paths = '', nodes = '', words = '';
  const draw = (list, dir) => list.forEach((e, i) => {
    const x = i === list.length - 1 && !(i % 2) ? CX : COLS[i % 2], rank = Math.floor(i / 2) + 1;
    const y = top + dir * rank * STEP;
    // bord de la note tourné vers le centre, et bout du tronc à la hauteur du rang précédent
    const edge = dir < 0 ? y + NH : y, turn = dir < 0 ? y + STEP : y - STEP + NH, start = dir < 0 ? top : top + NH;
    paths += `<path d="M${CX} ${start}L${CX} ${turn}L${x} ${edge}"/>`;
    words += `<text class="nm-word" x="${(CX + x) / 2}" y="${(turn + edge) / 2 + 4}">${RELS[e.type][e.from === it.id ? 0 : 1]}</text>`;
    nodes += node(otherOf(e, it.id), x, y);
  });
  draw(up, -1);
  draw(down, 1);
  const h = top + NH + Math.ceil(down.length / 2) * STEP, rest = edges.length - up.length - down.length;
  return `<svg class="nmap" viewBox="0 -2 ${W} ${h + 4}">${paths}${nodes}${node(it, CX, top, true)}${words}</svg>
    ${rest ? `<p class="muted small">${rest > 1 ? `${rest} autres liens` : '1 autre lien'} dans la liste.</p>` : ''}`;
}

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
