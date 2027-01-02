import { esc, I, empty, chip, plain, domain, webUrl, fmtAgo, sec, itemDateHtml } from '../../core/util.js';
import { S, live, ofKind, itemTags, findByTitle } from '../../core/store.js';
import { groupOf } from './groups.js';
import { planHTML } from './plan.js';
import { carteHTML, isWide } from './map.js';
import { received, shareMeta, isNewShare, newNotes } from '../../core/share.js';
import { projectsOf, allEdges } from '../../core/links.js';

// ---------------------------------------------------------------------------
// Lignes et vues du module Notes : notes, signets, épinglés
// ---------------------------------------------------------------------------
export const KINDS = ['note', 'bookmark'];
const byPin = (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updated_at.localeCompare(a.updated_at);
const pinMark = it => (it.pinned ? `<span class="pin-mark" aria-label="Épinglé">${I.pin}</span>` : '');
// compté une fois pour toute la liste : tous les liens, y compris ceux écrits dans les textes
let counts = null;
function linkCount(id) {
  if (!counts) {
    counts = new Map();
    for (const e of allEdges()) for (const i of [e.from, e.to]) counts.set(i, (counts.get(i) || 0) + 1);
    queueMicrotask(() => { counts = null; });
  }
  return counts.get(id) || 0;
}
const linkMeta = it => { const n = linkCount(it.id); return n ? `<span class="m-link" title="Éléments liés">${I.link}${n}</span>` : ''; };
const projMeta = it => projectsOf(it).map(p => `<span class="m-proj">${esc(p.title)}</span>`).join('');
const tagsMeta = it => itemTags(it).map(t => `<span class="m-tag">#${esc(t)}</span>`).join('');
export const bmTitle = b => esc(b.title) || (b.url ? esc(domain(b.url)) : '<i>Sans titre</i>');

export function noteRow(n) {
  const snippet = plain(n.body).slice(0, 110);
  return `<div class="row" data-act="edit" data-id="${n.id}">
    <div class="row-icon">${I.note}</div>
    <div class="row-main"><div class="row-title">${pinMark(n)}${esc(n.title) || '<i>Sans titre</i>'}</div>${itemDateHtml(n)}
    ${snippet ? `<div class="row-snippet">${esc(snippet)}</div>` : ''}
    <div class="row-meta">${isNewShare(n) ? '<span class="m-new">Nouveau</span>' : ''}${shareMeta(n)}${projMeta(n)}${tagsMeta(n)}${linkMeta(n)}</div></div>
    ${n.image_path ? `<img class="thumb" data-img="${esc(n.image_path)}" alt="">` : ''}
  </div>`;
}
export function bookmarkRow(b) {
  const read = b.status === 'done';
  const snippet = plain(b.body).slice(0, 90);
  return `<div class="row bm ${read ? 'read' : ''}" data-act="edit" data-id="${b.id}">
    <div class="row-icon">${I.link}</div>
    <div class="row-main"><div class="row-title">${pinMark(b)}${bmTitle(b)}</div>${itemDateHtml(b)}
    ${snippet ? `<div class="row-snippet">${esc(snippet)}</div>` : ''}
    <div class="row-meta">${shareMeta(b)}${b.url && b.title ? `<span>${esc(domain(b.url))}</span>` : ''}${read ? '<span>Lu</span>' : ''}${projMeta(b)}${tagsMeta(b)}${linkMeta(b)}</div></div>
    ${webUrl(b.url) ? `<a class="icon-btn open-btn" data-act="open-url" href="${webUrl(b.url)}" target="_blank" rel="noopener" aria-label="Ouvrir le lien">${I.external}</a>` : ''}
  </div>`;
}
export const anyRow = it => (it.kind === 'bookmark' ? bookmarkRow(it) : noteRow(it));

// ---------------------------------------------------------------------------
// Listes (rafraîchies seules pendant la saisie d'une recherche)
// ---------------------------------------------------------------------------
const matches = (it, q) => (it.title + ' ' + it.body + ' ' + (it.url || '') + ' ' + itemTags(it).join(' ')).toLowerCase().includes(q);
const tagChips = (list, cur, act) => {
  const tags = [...new Set(list.flatMap(itemTags))].sort((a, b) => a.localeCompare(b, 'fr'));
  return tags.length ? `<div class="chips scroll">${tags.map(t => chip('#' + esc(t), cur === t, act, t)).join('')}</div>` : '';
};

// Notes reçues (partagées avec moi) : les nouvelles en haut, les autres sous les miennes ou seules avec « Partagées »
export function notesList() {
  const q = S.ui.noteQuery.trim().toLowerCase();
  const pick = list => {
    if (S.ui.noteTag) list = list.filter(n => itemTags(n).includes(S.ui.noteTag));
    if (q) list = list.filter(n => matches(n, q));
    return list.sort(byPin);
  };
  const fresh = pick(newNotes()), got = pick(received('note').filter(n => !isNewShare(n)));
  const top = fresh.length ? sec(`Nouvelles · ${fresh.length}`, fresh.map(noteRow).join('')) : '';
  if (S.ui.noteScope === 'shared' && received('note').length) return top + got.map(noteRow).join('') || empty('Aucune note trouvée');
  const list = pick(ofKind('note'));
  const shared = got.length ? sec(`Partagées avec moi · ${got.length}`, got.map(noteRow).join('')) : '';
  // sous des nouvelles, mes notes ont leur titre
  const mine = html => (top ? sec('Mes notes', html) : html);
  // un tag filtre le plan et la carte ; seule une recherche donne une liste de résultats
  if (!q && list.length) {
    // un signet n'est ici que s'il est dans le groupe d'un livre ou d'un projet
    const all = [...list, ...pick(ofKind('bookmark').filter(groupOf))], ids = new Set(all.map(n => n.id));
    const edges = allEdges().filter(e => ids.has(e.from) && ids.has(e.to));
    const map = S.ui.noteView === 'carte';
    const choice = `<div class="seg full np-seg">${[['plan', 'Plan'], ['carte', 'Carte']].map(([v, l]) => `<button class="${map === (v === 'carte') ? 'on' : ''}" data-act="note-view" data-v="${v}">${l}</button>`).join('')}</div>`;
    return top + choice + (map ? carteHTML : planHTML)(all, edges) + shared;
  }
  // recherche sans note de ce titre : la créer d'ici
  const make = q && S.ui.noteScope !== 'shared' && !findByTitle(q) ? `<button class="row np-new" data-act="note-create">Créer « ${esc(S.ui.noteQuery.trim())} »</button>` : '';
  return top + (list.length ? mine(list.map(noteRow).join('')) : got.length || fresh.length ? '' : empty(q || S.ui.noteTag ? 'Aucune note trouvée' : 'Aucune note', q ? '' : 'Ton second cerveau commence ici : idées, références, apprentissages.')) + make + shared;
}
export function bookmarksList() {
  const q = S.ui.bmQuery.trim().toLowerCase();
  let list = ofKind('bookmark');
  if (S.ui.bmFilter === 'todo') list = list.filter(b => b.status !== 'done');
  if (S.ui.bmFilter === 'done') list = list.filter(b => b.status === 'done');
  if (S.ui.bmTag) list = list.filter(b => itemTags(b).includes(S.ui.bmTag));
  if (q) list = list.filter(b => matches(b, q));
  list.sort(byPin);
  let got = received('bookmark');
  if (S.ui.bmFilter === 'todo') got = got.filter(b => b.status !== 'done');
  if (S.ui.bmFilter === 'done') got = got.filter(b => b.status === 'done');
  if (S.ui.bmTag) got = got.filter(b => itemTags(b).includes(S.ui.bmTag));
  if (q) got = got.filter(b => matches(b, q));
  const shared = got.length ? sec(`Partagés avec moi · ${got.length}`, got.sort(byPin).map(bookmarkRow).join('')) : '';
  if (list.length || shared) return list.map(bookmarkRow).join('') + shared;
  return q || S.ui.bmTag ? empty('Aucun signet trouvé')
    : S.ui.bmFilter === 'todo' ? empty('Rien à lire', 'Partage une page vers Brain, puis choisis « Signet » au tri.')
    : empty('Aucun signet');
}

// ---------------------------------------------------------------------------
// Vues
// ---------------------------------------------------------------------------
export const views = {};
// Grand écran : la liste à gauche, la note ouverte à droite (dock, voir core/ui.js) et le bouton d'ajout dans l'en-tête
const layout = (v, kind = 'note') => ({ skin: 'cards', ...(isWide()
  ? { ...v, dock: kind === 'bookmark' ? 'Choisis un signet pour le lire ici' : 'Choisis une note pour la lire ici',
      right: `<button class="btn primary gh-note" data-act="fab" data-v="${kind}">${I.plus}${kind === 'bookmark' ? 'Nouveau signet' : 'Nouvelle note'}</button>` }
  : { ...v, fab: kind }) });
// « Les miennes / Partagées » : seulement quand on m'a partagé des notes
function scopeChips() {
  const n = received('note').length;
  if (!n) return '';
  const cur = S.ui.noteScope === 'shared' ? 'shared' : 'mine';
  return `<div class="chips scroll">${chip('Les miennes', cur === 'mine', 'note-scope', 'mine')}${chip('Partagées', cur === 'shared', 'note-scope', 'shared', ` <small>${n}</small>`)}</div>`;
}

views.notes = () => layout({
  title: 'Notes',
  html: `<input id="note-q" class="search" type="search" placeholder="Chercher ou créer une note" value="${esc(S.ui.noteQuery)}" data-live="notes" autocomplete="off">
    ${scopeChips()}
    ${tagChips(S.ui.noteScope === 'shared' ? received('note') : ofKind('note'), S.ui.noteTag, 'note-tag')}
    <div id="notes-list" class="list">${notesList()}</div>`
});

views.bookmarks = () => {
  const all = ofKind('bookmark');
  const todo = all.filter(b => b.status !== 'done').length;
  const filters = [['todo', 'À lire', todo], ['done', 'Lus', all.length - todo], ['all', 'Tous', all.length]];
  return layout({
    title: 'Signets',
    html: `<input id="bm-q" class="search" type="search" placeholder="Rechercher dans les signets" value="${esc(S.ui.bmQuery)}" data-live="bookmarks" autocomplete="off">
      <div class="chips scroll">${filters.map(([v, l, n]) => chip(l, S.ui.bmFilter === v, 'bm-filter', v, ` <small>${n}</small>`)).join('')}</div>
      ${tagChips(all, S.ui.bmTag, 'bm-tag')}
      <div id="bm-list" class="list">${bookmarksList()}</div>`
  }, 'bookmark');
};

views.pinned = () => {
  const list = live().filter(i => KINDS.includes(i.kind) && i.pinned).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  return layout({
    title: 'Épinglés',
    html: list.length ? `<div class="list">${list.map(anyRow).join('')}</div>`
      : empty('Rien d’épinglé', 'Dans une note ou un signet, touche « Épingler » pour le garder sous la main.')
  });
};
