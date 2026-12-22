import { esc, I, sec, chip, empty, md, today, cap, plural, fmtDate, fmtShort } from '../../core/util.js';
import { S, liveAll, ofKindAll, canEdit, isMine, linked, linkedIds, patch, unlink } from '../../core/store.js';
import { kindOwner } from '../../core/modules.js';
import { itemRow, linkedSection } from '../../core/links.js';
import { shareMeta, personName } from '../../core/share.js';
import { SH, sheet, showSheet, sheetHead } from '../../core/ui.js';
import { sectionsOf, sectionTree, secOf, branchOf, logsOf, logDate, typeLabel, TYPES } from './frise.js';
import { historyHTML } from './history.js';
import { taskRow } from './rows.js';

// ---------------------------------------------------------------------------
// Page d'un projet : trois onglets (Actions, Notes, Journal)
// État d'affichage, par projet : S.ui.projTab, S.ui.projSec (section filtrée : '' = toutes, '-' = sans section),
// S.ui.projFold (blocs dépliés en bas de page), S.ui.projShut (blocs d'actions repliés), S.ui.friseF (type d'entrée), S.ui.logN (entrées affichées)
// ---------------------------------------------------------------------------
const LOG_STEP = 15;
const firstDate = t => [t.scheduled_date, t.due_date].filter(Boolean).sort()[0] || '9999';
// En retard et datées d'abord, puis les plus anciennes
const byDate = (a, b) => firstDate(a).localeCompare(firstDate(b)) || a.created_at.localeCompare(b.created_at);
// « À suivre » : une date, ou le marque-page posé à la main (meta.next)
const dated = t => !!(t.scheduled_date || t.due_date);
const toFollow = t => dated(t) || !!t.meta?.next;
const MARK = '<svg viewBox="0 0 24 24"><path d="M7 4h10v16l-5-4-5 4z"/></svg>';
const byDone = (a, b) => (b.completed_at || '').localeCompare(a.completed_at || '');

// Prochaine action d'un projet : la première de « À suivre », sinon la plus ancienne
const nextOf = ts => [...ts].sort((a, b) => firstDate(a).localeCompare(firstDate(b)) || !!b.meta?.next - !!a.meta?.next || a.created_at.localeCompare(b.created_at))[0];

// ---------------------------------------------------------------------------
// Page Projets : une ligne par projet (avancement, prochaine action, nombre d'actions à faire)
// ---------------------------------------------------------------------------
function ring(open, done) {
  const c = 2 * Math.PI * 13;
  return `<svg class="pring ${open ? '' : 'full'}" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="13"/>${done ? `<circle class="on" cx="16" cy="16" r="13" stroke-dasharray="${(c * done / (open + done)).toFixed(1)} ${c.toFixed(1)}"/>` : ''}</svg>`;
}
function projectLine(p) {
  const ts = ofKindAll('task').filter(t => t.parent_id === p.id), by = st => ts.filter(t => t.status === st);
  const open = by('active'), waiting = by('waiting'), done = by('done').length, next = nextOf(open);
  const notes = liveAll().filter(n => (n.kind === 'note' || n.kind === 'bookmark') && n.parent_id === p.id && kindOwner(n.kind)).length;
  const sub = next ? esc(next.title) || '<i>Sans titre</i>' : waiting.length ? `En attente : ${esc(waiting[0].title)}`
    : ['Rien à faire', notes ? plural(notes, 'note ou signet', 'notes et signets') : done ? plural(done, 'action faite', 'actions faites') : ''].filter(Boolean).join(' · ');
  const meta = shareMeta(p) + (p.review_date && p.review_date <= today() && p.status !== 'done' ? '<span class="warn">À revoir</span>' : '');
  return `<a class="pline" href="#/project/${p.id}">${ring(open.length + waiting.length, done)}<span class="pline-main"><span class="pline-t">${esc(p.title) || '<i>Sans titre</i>'}</span><span class="pline-s">${sub}</span>${meta ? `<span class="row-meta">${meta}</span>` : ''}</span>${open.length ? `<span class="pline-n" aria-label="${open.length} à faire">${open.length}</span>` : ''}<span class="chev">${I.right}</span></a>`;
}
export const projectList = ps => `<div class="pblk">${ps.map(projectLine).join('')}</div>`;

