import { uuid, today, parseYmd, addDays, daysBetween, ymd, nowIso, fmtDate } from '../../core/util.js';
import { sb } from '../../core/config.js';
import { S, meId, endAt, sameInstant, newItem, saveItem, patch, live, ofKind, ofKindAll, byTitle } from '../../core/store.js';
import { toast, route, openEditor } from '../../core/ui.js';
import { notifiesEnd, kindOwner } from '../../core/modules.js';

// ---------------------------------------------------------------------------
// Modèle GTD : inbox, tâches, projets, notes, domaines
// ---------------------------------------------------------------------------
export const DEFAULT_AREAS = ['Sport', 'Finance', 'Travail / Carrière', 'Maison & Administratif', 'Santé',
  'Apprentissage', 'Relations', 'Loisirs & Voyages', 'Cuisine'];

export const inboxItems = () => ofKind('inbox').sort((a, b) => a.created_at.localeCompare(b.created_at));
export const areas = () => ofKind('area').sort(byTitle);
export const projectsBy = st => ofKind('project').filter(p => p.status === st).sort(byTitle);
function projectBlocked(t) {
  const p = t.parent_id && S.items.get(t.parent_id);
  return !!p && p.kind === 'project' && ['someday', 'done', 'trashed'].includes(p.status);
}
// Une tâche répétée dont la prochaine date est à plus d'une semaine reste cachée des listes (visible dans l'Agenda et le projet)
export const REPEAT_HIDE_DAYS = 7;
export const hiddenRepeat = t => !!t.recurrence && t.status === 'active' && (t.scheduled_date || t.due_date || '') > addDays(today(), REPEAT_HIDE_DAYS);
export const nextActions = () => ofKind('task').filter(t => t.status === 'active' && !projectBlocked(t) && !hiddenRepeat(t));
export const hasNextAction = p => ofKindAll('task').some(t => t.parent_id === p.id && t.status === 'active');
export function nextOrder(day) {
  const os = ofKind('task').filter(t => t.scheduled_date === day && t.day_order != null).map(t => t.day_order);
  return os.length ? Math.max(...os) + 1 : 1;
}
export const topOf = day => ofKind('task').filter(t => t.scheduled_date === day && t.focus).sort((a, b) => a.focus - b.focus);
export function toggleFocus(id, day) {
  const t = S.items.get(id);
  if (!t) return;
  if (t.focus && t.scheduled_date === day) { patch(id, { focus: null }); return; }
  const used = topOf(day).filter(x => x.id !== id).map(x => x.focus);
  const free = [1, 2, 3].find(n => !used.includes(n));
  if (!free) { toast('Top 3 déjà complet : retire d’abord une étoile'); return; }
  patch(id, { focus: free, scheduled_date: day, day_order: t.scheduled_date === day ? t.day_order : nextOrder(day) });
}
export function migrateAreas() {
  const RENAME = { Pro: 'Travail / Carrière', Finances: 'Finance', Maison: 'Maison & Administratif' };
  const used = id => ofKind('project').some(p => p.parent_id === id);
  for (const a of areas()) {
    if (RENAME[a.title]) patch(a.id, { title: RENAME[a.title] }, { render: false });
    else if (a.title === 'Perso' && !used(a.id)) patch(a.id, { status: 'trashed' }, { render: false });
  }
  const have = new Set(areas().map(a => a.title));
  DEFAULT_AREAS.filter(t => !have.has(t)).forEach(t => saveItem(newItem({ kind: 'area', title: t }), { render: false }));
}
export function sortTasks(a, b) {
  const da = a.due_date || '9999', db = b.due_date || '9999';
  if (da !== db) return da.localeCompare(db);
  const sa = a.scheduled_date || '9999', sb2 = b.scheduled_date || '9999';
  if (sa !== sb2) return sa.localeCompare(sb2);
  return a.created_at.localeCompare(b.created_at);
}

const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const ORD = { 1: '1er', 2: '2e', 3: '3e', 4: '4e', 5: 'dernier' };
const dim = (y, m) => new Date(y, m + 1, 0).getDate();

