import { esc, I, cap, pad, ymd, today, addDays, parseYmd, fmtDate, fmtDur, FMT_LONG } from '../../core/util.js';
import { S } from '../../core/store.js';
import { myAgendaItems, forMe, firstName } from '../../core/share.js';
// Agenda : mes éléments et ceux qu'on m'a partagés directement
const live = myAgendaItems;
import { kindLabel } from '../../core/links.js';
import { isSchedulable } from '../../core/modules.js';
import { eventsOn, allDayOn, span, calId, colorOf, isHidden } from './apple.js';
import { calendarList } from './sheets.js';

// ---------------------------------------------------------------------------
// Agenda visuel : grille horaire d'un jour ou de plusieurs jours côte à côte
// Lit tous les éléments datés avec une heure, quel que soit leur module.
// ---------------------------------------------------------------------------
export let PX_MIN = 0.8;               // 48 px par heure ; sur grand écran, calculé par fitScale()
export const DEFAULT_DUR = 30;         // durée affichée d'un élément sans durée
export const MIN_H = 22;               // hauteur minimale d'un bloc (px)
const FMT_WD = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' });
const FMT_MONTH = new Intl.DateTimeFormat('fr-FR', { month: 'long' });
const FREE = 90;                       // trou de la journée signalé comme libre, en minutes

export const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const hhmm = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
// la ligne « Brain » de la liste des calendriers masque tous les éléments de l'app
const shown = i => !isHidden('brain') && i.status !== 'someday' && !(i.kind === 'work' && S.items.get(i.parent_id)?.status === 'trashed');
// Un créneau de travail porte le nom actuel de son projet
const nameOf = i => (i.kind === 'work' && S.items.get(i.parent_id)?.title) || i.title;

// Numéro de semaine ISO (le jeudi de la semaine décide de l'année)
export function weekNum(day) {
  const d = parseYmd(day);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const first = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d - first) / 864e5 - 3 + ((first.getDay() + 6) % 7)) / 7);
}
// Échéance atteinte (aujourd'hui ou passée) sur une tâche à faire : affichée en rouge
const dueLate = (i, day) => i.kind === 'task' && i.due_date && i.due_date <= day && i.status !== 'done';

// Éléments placés à une heure ce jour-là, et éléments du jour sans heure (tâches) ou à échéance
export const timedOn = day => live().filter(i => i.scheduled_date === day && i.scheduled_time && shown(i));
export const untimedOn = day => live().filter(i => isSchedulable(i) && i.scheduled_date === day && !i.scheduled_time && shown(i) && (i.status === 'active' || i.status === 'waiting'));
export const dueOn = day => live().filter(i => i.kind === 'task' && i.due_date === day && i.scheduled_date !== day && shown(i) && i.status === 'active');

// Nombre de jours de la vue semaine selon la place restante (barre latérale et panneau de tâches déduits) :
// 7 sur grand écran, 5 sur tablette, 3 sur téléphone
const WIDE = 1280; // la colonne des calendriers s'affiche (même largeur dans styles.css)
export const isWide = () => innerWidth >= WIDE;
// Grand écran : la page est fixe. Les heures choisies dans les réglages remplissent la hauteur restante.
// 212 px = titre 72, en-têtes 118, bordures 2, marge basse 20 (mêmes valeurs dans styles.css)
const fitScale = () => { PX_MIN = isWide() ? Math.max(0.8, (innerHeight - 212) / ((S.prefs.agEnd - S.prefs.agStart) * 60)) : 0.8; };
export const weekSpan = () => {
  const w = innerWidth;
  if (w < 700) return 3;
  const room = w - (w >= 900 ? 260 : 0) - 270 - (w >= WIDE ? 220 : 0);
  return room >= 680 ? 7 : 5;
};
// Premier jour affiché : le lundi sur 7 jours, le jour choisi sur 3 jours
export function weekStart(day, span) {
  if (span !== 7) return day;
  const d = parseYmd(day);
  return addDays(day, -((d.getDay() + 6) % 7));
}

