import { esc, I, chip, plain, domain } from '../../core/util.js';
import { S, newItem, saveItem, patch, linked, unlink, canEdit, itemTags } from '../../core/store.js';
import { kindOwner } from '../../core/modules.js';
import { SH, sheet, showSheet, openEditor, renderEditor, toast } from '../../core/ui.js';
import { layout, NW, NH } from './graph.js';
import { place, route } from './free.js';
import { editMeta } from './model.js';

// ---------------------------------------------------------------------------
// Onglet « Notes » d'un livre : la carte des idées.
// Une note du livre = note ou signet lié au livre. Lien logique : meta.rels = { id de l'autre note: type },
// porté par la note qui dépend de l'autre (« cette note est un exemple de… »).
// ---------------------------------------------------------------------------
// type : [mot au-dessus de la note, mot si la carte montre le lien à l'envers (boucle), phrase du choix, phrase vue de l'autre note]
const RELS = {
  example: ['Exemple', 'A pour exemple', 'un exemple de', 'A pour exemple'],
  develops: ['Développe', 'Développée par', 'un développement de', 'Est développée par'],
  opposes: ['S’oppose', 'S’oppose', 'opposée à', 'Est opposée à'],
  follows: ['Suite', 'Précède', 'la suite de', 'A pour suite']
};
export const isBookNote = x => (x.kind === 'note' || x.kind === 'bookmark') && !!kindOwner(x.kind);
export const notesOf = b => linked(b.id).filter(isBookNote).sort((x, y) => x.created_at.localeCompare(y.created_at));
const nameOf = n => n.title.trim() || (n.url ? domain(n.url) : '') || plain(n.body).slice(0, 40) || 'Sans titre';
// Liens logiques entre les notes données
const relsAmong = notes => {
  const ids = new Set(notes.map(n => n.id));
  return notes.flatMap(n => Object.entries(n.meta?.rels || {}).filter(([to, t]) => ids.has(to) && to !== n.id && RELS[t]).map(([to, type]) => ({ from: n.id, to, type })));
};

// ---------------------------------------------------------------------------
// Dessin : l'idée de départ en haut, ce qui en dépend dessous ; les notes seules en bas (placement : graph.js)
// ---------------------------------------------------------------------------
function twoLines(s, max = 20) {
  const lines = [''];
  for (const w of s.split(/\s+/)) {
    const cur = lines[lines.length - 1];
    if (!cur) lines[lines.length - 1] = w;
    else if ((cur + ' ' + w).length <= max) lines[lines.length - 1] = cur + ' ' + w;
    else lines.push(w);
  }
  const out = lines.slice(0, 2).map(l => (l.length > max ? l.slice(0, max - 1) + '…' : l));
  if (lines.length > 2 && !out[1].endsWith('…')) out[1] = out[1].slice(0, max - 1) + '…';
  return out;
}

const pathsOf = lines => lines.map(l => `<path d="M${l.pts.map(p => p.join(' ')).join('L')}"/>`).join('');
const wordsOf = lines => lines.filter(l => l.word).map(({ word: w }) => `<text class="bm-rel" x="${w.x}" y="${w.y}">${RELS[w.e.type][w.back ? 1 : 0]}</text>`).join('');
const routed = (pos, edges) => route(pos, edges, e => RELS[e.type][0]);

// Positions de toutes les notes du livre : celles choisies à la main, sinon celles du rangement automatique
export function mapState(b) {
  const notes = notesOf(b), ids = notes.map(n => n.id), edges = relsAmong(notes);
  return { edges, pos: place(ids, edges, b.meta?.map || Object.fromEntries(layout(ids, edges).pos)) };
}
// Pendant un déplacement : bouge les notes et retrace les liens, sans recréer les notes
export function drawLinks(svg, pos, edges) {
  const { lines, width, height } = routed(pos, edges), w = Math.max(width, parseFloat(svg.style.width)), h = Math.max(height, parseFloat(svg.style.height));
  svg.style.width = w + 'px';
  svg.style.height = h + 'px';
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.querySelector('.bm-sep')?.remove();
  svg.querySelector('.bm-paths').innerHTML = pathsOf(lines);
  svg.querySelector('.bm-words').innerHTML = wordsOf(lines);
  svg.querySelectorAll('.bm-node').forEach(g => g.setAttribute('transform', `translate(${pos.get(g.dataset.id).join(' ')})`));
}

