import { esc, sec, chip, fRow, switchBtn, today, addDays, daysBetween, pad, cap, fmtDate, fmtDur, parseYmd, empty, FMT_LONG } from '../../core/util.js';
import { S, live, newItem, saveItem, savePrefs } from '../../core/store.js';
import { kindOwner, isSchedulable, enabledModules } from '../../core/modules.js';
import { SH, sheet, showSheet, closeSheet, render, toast, sheetHead } from '../../core/ui.js';
import { account } from './icloud.js';
import { calendars, calById, calId, writable, colorOf, isHidden, eventById, lastDay, writeEvent } from './apple.js';
import { untimedOn, toMin, hhmm } from './views.js';

// ---------------------------------------------------------------------------
// Feuilles de l'agenda : calendriers affichés, aperçu d'un événement, création et modification
// ---------------------------------------------------------------------------
const dot = id => `<i class="ag-dot" style="--c:${colorOf(id)}"></i>`;

// --- Calendriers affichés (feuille sur téléphone, colonne de gauche sur grand écran) ---
export function calendarList() {
  const row = (id, name, note = '') => `<button class="ag-cal ${isHidden(id) ? '' : 'on'}" style="--c:${colorOf(id)}" data-act="ag-cal" data-v="${esc(id)}" role="switch" aria-checked="${!isHidden(id)}"><i></i><span>${esc(name)}</span>${note ? `<small>${note}</small>` : ''}</button>`;
  const cals = S.prefs.agApple === false ? [] : calendars(), a = account();
  return `<div class="ag-side-sub">Brain</div>${row('brain', 'Tâches et séances')}
    ${cals.length ? `<div class="ag-side-sub">${a ? 'iPhone (iCloud)' : 'Calendrier'}</div>${cals.map(c => row(c.id, c.name, a && !c.write ? 'lecture' : '')).join('')}` : ''}
    ${a && !a.error ? '' : `<a class="link ag-cal-link" href="#/icloud" data-act="close-go">${a ? 'Reconnecter iCloud' : 'Connecter iCloud'}</a>`}`;
}
function openCals() {
  SH.mode = 'ag-cals';
  sheet.innerHTML = `${sheetHead('Calendriers affichés')}${calendarList()}`;
  showSheet();
}

// --- Aperçu d'un événement ---
const T = ts => ts.slice(11, 16), D = ts => ts.slice(0, 10);
const long = d => cap(FMT_LONG.format(parseYmd(d)));
function whenText(e) {
  const a = D(e.starts_at), b = lastDay(e);
  if (e.all_day) return a === b ? `${long(a)}, toute la journée` : `Du ${FMT_LONG.format(parseYmd(a))} au ${FMT_LONG.format(parseYmd(b))}`;
  return a === D(e.ends_at) || b === a ? `${long(a)}, ${T(e.starts_at)} à ${T(e.ends_at)}` : `${long(a)}, ${T(e.starts_at)}, jusqu’au ${FMT_LONG.format(parseYmd(D(e.ends_at)))}, ${T(e.ends_at)}`;
}
let seen = null; // événement ouvert
export function openEvent(id, ask = false) {
  const e = eventById(id);
  if (!e) return;
  seen = e;
  SH.mode = 'ag-event';
  const why = e.cal_id ? (calById(e.cal_id)?.write ? 'Cet événement a des invités : il se modifie dans Calendrier.' : 'Ce calendrier est en lecture seule.') : 'En lecture seule : connecte iCloud pour modifier tes événements depuis Brain.';
  const btn = (act, label, cls = '', v = '') => `<button class="btn ${cls}" data-act="${act}" data-v="${v}">${label}</button>`;
  const foot = !e.editable ? `<div class="muted small pad">${why}</div>`
    : ask ? `<p class="ag-ask">${e.occurrence ? 'Supprimer cette date, ou toute la série ?' : 'Supprimer cet événement de Calendrier ?'}</p>
        <div class="ag-pair">${e.occurrence ? btn('ag-ev-drop', 'Cette date', 'danger') + btn('ag-ev-drop', 'Toute la série', 'danger', 'all') : btn('ag-ev-drop', 'Supprimer', 'danger')}${btn('ag-ev-ask', 'Garder')}</div>`
      : `<div class="ag-pair">${btn('ag-ev-edit', 'Modifier')}${btn('ag-ev-ask', 'Supprimer', 'danger', 'ask')}</div>`;
  sheet.innerHTML = `<div class="sheet-head"><span class="ag-tag">${dot(calId(e))}${esc(e.calendar)}</span><button class="link strong" data-act="close">Fermer</button></div>
    <h2 class="ag-ev-title">${esc(e.title) || '<i>Sans titre</i>'}</h2>
    <div class="ag-ev-when">${esc(whenText(e))}${e.occurrence ? '<br>Se répète' : ''}${e.location ? `<br>${esc(e.location)}` : ''}</div>
    ${e.notes ? `<div class="ag-ev-notes">${esc(e.notes)}</div>` : ''}${foot}`;
  showSheet();
}