// Bloc replié en bas de page
function fold(pid, key, label, inner, act = 'proj-fold') {
  const open = !!S.ui.projFold?.[pid + key];
  return `<button class="pfold" data-act="${act}" data-id="${pid}" data-v="${key}" aria-expanded="${open}"><span class="pfold-chev ${open ? 'open' : ''}">${I.right}</span>${label}</button>${open ? `<div class="pfold-in">${inner()}</div>` : ''}`;
}

// Bloc d'actions : « À suivre » (sans repli), « Sans section » ou une section (sid)
function block(pid, key, label, ts, row, { follow = false, sid = '' } = {}) {
  if (!ts.length) return '';
  const open = follow || !S.ui.projShut?.[pid + key], count = `<small>${ts.length}</small>`;
  const title = follow ? `<h2 class="pblk-t">${MARK}<span>${label}</span>${count}</h2>`
    : `<button class="pblk-t" data-act="proj-block" data-id="${pid}" data-v="${key}" aria-expanded="${open}"><span class="pfold-chev ${open ? 'open' : ''}">${I.right}</span><span>${label}</span>${count}</button>`;
  return `<section class="pblk ${follow ? 'follow' : ''}"><div class="pblk-h">${title}${sid ? `<button class="icon-btn" data-act="sec-menu" data-id="${sid}" aria-label="Options de la section">${I.menu}</button>` : ''}</div>${open ? ts.map(row).join('') : ''}</section>`;
}

// Section affichée ; '' si elle n'existe plus
export function currentSec(pid) {
  const v = S.ui.projSec?.[pid] || '';
  return v === '-' || sectionsOf(pid).some(s => s.id === v) ? v : '';
}
const secPath = s => { const up = s.meta?.sup && S.items.get(s.meta.sup); return `${up && up.status !== 'trashed' ? `${esc(up.title)} › ` : ''}${esc(s.title) || '<i>Sans titre</i>'}`; };