function mapSVG(b, notes, sel, movable) {
  const edges = relsAmong(notes), linkedIds = new Set(edges.flatMap(e => [e.from, e.to]));
  let m;
  if (b.meta?.map) {
    const all = mapState(b).pos, pos = new Map(notes.map(n => [n.id, all.get(n.id)]));
    m = { pos, label: 0, ...routed(pos, edges) };
  } else m = layout(notes.map(n => n.id), edges);
  const nodes = notes.map(n => {
    const t = twoLines(nameOf(n));
    return `<g class="bm-node ${linkedIds.has(n.id) ? '' : 'alone'} ${sel === n.id ? 'on' : ''}" transform="translate(${m.pos.get(n.id).join(' ')})" data-act="bk-note" data-id="${n.id}" role="button" aria-label="${esc(nameOf(n))}">
      <rect x="${-NW / 2}" y="0" width="${NW}" height="${NH}" rx="8"/>${t.map((l, i) => `<text x="0" y="${(t.length > 1 ? 19 : 27) + i * 16}">${esc(l)}</text>`).join('')}</g>`;
  }).join('');
  return `<div class="bm-scroll"><svg class="bm" ${movable ? `data-map="${b.id}"` : ''} style="width:${m.width}px;height:${m.height}px" viewBox="0 0 ${m.width} ${m.height}"><g class="bm-paths">${pathsOf(m.lines)}</g>${m.label ? `<text class="bm-sep" x="${m.width / 2}" y="${m.label}">Sans lien logique</text>` : ''}${nodes}<g class="bm-words">${wordsOf(m.lines)}</g></svg></div>`;
}

// ---------------------------------------------------------------------------
// Note touchée : extrait, liens logiques, ouvrir, relier, retirer
// ---------------------------------------------------------------------------
function panel(b, notes) {
  const n = notes.find(x => x.id === S.ui.bkSel);
  if (!n) return `<p class="muted small">${notes.length > 1 ? 'Touche une note pour l’ouvrir ou la relier à une autre.' : 'Touche la note pour l’ouvrir.'}${canEdit(b) && notes.length > 1 && !tagOf(notesOf(b)) ? ' Appui long pour la déplacer.' : ''}</p>`;
  const edit = canEdit(n), text = plain(n.body).slice(0, 140);
  const rels = relsAmong(notes).filter(r => r.from === n.id || r.to === n.id).map(r => {
    const mine = r.from === n.id, other = S.items.get(mine ? r.to : r.from);
    const x = canEdit(S.items.get(r.from)) ? `<button type="button" class="x" data-act="bk-rel-del" data-from="${r.from}" data-to="${r.to}" aria-label="Retirer ce lien">×</button>` : '';
    return `<div class="bm-line"><span>${mine ? `Est ${RELS[r.type][2]}` : RELS[r.type][3]} <b>${esc(nameOf(other))}</b></span>${x}</div>`;
  }).join('');
  return `<div class="bm-card"><b class="bm-title">${esc(nameOf(n))}</b>${text ? `<div class="muted small">${esc(text)}</div>` : ''}${rels}
    <div class="bm-acts"><button type="button" class="btn" data-act="edit" data-id="${n.id}">Ouvrir</button>
      ${edit && notes.length > 1 ? `<button type="button" class="btn" data-act="bk-rel" data-id="${n.id}">Relier</button>` : ''}
      ${edit && canEdit(b) ? `<button type="button" class="link danger" data-act="bk-note-off" data-id="${n.id}">Retirer du livre</button>` : ''}</div></div>`;
}

// Tag choisi, s'il existe dans ce livre. Carte filtrée : les notes ne se déplacent pas.
const tagOf = all => (all.some(n => itemTags(n).includes(S.ui.bkTag)) ? S.ui.bkTag : '');

export function notesTab(b) {
  const all = notesOf(b), tags = [...new Set(all.flatMap(itemTags))].sort((x, y) => x.localeCompare(y, 'fr'));
  const tag = tagOf(all);
  const notes = tag ? all.filter(n => itemTags(n).includes(tag)) : all;
  const count = t => ` <small>${all.filter(n => itemTags(n).includes(t)).length}</small>`;
  const chips = tags.length ? `<div class="chips scroll">${chip('Tout', !tag, 'bk-tag', '')}${tags.map(t => chip('#' + esc(t), tag === t, 'bk-tag', t, count(t))).join('')}</div>` : '';
  const add = canEdit(b) ? `<div class="bm-add">${kindOwner('note') ? `<button type="button" class="chip" data-act="bk-note-new">${I.plus}Note</button>` : ''}<button type="button" class="chip" data-act="link-open" data-id="${b.id}">${I.link}Lier</button>${b.meta?.map && !tag ? `<button type="button" class="chip" data-act="bk-map-auto">${I.grid}Ranger</button>` : ''}</div>` : '';
  return `${chips}${notes.length ? `${mapSVG(b, notes, S.ui.bkSel, !tag && notes.length > 1 && canEdit(b))}<div id="bm-panel">${panel(b, notes)}</div>` : '<p class="muted pad">Aucune note sur ce livre. Crée la première, ou lie une note existante.</p>'}${add}`;
}

