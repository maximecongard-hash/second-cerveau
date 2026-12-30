import { I, sec, today, addDays, parseYmd, ymd, pad } from '../../core/util.js';
import { S, patch, savePrefs } from '../../core/store.js';
import { registerModule, enabledModules } from '../../core/modules.js';
import { closeSheet, setField, route, render, queueRender, toast } from '../../core/ui.js';
import { views, weekSpan, isWide } from './views.js';
import { panelActs, onInput, onPanelChange } from './panel.js';
import './dnd.js';
import { appleActs, appleSettings, calendarAccess, calendars, loadEvents } from './apple.js';
import { icloudPage, icloudActs, icloudForms } from './icloud.js';
import { openNew, slot, defaultTime, onSheetChange, sheetActs, sheetForms } from './sheets.js';

// ---------------------------------------------------------------------------
// Module « Agenda » : jour et semaine en grille horaire, mois en points et en liste.
// Il ne possède aucun type d'élément : il place à une heure les tâches du module Organisation
// via le cœur (setField est routé vers le module propriétaire).
// Les événements de Calendrier (apple.js, icloud.js) s'affichent à côté et se modifient si iCloud est connecté.
// ---------------------------------------------------------------------------
const PAGES = ['agenda', 'week', 'month'];
const reload = () => loadEvents(true);

const acts = {
  'ag-day': el => {
    const d = +el.dataset.d, view = route().name;
    if (d === 0) S.ui.agDay = today();
    else if (view === 'month') {
      // même jour du mois voisin, ou son dernier jour
      const c = parseYmd(S.ui.agDay), size = new Date(c.getFullYear(), c.getMonth() + d + 1, 0).getDate();
      S.ui.agDay = ymd(new Date(c.getFullYear(), c.getMonth() + d, Math.min(c.getDate(), size)));
    } else S.ui.agDay = addDays(S.ui.agDay, d * (view === 'week' ? weekSpan() : 1));
    render();
  },
  'ag-view': el => { location.hash = '#/' + el.dataset.v; },
  'ag-pick': el => { S.ui.agDay = el.dataset.d; render(); },
  'ag-open': el => { S.ui.agDay = el.dataset.d; const to = '#/' + (el.dataset.v || 'agenda'); if (location.hash === to) render(); else location.hash = to; },
  'ag-slot': el => openNew(el.dataset.d, el.dataset.t),
  'ag-place': el => {
    const id = el.dataset.id, it = S.items.get(id);
    if (!it) return;
    const { day, t } = slot();
    const prev = { scheduled_date: it.scheduled_date, scheduled_time: it.scheduled_time, day_order: it.day_order, focus: it.focus };
    if (it.scheduled_date !== day) setField(id, 'scheduled_date', day, false);
    setField(id, 'scheduled_time', t, false);
    closeSheet();
    toast(`Placé à ${t}`, () => patch(id, prev));
  },
  // création d'un élément d'un autre module à cette heure (hook createAt du module)
  'ag-new-kind': el => {
    const m = enabledModules().find(x => x.kinds?.includes(el.dataset.v));
    if (!m?.createAt || !slot()) return;
    const { day, t } = slot();
    closeSheet();
    m.createAt(el.dataset.v, day, t);
  },
  ...panelActs, ...sheetActs, ...appleActs, ...icloudActs(reload)
};

const forms = { ...sheetForms, ...icloudForms(reload) };

function onChange(t) {
  if (onSheetChange(t)) return true;
  if (onPanelChange(t)) return true;
  if (t.dataset.agpref) {
    const v = +t.value, k = t.dataset.agpref;
    if (k === 'agStart' && v >= S.prefs.agEnd) S.prefs.agEnd = Math.min(24, v + 1);
    if (k === 'agEnd' && v <= S.prefs.agStart) S.prefs.agStart = Math.max(0, v - 1);
    S.prefs[k] = v;
    savePrefs();
    return true;
  }
  return false;
}

function settings() {
  const opts = (k, from, to) => `<select data-agpref="${k}">${Array.from({ length: to - from + 1 }, (_, n) => from + n)
    .map(h => `<option value="${h}" ${S.prefs[k] === h ? 'selected' : ''}>${pad(h)} h</option>`).join('')}</select>`;
  return sec('Heures', `<div class="muted small pad">Heures affichées dans la grille. Elle s'élargit seule si un créneau en sort.</div>
    <div class="fields"><div class="f-row"><label>Début</label><div class="f-val">${opts('agStart', 0, 12)}</div></div>
    <div class="f-row"><label>Fin</label><div class="f-val">${opts('agEnd', 13, 24)}</div></div></div>`) + appleSettings();
}

// La hauteur et le nombre de jours suivent la fenêtre (sur téléphone, rien à refaire quand la barre du navigateur bouge)
let size = '';
const sizeKey = () => (isWide() ? `${innerWidth}x${innerHeight}` : String(weekSpan()));
addEventListener('resize', () => {
  const k = sizeKey();
  if (k !== size && PAGES.includes(route().name)) queueRender();
  size = k;
});

// Raccourcis clavier, seulement sur l'agenda (pas sur la page des calendriers iCloud)
const onPage = run => ({ run: () => (PAGES.includes(route().name) ? run() : false) });
const move = d => ({ ...onPage(() => acts['ag-day']({ dataset: { d } })), repeat: true });
const show = v => onPage(() => acts['ag-view']({ dataset: { v } }));
const keys = { ArrowLeft: move(-1), ArrowRight: move(1), t: onPage(() => acts['ag-day']({ dataset: { d: 0 } })), j: show('agenda'), s: show('week'), m: show('month') };

registerModule({
  id: 'agenda',
  label: 'Agenda',
  icon: I.calendar,
  description: 'Le jour, la semaine et le mois, avec tes calendriers iCloud. Touche un créneau pour y placer une tâche.',
  defaultOn: true,
  home: 'agenda',
  // une seule page : le choix Jour, Semaine, Mois est en haut de l'agenda
  tabs: [['agenda', 'Agenda', I.calendar]],
  tabOf: { week: 'agenda', month: 'agenda', icloud: 'agenda' },
  views: { ...views, icloud: () => ({ title: 'Calendriers iCloud', back: ['#/settings/mod-agenda', 'Agenda'], html: icloudPage() }) },
  acts, forms, keys,
  keyHelp: [['Période voisine', ['←', '→']], ['Aujourd’hui', ['T']], ['Jour, semaine, mois', ['J', 'S', 'M']]],
  fab: () => openNew(S.ui.agDay, defaultTime(S.ui.agDay)),
  prefs: { agStart: 7, agEnd: 22, agApple: true, agHide: [], agCal: null, agSort: 'due' },
  ui: { agDay: today() },
  settings,
  settingsMeta: () => `${S.prefs.agStart} h – ${S.prefs.agEnd} h`,
  settingsTile: () => { const on = S.prefs.agApple !== false; return { icon: I.calendar, label: 'Calendrier Apple', value: on ? 'Affiché dans l’agenda' : 'Masqué', on, act: 'cal-toggle' }; },
  tint: 2,
  accessSettings: calendarAccess,
  calendars,
  onInput, onChange,
  // après chaque synchro : relit les événements de Calendrier (au plus toutes les 5 minutes)
  afterSync: () => { loadEvents(); return false; },
  onResume: () => {
    loadEvents();
    if (S.ui.agDay < today() && PAGES.includes(route().name)) S.ui.agDay = today();
    if (PAGES.includes(route().name)) queueRender();
  }
});
