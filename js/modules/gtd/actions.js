import { $, hasMouse, today, addDays, fmtDate, nowIso } from '../../core/util.js';
import { S, newItem, saveItem, patch, savePrefs, ofKind } from '../../core/store.js';
import { SH, render, queueRender, route, openEditor, renderEditor, setField, closeSheet, toast } from '../../core/ui.js';
import { complete, moveInDay, evening, remindPreset, nextOrder, toggleFocus, timerStart, timerPause, timerReset, refreshEndAt, recRuleOf, openTaskOf, finishWork, lateDate } from './model.js';
import { loadEvents } from './history.js';
import { setMeta } from './frise.js';
import { lookActs } from './look.js';
import { openNew, clarActs, clarForms, clarInput, clarFile } from './trier.js';
import { openProjectMenu, openSectionMenu, openProjectAdd, moreLogs, detachNote } from './project.js';
import { createAndEdit, openCapture, saveCapture, openWorkEnd, openDoneDate, openAdd } from './sheets.js';

// ---------------------------------------------------------------------------
// Actions GTD (data-act) et formulaires (data-form)
// ---------------------------------------------------------------------------
// Bouton + des vues GTD : la page Trier, vide, avec ce que l'écran permet de deviner
export function fab(v) {
  // journée en préparation, « En attente » ou « Un jour » : le choix est déjà fait, l'action apparaît où l'on est
  if (v === 'capture') openNew(['waiting', 'someday'].includes(route().name) ? { when: route().name } : S.ui.day === today() ? {} : { when: 'date', date: S.ui.day });
  else if (v === 'project') createAndEdit({ kind: 'project' });
  else if (v.startsWith('proj-add:')) openProjectAdd(v.split(':')[1]);
}