// Colonnes pour les éléments qui se chevauchent : groupes contigus, première colonne libre
function layout(evs) {
  const out = [];
  let group = [], end = -1;
  const flush = () => {
    const cols = [];
    for (const e of group) {
      let c = cols.findIndex(last => last <= e.s);
      if (c < 0) { c = cols.length; cols.push(0); }
      cols[c] = e.e;
      e.col = c;
    }
    group.forEach(e => { e.n = cols.length; });
    out.push(...group);
    group = [];
  };
  for (const e of evs) {
    if (group.length && e.s >= end) { flush(); end = -1; }
    group.push(e);
    end = Math.max(end, e.e);
  }
  if (group.length) flush();
  return out;
}

// Plage horaire : réglage de l'utilisateur, élargie si un élément en sort
function range(days) {
  let a = S.prefs.agStart * 60, b = S.prefs.agEnd * 60;
  const fit = (s, e) => { a = Math.min(a, Math.floor(s / 60) * 60); b = Math.min(24 * 60, Math.max(b, Math.ceil(e / 60) * 60)); };
  for (const d of days) {
    for (const i of timedOn(d)) { const s = toMin(i.scheduled_time); fit(s, s + (i.duration_min || DEFAULT_DUR)); }
    for (const e of eventsOn(d)) fit(...span(e, d));
  }
  return [a, b];
}

// En semaine : le titre passe avant l'heure, coupé à un nombre entier de lignes (--l)
const TIGHT = 58;
const lines = (h, tight) => `--l:${Math.max(1, Math.floor((h - (tight ? 8 : 24)) / 16))};`;

function block(i, a, compact) {
  const done = i.status === 'done';
  const dur = i.duration_min || DEFAULT_DUR;
  const h = Math.max(MIN_H, dur * PX_MIN - 2);
  const work = i.kind === 'work';
  const label = (i.kind === 'task' ? '' : `<span class="ag-kind">${work ? 'Projet' : esc(kindLabel(i.kind))}</span>`) +
    (forMe(i) ? `<span class="ag-kind">${esc(firstName(i.user_id))}</span>` : '');
  const act = work && i.meta?.task && S.items.get(i.meta.task);
  const sub = act && act.status !== 'trashed' && act.parent_id === i.parent_id ? `<span class="ag-sub">↳ ${esc(act.title)}</span>` : '';
  const task = i.kind === 'task', time = `${i.scheduled_time}${!compact && i.duration_min ? ` · ${fmtDur(i.duration_min)}` : ''}`;
  // rond à cocher ; en semaine les colonnes sont trop étroites pour viser : il montre seulement que c'est une tâche
  const ring = task || work ? `<span class="ag-ring ${done ? 'on' : ''}" ${compact || done ? 'aria-hidden="true"' : `role="button" data-act="toggle" data-id="${i.id}" aria-label="Terminer"`}></span>` : '';
  const timer = task && !done ? `<span class="ag-acts"><span class="ag-act ${i.timer_started_at ? 'on' : ''}" role="button" data-act="timer-toggle" data-id="${i.id}" aria-label="${i.timer_started_at ? 'Pause du chrono' : 'Lancer le chrono'}">${i.timer_started_at ? I.pause : I.play}</span></span>` : '';
  return `<button class="ag-ev ag-k-${esc(i.kind)} ${done ? 'done' : ''} ${i.focus ? 'top' : ''} ${h < 40 ? 'short' : ''} ${h < (sub ? 62 : compact ? TIGHT : 48) ? 'tight' : ''} ${dueLate(i, i.scheduled_date) ? 'due' : ''}" data-act="edit" data-id="${i.id}" data-drag aria-label="${esc(`${nameOf(i)}, ${time}`)}"
      style="${lines(h - (sub ? 16 : 0), h < TIGHT)}top:${(i._s - a) * PX_MIN + 1}px;height:${h}px;left:calc(${(i.col / i.n) * 100}% + 2px);width:calc(${100 / i.n}% - 4px)">
    <span class="ag-title">${ring}${label}${esc(nameOf(i)) || '<i>Sans titre</i>'}</span>${sub}
    <span class="ag-time">${time}</span>${timer}
    <span class="ag-rs" aria-hidden="true"></span>
  </button>`;
}

