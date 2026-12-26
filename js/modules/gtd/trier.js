import { $, esc, I, md, empty, pickChip, domain, today, addDays, nowIso, fmtDate, fmtAgo } from '../../core/util.js';
import { S, meId, canEdit, newItem, saveItem, patch, ofKind } from '../../core/store.js';
import { SH, render, toast, route, openEditor, closeSheet } from '../../core/ui.js';
import { kindOwner } from '../../core/modules.js';
import { assigneeOf } from '../../core/share.js';
import { uploadImage } from '../../core/images.js';
import { inboxItems, nextOrder, spentSec, fmtClock } from './model.js';
import { ef, projectChoices, parseCapture } from './sheets.js';
import { subsOf } from './frise.js';
import { page, card as fullCard } from './home.js';

// ---------------------------------------------------------------------------
// Trier : ranger un élément de l'Inbox, ou en noter un nouveau (bouton +) sur la même page.
// Les choix restent dans le brouillon S.ui.clar jusqu'à « Ranger », qui ouvre ensuite la fiche complète (la suite).
// Brouillon : id ('new' pour un nouvel élément), from (écran de départ du +), redo (revenu de la suite)
// ---------------------------------------------------------------------------
const NEW = 'new';
const blank = () => ({ kind: 'task', when: '', date: '', waiting_for: '', next: '', parent_id: null, sec: null, contexts: [], add: '', addName: '' });
function clarDraft(it) {
  if (S.ui.clar?.id !== it.id) {
    S.ui.clar = { ...blank(), id: it.id, kind: it.url && kindOwner('bookmark') ? 'bookmark' : 'task',
      parent_id: it.parent_id || null, sec: it.meta?.sec || null, contexts: [...(it.contexts || [])] };
  }
  return S.ui.clar;
}
// Bouton + : un texte commencé puis quitté par « retour » est repris
export function openNew(preset = {}) {
  const old = S.ui.clar?.id === NEW ? S.ui.clar : {};
  S.ui.clar = { ...blank(), id: NEW, from: location.hash || '#/inbox', back: VIEW_NAMES[route().name], title: old.title || '', file: old.file || null, ...preset };
  history.pushState(null, '', '#/clarify/' + NEW);
  render();
  $('#clar-title').focus(); // dans le toucher : sinon l'iPhone n'ouvre pas le clavier
}
const VIEW_NAMES = { inbox: 'À regarder', actions: 'À faire', dated: 'Datées', waiting: 'En attente', someday: 'Un jour', loose: 'Sans projet' };