// ---------------------------------------------------------------------------
// Création (tâche Brain ou événement) et modification d'un événement
// ---------------------------------------------------------------------------
let d = null; // brouillon : { ev, all, target, title, day, t, endDay, end, allDay, location, notes, rrule }
const REPEAT = [['', 'Jamais'], ['FREQ=DAILY', 'Chaque jour'], ['FREQ=WEEKLY', 'Chaque semaine'], ['FREQ=WEEKLY;INTERVAL=2', 'Toutes les deux semaines'], ['FREQ=MONTHLY', 'Chaque mois'], ['FREQ=YEARLY', 'Chaque année']];

export const slot = () => d;
export function openNew(day, t) {
  const cals = writable().filter(c => !isHidden(c.id)), want = S.prefs.agCal;
  const target = want === 'brain' || !cals.length ? 'brain' : (cals.find(c => c.id === want) || cals[0]).id;
  const e = Math.min(24 * 60 - 1, toMin(t) + 60);
  d = { ev: null, target, title: '', day, t, endDay: day, end: hhmm(e), allDay: false, location: '', notes: '', rrule: '' };
  draw();
}
function openEdit() {
  const e = seen;
  d = { ev: e, all: false, target: e.cal_id, title: e.title, day: D(e.starts_at), t: T(e.starts_at), endDay: e.all_day ? lastDay(e) : D(e.ends_at), end: T(e.ends_at), allDay: e.all_day, location: e.location, notes: e.notes, rrule: '' };
  if (e.all_day) Object.assign(d, { t: '09:00', end: '10:00' });
  draw();
}

// La feuille est redessinée quand un choix change : la saisie en cours est relue avant
function readDraft() {
  sheet.querySelectorAll('[data-agf]').forEach(el => { if (el.value || !/date|time/.test(el.type)) d[el.dataset.agf] = el.value; });
}
const input = (f, type, extra = '') => `<input type="${type}" data-agf="${f}" value="${esc(d[f])}" ${extra}>`;

function existing() {
  const row = i => `<button class="row link-pick" data-act="ag-place" data-id="${i.id}"><div class="row-main"><div class="row-title">${esc(i.title) || '<i>Sans titre</i>'}</div>
      <div class="row-meta">${i.duration_min ? `<span>${fmtDur(i.duration_min)}</span>` : ''}${i.due_date ? `<span class="m-due">Échéance ${fmtDate(i.due_date).toLowerCase()}</span>` : ''}${(i.contexts || []).map(c => `<span class="m-ctx">${esc(c)}</span>`).join('')}</div></div></button>`;
  const untimed = untimedOn(d.day);
  const next = live().filter(i => i.kind === 'task' && i.status === 'active' && !i.scheduled_date)
    .sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999') || a.created_at.localeCompare(b.created_at)).slice(0, 40);
  // Éléments des autres modules plaçables sans date (séances à caler) et leurs boutons de création
  const others = live().filter(i => i.kind !== 'task' && isSchedulable(i) && i.status === 'active' && !i.scheduled_date).slice(0, 40);
  const makers = enabledModules().filter(m => m.createAt && m.kinds).flatMap(m => (m.createKinds || [m.kinds[0]]).map(k => `<button type="button" class="chip" data-act="ag-new-kind" data-v="${k}">+ ${esc(m.kindLabel?.[k] || m.label)}</button>`)).join('');
  return `${makers ? `<div class="chips wrap pad">${makers}</div>` : ''}
    ${untimed.length ? sec('Prévues ce jour, sans heure', `<div class="list">${untimed.map(row).join('')}</div>`) : ''}
    ${others.length ? sec('À caler', `<div class="list">${others.map(row).join('')}</div>`) : ''}
    ${sec('Ou placer une action', next.length ? `<div class="list">${next.map(row).join('')}</div>` : empty('Aucune prochaine action sans date'))}`;
}