// Règles de répétition : daily, weekdays, weekly, monthly, yearly,
// monthday:25 (le 25 de chaque mois), nth:1:6 (1er samedi de chaque mois ; 5 = dernier)
function nthDay(y, m, n, wd) {
  if (n >= 5) { const last = dim(y, m); return last - ((new Date(y, m, last).getDay() - wd + 7) % 7); }
  return 1 + ((wd - new Date(y, m, 1).getDay() + 7) % 7) + 7 * (n - 1);
}
// Première occurrence d'une règle mensuelle strictement après s
function monthlyAfter(s, pick) {
  const d = parseYmd(s);
  for (let k = 0; k < 3; k++) {
    const y = d.getFullYear(), m = d.getMonth() + k;
    const c = ymd(new Date(y, m, pick(new Date(y, m, 1).getFullYear(), new Date(y, m, 1).getMonth())));
    if (c > s) return c;
  }
}
function nextOccurrence(s, rec) {
  const d = parseYmd(s);
  const [kind, a, b] = String(rec).split(':');
  switch (kind) {
    case 'daily': d.setDate(d.getDate() + 1); break;
    case 'weekdays': do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6); break;
    case 'weekly': d.setDate(d.getDate() + 7); break;
    case 'monthly': {
      const day = d.getDate();
      d.setDate(1); d.setMonth(d.getMonth() + 1);
      d.setDate(Math.min(day, dim(d.getFullYear(), d.getMonth())));
      break;
    }
    case 'monthday': return monthlyAfter(s, (y, m) => Math.min(+a, dim(y, m)));
    case 'nth': return monthlyAfter(s, (y, m) => nthDay(y, m, +a, +b));
    case 'yearly': d.setFullYear(d.getFullYear() + 1); break;
  }
  return ymd(d);
}
// Prochaine occurrence après s, jamais dans le passé : une tâche terminée en retard saute au prochain créneau
export function nextFuture(s, rec) {
  let n = nextOccurrence(s, rec);
  for (let k = 0; n < today() && k < 400; k++) n = nextOccurrence(n, rec);
  return n;
}

