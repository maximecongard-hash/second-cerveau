import { $, I, esc, empty, sec, chip } from './util.js';
import { S, newItem, saveItem, patch, live, linked, linkedIds, link, unlink, mentionsOf, findByTitle, canEdit } from './store.js';
import { ACTS, kindOwner } from './modules.js';
import { SH, sheet, showSheet, closeSheet, openEditor, renderEditor, toast } from './ui.js';

// ---------------------------------------------------------------------------
// Liens entre éléments : bloc de l'éditeur, section de page, feuille « Lier à… »
// Le cœur affiche les éléments de tous les modules via le registre, sans importer de module.
// ---------------------------------------------------------------------------
export const kindLabel = k => kindOwner(k)?.kindLabel?.[k] || k;
const titleOf = x => esc(x.title) || '<i>Sans titre</i>';
const linkable = i => !['inbox', 'area'].includes(i.kind) && kindOwner(i.kind)?.searchable?.(i) !== false;

// Phrase autour de la première citation [[titre]] d'un texte, citation surlignée
function excerpt(body, title) {
  const key = `[[${title.toLowerCase()}]]`;
  const line = (body || '').split('\n').find(l => l.toLowerCase().includes(key)) || '';
  const at = line.toLowerCase().indexOf(key);
  if (at < 0) return '';
  const clean = s => s.replace(/\[\[|\]\]|\*\*|`/g, '').replace(/^\s*(#{1,3}|[-*]( \[[ x]\])?)\s+/i, '');
  const before = clean(line.slice(0, at)), after = clean(line.slice(at + key.length));
  return `${before.length > 60 ? '…' + esc(before.slice(-60)) : esc(before)}<mark>${esc(line.slice(at + 2, at + key.length - 2))}</mark>${after.length > 60 ? esc(after.slice(0, 60)) + '…' : esc(after)}`;
}

// Voisins d'un élément : liens posés à la main, éléments qui le citent, éléments qu'il cite
export function neighbours(id) {
  const it = S.items.get(id);
  if (!it) return [];
  const out = new Set([...linkedIds(id), ...mentionsOf(it).map(x => x.id)]);
  for (const m of (it.body || '').matchAll(/\[\[([^\]\n]+)\]\]/g)) { const hit = findByTitle(m[1]); if (hit) out.add(hit.id); }
  out.delete(id);
  return [...out].map(i => S.items.get(i)).filter(i => i && i.status !== 'trashed' && i.kind !== 'area');
}

// Projets d'un élément : celui où il est rangé (parent_id) et ceux qui lui sont liés, pour l'écran c'est pareil
export function projectsOf(it) {
  const ids = new Set([it.parent_id, ...linkedIds(it.id)]);
  return [...ids].map(i => i && S.items.get(i)).filter(p => p && p.kind === 'project' && p.status !== 'trashed');
}

// Bloc « Liés » + « Cité par » d'un éditeur ; extra : HTML ajouté par le module (ex. « + Action liée »)
// parent : { item, act } pour montrer en tête l'élément où celui-ci est rangé (le projet d'une note)
// skip : éléments que la fiche montre ailleurs (les notes d'un livre)
export function linksBlock(it, extra = '', parent = null, skip = () => false) {
  const ls = linked(it.id).filter(x => x.id !== parent?.item.id && !skip(x));
  const all = parent ? [parent.item, ...ls] : ls;
  const ms = mentionsOf(it).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const row = x => `<div class="link-item"><button class="sub-item link" data-act="edit" data-id="${x.id}"><span class="link-ic" aria-hidden="true">${kindIcon(x.kind)}</span><span class="link-kind">${esc(kindLabel(x.kind))}</span>${titleOf(x)}</button><button class="x" data-act="${x === parent?.item ? parent.act : 'link-del'}" data-id="${x.id}" aria-label="Retirer le lien">×</button></div>`;
  return `<div class="sub-list"><div class="sub-title">Liés${all.length ? ` (${all.length})` : ''}</div>${all.map(row).join('')}
      <button class="link small-link" data-act="link-open" data-id="${it.id}">+ Lier à…</button>${extra}</div>
    ${ms.length ? `<div class="sub-list"><div class="sub-title">Cité par (${ms.length})</div>${ms.map(x => `<button class="cite" data-act="edit" data-id="${x.id}"><span class="link-kind">${esc(kindLabel(x.kind))}</span><b>${titleOf(x)}</b><span class="cite-text">${excerpt(x.body, it.title)}</span></button>`).join('')}</div>` : ''}`;
}

// Titre changé : les [[ancien titre]] deviennent [[nouveau]]. Rien si un autre élément porte encore l'ancien titre.
export function renameCitations(id, from, to) {
  const old = from.trim(), next = to.trim();
  if (!old || !next || old === next || /[\[\]]/.test(next) || findByTitle(old)) return;
  const re = new RegExp(`\\[\\[${old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]\\]`, 'gi');
  const done = [];
  for (const x of live()) {
    if (x.id === id || !canEdit(x) || !x.body) continue;
    const body = x.body.replace(re, () => `[[${next}]]`);
    if (body !== x.body) { done.push([x.id, x.body]); patch(x.id, { body }); }
  }
  if (done.length) toast(done.length > 1 ? `Liens mis à jour dans ${done.length} éléments` : 'Lien mis à jour dans 1 élément',
    () => done.forEach(([i, body]) => patch(i, { body })));
}

// Section « Liés » d'une page (fiche projet…), avec les lignes propres à chaque module
export const itemRow = x => (kindOwner(x.kind)?.row || (y => `<div class="row" data-act="edit" data-id="${y.id}"><div class="row-main"><div class="row-title">${titleOf(y)}</div></div></div>`))(x);
export function linkedSection(it, skip = new Set()) {
  const ls = linked(it.id).filter(x => !skip.has(x.id));
  return sec('Liés', ls.map(itemRow).join('') || '<div class="muted pad">Aucun lien.</div>', `<button class="link" data-act="link-open" data-id="${it.id}">+ Lier</button>`);
}

// ---------------------------------------------------------------------------
// Feuille « Lier à… »
// ---------------------------------------------------------------------------
// Pastilles de type : les plus courants d'abord, avec leur icône ; les autres prennent celle de leur module
const TYPES = { project: I.folder, task: I.checkCircle, note: I.note, book: I.book, bookmark: I.external };
export const kindIcon = k => TYPES[k] || kindOwner(k)?.icon || '';
const rank = k => (Object.keys(TYPES).indexOf(k) + 1) || 99;
// une action terminée ne se propose plus ; un livre ou un signet lu reste proposé
function candidates() {
  const have = new Set(linkedIds(SH.linkFrom));
  const parent = S.items.get(SH.linkFrom)?.parent_id;
  return live().filter(i => i.id !== SH.linkFrom && i.id !== parent && !have.has(i.id) && !(['note', 'bookmark'].includes(i.kind) && i.parent_id === SH.linkFrom) && linkable(i) && !(i.kind === 'task' && i.status === 'done'));
}
function typeChips() {
  const kinds = [...new Set(candidates().map(i => i.kind))].sort((a, b) => rank(a) - rank(b) || kindLabel(a).localeCompare(kindLabel(b), 'fr'));
  if (kinds.length < 2) return '';
  return chip('Tout', !SH.linkKind, 'link-type', '') +
    kinds.map(k => chip(kindIcon(k) + esc(kindLabel(k)), SH.linkKind === k, 'link-type', k)).join('');
}
function linkResults(q) {
  q = q.trim().toLowerCase();
  let res = candidates();
  if (SH.linkKind) res = res.filter(i => i.kind === SH.linkKind);
  if (q) res = res.filter(i => (i.title + ' ' + i.body + ' ' + (i.url || '')).toLowerCase().includes(q));
  res = res.sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 40);
  return res.length ? res.map(i => `<button class="row link-pick" data-act="link-add" data-id="${i.id}"><div class="row-main"><div class="row-title">${titleOf(i)}</div>
      <div class="row-meta"><span>${esc(kindLabel(i.kind))}</span>${i.status === 'done' ? '<span>Terminé</span>' : ''}${i.status === 'someday' ? '<span>Un jour</span>' : ''}</div></div></button>`).join('')
    : empty(q ? 'Aucun résultat' : 'Rien à lier pour l’instant');
}
export function openLinkPicker(from) {
  SH.linkBack = SH.mode === 'editor';
  SH.mode = 'link';
  SH.linkFrom = from;
  SH.linkKind = '';
  sheet.innerHTML = `<div class="sheet-head"><button class="link" data-act="link-back">${SH.linkBack ? 'Retour' : 'Annuler'}</button><span class="sheet-kind">Lier à…</span><span></span></div>
    <input id="link-q" class="search" type="search" placeholder="Rechercher" data-live="link" autocomplete="off">
    <div id="link-types" class="chips wrap link-types">${typeChips()}</div>
    <div id="link-results" class="list">${linkResults('')}</div>`;
  showSheet();
  sheet.scrollTop = 0;
  $('#link-q').focus();
}
export function liveLinkSearch(q) {
  const box = $('#link-results');
  if (box) box.innerHTML = linkResults(q);
}
function leavePicker() {
  if (SH.linkBack) openEditor(SH.linkFrom);
  else closeSheet();
}

Object.assign(ACTS, {
  'link-open': el => openLinkPicker(el.dataset.id),
  'link-back': () => leavePicker(),
  'link-type': el => {
    SH.linkKind = el.dataset.v;
    $('#link-types').innerHTML = typeChips();
    liveLinkSearch($('#link-q').value);
  },
  'link-add': el => {
    link(SH.linkFrom, el.dataset.id);
    toast('Lien ajouté');
    leavePicker();
  },
  'link-del': el => {
    const from = SH.editingId, to = el.dataset.id;
    unlink(from, to);
    renderEditor();
    toast('Lien retiré', () => { link(from, to); if (SH.editingId === from) renderEditor(); });
  },
  // [[Titre]] : ouvre l'élément de ce titre, sinon crée la note
  wiki: el => {
    const t = el.dataset.title;
    const hit = findByTitle(t);
    if (hit) { openEditor(hit.id); return; }
    if (!kindOwner('note')) { toast(`Aucun élément « ${t} »`); return; }
    openEditor(saveItem(newItem({ kind: 'note', title: t })).id);
  },
  pin: el => {
    const it = S.items.get(el.dataset.id);
    if (!it) return;
    patch(it.id, { pinned: !it.pinned });
    if (SH.mode === 'editor') renderEditor();
  }
});
