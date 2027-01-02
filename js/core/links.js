import { $, I, esc, empty, sec, chip } from './util.js';
import { S, newItem, saveItem, patch, live, liveAll, linked, linkedIds, link, unlink, mentionsOf, findByTitle, wikiRank, canEdit, isMine, meId } from './store.js';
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

// ---------------------------------------------------------------------------
// Tous les liens en un seul endroit, qu'ils soient écrits dans un texte ([[titre]]), posés avec « Lier à… » (links)
// ou précisés (meta.rels = { id de l'autre : type }, porté par l'élément qui dépend de l'autre).
// ---------------------------------------------------------------------------
// type : [vu de l'élément qui porte le lien, vu de l'autre, phrase du choix « Cette note est… »]
export const RELS = {
  cite: ['Cite', 'Citée par'],
  link: ['Liée à', 'Liée à'],
  example: ['Exemple de', 'A pour exemple', 'un exemple de'],
  develops: ['Développe', 'Développée par', 'un développement de'],
  opposes: ['S’oppose à', 'S’oppose à', 'opposée à'],
  follows: ['Suite de', 'A pour suite', 'la suite de']
};
export const REL_TYPES = ['example', 'develops', 'opposes', 'follows'];

// Un seul lien par paire : le type choisi l'emporte sur la citation, qui l'emporte sur le lien simple.
// Lien : { from, to, type, text : cité dans un texte, hand : posé avec « Lier à… » }
export function allEdges() {
  const items = liveAll().filter(i => i.kind !== 'area'), ids = new Set(items.map(i => i.id)), titles = new Map(), pairs = new Map();
  const put = (from, to, type, flag) => {
    if (from === to || !ids.has(to)) return;
    const k = from < to ? from + to : to + from;
    if (!pairs.has(k)) pairs.set(k, { from, to, type, text: false, hand: false });
    if (flag) pairs.get(k)[flag] = true;
  };
  const key = (owner, title) => owner + '|' + title.trim().toLowerCase();
  for (const i of items) {
    const k = key(i.user_id, i.title), cur = titles.get(k);
    if (i.title.trim() && (!cur || wikiRank(i) < wikiRank(cur))) titles.set(k, i);
  }
  for (const i of items) for (const [to, t] of Object.entries(i.meta?.rels || {})) if (REL_TYPES.includes(t)) put(i.id, to, t);
  for (const i of items) {
    if (!i.body?.includes('[[')) continue;
    for (const m of i.body.matchAll(/\[\[([^\]\n]+)\]\]/g)) {
      const hit = titles.get(key(i.user_id, m[1])) || titles.get(key(meId(), m[1]));
      if (hit) put(i.id, hit.id, 'cite', 'text');
    }
  }
  for (const i of items) for (const to of i.links || []) put(i.id, to, 'link', 'hand');
  return [...pairs.values()];
}
export const edgesOf = id => allEdges().filter(e => e.from === id || e.to === id);
// Phrase où l'un des deux cite l'autre
export const edgeExcerpt = e => {
  const a = S.items.get(e.from), b = S.items.get(e.to);
  return excerpt(a.body, b.title) || excerpt(b.body, a.title);
};
const withoutRel = (it, id) => { const r = { ...(it.meta?.rels || {}) }; delete r[id]; return r; };
const putRels = (it, rels) => patch(it.id, { meta: { ...(it.meta || {}), rels } });
// Précise un lien, ou retire la précision (type vide). Un seul sens entre deux éléments : le nouveau remplace l'inverse.
export function setRel(from, to, type) {
  const a = S.items.get(from), b = S.items.get(to);
  if (!a || !b) return;
  if (b.meta?.rels?.[from] && canEdit(b)) putRels(b, withoutRel(b, from));
  if (type) putRels(a, { ...withoutRel(a, to), [to]: type });
  else if (a.meta?.rels?.[to]) putRels(a, withoutRel(a, to));
}
// Retire le lien entre deux éléments, sauf s'il est écrit dans un texte. Renvoie de quoi annuler.
export function unrelate(a, b) {
  const before = [[a, b], [b, a]].map(([x, y]) => { const it = S.items.get(x); return { x, y, linked: !!it?.links?.includes(y), rel: it?.meta?.rels?.[y] }; });
  setRel(a, b, null);
  unlink(a, b);
  return () => before.forEach(({ x, y, linked, rel }) => {
    if (rel) setRel(x, y, rel);
    const it = S.items.get(x);
    if (linked && it && !it.links?.includes(y)) patch(x, { links: [...(it.links || []), y] });
  });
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
    if (!link(SH.linkFrom, el.dataset.id)) return;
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
    const from = S.items.get(SH.editingId); // texte partagé : le titre se cherche d'abord chez son propriétaire
    const hit = (from && !isMine(from) && findByTitle(t, from.user_id)) || findByTitle(t);
    if (hit) { openEditor(hit.id); return; }
    if (!kindOwner('note')) { toast(`Aucun élément « ${t} »`); return; }
    openEditor(saveItem(newItem({ kind: 'note', title: t })).id, { tab: 'edit' });
  },
  pin: el => {
    const it = S.items.get(el.dataset.id);
    if (!it) return;
    patch(it.id, { pinned: !it.pinned });
    if (SH.mode === 'editor') renderEditor();
  }
});