// Événement de Calendrier, à la couleur de son calendrier ; il se déplace s'il est modifiable et tient dans la journée
function extBlock(x, a, day, compact) {
  const e = x.ev, h = Math.max(MIN_H, (x.e - x.s) * PX_MIN - 2);
  const whole = e.starts_at.slice(0, 10) === day && e.ends_at.slice(0, 10) === day, time = `${hhmm(x.s)}${!compact && e.location ? ` · ${e.location}` : ''}`;
  return `<button class="ag-ev ext ${h < 40 ? 'short' : ''} ${h < (compact ? TIGHT : 48) ? 'tight' : ''}" data-act="ag-event" data-eid="${esc(e.id)}" ${e.editable && whole ? 'data-drag' : ''} aria-label="${esc(`${e.title}, ${hhmm(x.s)}, ${e.calendar}`)}"
      style="${lines(h, h < TIGHT)}--c:${colorOf(calId(e))};top:${(x.s - a) * PX_MIN + 1}px;height:${h}px;left:calc(${(x.col / x.n) * 100}% + 2px);width:calc(${100 / x.n}% - 4px)">
    <span class="ag-title">${esc(e.title) || '<i>Sans titre</i>'}</span>
    <span class="ag-time">${esc(time)}</span>${e.editable && whole ? '<span class="ag-rs" aria-hidden="true"></span>' : ''}
  </button>`;
}

// Une colonne de jour : cases de 30 min cliquables, blocs, ligne de l'heure actuelle
function column(day, a, b, compact) {
  const own = timedOn(day).map(i => Object.assign(Object.create(i), { _s: toMin(i.scheduled_time), s: toMin(i.scheduled_time), e: toMin(i.scheduled_time) + (i.duration_min || DEFAULT_DUR) }));
  const ext = eventsOn(day).map(ev => { const [s, e] = span(ev, day); return { ev, s, e }; });
  const evs = layout([...own, ...ext].sort((x, y) => x.s - y.s || y.e - x.e));
  let cells = '';
  for (let m = a; m < b; m += 30) cells += `<div class="ag-cell ${m % 60 ? 'half' : ''}" data-act="ag-slot" data-d="${day}" data-t="${hhmm(m)}" style="top:${(m - a) * PX_MIN}px" aria-label="Placer à ${hhmm(m)}"></div>`;
  let now = '';
  if (day === today()) {
    const d = new Date(), m = d.getHours() * 60 + d.getMinutes();
    if (m >= a && m <= b) now = `<div class="ag-now" style="top:${(m - a) * PX_MIN}px"></div>`;
  }
  return `<div class="ag-col ${day === today() ? 'is-today' : ''}" data-day="${day}" data-a="${a}" style="height:${(b - a) * PX_MIN}px">${cells}${evs.map(i => (i.ev ? extBlock(i, a, day, compact) : block(i, a, compact))).join('')}${now}</div>`;
}

function gutter(a, b) {
  let h = '';
  for (let m = a; m < b; m += 60) h += `<div class="ag-hour" style="top:${(m - a) * PX_MIN}px">${pad(m / 60)}</div>`;
  return `<div class="ag-gutter" style="height:${(b - a) * PX_MIN}px">${h}</div>`;
}

const chipOf = (i, extra = '') => `<button class="ag-chip ${i.focus ? 'top' : ''} ${extra ? 'due' : ''}" data-act="edit" data-id="${i.id}">${extra}${esc(nameOf(i)) || '<i>Sans titre</i>'}</button>`;
const extChip = e => `<button class="ag-chip ext" style="--c:${colorOf(calId(e))}" data-act="ag-event" data-eid="${esc(e.id)}">${esc(e.title) || '<i>Sans titre</i>'}</button>`;