export function recLabel(rec) {
  const [kind, a, b] = String(rec).split(':');
  if (kind === 'monthday') return `Chaque mois, le ${a === '1' ? '1er' : a}`;
  if (kind === 'nth') return `Chaque mois, le ${ORD[a]} ${DAYS[b]}`;
  return null;
}
// Choix proposés dans l'éditeur ; les règles « le N du mois » et « Nème jour de semaine » passent par « Personnalisée… »
export function recOptions(current) {
  const opts = [['', 'Jamais'], ['daily', 'Chaque jour'], ['weekdays', 'Jours ouvrés'], ['weekly', 'Chaque semaine'], ['monthly', 'Chaque mois'], ['yearly', 'Chaque année']];
  if (current && !opts.some(o => o[0] === current)) opts.push([current, recLabel(current) || current]);
  opts.push(['custom', 'Personnalisée…']);
  return opts;
}
const REC_BASE = { daily: 'Chaque jour', weekdays: 'Jours ouvrés', weekly: 'Chaque semaine', monthly: 'Chaque mois', yearly: 'Chaque année' };
export const recText = r => (r ? REC_BASE[r] || recLabel(r) || r : '');
// Heure de fin d'un créneau (HH:MM) ; 30 min si la durée manque
export function slotEnd(time, dur) {
  const [h, m] = time.split(':').map(Number);
  const t = (h * 60 + m + (dur || 30)) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
export const WEEK_DAYS = [[1, 'lundi'], [2, 'mardi'], [3, 'mercredi'], [4, 'jeudi'], [5, 'vendredi'], [6, 'samedi'], [0, 'dimanche']];
export const NTH = [[1, '1er'], [2, '2e'], [3, '3e'], [4, '4e'], [5, 'dernier']];
// Brouillon de la règle personnalisée, prérempli depuis la règle actuelle ou la date de la tâche
export function recDraftFor(it) {
  const [k, a, b] = String(it.recurrence || '').split(':');
  const d = parseYmd(it.scheduled_date || it.due_date || today());
  const base = { id: it.id, mode: 'monthday', day: d.getDate(), n: Math.min(4, Math.ceil(d.getDate() / 7)), wd: d.getDay() };
  if (k === 'monthday') return { ...base, day: +a };
  if (k === 'nth') return { ...base, mode: 'nth', n: +a, wd: +b };
  return base;
}
export const recRuleOf = d => (d.mode === 'nth' ? `nth:${d.n}:${d.wd}` : `monthday:${d.day}`);
// Décale un instant de n jours en gardant l'heure locale, même à travers un changement d'heure
const shiftDays = (iso, n) => { const d = new Date(iso); d.setDate(d.getDate() + n); return d.toISOString(); };
export function spawnNext(t) {
  const base = t.scheduled_date || t.due_date || today();
  const next = nextFuture(base, t.recurrence);
  const shift = s => (s ? addDays(s, daysBetween(base, next)) : null);
  const copy = newItem({
    ...t, id: uuid(), status: 'active', completed_at: null, completed_by: null, spent_sec: 0, timer_started_at: null, end_at: null, day_order: null, focus: null, created_at: nowIso(),
    scheduled_date: shift(t.scheduled_date), due_date: shift(t.due_date),
    remind_at: t.remind_at ? shiftDays(t.remind_at, daysBetween(base, next)) : null
  });
  if (!t.scheduled_date && !t.due_date) copy.scheduled_date = next;
  // créneau de travail : l'action associée n'est reprise que si elle est encore ouverte
  if (t.kind === 'work' && copy.meta?.task && !openTaskOf(t)) copy.meta = { ...copy.meta, task: null };
  saveItem(copy);
  return copy;
}
// Remet end_at d'aplomb (réglage changé, créneau passé). Écrit cette seule colonne, sans toucher au reste de la tâche :
// une copie périmée sur cet appareil ne doit jamais écraser un créneau déplacé ailleurs.
export function refreshEndAt() {
  for (const t of live().filter(notifiesEnd)) {
    const e = endAt(t);
    if (sameInstant(t.end_at, e)) continue;
    t.end_at = e;
    if (sb && !S.dirty.has(t.id)) sb.from('items').update({ end_at: e }).eq('id', t.id).then(() => {}, () => {});
  }
}
// Chronomètre : spent_sec cumule les temps passés, timer_started_at marque le départ en cours
export const spentSec = t => (t.spent_sec || 0) + (t.timer_started_at ? Math.max(0, Math.round((Date.now() - Date.parse(t.timer_started_at)) / 1000)) : 0);
const stopPatch = t => (t.timer_started_at ? { spent_sec: spentSec(t), timer_started_at: null } : {});
export function fmtClock(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
  const p = n => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}
// Un seul chrono à la fois : en lancer un met l'autre en pause
export function timerStart(id) {
  for (const o of ofKind('task')) if (o.timer_started_at && o.id !== id) patch(o.id, stopPatch(o));
  patch(id, { timer_started_at: nowIso() });
}
export function timerPause(id) {
  const t = S.items.get(id);
  if (t) patch(id, stopPatch(t));
}
export const timerReset = id => patch(id, { spent_sec: 0, timer_started_at: null });
// Tâches terminées ces 7 derniers jours, chronométrées et estimées : temps réel contre temps prévu
export function timeStats() {
  const week = ofKind('task').filter(t => t.status === 'done' && t.spent_sec >= 60 && t.duration_min && t.completed_at && daysBetween(ymd(new Date(t.completed_at)), today()) < 7);
  return { n: week.length, real: Math.round(week.reduce((s, t) => s + t.spent_sec, 0) / 60), planned: week.reduce((s, t) => s + t.duration_min, 0) };
}
// Date passée (prévue, sinon échéance) d'une tâche encore ouverte : au moment de la cocher, on demande quand elle a été faite
export const lateDate = t => (t?.kind === 'task' && t.status !== 'done' ? [t.scheduled_date, t.due_date].find(d => d && d < today()) : undefined);
export function complete(id, at) {
  const t = S.items.get(id);
  if (!t) return;
  if (t.status === 'done') { patch(id, { status: 'active', completed_at: null, completed_by: null }); return; }
  const prev = t.status;
  patch(id, { status: 'done', completed_at: at || nowIso(), completed_by: meId(), ...stopPatch(t) });
  const spawned = t.recurrence ? spawnNext(t) : null;
  toast(spawned ? `Terminé · prochaine le ${fmtDate(spawned.scheduled_date || spawned.due_date)}` : 'Terminé', () => {
    patch(id, { status: prev, completed_at: null, completed_by: null });
    if (spawned) patch(spawned.id, { status: 'trashed' });
  });
}

// ---------------------------------------------------------------------------
// Créneau de travail sur un projet (kind 'work') : parent_id = projet, meta.task = action associée.
// Ce n'est pas une action : rien ne change sur le projet.
// ---------------------------------------------------------------------------
export const workName = w => S.items.get(w.parent_id)?.title || w.title;
export function workTask(w) {
  const t = w.meta?.task && S.items.get(w.meta.task);
  return t && t.kind === 'task' && t.status !== 'trashed' && t.parent_id === w.parent_id ? t : null;
}
export const openTaskOf = w => { const t = workTask(w); return t && t.status !== 'done' ? t : null; };
export const worksOn = test => ofKindAll('work').filter(w => w.scheduled_date && S.items.get(w.parent_id)?.status !== 'trashed' && test(w));
// Termine le créneau, et l'action associée seulement si on le demande ; « Annuler » revient sur les deux
export function finishWork(id, withTask) {
  const w = S.items.get(id);
  if (!w) return;
  const done = () => ({ status: 'done', completed_at: nowIso(), completed_by: meId() });
  const back = [], made = [];
  const close = (it, extra = {}) => {
    back.push([it.id, { status: it.status, completed_at: null, completed_by: null }]);
    patch(it.id, { ...done(), ...extra });
    if (it.recurrence) made.push(spawnNext(it));
  };
  const t = withTask ? openTaskOf(w) : null;
  if (t) close(t, stopPatch(t)); // l'action d'abord : la copie répétée du créneau ne la reprend pas
  close(w);
  toast(t ? 'Créneau et action terminés' : 'Créneau terminé', () => {
    back.forEach(([i, p]) => patch(i, p));
    made.forEach(c => patch(c.id, { status: 'trashed' }));
  });
}

// Trier : brouillon de l'élément affiché, appliqué d'un coup par « Ranger »
export function clarDraft(it) {
  if (S.ui.clar?.id !== it.id) {
    S.ui.clar = { id: it.id, kind: it.url && kindOwner('bookmark') ? 'bookmark' : 'task', when: '', date: '', waiting_for: '', next: '',
      parent_id: it.parent_id || null, sec: it.meta?.sec || null, contexts: [...(it.contexts || [])] };
  }
  return S.ui.clar;
}
const CLAR_KINDS = { task: 'Action', project: 'Projet', note: 'Note', bookmark: 'Signet' };
export function clarSummary(d) {
  const task = d.kind === 'task';
  const when = { '': 'sans date', today: "aujourd'hui", tomorrow: 'demain', date: fmtDate(d.date).toLowerCase(), waiting: 'en attente', someday: 'un jour' }[d.when];
  return [CLAR_KINDS[d.kind], task && when, d.kind !== 'project' && S.items.get(d.parent_id)?.title, ...(task ? d.contexts : [])].filter(Boolean).join(' · ');
}
// v : 'save' (ranger selon le brouillon), 'done' ou 'trash'
export function clarify(id, v) {
  const it = S.items.get(id);
  if (!it) return;
  const d = clarDraft(it);
  const prev = Object.fromEntries(['kind', 'status', 'title', 'parent_id', 'meta', 'contexts', 'scheduled_date', 'day_order', 'waiting_for', 'completed_at', 'completed_by'].map(f => [f, it[f] ?? null]));
  let msg, first = null;
  if (v === 'done') { patch(id, { kind: 'task', status: 'done', completed_at: nowIso(), completed_by: meId() }); msg = 'Fait'; }
  else if (v === 'trash') { patch(id, { status: 'trashed' }); msg = 'Supprimé'; }
  else {
    msg = 'Rangé : ' + clarSummary(d);
    const place = { parent_id: d.parent_id, meta: { ...(it.meta || {}), sec: d.parent_id ? d.sec : null } };
    if (d.kind === 'project') {
      patch(id, { kind: 'project', status: 'active', parent_id: null, meta: { ...(it.meta || {}), sec: null } });
      if (d.next.trim()) first = saveItem(newItem({ kind: 'task', title: d.next.trim(), parent_id: id }));
    } else if (d.kind === 'task') {
      const day = { today: today(), tomorrow: addDays(today(), 1), date: d.date }[d.when] || null;
      patch(id, { kind: 'task', status: ['waiting', 'someday'].includes(d.when) ? d.when : 'active', contexts: d.contexts, ...place,
        ...(day ? { scheduled_date: day, day_order: nextOrder(day) } : {}), ...(d.when === 'waiting' ? { waiting_for: d.waiting_for.trim() || null } : {}) });
    } else {
      // un titre qui n'est que l'adresse est vidé : le signet affiche le domaine en attendant un vrai titre
      const bare = d.kind === 'bookmark' && it.url && it.title.trim() === it.url;
      patch(id, { kind: d.kind, status: 'active', ...place, ...(bare ? { title: '' } : {}) });
    }
  }
  S.ui.clar = null;
  S.ui.clarN = (S.ui.clarN || 0) + 1;
  toast(msg, () => {
    S.ui.clarN = Math.max(0, (S.ui.clarN || 0) - 1);
    if (first) patch(first.id, { status: 'trashed' });
    patch(id, prev);
  });
  if (route().arg) history.replaceState(null, '', '#/clarify');
  window.scrollTo(0, 0);
}
export function moveInDay(id, dir) {
  const day = S.ui.day;
  const list = ofKind('task').filter(t => t.scheduled_date === day && !t.scheduled_time && (t.status === 'active' || t.status === 'waiting'))
    .sort((a, b) => (a.day_order ?? 1e15) - (b.day_order ?? 1e15) || a.created_at.localeCompare(b.created_at));
  const i = list.findIndex(t => t.id === id), j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return false;
  [list[i], list[j]] = [list[j], list[i]];
  list.forEach((t, k) => { if (t.day_order !== k + 1) patch(t.id, { day_order: k + 1 }, { render: false }); });
  return true;
}
export function evening(id, v) {
  const t = S.items.get(id);
  if (!t) return;
  const prev = { status: t.status, scheduled_date: t.scheduled_date, scheduled_time: t.scheduled_time, day_order: t.day_order, focus: t.focus };
  const undo = () => patch(id, prev);
  if (v === 'done') { complete(id); return; }
  if (v === 'tomorrow') { const d = addDays(today(), 1); patch(id, { scheduled_date: d, day_order: nextOrder(d), focus: null }); toast('Reporté à demain', undo); }
  if (v === 'next') { patch(id, { status: 'active', scheduled_date: null, scheduled_time: null, day_order: null, focus: null }); toast('Remis en prochaine action', undo); }
  if (v === 'waiting') { patch(id, { status: 'waiting', scheduled_date: null, scheduled_time: null, day_order: null, focus: null }); openEditor(id, { focus: 'waiting_for', tab: 'ranger' }); }
}
// Rappels : remind_at est un instant (ISO, UTC) ; le champ de l'éditeur travaille en heure locale
export const toLocalInput = iso => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${ymd(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
export const fromLocalInput = v => (v ? new Date(v).toISOString() : null);
// Raccourcis du champ Rappel : à l'heure prévue (9 h sans heure), dans 1 h, demain 9 h
export function remindPreset(t, v) {
  if (v === 'clear') return null;
  if (v === 'hour') return new Date(Date.now() + 3600e3).toISOString();
  if (v === 'tomorrow') return fromLocalInput(`${addDays(today(), 1)}T09:00`);
  const day = t.scheduled_date || t.due_date || today();
  return fromLocalInput(`${day}T${t.scheduled_time || '09:00'}`);
}
export const somedayItems = () => live().filter(i => i.status === 'someday');