// Nouveau créneau de travail : le projet peut être choisi ensuite dans la fiche
export function newWork({ project = null, day = today(), time } = {}) {
  const d = new Date(), m = Math.min(23 * 60 + 30, Math.ceil((d.getHours() * 60 + d.getMinutes() + 1) / 30) * 30);
  const t = time || `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  createAndEdit({ kind: 'work', parent_id: project, title: S.items.get(project)?.title || '', scheduled_date: day, scheduled_time: t, duration_min: 60 });
}
// Cocher : un créneau avec une action encore ouverte demande quoi terminer
function toggle(id) {
  const it = S.items.get(id);
  if (lateDate(it)) { openDoneDate(it); return; }
  if (it?.kind !== 'work' || it.status === 'done') {
    complete(id);
    if (SH.mode === 'editor' && SH.editingId === id) renderEditor();
    return;
  }
  const t = openTaskOf(it);
  if (t) { openWorkEnd(it, t); return; }
  if (SH.mode === 'editor') closeSheet();
  finishWork(id, false);
}

// Réponse à « Faite quand ? » : un autre jour qu'aujourd'hui est noté à midi
function doneOn(id, day) {
  closeSheet();
  complete(id, day === today() ? null : new Date(`${day}T12:00`).toISOString());
}

// Bloc replié de la page Projet : renvoie true s'il vient de s'ouvrir
function foldToggle(el) {
  const o = (S.ui.projFold ??= {}), k = el.dataset.id + el.dataset.v;
  o[k] = !o[k];
  render();
  return o[k];
}

export const acts = {
  toggle: el => toggle(el.dataset.id),
  'work-new': el => newWork({ project: el.dataset.id }),
  'work-end': el => { closeSheet(); finishWork(el.dataset.id, el.dataset.v === 'both'); },
  kind: el => {
    const it = S.items.get(SH.editingId);
    const kind = el.dataset.v;
    const p = { kind };
    if (kind === 'project' && it.status === 'waiting') p.status = 'active';
    if (kind === 'project' && it.parent_id && S.items.get(it.parent_id)?.kind !== 'area') p.parent_id = null;
    if (kind !== 'project' && it.parent_id && S.items.get(it.parent_id)?.kind === 'area') p.parent_id = null;
    if (kind !== 'project' && it.status === 'clarify') p.status = 'active';
    if (kind !== 'task') p.focus = null;
    // la fiche d'une note n'a pas le choix « Action » : on garde de quoi revenir
    if (it.kind === 'task' && kind === 'note') SH.back = { id: it.id, act: 'kind-back', label: 'Revenir à l’action', was: { kind: 'task', status: it.status, focus: it.focus }, then: SH.back };
    patch(SH.editingId, p);
    renderEditor();
  },
  'kind-back': () => {
    const { id, was, then } = SH.back;
    SH.back = then;
    patch(id, was);
    renderEditor();
  },
  ctx: el => {
    const it = S.items.get(SH.editingId);
    const c = el.dataset.v;
    const cs = it.contexts.includes(c) ? it.contexts.filter(x => x !== c) : [...it.contexts, c];
    patch(SH.editingId, { contexts: cs });
    renderEditor();
  },
  sched: el => {
    const v = el.dataset.v;
    setField(SH.editingId, 'scheduled_date', v === 'clear' ? '' : addDays(today(), +v), true);
  },
  remind: el => {
    const it = S.items.get(SH.editingId);
    patch(SH.editingId, { remind_at: remindPreset(it, el.dataset.v) });
    renderEditor();
  },
  'end-notify': () => { S.prefs.endNotify = !S.prefs.endNotify; refreshEndAt(); savePrefs(); },
  'ed-sec': el => {
    const secs = (S.ui.edSecs ??= {});
    secs[el.dataset.v] = !secs[el.dataset.v];
    const it = S.items.get(SH.editingId);
    if (el.dataset.v === 'histo' && secs.histo && it?.parent_id) loadEvents(it.parent_id);
    renderEditor();
  },
  'rec-mode': el => { S.ui.recDraft.mode = el.dataset.v; renderEditor(); },
  'rec-cancel': () => { S.ui.recDraft = null; renderEditor(); },
  'rec-apply': () => {
    const d = S.ui.recDraft;
    S.ui.recDraft = null;
    setField(SH.editingId, 'recurrence', recRuleOf(d), true);
  },
  'proj-tab': el => { (S.ui.projTab ??= {})[el.dataset.id] = el.dataset.v; render(); },
  'proj-note-off': el => {
    const undo = detachNote(el.dataset.id, el.dataset.v);
    if (!undo) return;
    render();
    toast('Retiré du projet', () => { undo(); render(); });
  },
  'proj-sec': el => { (S.ui.projSec ??= {})[el.dataset.id] = el.dataset.v; render(); },
  'proj-block': el => { const o = (S.ui.projShut ??= {}), k = el.dataset.id + el.dataset.v; o[k] = !o[k]; render(); },
  'proj-next': el => {
    const id = el.dataset.id, on = !S.items.get(id)?.meta?.next;
    setMeta(id, 'next', on);
    if (SH.mode === 'editor') renderEditor();
    toast(on ? 'Ajoutée à « À suivre »' : 'Retirée de « À suivre »', () => setMeta(id, 'next', !on));
  },
  'proj-fold': el => foldToggle(el),
  'hist-toggle': el => { if (foldToggle(el)) loadEvents(el.dataset.id); },
  'log-more': el => { moreLogs(el.dataset.id); render(); },
  'proj-menu': el => openProjectMenu(el.dataset.id),
  'sec-menu': el => openSectionMenu(el.dataset.id),
  'proj-task': el => {
    const sid = el.dataset.sec;
    openCapture({ kind: 'task', parent_id: el.dataset.id, label: sid ? `Action · ${S.items.get(sid)?.title || 'Section'}` : 'Action du projet', ...(sid ? { meta: { sec: sid } } : {}) });
  },
  'frise-f': el => { (S.ui.friseF ??= {})[el.dataset.id] = el.dataset.v; queueRender(); },
  'plog-new': el => createAndEdit({ kind: 'plog', parent_id: el.dataset.id, meta: { types: ['feature'], date: today() } }),
  'plog-type': el => {
    const it = S.items.get(SH.editingId), cur = it.meta?.types || [];
    const next = cur.includes(el.dataset.v) ? cur.filter(x => x !== el.dataset.v) : [...cur, el.dataset.v];
    setMeta(it.id, 'types', next.length ? next : [el.dataset.v]);
    renderEditor();
  },
  'timer-toggle': el => {
    const t = S.items.get(el.dataset.id);
    if (t?.timer_started_at) timerPause(t.id); else if (t) timerStart(t.id);
  },
  'timer-start': () => { timerStart(SH.editingId); renderEditor(); },
  'timer-pause': () => { timerPause(SH.editingId); renderEditor(); },
  'timer-reset': () => { timerReset(SH.editingId); renderEditor(); },
  'new-note': el => createAndEdit({ kind: 'note', parent_id: el.dataset.id }),
  ...lookActs,
  ...clarActs,
  'next-done': el => { SH.onClose = null; closeSheet(); toggle(el.dataset.id); },
  'ed-tab': el => {
    SH.tab = el.dataset.v;
    const it = S.items.get(SH.editingId);
    if (SH.tab === 'autour' && S.ui.edSecs?.histo && it?.parent_id) loadEvents(it.parent_id);
    renderEditor();
  },
  due: el => setField(SH.editingId, 'due_date', el.dataset.v === 'clear' ? '' : addDays(today(), +el.dataset.v), true),
  'clarify-one': el => { location.hash = '#/clarify/' + el.dataset.id; },
  day: el => {
    const d = +el.dataset.d;
    S.ui.day = d === 0 ? today() : addDays(S.ui.day, d);
    S.ui.reorder = false;
    render();
  },
  'day-set': el => { S.ui.day = el.dataset.v; S.ui.reorder = false; render(); },
  reorder: () => { S.ui.reorder = !S.ui.reorder; render(); },
  move: el => { if (moveInDay(el.dataset.id, +el.dataset.dir)) queueRender(); },
  carry: () => {
    const t0 = today();
    ofKind('task').filter(t => t.status === 'active' && t.scheduled_date && t.scheduled_date < t0)
      .forEach(t => { patch(t.id, { scheduled_date: t0, day_order: nextOrder(t0), focus: null }, { render: false }); });
    queueRender();
  },
  plan: el => patch(el.dataset.id, { scheduled_date: S.ui.day, day_order: nextOrder(S.ui.day) }),
  // Soleil : dans la journée affichée, d'où que vienne l'action (sans date, datée, en attente, un jour)
  sun: el => {
    const t = S.items.get(el.dataset.id), day = S.ui.day;
    if (!t) return;
    const prev = { status: t.status, scheduled_date: t.scheduled_date, scheduled_time: t.scheduled_time, day_order: t.day_order, focus: t.focus, meta: t.meta };
    patch(t.id, { status: 'active', scheduled_date: day, day_order: nextOrder(day), ...(t.scheduled_date ? { scheduled_time: null, focus: null } : {}) });
    toast(day === today() ? 'Ajoutée à ta journée' : `Ajoutée ${fmtDate(day).toLowerCase()}`, () => patch(t.id, prev));
  },
  'gh-ctx': el => { S.ui.ghCtx = el.dataset.v; S.ui.ghOpen = undefined; render(); },
  'gh-theme': el => { S.ui.ghTheme = el.dataset.v ?? null; render(); },
  'gh-open': el => { S.ui.ghOpen = el.getAttribute('aria-expanded') === 'true' ? '' : el.dataset.v; render(); },
  focus: el => toggleFocus(el.dataset.id, S.items.get(el.dataset.id)?.scheduled_date === S.ui.day || route().name === 'today' ? S.ui.day : today()),
  'focus-ed': () => {
    const it = S.items.get(SH.editingId);
    toggleFocus(SH.editingId, it.scheduled_date || today());
    renderEditor();
  },
  ev: el => {
    const t = S.items.get(el.dataset.id);
    if (el.dataset.v === 'done' && lateDate(t)) openDoneDate(t); else evening(el.dataset.id, el.dataset.v);
  },
  'done-on': el => doneOn(el.dataset.id, el.dataset.v),
  'add-open': el => openAdd(el.dataset.id, el.dataset.sec, el.dataset.v),
  'add-save': () => $('#sheet form[data-form="add-named"]').requestSubmit(),
  'ev-all': () => {
    const t0 = today(), t1 = addDays(t0, 1);
    let o = nextOrder(t1);
    ofKind('task').filter(t => (t.status === 'active' || t.status === 'waiting') && t.scheduled_date && t.scheduled_date <= t0)
      .forEach(t => { patch(t.id, { scheduled_date: t1, day_order: o++, focus: null }, { render: false }); });
    queueRender();
    toast('Tout est reporté à demain');
  },
  'plan-tomorrow': () => { S.ui.day = addDays(today(), 1); location.hash = '#/today'; },
  'evening-done': () => { S.prefs.lastEvening = today(); savePrefs(); toast('Bonne soirée ✓'); location.hash = '#/today'; },
  'proj-activate': el => { patch(el.dataset.id, { status: 'active' }); toast('Projet activé'); },
  activate: el => { patch(el.dataset.id, { status: 'active' }); toast('Activé'); },
  'proj-done': el => { closeSheet(); patch(el.dataset.id, { status: 'done', completed_at: nowIso() }); toast('Projet terminé', () => patch(el.dataset.id, { status: 'active', completed_at: null })); },
  'review-check': el => { const k = el.dataset.v; S.ui.review.has(k) ? S.ui.review.delete(k) : S.ui.review.add(k); render(); },
  'review-done': () => { S.prefs.lastReview = today(); S.ui.review.clear(); savePrefs(); toast('Revue enregistrée'); location.hash = '#/today'; },
  'ctx-del': el => {
    const before = S.prefs.contexts;
    S.prefs.contexts = before.filter(c => c !== el.dataset.v);
    savePrefs();
    toast('Contexte retiré', () => { S.prefs.contexts = before; savePrefs(); });
  },
  'cap-save': () => saveCapture()
};

export const forms = {
  ...clarForms,
  'add-day': f => {
    const input = f.querySelector('input'), v = input.value.trim();
    if (!v) return;
    saveItem(newItem({ kind: 'task', title: v, scheduled_date: S.ui.day, day_order: nextOrder(S.ui.day) }));
    input.value = '';
  },
  'add-proj': f => {
    const input = f.querySelector('input'), v = input.value.trim();
    if (!v) return;
    saveItem(newItem({ kind: 'task', title: v, parent_id: f.dataset.id, ...(f.dataset.sec ? { meta: { sec: f.dataset.sec } } : {}) }));
    input.value = '';
    if (SH.mode === 'editor') { renderEditor(); $('#ed-next')?.focus(); }
  },
  'add-named': f => {
    const v = f.querySelector('input').value.trim(), sid = f.dataset.sec;
    if (!v) return;
    const task = f.dataset.v === 'task';
    const it = saveItem(newItem({ kind: task ? 'task' : 'section', title: v, parent_id: f.dataset.id, ...(sid ? { meta: { [task ? 'sec' : 'sup']: sid } } : {}) }));
    if (!task) (S.ui.projSec ??= {})[f.dataset.id] = it.id; // montrer la section qui vient d'être ajoutée
    closeSheet();
  },
  'done-other': f => { const d = f.querySelector('input').value; if (d && d <= today()) doneOn(f.dataset.id, d); },
  'ctx-add': f => {
    const input = f.querySelector('input');
    let v = input.value.trim();
    if (!v) return;
    if (!v.startsWith('@')) v = '@' + v;
    if (!S.prefs.contexts.includes(v)) S.prefs.contexts = [...S.prefs.contexts, v];
    input.value = '';
    savePrefs();
  },
  'area-add': f => {
    const input = f.querySelector('input'), v = input.value.trim();
    if (!v) return;
    saveItem(newItem({ kind: 'area', title: v }));
    input.value = '';
  }
};

// Saisie au fil de la frappe : brouillon de Trier ; titre d'une action, qui grandit avec son texte et reste sur un seul paragraphe
export function onInput(t) {
  if (clarInput(t)) return true;
  if (t.classList.contains('ed-title')) {
    if (t.value.includes('\n')) t.value = t.value.replace(/\s*\n+\s*/g, ' ');
    t.previousElementSibling.firstElementChild.textContent = t.value || ' ';
  }
  return false;
}
// Saisies propres au module (renvoient true si traitées)
export function onChange(t) {
  if (t.dataset.rec && S.ui.recDraft) { S.ui.recDraft[t.dataset.rec] = +t.value; return true; }
  if (clarFile(t)) return true;
  if (t.dataset.clar && S.ui.clar) {
    const d = S.ui.clar, k = t.dataset.clar;
    d[k] = t.value;
    if (k === 'parent_id') d.sec = null;
    if (k === 'date') d.when = t.value ? 'date' : '';
    // iOS : redessiner fermerait le calendrier encore ouvert, on attend la sortie du champ
    if (k === 'date' && document.activeElement === t && !hasMouse()) t.addEventListener('blur', () => queueRender(), { once: true });
    else if (k === 'date' || k === 'parent_id') render();
    return true;
  }
  if (t.id === 'cap-file') { $('#cap-file-name').textContent = t.files[0] ? t.files[0].name : ''; return true; }
  if (t.dataset.evdate && t.value) { patch(t.dataset.evdate, { scheduled_date: t.value, day_order: nextOrder(t.value), focus: null }); toast(`Prévu ${fmtDate(t.value).toLowerCase()}`); return true; }
  return false;
}