// Panneau de tâches à glisser dans la grille (tablette et ordinateur, masqué sur téléphone par le CSS)
const planned = () => live().filter(i => isSchedulable(i) && i.status === 'active' && !i.scheduled_time);
function card(i, g) {
  const late = i.due_date && i.due_date <= today();
  const meta = [g === 'project' ? '' : esc(S.items.get(i.parent_id)?.title || ''), i.due_date ? `<span class="${late ? 'late' : ''}">${esc(fmtDate(i.due_date).toLowerCase())}</span>` : '', ...(i.contexts || []).map(esc)].filter(Boolean).join(' · ');
  return `<div class="ag-task ${i.focus ? 'top' : ''}" data-drag data-act="edit" data-id="${i.id}"><div class="ag-task-title">${esc(nameOf(i)) || '<i>Sans titre</i>'}${meta ? `<div class="ag-task-meta">${meta}</div>` : ''}</div>${i.duration_min ? `<span class="ag-task-dur">${fmtDur(i.duration_min)}</span>` : ''}</div>`;
}
const GROUPS = [['due', 'Échéance'], ['project', 'Projet'], ['ctx', 'Contexte'], ['none', 'Sans groupe']];
const SORTS = [['due', 'Échéance'], ['top', 'Top 3 d’abord'], ['dur', 'Plus courtes'], ['az', 'De A à Z']];
const dueKey = i => (i.due_date ? (i.due_date <= today() ? 'En retard ou aujourd’hui' : i.due_date <= addDays(today(), 7) ? 'Cette semaine' : 'Plus tard') : 'Sans échéance');
const DUE_ORDER = ['En retard ou aujourd’hui', 'Cette semaine', 'Plus tard', 'Sans échéance'];
const groupKey = (i, g) => g === 'none' ? '' : g === 'project' ? (S.items.get(i.parent_id)?.title || 'Sans projet') : g === 'ctx' ? ((i.contexts || [])[0] || 'Sans contexte') : dueKey(i);
const byDue = (x, y) => (x.due_date || '9999').localeCompare(y.due_date || '9999') || x.created_at.localeCompare(y.created_at);
const SORT_BY = {
  due: byDue,
  top: (x, y) => (x.focus || 9) - (y.focus || 9) || byDue(x, y),
  dur: (x, y) => (x.duration_min || 1e6) - (y.duration_min || 1e6) || byDue(x, y),
  az: (x, y) => nameOf(x).localeCompare(nameOf(y), 'fr')
};
const picker = (k, label, opts, v) => `<label><span class="ag-side-sub">${label}</span><select id="ag-${k}" data-agside="${k}">${opts.map(([o, l]) => `<option value="${o}" ${o === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
function panel(day) {
  const g = GROUPS.some(x => x[0] === S.prefs.agGroup) ? S.prefs.agGroup : 'due', sort = SORT_BY[S.prefs.agSort] ? S.prefs.agSort : 'due';
  const here = day ? untimedOn(day).sort(SORT_BY[sort]) : [], ids = new Set(here.map(i => i.id));
  const rest = planned().filter(i => !ids.has(i.id) && !i.scheduled_date).sort(SORT_BY[sort]), groups = {};
  rest.slice(0, 80).forEach(i => (groups[groupKey(i, g)] ||= []).push(i));
  const last = k => (k.startsWith('Sans ') ? 1 : 0);
  const keys = Object.keys(groups).sort((a, b) => g === 'due' ? DUE_ORDER.indexOf(a) - DUE_ORDER.indexOf(b) : last(a) - last(b) || a.localeCompare(b, 'fr'));
  return `<aside class="ag-side" aria-label="Tâches à placer"><div class="ag-side-head" title="Glisse une tâche sur la grille. Dépose un créneau ici pour retirer son heure."><h2>À placer <small>${rest.length + here.length}</small></h2>
    <div class="ag-side-ctl">${picker('agGroup', 'Grouper', GROUPS, g)}${picker('agSort', 'Trier', SORTS, sort)}</div></div>
    <div class="ag-side-list" data-keepy="ag-side">${here.length ? `<div class="ag-side-sub">Prévues ce jour</div>${here.map(i => card(i, '')).join('')}` : ''}
    ${keys.length ? keys.map(k => `${k ? `<div class="ag-side-sub">${esc(k)} · ${groups[k].length}</div>` : here.length ? '<div class="ag-side-sub">Prochaines actions</div>' : ''}${groups[k].map(i => card(i, g)).join('')}`).join('') : '<div class="muted small">Aucune action sans date.</div>'}</div></aside>`;
}

// ---------------------------------------------------------------------------
// Cadre commun : flèches et choix de la vue, calendriers à gauche, tâches à droite
// ---------------------------------------------------------------------------
const VIEWS = [['agenda', 'Jour'], ['week', 'Semaine'], ['month', 'Mois']];
const monthName = day => cap(FMT_MONTH.format(parseYmd(day))) + (day.slice(0, 4) === today().slice(0, 4) ? '' : ` ${day.slice(0, 4)}`);
export const monthStart = day => day.slice(0, 8) + '01';
const mondayOf = day => weekStart(day, 7);
const monthDays = day => {
  const first = mondayOf(monthStart(day)), d = parseYmd(monthStart(day));
  const last = ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0)), out = [];
  for (let x = first; x <= last || out.length % 7; x = addDays(x, 1)) out.push(x);
  return out;
};