// ---------------------------------------------------------------------------
// Feuille « Relier » : un type de lien, puis une ou plusieurs notes ; changer de type pour en ajouter d'autres
// ---------------------------------------------------------------------------
function drawRel() {
  const b = S.items.get(SH.editingId), n = S.items.get(S.ui.bkSel), type = S.ui.bkRel, rels = n.meta?.rels || {};
  const row = x => {
    const mine = rels[x.id], theirs = x.meta?.rels?.[n.id];
    const now = RELS[mine] ? `Est ${RELS[mine][2]}` : RELS[theirs] ? RELS[theirs][3] : '';
    return `<button class="row link-pick" data-act="bk-rel-set" data-id="${x.id}" aria-pressed="${mine === type}"><div class="row-main"><div class="row-title">${esc(nameOf(x))}</div>${now ? `<div class="row-meta"><span>${now}</span></div>` : ''}</div>${mine === type ? I.check : ''}</button>`;
  };
  const top = sheet.scrollTop;
  sheet.innerHTML = `<div class="sheet-head"><span></span><span class="sheet-kind">Relier</span><button class="link strong" data-act="bk-rel-back">OK</button></div>
    <b class="bm-title">${esc(nameOf(n))}</b>
    <div class="sub-title bm-step">Cette note est…</div>
    <div class="chips wrap">${Object.entries(RELS).map(([k, r]) => chip(r[2], type === k, 'bk-rel-type', k)).join('')}</div>
    <div class="sub-title bm-step">Quelles notes du livre ?</div>
    <div class="list">${notesOf(b).filter(x => x.id !== n.id).map(row).join('')}</div>`;
  sheet.scrollTop = top;
}
const setRels = (n, rels) => patch(n.id, { meta: { ...(n.meta || {}), rels } });
const without = (n, id) => { const r = { ...(n.meta?.rels || {}) }; delete r[id]; return r; };
// remet d'anciens liens logiques, sans toucher au reste de meta
const undoRels = before => () => { before.forEach(([id, rels]) => setRels(S.items.get(id), rels)); if (SH.mode === 'editor') renderEditor(); };

export const noteActs = {
  'bk-tab': el => { SH.tab = el.dataset.v; renderEditor(); },
  'bk-tag': el => { S.ui.bkTag = el.dataset.v; renderEditor(); },
  // la carte reste en place : seuls la note choisie et son encart changent
  'bk-note': el => {
    const b = S.items.get(SH.editingId);
    S.ui.bkSel = S.ui.bkSel === el.dataset.id ? null : el.dataset.id;
    sheet.querySelectorAll('.bm-node').forEach(g => g.classList.toggle('on', g.dataset.id === S.ui.bkSel));
    const shown = new Set([...sheet.querySelectorAll('.bm-node')].map(g => g.dataset.id));
    const box = sheet.querySelector('#bm-panel');
    box.innerHTML = panel(b, notesOf(b).filter(n => shown.has(n.id)));
    if (S.ui.bkSel) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  },
  // retour au rangement automatique
  'bk-map-auto': () => {
    const id = SH.editingId, map = S.items.get(id)?.meta?.map;
    editMeta(id, { map: null });
    renderEditor();
    toast('Carte rangée', () => { editMeta(id, { map }); if (SH.mode === 'editor' && SH.editingId === id) renderEditor(); });
  },
  'bk-note-new': () => {
    const n = saveItem(newItem({ kind: 'note', links: [SH.editingId], tags: S.ui.bkTag ? [S.ui.bkTag] : [] }));
    SH.draftId = n.id;
    openEditor(n.id, { focus: 'title' });
  },
  'bk-note-off': el => {
    const b = S.items.get(SH.editingId), n = S.items.get(el.dataset.id);
    if (!b || !n) return;
    const before = [[b.id, b.links || []], [n.id, n.links || []]];
    unlink(b.id, n.id);
    renderEditor();
    toast('Note retirée du livre', () => {
      for (const [id, links] of before) if (links.includes(id === b.id ? n.id : b.id)) patch(id, { links });
      if (SH.editingId === b.id) renderEditor();
    });
  },
  'bk-rel': el => { S.ui.bkSel = el.dataset.id; S.ui.bkRel ||= 'example'; SH.mode = 'link'; drawRel(); showSheet(); sheet.scrollTop = 0; },
  'bk-rel-type': el => { S.ui.bkRel = el.dataset.v; drawRel(); },
  'bk-rel-back': () => openEditor(SH.editingId),
  // toucher une note pose le lien, la retoucher l'enlève
  'bk-rel-set': el => {
    const n = S.items.get(S.ui.bkSel), to = S.items.get(el.dataset.id);
    if (!n || !to) return;
    if (n.meta?.rels?.[to.id] === S.ui.bkRel) setRels(n, without(n, to.id));
    else {
      // un seul lien entre deux mêmes notes : le nouveau remplace le lien inverse
      if (to.meta?.rels?.[n.id] && canEdit(to)) setRels(to, without(to, n.id));
      setRels(n, { ...(n.meta?.rels || {}), [to.id]: S.ui.bkRel });
    }
    drawRel();
  },
  'bk-rel-del': el => {
    const n = S.items.get(el.dataset.from);
    if (!n) return;
    const before = [[n.id, n.meta?.rels || {}]];
    setRels(n, without(n, el.dataset.to));
    renderEditor();
    toast('Lien logique retiré', undoRels(before));
  }
};