function draw() {
  SH.mode = 'ag-form';
  SH.onSubmit = save;
  const task = d.target === 'brain', e = d.ev, cals = writable();
  const targets = e ? cals.map(c => [c.id, c.name]) : [...(kindOwner('task') ? [['brain', 'Tâche Brain']] : []), ...cals.map(c => [c.id, c.name])];
  const showEnd = d.allDay || d.endDay !== d.day;
  const times = `${task ? '' : fRow('Journée', switchBtn(d.allDay, 'ag-allday', 'Toute la journée'))}
    ${fRow(showEnd ? 'Début' : 'Date', input('day', 'date', 'aria-label="Date" required') + (showEnd && !d.allDay ? input('t', 'time', 'step="300" aria-label="Heure de début"') : ''))}
    ${showEnd ? fRow('Fin', input('endDay', 'date', 'aria-label="Date de fin" required') + (d.allDay ? '' : input('end', 'time', 'step="300" aria-label="Heure de fin"')))
      : fRow('Heure', `${input('t', 'time', 'step="300" aria-label="Heure de début"')}<span class="muted">à</span>${input('end', 'time', 'step="300" aria-label="Heure de fin"')}`)}`;
  const st = sheet.scrollTop;
  sheet.innerHTML = `${sheetHead(e ? 'Événement' : 'Nouveau', { cancel: true, ok: e ? 'Enregistrer' : 'Ajouter', okAct: 'ag-save' })}
    <form data-form="ag-save" class="ag-form">
      <input class="ag-form-title" data-agf="title" value="${esc(d.title)}" placeholder="${task ? 'Nouvelle tâche' : 'Titre'}" aria-label="Titre" autocomplete="off" enterkeyhint="done">
      ${e?.occurrence ? `<div class="chips wrap">${chip('Cette date', !d.all, 'ag-scope', '')}${chip('Toute la série', d.all, 'ag-scope', 'all')}</div>`
        : targets.length > 1 ? `<div class="ag-side-sub">${e ? 'Calendrier' : 'Ranger dans'}</div><div class="chips wrap">${targets.map(([id, n]) => chip(dot(id) + esc(n), d.target === id, 'ag-target', id)).join('')}</div>` : ''}
      <div class="fields ag-fields">${d.all ? '' : times}
        ${task ? '' : `${fRow('Lieu', input('location', 'text', 'placeholder="Ajouter" autocomplete="off"'))}
          ${e ? '' : fRow('Répéter', `<select data-agf="rrule">${REPEAT.map(([v, l]) => `<option value="${v}" ${d.rrule === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}
          ${d.notes === undefined ? '' : fRow('Note', `<textarea data-agf="notes" rows="2" placeholder="Ajouter">${esc(d.notes)}</textarea>`)}`}
      </div>
      ${d.all ? '<div class="muted small">Titre, lieu et note changent pour toutes les dates. L’heure de la série se change dans Calendrier.</div>' : ''}
      <button type="submit" hidden></button>
    </form>${task && !e ? existing() : ''}`;
  sheet.scrollTop = st;
  showSheet();
}

let saving = false;
async function save() {
  if (saving || !d) return;
  readDraft();
  const title = d.title.trim(), e = d.ev;
  if (!title) { toast('Donne un titre'); sheet.querySelector('[data-agf="title"]')?.focus(); return; }
  // une fin avant le début, le même jour : l'événement passe minuit
  const endDay = !d.allDay && d.endDay === d.day && d.end <= d.t ? addDays(d.day, 1) : d.endDay;
  if (endDay < d.day || (!d.allDay && endDay === d.day && d.end <= d.t)) { toast('La fin doit être après le début'); return; }
  if (d.target === 'brain') {
    const dur = daysBetween(d.day, endDay) * 1440 + toMin(d.end) - toMin(d.t);
    if (dur > 1440) { toast('Une tâche tient dans une journée'); return; }
    saveItem(newItem({ kind: 'task', title, scheduled_date: d.day, scheduled_time: d.t, duration_min: dur }));
    closeSheet();
    toast(`Ajouté à ${d.t}`);
    return;
  }
  const event = { title, location: d.location.trim() };
  if (d.notes !== undefined) event.notes = d.notes;
  if (!d.all) Object.assign(event, d.allDay ? { all_day: true, starts_at: d.day, ends_at: addDays(endDay, 1) } : { all_day: false, starts_at: `${d.day}T${d.t}`, ends_at: `${endDay}T${d.end}` });
  if (e) {
    // seulement ce qui change : le reste de l'événement n'est pas réécrit
    for (const k of ['title', 'location', 'notes']) if (event[k] === e[k]) delete event[k];
    if (event.starts_at && event.all_day === e.all_day && event.starts_at === e.starts_at.slice(0, event.starts_at.length) && event.ends_at === e.ends_at.slice(0, event.ends_at.length)) { delete event.starts_at; delete event.ends_at; delete event.all_day; }
    if (!Object.keys(event).length && d.target === e.cal_id) { closeSheet(); return; }
  } else if (d.rrule) event.rrule = d.rrule;
  const name = calById(d.target)?.name || 'Calendrier';
  await send(e ? 'update' : 'create', e ? { id: e.id, event, all: d.all, ...(d.target !== e.cal_id ? { cal: d.target } : {}) } : { cal: d.target, event }, e ? 'Événement modifié' : `Ajouté dans ${name}`);
}

// La feuille reste ouverte si iCloud refuse : rien de saisi n'est perdu
async function send(action, data, done) {
  saving = true;
  const btns = [...sheet.querySelectorAll('button:not([data-act="close"])')], mode = SH.mode, mark = sheet.firstElementChild;
  btns.forEach(b => { b.disabled = true; });
  try {
    await writeEvent(action, data);
    if (SH.mode === mode && sheet.firstElementChild === mark) closeSheet(); else render();
    toast(done);
  } catch (err) {
    btns.forEach(b => { b.disabled = false; });
    toast(err.message || 'iCloud indisponible');
  } finally { saving = false; }
}

export function onSheetChange(t) {
  const f = t.dataset.agf;
  if (!f || !d) return false;
  if (!t.value && /date|time/.test(t.type)) return true;
  // le début entraîne la fin, sans redessiner : le sélecteur d'iOS resterait ouvert
  const set = (k, v) => { d[k] = v; const el = sheet.querySelector(`[data-agf="${k}"]`); if (el) el.value = v; };
  if (f === 't') {
    const m = toMin(d.end) + toMin(t.value) - toMin(d.t);
    if (d.endDay === d.day) set('end', hhmm(Math.max(0, Math.min(24 * 60 - 1, m))));
  }
  if (f === 'day') set('endDay', addDays(d.endDay, daysBetween(d.day, t.value)));
  d[f] = t.value;
  return true;
}

export const sheetActs = {
  'ag-cals': () => openCals(),
  'ag-cal': el => {
    const id = el.dataset.v, hide = S.prefs.agHide || [];
    S.prefs.agHide = hide.includes(id) ? hide.filter(x => x !== id) : [...hide, id];
    savePrefs();
    if (SH.mode === 'ag-cals') openCals();
    render();
  },
  'ag-event': el => openEvent(el.dataset.eid),
  'ag-ev-ask': el => openEvent(seen.id, el.dataset.v === 'ask'),
  'ag-ev-edit': () => openEdit(),
  'ag-ev-drop': el => { if (!saving) send('delete', { id: seen.id, all: el.dataset.v === 'all' }, el.dataset.v === 'all' ? 'Série supprimée' : 'Événement supprimé'); },
  'ag-target': el => { readDraft(); d.target = el.dataset.v; if (d.target === 'brain') { d.allDay = false; d.endDay = d.day; } draw(); },
  'ag-scope': el => { readDraft(); d.all = el.dataset.v === 'all'; draw(); },
  'ag-allday': () => { readDraft(); d.allDay = !d.allDay; draw(); },
  'ag-save': () => save()
};
export const sheetForms = { 'ag-save': () => save() };

// Prochaine demi-heure (aujourd'hui), sinon 9 h
export function defaultTime(day) {
  if (day !== today()) return '09:00';
  const n = new Date(), m = Math.min(23 * 60 + 30, Math.ceil((n.getHours() * 60 + n.getMinutes() + 1) / 30) * 30);
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}