function actionsTab(p, tasks, ro) {
  const pid = p.id, tree = sectionTree(pid), ids = new Set(tree.map(s => s.id)), cur = currentSec(pid);
  const branch = cur && cur !== '-' ? branchOf(pid, cur) : null;
  const inSec = t => !cur || (cur === '-' ? !secOf(t, ids) : branch.has(secOf(t, ids)));
  const pick = st => tasks.filter(t => t.status === st && inSec(t));
  const mark = t => (ro || t.status !== 'active' || dated(t) ? '' : `<button class="mark ${t.meta?.next ? 'on' : ''}" data-act="proj-next" data-id="${t.id}" aria-pressed="${!!t.meta?.next}" aria-label="À suivre">${MARK}</button>`);
  const row = t => { const s = secOf(t, ids); return taskRow(t, { noProject: true, sec: s && s !== cur ? S.items.get(s).title : '', extra: mark(t) }); };
  const rows = ts => ts.map(row).join('');

  let bar = '';
  if (tree.length) {
    const open = tasks.filter(t => t.status === 'active');
    const count = new Map(tree.map(s => { const b = branchOf(pid, s.id); return [s.id, open.filter(t => b.has(secOf(t, ids))).length]; }));
    const n = x => (x ? `<small>${x}</small>` : '');
    const c = (v, label, x) => `<button class="chip ${cur === v ? 'on' : ''}" data-act="proj-sec" data-id="${pid}" data-v="${v}" aria-pressed="${cur === v}">${label}${n(x)}</button>`;
    const loose = open.filter(t => !secOf(t, ids)).length;
    const sorted = [...tree].sort((a, b) => count.get(b.id) - count.get(a.id));
    const chips = list => list.map(s => c(s.id, esc(s.title) || 'Sans titre', count.get(s.id))).join('');
    bar = `<div class="chips scroll psecs" data-keepx="psecs">${c('', 'Tout', open.length)}${chips(sorted.filter(s => count.get(s.id)))}${loose || cur === '-' ? c('-', 'Sans section', loose) : ''}${chips(sorted.filter(s => !count.get(s.id)))}</div>`;
  }
  const s = branch && S.items.get(cur);
  const head = s ? `<div class="psec-h"><h2>${secPath(s)}</h2>${ro ? '' : `<button class="icon-btn" data-act="sec-menu" data-id="${cur}" aria-label="Options de la section">${I.menu}</button>`}</div>` : '';
  const active = pick('active').sort(byDate), waiting = pick('waiting').sort(byDate), some = pick('someday').sort(byDate), done = pick('done').sort(byDone);
  const folds = (some.length ? fold(pid, 'some', `Un jour (${some.length})`, () => rows(some)) : '') + (done.length ? fold(pid, 'done', `Terminées (${done.length})`, () => rows(done)) : '');
  const none = '<div class="muted pad">Aucune action à faire.</div>';
  let list = `<div class="list">${rows(active) || none}</div>`;
  if (!cur) {
    // « Tout » : à suivre, sans section, puis un bloc par section, dans l'ordre du projet
    const rest = active.filter(t => !toFollow(t)), inBlock = t => taskRow(t, { noProject: true, extra: mark(t) });
    list = block(pid, 'follow', 'À suivre', active.filter(toFollow), row, { follow: true })
      + block(pid, '-', tree.length ? 'Sans section' : 'Actions', rest.filter(t => !secOf(t, ids)), inBlock)
      + tree.map(s => block(pid, s.id, secPath(S.items.get(s.id)), rest.filter(t => secOf(t, ids) === s.id), inBlock, { sid: ro ? '' : s.id })).join('') || none;
  }
  return `${bar}${head}${list}
    ${waiting.length ? sec('En attente', rows(waiting)) : ''}${folds ? `<div class="pfolds">${folds}</div>` : ''}`;
}

// Une seule liste : les notes et signets du projet, rangés dedans ou liés ; puis les autres éléments liés
function notesTab(p, notes, links, inside, ro) {
  const x = n => (canDetach(p, n) ? `<button class="x" data-act="proj-note-off" data-id="${p.id}" data-v="${n.id}" aria-label="Retirer du projet">×</button>` : '');
  const add = ro ? '' : `<div class="pnote-add">${kindOwner('note') ? `<button class="chip" data-act="new-note" data-id="${p.id}">+ Note</button>` : ''}<button class="chip" data-act="link-open" data-id="${p.id}">Lier</button></div>`;
  const list = notes.length ? sec('Notes', notes.map(n => `<div class="pnote">${itemRow(n)}${x(n)}</div>`).join('')) : '';
  const other = links.length ? linkedSection(p, inside) : '';
  return (list + other || empty('Rien ici pour l’instant', 'Ajoute une note ou un lien.')) + add;
}
// retirer demande le droit de modifier le côté qui porte le lien
const canDetach = (p, n) => ((n.parent_id === p.id || n.links?.includes(p.id)) ? canEdit(n) : true) && (p.links?.includes(n.id) ? canEdit(p) : true);
export function detachNote(pid, nid) {
  const p = S.items.get(pid), n = S.items.get(nid);
  if (!p || !n || !canDetach(p, n)) return null;
  const parent = n.parent_id, mine = [...(n.links || [])], theirs = [...(p.links || [])];
  if (parent === pid) patch(nid, { parent_id: null });
  unlink(pid, nid);
  return () => {
    patch(nid, { parent_id: parent, ...(mine.includes(pid) ? { links: mine } : {}) });
    if (theirs.includes(nid)) patch(pid, { links: theirs });
  };
}

