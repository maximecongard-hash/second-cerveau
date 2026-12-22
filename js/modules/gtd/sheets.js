import { $, esc, I, chip, pickChip, fRow, seg, sel, plural, today, addDays, fmtDate, fmtDur, domain, nowIso, empty, createdTag } from '../../core/util.js';
import { S, meId, isMine, NULLABLE, newItem, saveItem, patch, ofKind, ofKindAll, byTitle } from '../../core/store.js';
import { uploadImage } from '../../core/images.js';
import { SH, sheet, showSheet, closeSheet, openEditor, renderEditor, toast, sheetHead } from '../../core/ui.js';
import { linksBlock } from '../../core/links.js';
import { shareBlock, firstName, assigneeOf } from '../../core/share.js';
import { kindOwner } from '../../core/modules.js';
import { spentSec, fmtClock, areas, nextActions, nextOrder, sortTasks, spawnNext, recOptions, recText, slotEnd, recDraftFor, workName, workTask, WEEK_DAYS, NTH, toLocalInput, fromLocalInput, lateDate } from './model.js';
import { loadEvents, historyHTML } from './history.js';
import { pushHint } from '../../core/push.js';
import { sectionOptions, setMeta, sectionEditor, logEditor, sectionsOf } from './frise.js';

// ---------------------------------------------------------------------------
// Feuilles GTD : éditeur, capture rapide, sélection des tâches du jour
// ---------------------------------------------------------------------------
let capPreset = null;
export let pickSel = new Set();

function projectOptions(cur) {
  const ps = ofKind('project').filter(p => ['active', 'someday', 'clarify'].includes(p.status) || p.id === cur).sort(byTitle);
  const shared = cur && !ps.some(p => p.id === cur) ? S.items.get(cur) : null; // projet partagé par quelqu'un d'autre
  return [['', 'Aucun'], ...(shared ? [shared] : []).concat(ps).map(p => [p.id, p.title + (p.status === 'someday' ? ' (un jour)' : '')])];
}
function media(it) {
  return `${it.image_path ? `<img class="cap-img" data-img="${esc(it.image_path)}" alt="">` : ''}${it.url ? `<a class="link-card" href="${esc(it.url)}" target="_blank" rel="noopener">${I.link}<span>${esc(domain(it.url))}</span></a>` : ''}`;
}
function editorHead(it) {
  const kinds = [['task', 'Action'], ['project', 'Projet'], ...(kindOwner('note') ? [['note', 'Note']] : [])];
  const mid = it.kind === 'area' ? '<span class="sheet-kind">Domaine</span>'
    : `<div class="seg small">${kinds.map(([v, l]) => `<button class="${it.kind === v ? 'on' : ''}" data-act="kind" data-v="${v}">${l}</button>`).join('')}</div>`;
  // l'action a son bouton Supprimer à gauche, à l'opposé de « OK »
  return sheetHead('', { midHtml: mid, leftHtml: it.kind === 'task' ? `<button class="link danger" data-act="trash" data-id="${it.id}">Supprimer</button>` : '' });
}
export function editorHTML(it) {
  if (it.kind === 'section' || it.kind === 'plog') {
    return sheetHead('', { midHtml: `<span class="sheet-kind">${it.kind === 'section' ? 'Section' : 'Entrée de frise'}</span>` }) + (it.kind === 'section' ? sectionEditor(it) : logEditor(it));
  }
  if (it.kind === 'work') return workEditor(it);
  const head = editorHead(it);
  const title = ph => `<input class="title-input" data-f="title" id="f-title" value="${esc(it.title)}" placeholder="${ph}" autocomplete="off">`;
  const tagsF = fRow('Tags', `<input data-f="tags" value="${esc((it.tags || []).join(', '))}" placeholder="séparés par des virgules" autocomplete="off">`);
  const urlF = fRow('Lien', `<input type="url" data-f="url" value="${esc(it.url || '')}" placeholder="https://" autocomplete="off">`);

  if (it.kind === 'area') {
    const n = ofKind('project').filter(p => p.parent_id === it.id).length;
    return head + title('Nom du domaine') + `<div class="muted small pad">${plural(n, 'projet', 'projets')}</div>${shareBlock(it)}`;
  }
  if (it.kind === 'inbox') {
    return head + title('Idée') + `<textarea class="notes-input" data-f="body" rows="4" placeholder="Détails">${esc(it.body)}</textarea>${media(it)}
      <div class="fields">${urlF}</div><a class="btn primary block" href="#/clarify/${it.id}" data-act="close-go">Trier maintenant</a>`;
  }
  if (it.kind === 'project') {
    const ts = ofKind('task').filter(t => t.parent_id === it.id && t.status === 'active');
    return head + title('Nom du projet (résultat voulu)') +
      `<textarea class="outcome-input" data-f="outcome" rows="2" placeholder="Résultat attendu : à quoi ressemble « terminé » ?">${esc(it.outcome || '')}</textarea>
      <textarea class="notes-input" data-f="body" rows="3" placeholder="Notes, idées (markdown)">${esc(it.body)}</textarea>${media(it)}
      <div class="fields">
        ${fRow('Statut', seg('status', it.status, [['clarify', 'À clarifier'], ['active', 'Actif'], ['someday', 'Un jour'], ['done', 'Terminé']]))}
        ${fRow('Domaine', sel('parent_id', it.parent_id, [['', 'Aucun'], ...areas().map(a => [a.id, a.title])]))}
        ${fRow('Échéance', `<input type="date" data-f="due_date" value="${it.due_date || ''}">`)}
        ${fRow('Revue le', `<input type="date" data-f="review_date" value="${it.review_date || ''}">`)}
        ${tagsF}
      </div>
      <div class="sub-list"><div class="sub-title">Actions (${ts.length})</div>${ts.map(t => `<div class="sub-item">${esc(t.title)}</div>`).join('')}
        <form class="inline-add" data-form="add-proj" data-id="${it.id}"><input id="ed-next" placeholder="+ Prochaine action" enterkeyhint="done" autocomplete="off"></form></div>
      ${linksBlock(it)}
      ${shareBlock(it)}
      <a class="btn block" href="#/project/${it.id}" data-act="close-go">Ouvrir le projet</a>`;
  }
  return head + taskEditor(it, tagsF + urlF);
}