// Mini-mois : six semaines, pour garder la même hauteur, avec le numéro de chaque semaine
function miniMonth(day, days) {
  const first = mondayOf(monthStart(day)), wk = days.length <= 7 ? days : [];
  const cell = x => `<button class="${x === today() ? 'now' : ''} ${wk.includes(x) ? 'wk' : ''} ${x.slice(0, 7) === day.slice(0, 7) ? '' : 'out'}" data-act="ag-pick" data-d="${x}" aria-label="${FMT_LONG.format(parseYmd(x))}">${+x.slice(8)}</button>`;
  const rows = Array.from({ length: 6 }, (_, w) => {
    const mon = addDays(first, w * 7), n = weekNum(mon);
    return `<button class="num" data-act="ag-open" data-v="week" data-d="${mon}" aria-label="Semaine ${n}">${n}</button>${Array.from({ length: 7 }, (_, k) => cell(addDays(mon, k))).join('')}`;
  });
  return `<div class="ag-mini"><b>${cap(FMT_MONTH.format(parseYmd(day)))} ${day.slice(0, 4)}</b><div>${rows.join('')}</div></div>`;
}

function frame(view, { title, days, html, side }) {
  const day = S.ui.agDay, wide = isWide();
  const prev = `<button class="icon-btn" data-act="ag-day" data-d="-1" aria-label="Précédent">${I.left}</button>`, next = `<button class="icon-btn" data-act="ag-day" data-d="1" aria-label="Suivant">${I.right}</button>`;
  const seg = `<div class="seg full" role="tablist">${VIEWS.map(([v, l]) => `<button class="${v === view ? 'on' : ''}" role="tab" aria-selected="${v === view}" data-act="ag-view" data-v="${v}">${l}</button>`).join('')}</div>`;
  // Grand écran : tout est dans l'en-tête et la page ne défile pas, seulement ses trois colonnes
  if (wide) return {
    title: `${cap(FMT_MONTH.format(parseYmd(days.length > 7 ? day : days[0])))} ${(days.length > 7 ? day : days[0]).slice(0, 4)}`,
    right: `<div class="ag-nav">${prev}<button data-act="ag-day" data-d="0">Aujourd’hui</button>${next}</div>${seg}<button class="ag-new" data-act="fab" data-v="slot">${I.plus}Nouveau</button>`,
    html: `<div class="ag-layout ag-wide"><aside class="ag-left" aria-label="Calendriers" data-keepy="ag-left">${miniMonth(day, days)}${calendarList()}</aside><div class="ag-main" data-keepy="ag-main">${html}</div>${panel(side)}</div>`
  };
  return {
    title,
    right: `${days.includes(today()) ? '' : '<button class="link ag-today" data-act="ag-day" data-d="0">Aujourd’hui</button>'}<button class="icon-btn ag-cals-btn" data-act="ag-cals" aria-label="Calendriers affichés">${I.sliders}</button>`,
    html: `<div class="ag-layout"><div class="ag-main"><div class="ag-bar">${prev}${seg}${next}</div>${html}</div>${panel(side)}</div>`,
    fab: 'slot'
  };
}