function journalTab(p) {
  const pid = p.id, f = S.ui.friseF?.[pid] || 'all', all = logsOf(pid);
  const list = all.filter(e => f === 'all' || (e.meta?.types || []).includes(f));
  const max = S.ui.logN?.[pid] || LOG_STEP;
  const c = (v, l, dot = '') => `<button class="chip ${dot} ${f === v ? 'on' : ''}" data-act="frise-f" data-id="${pid}" data-v="${v}">${dot ? '<i class="pdot"></i>' : ''}${l}</button>`;
  const days = new Map();
  for (const e of list.slice(0, max)) { const d = logDate(e); days.set(d, [...(days.get(d) || []), e]); }
  const entry = e => `<div class="plog" data-act="edit" data-id="${e.id}">
      <div class="plog-m">${e.meta?.version ? `<span>${esc(e.meta.version)}</span>` : ''}${(e.meta?.types || []).map(t => `<span class="t-${esc(t)}"><i class="pdot"></i>${typeLabel[t] || esc(t)}</span>`).join('')}</div>
      <b>${esc(e.title) || '<i>Sans titre</i>'}</b>${e.body ? `<p>${esc(e.body)}</p>` : ''}</div>`;
  return `${all.length ? `<div class="chips scroll" data-keepx="plog">${c('all', 'Tout')}${TYPES.map(([v, l]) => c(v, l, 't-' + v)).join('')}</div>` : ''}
    ${[...days].map(([d, es]) => sec(cap(fmtDate(d)), es.map(entry).join(''))).join('') || `<div class="muted pad">${all.length ? 'Aucune entrée de ce type.' : 'Aucune entrée dans le journal.'}</div>`}
    ${list.length > max ? `<button class="btn block plog-more" data-act="log-more" data-id="${pid}">Afficher les plus anciennes (${list.length - max})</button>` : ''}
    <div class="pfolds">${fold(pid, 'hist', 'Historique des modifications', () => historyHTML(pid), 'hist-toggle')}</div>`;
}
export const moreLogs = pid => { const o = (S.ui.logN ??= {}); o[pid] = (o[pid] || LOG_STEP) + LOG_STEP; };

export function projectView(id) {
  const back = ['#/projects', 'Projets'], p = S.items.get(id);
  if (!p || p.status === 'trashed') return { title: 'Projet', back, html: empty('Projet introuvable', '<a class="btn" href="#/projects">Retour aux projets</a>') };
  const ts = ofKindAll('task').filter(t => t.parent_id === id), ro = !canEdit(p);
  const open = ts.filter(t => t.status === 'active').length, done = ts.filter(t => t.status === 'done').length;
  // notes et signets du projet, rangés ou liés (module Notes, affichés via le registre), puis les autres éléments liés
  const tied = new Set(linkedIds(id));
  const notes = liveAll().filter(n => (n.kind === 'note' || n.kind === 'bookmark') && (n.parent_id === id || tied.has(n.id)) && kindOwner(n.kind)).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const inside = new Set([...ts, ...notes].map(x => x.id)), links = linked(id).filter(x => !inside.has(x.id));
  const area = p.parent_id && S.items.get(p.parent_id);
  const status = { someday: 'Un jour', done: 'Terminé', waiting: 'En attente', clarify: 'À clarifier' }[p.status];
  const meta = [status ? `<span>${status}</span>` : '', area ? `<span class="m-proj">${esc(area.title)}</span>` : '', `<span>${open} à faire${done ? ` · ${done} faite${done > 1 ? 's' : ''}` : ''}</span>`,
    p.due_date ? `<span class="m-due ${p.due_date < today() && p.status !== 'done' ? 'late' : ''}">Échéance ${fmtShort(p.due_date)}</span>` : '',
    p.review_date ? `<span class="${p.review_date <= today() ? 'warn' : ''}">Revue ${fmtShort(p.review_date)}</span>` : '', shareMeta(p), ro ? '<span>Lecture seule</span>' : ''].join('');
  let html = `<div class="proj-head"><h1 class="proj-title">${esc(p.title) || '<i>Sans titre</i>'}</h1><div class="row-meta">${meta}</div>
      ${p.outcome ? `<div class="outcome"><span>Résultat attendu</span>${esc(p.outcome)}</div>` : ''}${p.body ? `<div class="md">${md(p.body)}</div>` : ''}
      <div class="proj-bar" aria-hidden="true"><i style="width:${open + done ? Math.round(done / (open + done) * 100) : 0}%"></i></div></div>`;
  if (!isMine(p)) html += `<div class="banner soft">Projet de ${esc(personName(p.user_id))}</div>`;
  if (p.status === 'clarify') html += `<div class="banner warn">À clarifier : précise le résultat attendu et la prochaine action, puis passe le projet en Actif. <button class="link" data-act="proj-activate" data-id="${id}">Activer</button></div>`;
  else if (p.status === 'active' && !open) html += '<div class="banner warn">Aucune prochaine action : quelle est la prochaine étape concrète ?</div>';
  const tab = S.ui.projTab?.[id] || 'actions';
  html += `<div class="ptabs" role="tablist">${[['actions', 'Actions', open], ['notes', 'Notes', notes.length + links.length], ['journal', 'Journal', logsOf(id).length]]
    .map(([v, l, n]) => `<button role="tab" aria-selected="${tab === v}" class="${tab === v ? 'on' : ''}" data-act="proj-tab" data-id="${id}" data-v="${v}">${l}${n ? `<small>${n}</small>` : ''}</button>`).join('')}</div>`;
  html += tab === 'notes' ? notesTab(p, notes, links, inside, ro) : tab === 'journal' ? journalTab(p) : actionsTab(p, ts, ro);
  return { title: '', back, right: `<button class="icon-btn" data-act="proj-menu" data-id="${id}" aria-label="Options du projet">${I.menu}</button>`, html, fab: ro ? undefined : 'proj-add:' + id };
}