// Fiche d'un créneau de travail sur un projet
function workEditor(it) {
  const cur = workTask(it);
  const ts = it.parent_id ? ofKindAll('task').filter(t => t.parent_id === it.parent_id && (t.status === 'active' || t.status === 'waiting')).sort(sortTasks) : [];
  if (cur && !ts.includes(cur)) ts.unshift(cur);
  const done = it.status === 'done';
  return `${sheetHead('Travail sur un projet')}
    <div class="fields">
      ${fRow('Projet', sel('parent_id', it.parent_id, projectOptions(it.parent_id)))}
      ${it.parent_id ? fRow('Action', sel('wtask', cur?.id || '', [['', 'Aucune'], ...ts.map(t => [t.id, t.title + (t.status === 'done' ? ' (faite)' : '')])])) : ''}
      ${fRow('Prévu le', `<div class="date-line"><input type="date" data-f="scheduled_date" value="${it.scheduled_date || ''}"><input type="time" data-f="scheduled_time" value="${it.scheduled_time || ''}"></div>`)}
      ${fRow('Durée', sel('duration_min', it.duration_min, [[15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '1 h'], [90, '1 h 30'], [120, '2 h'], [180, '3 h'], [240, '4 h']]))}
      ${fRow('Répéter', recField(it))}
    </div>
    <textarea class="notes-input" data-f="body" rows="3" placeholder="Notes">${esc(it.body)}</textarea>
    ${it.parent_id ? `<button class="btn primary block" data-act="toggle" data-id="${it.id}">${done ? 'Rouvrir le créneau' : 'Créneau fait'}</button>
    <a class="btn block" href="#/project/${it.parent_id}" data-act="close-go">Ouvrir le projet</a>` : '<div class="muted small pad">Choisis un projet pour garder ce créneau.</div>'}`;
}
// Question posée à la fin d'un créneau dont l'action associée est encore ouverte
export function openWorkEnd(w, t) {
  SH.mode = 'work-end';
  SH.draftId = null;
  sheet.innerHTML = `${sheetHead('Créneau terminé', { cancel: true, ok: null })}
    <div class="muted pad">${esc(workName(w))} : l'action « ${esc(t.title)} » est-elle finie aussi ?</div>
    <button class="btn block" data-act="work-end" data-id="${w.id}" data-v="">Créneau seul</button>
    <button class="btn primary block" data-act="work-end" data-id="${w.id}" data-v="both">Créneau et action</button>`;
  showSheet();
}