// Jours en colonnes : en-têtes, bande « toute la journée », grille horaire
function grid(days) {
  fitScale();
  const one = days.length === 1, wide = isWide(), [a, b] = range(days);
  const heads = days.map(d => `<button class="ag-head ${d === today() ? 'is-today' : ''}" data-act="ag-open" data-d="${d}" aria-label="${FMT_LONG.format(parseYmd(d))}">${FMT_WD.format(parseYmd(d)).replace('.', '')}<b>${+d.slice(8)}</b></button>`).join('');
  const cell = d => {
    // à partir de 700 px, le panneau de droite liste déjà les tâches du jour sans heure
    const un = one && innerWidth >= 700 ? [] : untimedOn(d), named = one || wide;
    const chips = [...allDayOn(d).map(extChip), ...dueOn(d).map(i => chipOf(i, one ? '<span class="ag-due">Échéance</span>' : ' ')), ...(named ? un.map(i => chipOf(i)) : [])];
    // grand écran : bande de hauteur fixe, deux lignes par jour (la vue Jour défile)
    const max = one ? 99 : !wide ? 3 : chips.length > 2 ? 1 : 2, more = Math.max(0, chips.length - max);
    return `<div class="ag-all">${chips.slice(0, max).join('')}${more ? `<button class="ag-more" data-act="ag-open" data-d="${d}">+ ${more}</button>` : ''}${!named && un.length ? `<button class="ag-more" data-act="ag-open" data-d="${d}">${un.length} sans h.</button>` : ''}</div>`;
  };
  const cells = days.map(cell), any = wide || days.some(d => allDayOn(d).length || dueOn(d).length || untimedOn(d).length);
  return `<div class="ag-heads" style="--ag-n:${days.length}"><span class="ag-wk">S${weekNum(days[0])}</span>${heads}${any ? `<span class="ag-wk">${wide ? 'jour' : ''}</span>${cells.join('')}` : ''}</div>
    <div class="ag-grid ${one ? 'one' : 'multi'}" style="--ag-n:${days.length};--ag-cell:${30 * PX_MIN}px">${gutter(a, b)}<div class="ag-cols">${days.map(d => column(d, a, b, !one)).join('')}</div></div>`;
}

// ---------------------------------------------------------------------------
// Vues
// ---------------------------------------------------------------------------
export const views = {};

views.agenda = () => {
  const day = S.ui.agDay;
  return frame('agenda', { title: monthName(day), days: [day], html: grid([day]), side: day });
};

views.week = () => {
  const n = weekSpan(), start = weekStart(S.ui.agDay, n), days = Array.from({ length: n }, (_, k) => addDays(start, k));
  return frame('week', { title: monthName(days[0]), days, html: grid(days), side: null });
};

// Mois : points de couleur par jour, puis la journée choisie en liste avec ses moments libres
views.month = () => {
  const day = S.ui.agDay, days = monthDays(day);
  if (isWide()) return frame('month', { days, side: null, html: bigMonth(day, days) });
  const dots = d => {
    const own = [...timedOn(d), ...untimedOn(d), ...dueOn(d)].length ? ['var(--accent)'] : [];
    return [...new Set([...own, ...allDayOn(d).concat(eventsOn(d)).map(e => colorOf(calId(e)))])].slice(0, 4).map(c => `<i style="--c:${c}"></i>`).join('');
  };
  const cells = days.map(d => `<button class="${d === today() ? 'now' : ''} ${d === day ? 'sel' : ''} ${d.slice(0, 7) === day.slice(0, 7) ? '' : 'out'}" data-act="ag-pick" data-d="${d}" aria-label="${FMT_LONG.format(parseYmd(d))}" ${d === day ? 'aria-current="date"' : ''}><b>${+d.slice(8)}</b><span>${dots(d)}</span></button>`).join('');
  return frame('month', {
    title: monthName(day), days, side: day,
    html: `<div class="ag-month">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(x => `<em>${x}</em>`).join('')}${cells}</div>${dayList(day)}`
  });
};