const CLAR_KINDS = { task: 'Action', project: 'Projet', note: 'Note', bookmark: 'Signet' };
function clarSummary(d) {
  const task = d.kind === 'task';
  const when = { '': 'sans date', today: "aujourd'hui", tomorrow: 'demain', date: fmtDate(d.date).toLowerCase(), waiting: 'en attente', someday: 'un jour' }[d.when];
  return [CLAR_KINDS[d.kind], task && when, d.kind !== 'project' && S.items.get(d.parent_id)?.title, d.kind !== 'project' && S.items.get(d.sec)?.title, ...(task ? d.contexts : [])].filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
export function clarifyView(arg) {
  const list = inboxItems(), isNew = arg === NEW;
  if (isNew && S.ui.clar?.id !== NEW) S.ui.clar = { ...blank(), id: NEW, from: '#/inbox', title: '' };
  const redo = arg && S.ui.clar?.redo && S.ui.clar.id === arg ? S.items.get(arg) : null;
  if (!isNew && !redo && !list.length) { S.ui.clarN = 0; return page('Trier', fullCard(empty('Tout est trié', '<a class="btn primary" href="#/today">Planifier ma journée</a>'))); }
  const it = isNew ? null : redo || list.find(i => i.id === arg) || list[0];
  const d = isNew ? S.ui.clar : clarDraft(it), n = S.ui.clarN || 0, id = it?.id || NEW;
  const c = (k, v, label, on = (d[k] || '') === v) => `<button class="chip ${on ? 'on' : ''}" data-act="clar-set" data-k="${k}" data-v="${esc(v)}" aria-pressed="${on}">${esc(label)}</button>`;
  const kinds = [['task', 'Action'], ['project', 'Projet'], ...(kindOwner('note') ? [['note', 'Note']] : []), ...(kindOwner('bookmark') ? [['bookmark', 'Signet']] : [])];
  const task = d.kind === 'task';
  const text = (k, label, ph) => `<input class="ef-input" id="clar-${k}" data-clar="${k}" value="${esc(d[k])}" placeholder="${ph}" aria-label="${label}" autocomplete="off">`;
  const act = (v, label, cls = '') => `<button class="link ${cls}" data-act="clar" data-v="${v}" data-id="${id}">${label}</button>`;
  const count = d.isNew || isNew ? '' : `<span>${n + 1} / ${n + list.length + (redo ? 1 : 0)}</span>`;
  const card = isNew
    ? `<div class="clar-head"><span>Nouveau</span></div>
      <textarea class="clar-title" id="clar-title" rows="2" data-clar="title" placeholder="Que veux-tu noter ?" aria-label="Titre">${esc(d.title)}</textarea>
      <div class="clar-err" role="alert">${d.err ? 'Écris un titre d’abord' : ''}</div>
      <label class="link clar-photo">${I.camera}<span>${d.file ? esc(d.file.name) : 'Photo'}</span><input type="file" accept="image/*" id="clar-file" hidden></label>`
    : `<div class="clar-head"><span>Capturé ${fmtAgo(it.created_at)}${it.source === 'shortcut' ? ' · raccourci' : ''}</span>${count}</div>
      <textarea class="clar-title" id="clar-title" rows="2" data-inline="title" data-id="${it.id}" aria-label="Titre">${esc(it.title)}</textarea>
      ${it.body ? `<div class="md">${md(it.body)}</div>` : ''}
      ${it.url ? `<a class="link-card" href="${esc(it.url)}" target="_blank" rel="noopener">${I.link}<span>${esc(domain(it.url))}</span></a>` : ''}
      ${it.image_path ? `<img class="cap-img" data-img="${esc(it.image_path)}" alt="">` : ''}`;
  return {
    title: isNew ? 'Noter' : 'Trier',
    back: d.from ? [d.from, d.back || 'Retour'] : ['#/inbox', 'À regarder'],
    html: `<div class="clarify">
      <div class="card">${card}</div>
      <div class="seg full clar-kind">${kinds.map(([v, l]) => `<button class="${d.kind === v ? 'on' : ''}" data-act="clar-set" data-k="kind" data-v="${v}" aria-pressed="${d.kind === v}">${l}</button>`).join('')}</div>
      ${task ? ef('Quand', c('when', '', 'Sans date') + c('when', 'today', "Aujourd'hui") + c('when', 'tomorrow', 'Demain')
        + pickChip(d.when === 'date' ? fmtDate(d.date) : 'Date…', d.when === 'date', `<input type="date" data-clar="date" value="${d.date}" aria-label="Choisir une date">`)
        + c('when', 'waiting', 'En attente') + c('when', 'someday', 'Un jour'), d.when === 'waiting' ? text('waiting_for', 'Attendu de', 'Attendu de… (personne, organisme)') : '') : ''}
      ${d.kind === 'project' ? ef('Première action', '', text('next', 'Première action', 'Par quoi commencer ?')) : placeRows(d, c)}
      ${task && S.prefs.contexts.length ? ef('Contexte', S.prefs.contexts.map(x => c('contexts', x, x, d.contexts.includes(x))).join('')) : ''}
      <div class="clar-foot">
        <div class="clar-sum">${esc(clarSummary(d))}</div>
        <button class="btn primary block" data-act="clar" data-v="save" data-id="${id}">Ranger</button>
        <div class="clar-more">${isNew ? act('keep', 'Trier plus tard') + act('cancel', 'Annuler') : act('done', 'Déjà fait') + act('trash', 'Supprimer', 'danger')}</div>
      </div>
    </div>`
  };
}

// Projet, section, sous-section : une rangée par niveau, chacune avec son bouton « + » pour créer sur place
function placeRows(d, c) {
  const plus = (v, label) => `<button class="chip chip-new ${d.add === v ? 'open' : ''}" data-act="clar-set" data-k="add" data-v="${v}" aria-expanded="${d.add === v}">+ ${label}</button>`;
  const form = (v, ph) => (d.add === v ? `<form class="clar-add" data-form="clar-add"><input class="ef-input" id="clar-addName" data-clar="addName" value="${esc(d.addName)}" placeholder="${ph}" aria-label="${ph}" enterkeyhint="done" autocomplete="off"><button class="btn">Créer</button></form>` : '');
  const { shown, more } = projectChoices(d.parent_id);
  let html = ef('Projet', shown.map(([v, l]) => c('parent_id', v, l)).join('')
    + (more.length ? pickChip('Autre…', false, `<select data-clar="parent_id" aria-label="Autre projet"><option value="" selected disabled>Autre projet</option>${more.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select>`) : '')
    + plus('project', 'Projet'), form('project', 'Nom du projet'));
  const p = S.items.get(d.parent_id);
  if (!p) return html;
  // du projet à la section choisie, puis un niveau de plus
  const path = [];
  for (let s = S.items.get(d.sec); s && !path.includes(s.id); s = S.items.get(s.meta?.sup)) path.unshift(s.id);
  [null, ...path].forEach((sup, i) => {
    const subs = subsOf(p.id, sup), add = canEdit(p) && i < 2, v = 'section:' + (sup || '');
    if (!subs.length && !add) return;
    html += ef(i ? 'Sous-section' : 'Section', (subs.length ? c('sec', sup || '', 'Aucune', !path[i]) + subs.map(s => c('sec', s.id, s.title, path[i] === s.id)).join('') : '')
      + (add ? plus(v, i ? 'Sous-section' : 'Section') : ''), form(v, i ? 'Nom de la sous-section' : 'Nom de la section'));
  });
  return html;
}
// Crée le projet ou la section du champ ouvert et le choisit ; un projet du même nom est repris
function createPlace() {
  const d = S.ui.clar, name = d.addName.trim();
  if (!name) { $('#clar-addName')?.focus(); return; }
  const before = { parent_id: d.parent_id, sec: d.sec };
  const same = (list) => list.find(x => x.title.trim().toLowerCase() === name.toLowerCase());
  let it, made = false;
  if (d.add === 'project') {
    it = same(ofKind('project').filter(p => p.status !== 'done'));
    if (!it) { it = saveItem(newItem({ kind: 'project', title: name })); made = true; }
    Object.assign(d, { parent_id: it.id, sec: null });
  } else {
    const sup = d.add.split(':')[1] || null;
    it = same(subsOf(d.parent_id, sup));
    if (!it) { it = saveItem(newItem({ kind: 'section', title: name, parent_id: d.parent_id, ...(sup ? { meta: { sup } } : {}) })); made = true; }
    d.sec = it.id;
  }
  Object.assign(d, { add: '', addName: '' });
  render();
  if (made) toast(`Créé : ${name}`, () => { patch(it.id, { status: 'trashed' }); if (S.ui.clar === d) { Object.assign(d, before); render(); } });
}

// ---------------------------------------------------------------------------
// Ranger
// ---------------------------------------------------------------------------
// Quitte la page : écran de départ du +, sinon élément suivant
function leave(from) {
  history.replaceState(null, '', from || '#/clarify');
  render();
  window.scrollTo(0, 0);
}
let busy = false;
// Nouvel élément : créé dans l'Inbox au moment de ranger ; null si rien n'est écrit ou si la photo ne part pas
async function createNew(d) {
  const text = d.title.trim();
  if (!text && !d.file) { d.err = true; render(); $('#clar-title').focus(); return null; }
  let image_path = null;
  if (d.file) {
    const b = $('.clar-foot .btn');
    b.disabled = true; b.textContent = 'Envoi…';
    try { image_path = await uploadImage(d.file); }
    catch (e) { toast(e.message || 'Envoi de la photo impossible'); render(); return null; }
  }
  const it = saveItem(newItem({ kind: 'inbox', ...parseCapture(text, 'Photo'), image_path }));
  Object.assign(d, { id: it.id, isNew: true, file: null });
  return it;
}
// v : 'save' (ranger selon le brouillon), 'done', 'trash' ; pour un nouvel élément : 'save', 'keep' (Inbox) ou 'cancel'
async function clar(id, v) {
  if (busy) return;
  if (v === 'save' && S.ui.clar?.add && S.ui.clar.addName.trim()) createPlace(); // nom tapé sans toucher « Créer »
  if (id !== NEW) { clarify(id, v); return; }
  const d = S.ui.clar;
  if (v === 'cancel') { S.ui.clar = null; leave(d.from); return; }
  busy = true;
  try {
    const it = await createNew(d);
    if (!it) return;
    if (v === 'save') { S.ui.clar = d; clarify(it.id, 'save'); return; }
    S.ui.clar = null;
    leave(d.from);
    toast('Ajouté à « À regarder »');
  } finally { busy = false; }
}
function clarify(id, v) {
  const it = S.items.get(id);
  if (!it) return;
  $('#toast').hidden = true; // annuler la création d'un projet n'a plus de sens une fois l'élément rangé dedans
  const d = clarDraft(it), { from, back, isNew } = d;
  const prev = Object.fromEntries(['kind', 'status', 'title', 'parent_id', 'meta', 'contexts', 'scheduled_date', 'scheduled_time', 'day_order', 'focus', 'waiting_for', 'completed_at', 'completed_by'].map(f => [f, it[f] ?? null]));
  let msg, first = null;
  if (v === 'done') { patch(id, { kind: 'task', status: 'done', completed_at: nowIso(), completed_by: meId() }); msg = 'Fait'; }
  else if (v === 'trash') { patch(id, { status: 'trashed' }); msg = 'Supprimé'; }
  else {
    msg = 'Rangé : ' + clarSummary(d);
    const place = { parent_id: d.parent_id, meta: { ...(it.meta || {}), sec: d.parent_id ? d.sec : null } };
    const undated = d.redo ? { scheduled_date: null, scheduled_time: null, day_order: null, focus: null } : {}; // revenu de la suite avec une date
    if (d.kind === 'project') {
      patch(id, { kind: 'project', status: 'active', ...undated, parent_id: null, meta: { ...(it.meta || {}), sec: null } });
      if (d.next.trim()) first = saveItem(newItem({ kind: 'task', title: d.next.trim(), parent_id: id }));
    } else if (d.kind === 'task') {
      const day = { today: today(), tomorrow: addDays(today(), 1), date: d.date }[d.when] || null;
      // moment inchangé au retour de la suite : on garde l'heure, le Top 3 et la date posés dans la fiche
      const same = d.redo && d.when === d.redo.when && d.date === d.redo.date;
      patch(id, { kind: 'task', contexts: d.contexts, ...place,
        ...(same ? {} : { status: ['waiting', 'someday'].includes(d.when) ? d.when : 'active', ...undated, ...(day ? { scheduled_date: day, day_order: nextOrder(day) } : {}) }),
        ...(d.when === 'waiting' ? { waiting_for: d.waiting_for.trim() || null } : {}) });
    } else {
      // un titre qui n'est que l'adresse est vidé : le signet affiche le domaine en attendant un vrai titre
      const bare = d.kind === 'bookmark' && it.url && it.title.trim() === it.url;
      patch(id, { kind: d.kind, status: 'active', ...undated, ...place, ...(bare ? { title: '' } : {}) });
    }
  }
  S.ui.clar = null;
  if (!isNew) S.ui.clarN = (S.ui.clarN || 0) + 1;
  const undo = () => {
    if (!isNew) S.ui.clarN = Math.max(0, (S.ui.clarN || 0) - 1);
    if (first) patch(first.id, { status: 'trashed' });
    patch(id, prev);
  };
  leave(from);
  if (v === 'save' && (d.kind === 'task' || d.kind === 'note')) openNext(id, { from, back, isNew, undo });
  else toast(msg, undo);
}

// ---------------------------------------------------------------------------
// La suite : la fiche complète de ce qu'on vient de ranger. Son bouton est à la place de « Ranger » :
// toucher deux fois au même endroit passe à l'élément suivant.
// ---------------------------------------------------------------------------
let next = null;
function openNext(id, ctx) {
  next = { id, ...ctx };
  SH.flow = { id, foot: nextFoot };
  SH.back = { id, act: 'next-back', label: 'Retour' };
  SH.onClose = () => {
    const it = S.items.get(id);
    // une action confiée a été partagée : l'annuler d'ici laisserait le partage derrière elle
    if (it && it.status !== 'trashed') toast(`Rangé : ${it.title || CLAR_KINDS[it.kind] || ''}`, assigneeOf(it) ? null : ctx.undo);
  };
  openEditor(id);
}
function nextFoot(it) {
  const run = !!it.timer_started_at, s = spentSec(it);
  return `<div class="next-foot"><button class="btn primary block" data-act="close">${!next.isNew && inboxItems().length ? 'Suivant' : 'Terminer'}</button>
    <div class="next-more">${it.kind === 'task' ? `<button class="link" data-act="${run ? 'timer-pause' : 'timer-start'}">${run ? 'Pause' : s ? 'Reprendre' : 'Lancer le chrono'}${run || s ? ` <span class="mono" data-timer="${it.id}">${fmtClock(s)}</span>` : ''}</button>
      <button class="link" data-act="next-done" data-id="${it.id}">Marquer comme fait</button>` : ''}</div></div>`;
}
// Retour à la page Trier : le brouillon reprend ce qui a été réglé, l'élément reste rangé tant qu'on ne change rien
function nextBack() {
  const { id, from, back, isNew } = next, it = S.items.get(id);
  SH.onClose = null;
  closeSheet();
  if (!it) return;
  const day = it.scheduled_date;
  const when = ['waiting', 'someday'].includes(it.status) ? it.status : !day ? '' : day === today() ? 'today' : day === addDays(today(), 1) ? 'tomorrow' : 'date';
  const date = when === 'date' ? day : '';
  S.ui.clar = { ...blank(), id, from, back, isNew, redo: { when, date }, kind: CLAR_KINDS[it.kind] ? it.kind : 'task', when, date,
    waiting_for: it.waiting_for || '', parent_id: it.kind === 'project' ? null : it.parent_id || null, sec: it.meta?.sec || null, contexts: [...(it.contexts || [])] };
  if (!isNew) S.ui.clarN = Math.max(0, (S.ui.clarN || 0) - 1);
  history.replaceState(null, '', '#/clarify/' + id);
  render();
}

// ---------------------------------------------------------------------------
// Clics, formulaire et saisies de la page
// ---------------------------------------------------------------------------
export const clarActs = {
  clar: el => clar(el.dataset.id, el.dataset.v),
  'clar-set': el => {
    const d = S.ui.clar, { k, v } = el.dataset;
    if (!d) return;
    const open = k === 'add' && d.add !== v;
    Object.assign(d, { add: '', addName: '' });
    if (k === 'add') d.add = open ? v : '';
    else if (k === 'contexts') d.contexts = d.contexts.includes(v) ? d.contexts.filter(x => x !== v) : [...d.contexts, v];
    else d[k] = v;
    if (k === 'parent_id') d.sec = null;
    render();
    // le pied de page collé en bas cacherait le champ
    if (open) { const f = $('#clar-addName'); f?.focus(); f?.scrollIntoView({ block: 'center' }); }
    if (v === 'waiting') $('#clar-waiting_for')?.focus();
  },
  'next-back': () => nextBack()
};
export const clarForms = { 'clar-add': () => createPlace() };
export function clarInput(t) {
  if (!t.dataset.clar || !S.ui.clar || !(t.type === 'text' || t.type === 'textarea')) return false;
  S.ui.clar[t.dataset.clar] = t.value;
  if (t.dataset.clar === 'title' && S.ui.clar.err) { S.ui.clar.err = false; $('.clar-err').textContent = ''; }
  return true;
}
export function clarFile(t) {
  if (t.id !== 'clar-file' || !S.ui.clar) return false;
  S.ui.clar.file = t.files[0] || null;
  S.ui.clar.err = false;
  render();
  return true;
}