// Tâche en retard : « Faite quand ? » La date choisie devient completed_at (utilisée par le récap)
export function openDoneDate(t) {
  SH.mode = 'done-date';
  SH.editingId = null;
  SH.draftId = null;
  const planned = lateDate(t), t0 = today();
  const btn = (d, label) => `<button class="btn block" data-act="done-on" data-id="${t.id}" data-v="${d}">${label}</button>`;
  sheet.innerHTML = `${sheetHead('Faite quand ?', { cancel: true, ok: null })}
    <div class="muted pad">${esc(t.title) || '<i>Sans titre</i>'}</div>
    ${btn(t0, "Aujourd'hui")}${btn(addDays(t0, -1), 'Hier')}${btn(planned, `Le jour prévu · ${esc(fmtDate(planned).toLowerCase())}`)}
    <form class="done-other" data-form="done-other" data-id="${t.id}"><label for="done-date">Autre date</label><input type="date" id="done-date" max="${t0}"><button class="btn">Terminer</button></form>`;
  showSheet();
}

// Ajout depuis une icône de la page Projet : une action ou une (sous-)section, dans la section sid
export function openAdd(pid, sid, type) {
  SH.mode = 'add';
  SH.editingId = null;
  const where = sid ? S.items.get(sid)?.title : '';
  const label = type === 'task' ? 'Action' : sid ? 'Sous-section' : 'Section';
  sheet.innerHTML = `${sheetHead(where ? `${label} · ${where}` : label, { cancel: true, ok: 'Ajouter', okAct: 'add-save' })}
    <form class="inline-add" data-form="add-named" data-id="${pid}" data-sec="${sid}" data-v="${type}"><input id="add-name" placeholder="${type === 'task' ? "Nom de l'action" : 'Nom de la section'}" enterkeyhint="done" autocomplete="off"></form>`;
  showSheet();
  $('#add-name').focus();
}