// ---------------------------------------------------------------------------
// Menus : options du projet, options d'une section, bouton +
// ---------------------------------------------------------------------------
// items : [action, icône, libellé, attributs data-* en plus]
function menuSheet(title, id, items) {
  SH.mode = 'proj'; SH.editingId = null;
  sheet.innerHTML = `${sheetHead(title, { ok: 'Fermer' })}<div class="list">${items.filter(Boolean).map(([act, icon, label, data = {}]) =>
    `<button class="row pmenu" data-act="${act}" ${Object.entries({ id, ...data }).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}><span class="row-icon">${icon}</span><span class="row-main">${label}</span></button>`).join('')}</div>`;
  showSheet();
}
export function openProjectMenu(id) {
  const p = S.items.get(id), ro = !canEdit(p), on = p.status !== 'done' && !ro;
  menuSheet('Projet', id, [['edit', I.sliders, ro ? 'Détails' : 'Modifier'], on && ['work-new', I.calendar, 'Programmer du temps'], isMine(p) && ['share-open', I.users, 'Partager'], on && ['proj-done', I.checkCircle, 'Projet terminé']]);
}
export function openSectionMenu(sid) {
  const s = S.items.get(sid), pid = s.parent_id;
  menuSheet(s.title || 'Section', pid, [['proj-task', I.checkCircle, 'Ajouter une action', { sec: sid }], ['add-open', I.folder, 'Ajouter une sous-section', { sec: sid, v: 'section' }], ['edit', I.sliders, 'Modifier la section', { id: sid }]]);
}
export function openProjectAdd(pid) {
  const tab = S.ui.projTab?.[pid] || 'actions', cur = tab === 'actions' ? currentSec(pid) : '', sid = cur === '-' ? '' : cur;
  menuSheet('Ajouter', pid, [['proj-task', I.checkCircle, 'Action', { sec: sid }], ['add-open', I.folder, sid ? 'Sous-section' : 'Section', { sec: sid, v: 'section' }],
    kindOwner('note') && ['new-note', I.note, 'Note'], ['link-open', I.link, 'Lien vers un élément'], ['plog-new', I.list, 'Entrée du journal']]);
}