// Mois sur grand écran : le nom des événements dans chaque case, autant que la hauteur le permet
function bigMonth(day, days) {
  const weeks = days.length / 7, fit = Math.max(1, Math.floor(((innerHeight - 124) / weeks - 40) / 26));
  const chip = (i, t) => `<button class="ag-chip own ${i.status === 'done' ? 'done' : ''} ${i.focus ? 'top' : ''}" data-act="edit" data-id="${i.id}">${t ? `${t} ` : ''}${esc(nameOf(i)) || '<i>Sans titre</i>'}</button>`;
  const cell = d => {
    const timed = [
      ...eventsOn(d).map(e => { const s = span(e, d)[0]; return [s, `<button class="ag-chip ext" style="--c:${colorOf(calId(e))}" data-act="ag-event" data-eid="${esc(e.id)}">${hhmm(s)} ${esc(e.title) || '<i>Sans titre</i>'}</button>`]; }),
      ...timedOn(d).map(i => [toMin(i.scheduled_time), chip(i, i.scheduled_time)])
    ].sort((x, y) => x[0] - y[0]).map(x => x[1]);
    const all = [...allDayOn(d).map(extChip), ...dueOn(d).map(i => chipOf(i, ' ')), ...untimedOn(d).map(i => chip(i, '')), ...timed];
    const n = all.length > fit ? fit - 1 : fit, more = Math.max(0, all.length - n);
    return `<div class="${d === today() ? 'now' : ''} ${d.slice(0, 7) === day.slice(0, 7) ? '' : 'out'}" data-act="ag-slot" data-d="${d}" data-t="09:00"><button class="n" data-act="ag-open" data-d="${d}" aria-label="${FMT_LONG.format(parseYmd(d))}">${+d.slice(8)}</button>${all.slice(0, n).join('')}${more ? `<button class="ag-more" data-act="ag-open" data-d="${d}">+ ${more}</button>` : ''}</div>`;
  };
  return `<div class="ag-big" style="--ag-w:${weeks}">${['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'].map(x => `<em>${x}</em>`).join('')}${days.map(cell).join('')}</div>`;
}

function dayList(day) {
  const rows = [
    ...allDayOn(day).map(ev => ({ s: -2, ev })),
    ...dueOn(day).map(i => ({ s: -1, i, note: 'Échéance' })),
    ...untimedOn(day).map(i => ({ s: -1, i })),
    ...eventsOn(day).map(ev => { const [s, e] = span(ev, day); return { s, e, ev }; }),
    ...timedOn(day).map(i => { const s = toMin(i.scheduled_time); return { s, e: Math.min(24 * 60, s + (i.duration_min || DEFAULT_DUR)), i }; })
  ].sort((x, y) => x.s - y.s);
  let end = 0, html = '';
  for (const r of rows) {
    if (end && r.s - end >= FREE) html += `<button class="ag-free" data-act="ag-slot" data-d="${day}" data-t="${hhmm(end)}">${hhmm(end)} à ${hhmm(r.s)}, libre</button>`;
    if (r.e) end = Math.max(end, r.e);
    const time = r.e ? `<time>${hhmm(r.s)}<small>${r.e === 1440 ? '00:00' : hhmm(r.e)}</small></time>` : `<time><small>${r.ev ? 'Jour' : ''}</small></time>`;
    if (r.ev) html += `<button class="ag-li" style="--c:${colorOf(calId(r.ev))}" data-act="ag-event" data-eid="${esc(r.ev.id)}">${time}<i class="ag-li-bar"></i><span>${esc(r.ev.title) || '<i>Sans titre</i>'}<small>${[r.ev.calendar, r.ev.location].filter(Boolean).map(esc).join(' · ')}</small></span></button>`;
    else {
      const i = r.i, done = i.status === 'done', act = (i.kind === 'task' || i.kind === 'work') && !done;
      const note = [r.note, i.kind === 'task' ? S.items.get(i.parent_id)?.title || 'Brain' : i.kind === 'work' ? 'Projet' : kindLabel(i.kind), forMe(i) ? firstName(i.user_id) : ''].filter(Boolean).map(esc).join(' · ');
      html += `<button class="ag-li ${done ? 'done' : ''} ${r.note || dueLate(i, day) ? 'due' : ''}" data-act="edit" data-id="${i.id}">${time}<span class="ag-ring ${done ? 'on' : ''}" ${act ? `role="button" data-act="toggle" data-id="${i.id}" aria-label="Terminer"` : 'aria-hidden="true"'}></span><span>${esc(nameOf(i)) || '<i>Sans titre</i>'}<small>${note}</small></span></button>`;
    }
  }
  return `<h2 class="ag-list-title">${cap(FMT_LONG.format(parseYmd(day)))}</h2>${html || `<button class="ag-free first" data-act="ag-slot" data-d="${day}" data-t="09:00">Journée libre</button>`}`;
}