// ---------------------------------------------------------------------------
// Fiche d'une action : titre, notes, résumé, puis quatre onglets (SH.tab) et deux boutons en bas
// ---------------------------------------------------------------------------
// Un réglage : son nom, ses pastilles, puis un complément éventuel
export const ef = (label, chips, after = '') => `<div class="ef"><div class="ef-l">${label}</div>${chips ? `<div class="chips wrap">${chips}</div>` : ''}${after}</div>`;
// Projets proposés en pastilles : tous s'ils tiennent, sinon les cinq derniers utilisés ; le reste dans « Autre… »
export function projectChoices(cur) {
  const all = projectOptions(cur).slice(1);
  const main = all.filter(([id]) => id === cur || ['active', 'clarify'].includes(S.items.get(id)?.status));
  let keep = main;
  if (main.length > 6) {
    const used = {};
    for (const x of S.items.values()) if (x.parent_id && x.updated_at > (used[x.parent_id] || '')) used[x.parent_id] = x.updated_at;
    const last = ([id]) => used[id] || S.items.get(id)?.updated_at || '';
    const top = new Set([...main].sort((a, b) => (b[0] === cur) - (a[0] === cur) || last(b).localeCompare(last(a))).slice(0, 5));
    keep = main.filter(o => top.has(o));
  }
  return { shown: [['', 'Aucun'], ...keep], more: all.filter(o => !keep.includes(o)) };
}
const setChip = (f, v, label, on) => `<button class="chip ${on ? 'on' : ''}" data-act="set" data-f="${f}" data-v="${esc(v)}" aria-pressed="${!!on}">${esc(label)}</button>`;
const actChip = (act, v, label, on) => `<button class="chip ${on ? 'on' : ''}" data-act="${act}" data-v="${v}" aria-pressed="${!!on}">${esc(label)}</button>`;
// Pastilles pour quelques valeurs, liste « Autre… » pour les suivantes (affiche la valeur choisie si elle en vient)
function choices(f, cur, shown, more, label) {
  const hit = more.find(([v]) => String(v) === String(cur ?? ''));
  return shown.map(([v, l]) => setChip(f, v, l, String(cur ?? '') === String(v))).join('') +
    (more.length ? pickChip(hit ? hit[1] : 'Autre…', !!hit, `<select data-f="${f}" aria-label="${label}">${hit ? '' : '<option value="" selected disabled>Autre…</option>'}${more.map(([v, l]) => `<option value="${esc(v)}" ${hit && hit[0] === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`) : '');
}
const DURS = [5, 15, 30, 60], MORE_DURS = [10, 45, 90, 120, 180, 240];
const TABS = [['quand', 'Quand'], ['ranger', 'Ranger'], ['faire', 'Faire'], ['autour', 'Autour']];

function tabQuand(it) {
  const t0 = today(), t1 = addDays(t0, 1), d = it.scheduled_date, due = it.due_date;
  const other = (v, days) => v && !days.includes(v);
  const dateIn = (f, v, label) => `<input type="date" data-f="${f}" value="${v || ''}" aria-label="${label}">`;
  const durs = [...MORE_DURS, ...(it.duration_min && ![...DURS, ...MORE_DURS].includes(it.duration_min) ? [it.duration_min] : [])];
  const recs = recOptions(it.recurrence), recMain = [['', 'Jamais'], ['daily', 'Jour'], ['weekly', 'Semaine'], ['monthly', 'Mois']], inMain = ([v]) => recMain.some(m => m[0] === v);
  const at = it.remind_at && toLocalInput(it.remind_at);
  const run = !!it.timer_started_at, s = spentSec(it);
  return ef('Prévu', actChip('sched', 'clear', 'Sans date', !d) + actChip('sched', 0, "Aujourd'hui", d === t0) + actChip('sched', 1, 'Demain', d === t1)
      + actChip('sched', 7, '+1 sem.', d === addDays(t0, 7))
      + pickChip(other(d, [t0, t1, addDays(t0, 7)]) ? fmtDate(d) : 'Date…', other(d, [t0, t1, addDays(t0, 7)]), dateIn('scheduled_date', d, 'Date prévue'))
      + pickChip(it.scheduled_time || 'Heure…', it.scheduled_time, `<input type="time" data-f="scheduled_time" value="${it.scheduled_time || ''}" aria-label="Heure prévue">`)
      + (it.scheduled_time ? setChip('scheduled_time', '', "Sans heure") : ''))
    + ef('Durée', choices('duration_min', it.duration_min, DURS.map(m => [m, fmtDur(m)]), durs.map(m => [m, fmtDur(m)]), 'Autre durée'))
    + ef('Rappel', actChip('remind', 'clear', 'Aucun', !at) + actChip('remind', 'sched', d || due ? 'Heure prévue' : "Aujourd'hui 9 h") + actChip('remind', 'hour', 'Dans 1 h') + actChip('remind', 'tomorrow', 'Demain 9 h')
      + pickChip(at ? `${fmtDate(at.slice(0, 10))} ${at.slice(11)}` : 'Choisir…', at, `<input type="datetime-local" data-f="remind_at" value="${at || ''}" aria-label="Date et heure du rappel">`), at ? pushHint() : '')
    + ef('Répétition', choices('recurrence', it.recurrence, recMain, recs.filter(o => !inMain(o)), 'Autre répétition'), recCustom(it))
    + ef('Échéance', actChip('due', 'clear', 'Aucune', !due) + actChip('due', 1, 'Demain', due === t1) + actChip('due', 7, '+1 sem.', due === addDays(t0, 7))
      + pickChip(other(due, [t1, addDays(t0, 7)]) ? fmtDate(due) : 'Date…', other(due, [t1, addDays(t0, 7)]), dateIn('due_date', due, 'Échéance')))
    + (run || s ? ef('Chrono', '', `<div class="ef-timer">
        ${run ? `<label>Début<input type="datetime-local" data-f="timer_start" value="${toLocalInput(it.timer_started_at)}" max="${toLocalInput(nowIso())}"></label>` : ''}
        <label>Déjà cumulé (min)<input type="number" inputmode="numeric" min="0" step="1" data-f="timer_base" value="${Math.round((it.spent_sec || 0) / 60)}"></label>
        <button class="chip" data-act="timer-reset">Remettre à zéro</button></div>`) : '');
}
function tabRanger(it) {
  const { shown, more } = projectChoices(it.parent_id), who = assigneeOf(it);
  return ef('Statut', [['active', 'À faire'], ['waiting', 'En attente'], ['someday', 'Un jour']].map(([v, l]) => setChip('status', v, l, it.status === v)).join(''),
      it.status === 'waiting' ? `<input class="ef-input" data-f="waiting_for" id="f-waiting_for" value="${esc(it.waiting_for || '')}" placeholder="Attendu de… (personne, organisme)" aria-label="Attendu de" autocomplete="off">` : '')
    + ef('Projet', choices('parent_id', it.parent_id, shown, more, 'Autre projet'))
    + (it.parent_id && sectionsOf(it.parent_id).length ? ef('Section', sectionOptions(it.parent_id).map(([v, l]) => setChip('sec', v, l, (it.meta?.sec || '') === v)).join('')) : '')
    + (isMine(it) && Object.keys(S.people).some(u => u !== meId()) ? ef('Confiée à', `<button class="chip ${who ? 'on' : ''}" data-act="assign-open" data-id="${it.id}">${who ? esc(firstName(who)) : 'Confier…'}</button>`) : '')
    + (!isMine(it) && who === meId() ? ef('Confiée par', '', `<div>${esc(firstName(it.user_id))}${it.meta?.assign_note ? `<div class="muted small">« ${esc(it.meta.assign_note)} »</div>` : ''}</div>`) : '');
}
function tabFaire(it) {
  const ctxs = [...new Set([...S.prefs.contexts, ...(it.contexts || [])])];
  return ef('Top 3', `<button class="chip ${it.focus ? 'on' : ''}" data-act="focus-ed" aria-pressed="${!!it.focus}">${I.star} ${it.focus ? `n° ${it.focus} · ${fmtDate(it.scheduled_date).toLowerCase()}` : `Ajouter (${fmtDate(it.scheduled_date || today()).toLowerCase()})`}</button>`)
    + ef('Énergie', [['low', 'Faible'], ['medium', 'Moyenne'], ['high', 'Forte']].map(([v, l]) => setChip('energy', v, l, it.energy === v)).join(''))
    + (ctxs.length ? ef('Contexte', ctxs.map(c => chip(esc(c), (it.contexts || []).includes(c), 'ctx', c)).join('')) : '');
}
const tabAutour = (it, fields) => `<div class="fields">${fields}</div>${linksBlock(it)}${shareBlock(it)}${edSec('histo', 'Historique', historyHTML(it.parent_id, it.id))}`;
function edSec(k, label, inner) {
  const open = !!S.ui.edSecs?.[k];
  return `<div class="ed-sec ${open ? 'open' : ''}"><button type="button" class="ed-sec-h" data-act="ed-sec" data-v="${k}"><span class="ed-sec-t">${label}</span><span class="ed-sec-hint"></span><span class="chev">${I.right}</span></button>${open ? `<div class="ed-sec-b">${inner}</div>` : ''}</div>`;
}
// Ligne sous le titre : l'essentiel, visible depuis tous les onglets
function resume(it) {
  const when = it.scheduled_date ? fmtDate(it.scheduled_date) + (it.scheduled_time ? ` ${it.scheduled_time} → ${slotEnd(it.scheduled_time, it.duration_min)}` : '') : '';
  const by = it.status === 'done' ? (it.completed_by && it.completed_by !== meId() ? `terminé par ${firstName(it.completed_by)}` : 'terminé') : '';
  return [when, !it.scheduled_time && it.duration_min && fmtDur(it.duration_min), it.recurrence && recText(it.recurrence).toLowerCase(), it.due_date && `échéance ${fmtDate(it.due_date).toLowerCase()}`,
    { waiting: 'en attente', someday: 'un jour' }[it.status], it.parent_id && S.items.get(it.parent_id)?.title, by].filter(Boolean).join(' · ');
}
function taskEditor(it, fields) {
  const tab = SH.tab || 'quand', run = !!it.timer_started_at, s = spentSec(it), sum = resume(it);
  const body = { quand: tabQuand, ranger: tabRanger, faire: tabFaire, autour: x => tabAutour(x, fields) }[tab](it);
  return `<div class="ed-title-row"><div class="ed-title-wrap"><div class="ed-ghost" aria-hidden="true"><span class="${it.focus ? 'hl' : ''}">${esc(it.title) || ' '}</span></div>
      <textarea class="title-input ed-title" data-f="title" id="f-title" rows="1" placeholder="Nouvelle action" aria-label="Titre" enterkeyhint="done" autocomplete="off">${esc(it.title)}</textarea></div>${createdTag(it)}</div>
    ${sum ? `<div class="ed-res">${esc(sum)}</div>` : ''}
    <textarea class="notes-input" data-f="body" rows="2" placeholder="Notes" aria-label="Notes">${esc(it.body)}</textarea>${media(it)}
    <div class="ed-tabs">${TABS.map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-act="ed-tab" data-v="${k}" aria-pressed="${tab === k}">${l}</button>`).join('')}</div>
    <div class="ed-panel">${body}</div>
    <div class="ed-foot"><button class="btn" data-act="${run ? 'timer-pause' : 'timer-start'}">${run ? 'Pause' : s ? 'Reprendre' : 'Lancer le chrono'}${run || s ? ` <span class="mono" data-timer="${it.id}">${fmtClock(s)}</span>` : ''}</button>
      <button class="btn primary" data-act="toggle" data-id="${it.id}">${it.status === 'done' ? 'Rouvrir' : 'Marquer comme fait'}</button></div>`;
}

// Répétition : options simples ; « Personnalisée… » ouvre le choix du jour du mois ou du Nème jour de semaine
const recField = it => sel('recurrence', it.recurrence, recOptions(it.recurrence)) + recCustom(it);
function recCustom(it) {
  const d = S.ui.recDraft?.id === it.id ? S.ui.recDraft : null;
  const opts = (list, cur) => list.map(([v, l]) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`).join('');
  const days = Array.from({ length: 31 }, (_, i) => [i + 1, i === 0 ? '1er' : String(i + 1)]);
  return d ? `<div class="rec-custom">
      <div class="seg small"><button type="button" class="${d.mode === 'monthday' ? 'on' : ''}" data-act="rec-mode" data-v="monthday">Jour du mois</button><button type="button" class="${d.mode === 'nth' ? 'on' : ''}" data-act="rec-mode" data-v="nth">Jour de semaine</button></div>
      <div class="date-line">${d.mode === 'monthday'
        ? `<span class="rec-lbl">Chaque mois, le</span><select data-rec="day">${opts(days, d.day)}</select>`
        : `<span class="rec-lbl">Chaque mois, le</span><select data-rec="n">${opts(NTH, d.n)}</select><select data-rec="wd">${opts(WEEK_DAYS, d.wd)}</select>`}</div>
      <div class="quick"><button class="chip on" data-act="rec-apply">Appliquer</button><button class="chip" data-act="rec-cancel">Annuler</button></div></div>` : '';
}

export function createAndEdit(fields) {
  const it = saveItem(newItem(fields));
  SH.draftId = it.id;
  openEditor(it.id);
}

// Le cœur relance l'éditeur après coup (setField de core/ui.js)
export function setField(id, f, v) {
  const it = S.items.get(id);
  if (!it) return;
  if (f === 'recurrence') {
    if (v === 'custom') { S.ui.recDraft = recDraftFor(it); return; }
    S.ui.recDraft = null;
  }
  if (f === 'sec') { setMeta(id, 'sec', v || null); return; }
  if (f === 'wtask') { setMeta(id, 'task', v || null); renderEditor(); return; }
  if (it.kind === 'work') {
    if (f === 'scheduled_date' && !v) return; // un créneau a toujours un jour
    if (f === 'parent_id') {
      patch(id, { parent_id: v || null, title: S.items.get(v)?.title || '', meta: { ...(it.meta || {}), task: null } });
      renderEditor();
      return;
    }
  }
  if (f === 'pl_date') { setMeta(id, 'date', v || null); return; }
  if (f === 'pl_version') { setMeta(id, 'version', v.trim() || null); return; }
  // en retard : la question remplace la fiche, une fois qu'elle a été redessinée
  if (f === 'status' && v === 'done' && lateDate(it)) { queueMicrotask(() => openDoneDate(it)); return; }
  if ((f === 'energy' || f === 'duration_min') && it[f] && String(it[f]) === String(v)) v = ''; // retoucher l'énergie ou la durée choisie la retire
  if (f === 'timer_start') {
    const ms = Date.parse(fromLocalInput(v) || '');
    if (it.timer_started_at && !isNaN(ms)) patch(id, { timer_started_at: new Date(Math.min(ms, Date.now())).toISOString() });
    return;
  }
  if (f === 'timer_base') {
    const m = parseInt(v, 10);
    if (!isNaN(m)) patch(id, { spent_sec: Math.max(0, m) * 60 });
    return;
  }
  let val = v;
  if (f === 'tags') val = v.split(',').map(s => s.trim().replace(/^#/, '')).filter(Boolean);
  else if (f === 'duration_min') val = v ? parseInt(v, 10) : null;
  else if (f === 'remind_at') val = fromLocalInput(v);
  else if (NULLABLE.has(f)) val = v || null;
  const p = { [f]: val };
  if (f === 'scheduled_date') {
    if (it.scheduled_date !== val) p.focus = null;
    if (val && it.scheduled_date !== val) p.day_order = nextOrder(val);
    if (!val) p.scheduled_time = null;
  }
  if (f === 'scheduled_time' && val && !it.scheduled_date) { p.scheduled_date = S.ui.day; p.day_order = nextOrder(S.ui.day); }
  if (f === 'status') {
    if (val === 'done') {
      if (it.status !== 'done') { p.completed_at = nowIso(); p.completed_by = meId(); }
      if (it.timer_started_at) Object.assign(p, { spent_sec: spentSec(it), timer_started_at: null });
    }
    else { p.completed_at = null; p.completed_by = null; }
  }
  const wasDone = it.status === 'done';
  patch(id, p);
  if (f === 'status' && val === 'done' && !wasDone && it.recurrence && it.kind === 'task') spawnNext(it);
}

export function openCapture(preset = {}) {
  SH.mode = 'capture';
  SH.onSubmit = saveCapture;
  capPreset = preset;
  sheet.innerHTML = `${sheetHead(preset.label || 'Capturer', { cancel: true, ok: 'Ajouter', okAct: 'cap-save' })}
    <textarea id="cap-text" class="cap-text" rows="5" placeholder="${preset.kind === 'task' ? 'Tâche… (1re ligne = titre)' : 'Idée, tâche, note… (1re ligne = titre)'}"></textarea>
    <div class="cap-tools"><label class="btn">${I.camera} Photo<input type="file" accept="image/*" id="cap-file" hidden></label><span id="cap-file-name" class="muted small"></span></div>`;
  showSheet();
  $('#cap-text').focus();
}
export async function saveCapture() {
  const text = $('#cap-text').value.trim();
  const file = $('#cap-file').files[0];
  if (!text && !file) { closeSheet(); return; }
  let image_path = null;
  if (file) {
    const b = $('[data-act="cap-save"]'); b.disabled = true; b.textContent = 'Envoi…';
    try { image_path = await uploadImage(file); }
    catch (e) { toast(e.message || 'Envoi de la photo impossible'); b.disabled = false; b.textContent = 'Ajouter'; return; }
  }
  let title = text, body = '', url = null;
  const nl = text.indexOf('\n');
  if (nl > -1) { title = text.slice(0, nl).trim(); body = text.slice(nl + 1).trim(); }
  if (/^https?:\/\/\S+$/.test(title) && !body) { url = title; }
  if (!title) title = file ? 'Photo' : '';
  const { label, ...fields } = capPreset || {};
  saveItem(newItem({ kind: 'inbox', title, body, url, image_path, ...fields }));
  closeSheet();
  toast(fields.kind === 'task' ? 'Tâche ajoutée' : 'Ajouté à l’Inbox');
}

export function openPicker() {
  SH.mode = 'picker';
  pickSel = new Set();
  renderPicker();
  showSheet();
}
export function renderPicker() {
  const day = S.ui.day;
  const list = nextActions().filter(t => t.scheduled_date !== day).sort(sortTasks);
  sheet.innerHTML = `${sheetHead('Pour ' + fmtDate(day).toLowerCase(), { cancel: true, ok: 'Ajouter' + (pickSel.size ? ` (${pickSel.size})` : ''), okAct: 'pick-save' })}
    ${list.length ? `<div class="list">${list.map(t => `<div class="row pick ${pickSel.has(t.id) ? 'on' : ''}" data-act="pick" data-id="${t.id}">
      <span class="check ${pickSel.has(t.id) ? 'on' : ''}"></span>
      <div class="row-main"><div class="row-title">${esc(t.title)}</div><div class="row-meta">${t.parent_id && S.items.get(t.parent_id) ? `<span class="m-proj">${esc(S.items.get(t.parent_id).title)}</span>` : ''}${t.contexts.map(c => `<span class="m-ctx">${esc(c)}</span>`).join('')}${t.duration_min ? `<span>${fmtDur(t.duration_min)}</span>` : ''}${t.scheduled_date ? `<span>Prévu ${fmtDate(t.scheduled_date).toLowerCase()}</span>` : ''}${t.due_date ? `<span class="m-due">Échéance ${fmtDate(t.due_date).toLowerCase()}</span>` : ''}</div></div>
    </div>`).join('')}</div>` : empty('Aucune prochaine action disponible')}`;
}

// ---------------------------------------------------------------------------
// « Déplacer vers » : choisir la section d'une action du projet
// ---------------------------------------------------------------------------
export function openMove(id) {
  SH.mode = 'move'; SH.moveId = id;
  renderMove();
  showSheet();
}
export function renderMove() {
  const t = S.items.get(SH.moveId);
  if (!t) return;
  const cur = t.meta?.sec || '';
  const opts = [['', 'Sans section'], ...sectionOptions(t.parent_id).slice(1)];
  sheet.innerHTML = `${sheetHead('Déplacer vers', { ok: 'Fermer' })}
    <div class="muted small pad">${esc(t.title)}</div>
    <div class="list">${opts.map(([v, l]) => `<button class="row mv-opt ${v === cur ? 'on' : ''}" data-act="move-to" data-id="${t.id}" data-v="${esc(v)}"><div class="row-main"><div class="row-title">${esc(l)}</div></div>${v === cur ? '<span class="muted small">ici</span>' : ''}</button>`).join('')}</div>`;
}
