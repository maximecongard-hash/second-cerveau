import { esc, I, today, ymd, parseYmd, addDays, daysBetween, cap, plural, domain, fmtDur, fmtAgo, FMT_LONG } from '../../core/util.js';
import { S, meId, ofKind, ofKindAll, liveAll, canEdit, isMine, byTitle } from '../../core/store.js';
import { fromModules, viewOwner, isEnabled, isSchedulable } from '../../core/modules.js';
import { received, forMe, myAgendaItems, unseenAssigned, assignedByMe, assigneeOf, firstName, isNewShare, unseenShared } from '../../core/share.js';
import { inboxItems, areas, projectsBy, nextActions, nextOf, sortTasks, somedayItems, worksOn } from './model.js';
import { chosenColor, projIcon, projBadge } from './look.js';
import { taskRow, starBtn, projectRow, workRow } from './rows.js';

// ---------------------------------------------------------------------------
// Accueil d'Organisation, « la mosaïque » : la journée, les compteurs, une tuile par projet.
// Sur téléphone, chaque liste est une page ; sur grand écran (isWide), la journée reste à gauche et la liste s'ouvre à droite.
// ---------------------------------------------------------------------------
const WIDE = 1100;
export const isWide = () => innerWidth >= WIDE;

// ---------------------------------------------------------------------------
// Listes : chaque action ouverte est dans une seule d'entre elles, ou dans la journée
// ---------------------------------------------------------------------------
const dated = t => !!(t.scheduled_date || t.due_date);
const firstDate = t => [t.scheduled_date, t.due_date].filter(Boolean).sort()[0];
const byAge = (a, b) => a.created_at.localeCompare(b.created_at);
const projOf = t => { const p = t.parent_id && S.items.get(t.parent_id); return p && p.kind === 'project' && p.status !== 'trashed' ? p : null; };
// Ce que j'ai confié à quelqu'un se suit dans « En attente »
const givenAway = t => !!assigneeOf(t) && assigneeOf(t) !== meId();
// Mes actions ouvertes, et celles qu'on m'a confiées ou partagées directement, une fois vues
const openTasks = () => {
  const fresh = new Set(unseenAssigned().map(t => t.id));
  return [...nextActions().filter(t => !givenAway(t)), ...direct('active').filter(t => !fresh.has(t.id))];
};
// Reçues hors projet (partagées directement, ou par un lien) : elles n'ont que ces listes pour apparaître
const direct = status => received('task').filter(t => t.status === status && (forMe(t) || !projOf(t)));
const LISTS = {
  inbox: ['À regarder', I.inbox, 1, () => [...inboxItems(), ...unseenAssigned(), ...unseenShared()]],
  dated: ['Datées', I.calendar, 3, () => openTasks().filter(t => dated(t) && firstDate(t) > today())
    .sort((a, b) => firstDate(a).localeCompare(firstDate(b)) || (a.scheduled_time || '').localeCompare(b.scheduled_time || ''))],
  waiting: ['En attente', I.timer, 5, () => [...ofKind('task').filter(t => t.status === 'waiting' && !givenAway(t)), ...direct('waiting'), ...assignedByMe()].sort(byAge)],
  someday: ['Un jour', I.moon, 2, () => [...somedayItems().filter(i => i.kind === 'task' || i.kind === 'project'), ...direct('someday')].sort(byTitle)]
};
const looseTasks = () => openTasks().filter(t => !projOf(t)).sort((a, b) => (firstDate(a) || '9999').localeCompare(firstDate(b) || '9999') || byAge(a, b));

// Projets affichés : les miens (actifs ou à clarifier) et ceux qu'on m'a partagés
const shownProjects = () => [...projectsBy('active'), ...projectsBy('clarify'), ...received('project').filter(p => ['active', 'clarify'].includes(p.status))].sort(byTitle);
// Couleur d'un projet : choisie dans sa fiche, sinon tirée de son identifiant, décalée si un projet plus ancien l'a déjà prise
const COLORS = 5;
export function projColor(p) {
  const mine = chosenColor(p);
  if (mine) return mine;
  const taken = new Map();
  for (const x of [...new Set([...shownProjects(), p])].sort(byAge)) {
    let c = [...x.id].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7) % COLORS;
    const used = new Set(taken.values());
    if (used.size < COLORS) while (used.has(c)) c = (c + 1) % COLORS;
    taken.set(x.id, c);
  }
  return `var(--cover-${taken.get(p.id) + 1})`;
}

// ---------------------------------------------------------------------------
// Pièces communes
// ---------------------------------------------------------------------------
export const card = (inner, title = '', n = '') => `<section class="gh-card">${title ? `<h2 class="gh-t">${title}${n === '' ? '' : ` <small>${n}</small>`}</h2>` : ''}${inner}</section>`;
const none = t => `<div class="gh-none">${t}</div>`;
// Anneau d'avancement ; `check` : coche au centre quand tout est fait
export function ring(open, done, { cls = '', check = false } = {}) {
  const c = 2 * Math.PI * 13, all = check && !open && done;
  return `<svg class="gh-ring ${cls}" viewBox="0 0 32 32" role="img" aria-label="${all ? 'Journée terminée' : `${done} sur ${open + done}`}"><g transform="rotate(-90 16 16)"><circle cx="16" cy="16" r="13"/>${done ? `<circle class="on" cx="16" cy="16" r="13" stroke-dasharray="${(c * done / (open + done)).toFixed(1)} ${c.toFixed(1)}"/>` : ''}</g>${all ? '<path class="on" d="M10.2 16.4l4 4 7.8-8.6"/>' : ''}</svg>`;
}
const weekday = day => cap(new Intl.DateTimeFormat('fr-FR', { weekday: 'long' }).format(parseYmd(day)));
const dayName = day => (day === today() ? "Aujourd'hui" : day === addDays(today(), 1) ? 'Demain' : weekday(day));
// Soleil : met l'action dans la journée affichée
export const sunBtn = t => (!canEdit(t) || givenAway(t) || t.status === 'done' ? ''
  : t.scheduled_date === S.ui.day && t.status === 'active' ? `<span class="gh-in">${dayName(S.ui.day)}</span>`
    : `<button class="gh-sun" data-act="sun" data-id="${t.id}" aria-label="Mettre dans la journée : ${esc(t.title)}">${I.sun}</button>`);
const row = (t, o = {}) => taskRow(t, { noDate: !dated(t), extra: sunBtn(t), ...o });
const counter = k => { const [label, icon, c, list] = LISTS[k]; return `<a class="gh-c" href="#/${k}"><span class="gh-ic" style="background:var(--cover-${c})">${icon}</span><b>${list().length}</b><span>${label}</span></a>`; };
const line = (href, label, n = '') => `<a class="gh-line" href="${href}"><span>${label}</span>${n === '' ? '' : `<small>${n}</small>`}${I.right}</a>`;

function tile(href, color, icon, title, n, sub, isNew) {
  return `<a class="gh-p" href="${href}" style="background:${color}"><span>${icon}${isNew ? '<em>Nouveau</em>' : `<i>${n}</i>`}</span><span class="gh-p-t"><b>${title}</b><small>${sub}</small></span></a>`;
}
function projectTile(p) {
  const open = ofKindAll('task').filter(t => t.parent_id === p.id && t.status === 'active'), next = nextOf(open);
  const flag = p.status === 'clarify' ? 'À clarifier' : p.review_date && p.review_date <= today() ? 'À revoir' : !isMine(p) ? `De ${esc(firstName(p.user_id))}` : '';
  return tile(`#/project/${p.id}`, projColor(p), projIcon(p), esc(p.title) || 'Sans titre', open.length, [flag, next ? esc(next.title) : flag ? '' : 'Rien à faire'].filter(Boolean).join(' · '), isNewShare(p));
}
// Thème d'un projet : le titre de son domaine (deux domaines de même nom n'en font qu'un), '' sans domaine
const themeOf = p => { const a = p.parent_id && S.items.get(p.parent_id); return a && a.kind === 'area' && a.status !== 'trashed' ? a.title : ''; };
function projectTiles() {
  const loose = looseTasks(), all = shownProjects().sort((a, b) => isNewShare(b) - isNewShare(a));
  const count = new Map();
  for (const p of all) count.set(themeOf(p), (count.get(themeOf(p)) || 0) + 1);
  const names = [...new Set(areas().map(a => a.title))].filter(t => count.has(t));
  // pas de pastilles tant qu'aucun projet n'a de thème ; un thème devenu vide est oublié
  const cur = names.length && count.has(S.ui.ghTheme) ? S.ui.ghTheme : null;
  const chip = (v, label, n) => `<button class="chip ${cur === v ? 'on' : ''}" ${v === null ? '' : `data-v="${esc(v)}"`} data-act="gh-theme" aria-pressed="${cur === v}">${label}${n ? ` <small>${n}</small>` : ''}</button>`;
  const bar = names.length ? `<div class="chips wrap gh-th">${chip(null, 'Tous')}${names.map(t => chip(t, esc(t), count.get(t))).join('')}${count.has('') ? chip('', 'Sans thème', count.get('')) : ''}</div>` : '';
  const rest = cur === null ? tile('#/loose', 'var(--cover-6)', I.list, 'Sans projet', loose.length, loose.length ? esc(loose[0].title) : 'Rien à faire') : '';
  return `<div class="gh-h"><h2>Projets</h2><button data-act="fab" data-v="project">${I.plus}Nouveau</button></div>
    ${bar}<div class="gh-ps">${all.filter(p => cur === null || themeOf(p) === cur).map(projectTile).join('')}${rest}</div>`;
}
// Revues : seulement quand c'est le moment
function reviewLines() {
  const t0 = today(), lr = S.prefs.lastReview;
  if (S.ui.day !== t0) return '';
  return (new Date().getHours() >= 17 && S.prefs.lastEvening !== t0 ? line('#/evening', 'Revue du soir', '5 min') : '')
    + (!lr || daysBetween(lr, t0) >= 7 ? line('#/review', 'Revue hebdo', lr ? fmtAgo(parseYmd(lr).toISOString()) : '') : '');
}

// ---------------------------------------------------------------------------
// La journée
// ---------------------------------------------------------------------------
// La semaine du jour affiché ; un point sous les jours où il reste quelque chose de prévu
function weekNav() {
  const day = S.ui.day, monday = addDays(day, -((parseYmd(day).getDay() + 6) % 7));
  const busy = new Set(myAgendaItems().filter(i => i.scheduled_date && i.status === 'active' && isSchedulable(i)).map(i => i.scheduled_date));
  const arrow = (n, icon, label) => `<button class="icon-btn" data-act="day" data-d="${n}" aria-label="${label}">${icon}</button>`;
  const cell = d => `<button class="gh-d ${d === day ? 'on' : ''} ${d === today() ? 'now' : ''}" data-act="day-set" data-v="${d}" aria-pressed="${d === day}" aria-label="${FMT_LONG.format(parseYmd(d))}${busy.has(d) ? ', quelque chose de prévu' : ''}"><small>${weekday(d)[0]}</small><b>${parseYmd(d).getDate()}</b><i class="${busy.has(d) ? 'on' : ''}"></i></button>`;
  return `<div class="gh-wk">${arrow(-7, I.left, 'Semaine précédente')}${Array.from({ length: 7 }, (_, k) => cell(addDays(monday, k))).join('')}${arrow(7, I.right, 'Semaine suivante')}</div>`;
}
function dayCard() {
  const day = S.ui.day, isToday = day === today();
  // mes tâches et celles qu'on m'a partagées directement (comme dans l'Agenda)
  const ts = [...ofKind('task'), ...received('task').filter(forMe)];
  const inDay = t => t.scheduled_date === day, past = t => t.scheduled_date && t.scheduled_date < day;
  const late = isToday ? ts.filter(t => t.status === 'active' && past(t)).sort(sortTasks) : [];
  const due = isToday ? ts.filter(t => t.status === 'active' && t.due_date && t.due_date <= day && !inDay(t) && !past(t)).sort(sortTasks) : [];
  // une action cochée garde sa place dans la liste
  const planned = ts.filter(t => inDay(t) && ['active', 'waiting', 'done'].includes(t.status));
  const other = ts.filter(t => t.status === 'done' && !inDay(t) && t.completed_at && ymd(new Date(t.completed_at)) === day);
  const works = worksOn(w => (inDay(w) && (w.status === 'active' || w.status === 'done')) || (isToday && w.status === 'active' && past(w)))
    .sort((a, b) => (a.scheduled_date + (a.scheduled_time || '')).localeCompare(b.scheduled_date + (b.scheduled_time || '')));
  const isDone = t => t.status === 'done';
  const done = planned.filter(isDone).length + other.length + works.filter(isDone).length;
  const open = planned.length + works.length - planned.filter(isDone).length - works.filter(isDone).length + late.length + due.length;

  const top = planned.filter(t => t.focus).sort((a, b) => a.focus - b.focus);
  const timed = planned.filter(t => t.scheduled_time && !t.focus).sort((a, b) => a.scheduled_time.localeCompare(b.scheduled_time));
  const untimed = planned.filter(t => !t.scheduled_time && !t.focus).sort((a, b) => (a.day_order ?? 1e15) - (b.day_order ?? 1e15) || byAge(a, b));
  const free = untimed.filter(t => !isDone(t));
  const move = (t, dir, icon, label, off) => `<button class="icon-btn" data-act="move" data-dir="${dir}" data-id="${t.id}" ${off ? 'disabled' : ''} aria-label="${label}">${icon}</button>`;
  const order = t => `<div class="reorder">${move(t, -1, I.up, 'Monter', t === free[0])}${move(t, 1, I.down, 'Descendre', t === free[free.length - 1])}</div>`;
  const star = t => (isMine(t) && !isDone(t) ? starBtn(t, day) : '');
  const dayRow = t => taskRow(t, { noDate: true, showTime: true, extra: S.ui.reorder && free.includes(t) ? order(t) : star(t) });
  // en retard ou à échéance : aujourd'hui, ou un autre jour
  const lateRow = t => taskRow(t, { extra: !canEdit(t) ? '' : `<button class="chip" data-act="plan" data-id="${t.id}">Aujourd'hui</button>
    <label class="gh-date pick-chip" aria-label="Choisir un autre jour">${I.calendar}<input type="date" data-evdate="${t.id}" min="${addDays(day, 1)}"></label>` });
  const rows = (top.length ? `<div class="top3">${top.map(dayRow).join('')}</div>` : '') + [...timed, ...untimed].map(dayRow).join('')
    + works.map(w => workRow(w, { showDate: w.scheduled_date !== day })).join('') + [...late, ...due].map(lateRow).join('');

  const links = (free.length > 1 ? `<button class="link" data-act="reorder">${S.ui.reorder ? 'Terminer le rangement' : 'Réordonner'}</button>` : '')
    + (late.length > 1 ? '<button class="link" data-act="carry">Tout mettre aujourd’hui</button>' : '');
  const total = [...planned, ...works].filter(t => !isDone(t)).reduce((n, t) => n + (t.duration_min || 0), 0);
  const ag = viewOwner('agenda');
  const agLink = ag && isEnabled(ag) ? `<a class="gh-ag" href="#/agenda" data-act="ag-open" data-d="${day}" aria-label="Voir ce jour dans l’Agenda">${I.calendar}</a>` : '';
  const finished = !open && done > 0 && isToday;
  return `<section class="gh-card gh-day">${weekNav()}
      <div class="gh-day-h">${ring(open, done, { cls: 'big', check: isToday })}<div><h2>${finished ? 'Tout est fait' : dayName(day)}${agLink}</h2>
        <small>${finished ? plural(done, 'action faite', 'actions faites') : [open ? plural(open, 'reste', 'restent') : 'Rien de prévu', done ? plural(done, 'faite', 'faites') : '', total ? fmtDur(total) : ''].filter(Boolean).join(', ')}</small></div>
        <a class="chip on" href="#/actions">Choisir</a></div>
      ${rows || (done ? '' : none('Touche « Choisir » pour remplir ta journée.'))}
      ${links ? `<div class="gh-links">${links}</div>` : ''}
      ${other.length ? `<details class="done-sec"><summary>${planned.some(isDone) ? plural(other.length, 'autre action faite', 'autres actions faites') : plural(other.length, 'action faite', 'actions faites')}</summary>${other.map(t => taskRow(t, { noDate: true })).join('')}</details>` : ''}
      <form class="gh-add" data-form="add-day">${I.plus}<input id="add-day" placeholder="Ajouter ${isToday ? 'pour aujourd’hui' : 'pour ce jour'}" enterkeyhint="done" autocomplete="off"></form>
    </section>`
    // sections des autres modules actifs (séances de sport…)
    + fromModules('todayRows', day).map(h => card(h)).join('');
}

// ---------------------------------------------------------------------------
// Mise en page
// ---------------------------------------------------------------------------
function dayTitle() {
  const d = parseYmd(S.ui.day), long = cap(FMT_LONG.format(d));
  return long.length > 17 && !isWide() ? cap(new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' }).format(d)) : long;
}
const backToToday = () => (S.ui.day === today() ? '' : `<button class="btn gh-back" data-act="day" data-d="0">${I.sun}Aujourd’hui</button>`);
const fromToday = () => { const n = daysBetween(today(), S.ui.day); return n === 1 ? 'Demain' : n === -1 ? 'Hier' : n > 0 ? `Dans ${n} jours` : `Il y a ${-n} jours`; };
const noteBtn = `<button class="btn primary gh-note" data-act="fab" data-v="capture">${I.plus}Noter quelque chose</button>`;
const duo = right => ({ title: dayTitle(), compact: true, right: backToToday() + noteBtn,
  html: `<div class="gh duo"><div class="gh-l">${dayCard()}${reviewLines() ? card(reviewLines()) : ''}</div><div class="gh-r">${right}</div></div>` });

// Page d'une liste ou d'un projet. fab : [valeur, libellé] du bouton d'ajout ; menu : bouton d'options à la place du menu de l'app
export function page(title, body, { sub = '', fab = ['capture', 'Noter quelque chose'], menu = '' } = {}) {
  if (!isWide()) return { title, compact: true, sub, up: '#/today', menu, html: `<div class="gh">${body}</div>`, fab: fab?.[0], fabLabel: fab?.[1] };
  const own = fab && fab[0] !== 'capture' ? `<button class="icon-btn" data-act="fab" data-v="${esc(fab[0])}" aria-label="${esc(fab[1])}">${I.plus}</button>` : '';
  return duo(`<div class="gh-card gh-head"><a class="icon-btn" href="#/today" aria-label="Retour">${I.left}</a><div><h2>${esc(title)}</h2>${sub ? `<small>${sub}</small>` : ''}</div>${own}${menu}</div>${body}`);
}

export function homeView() {
  if (isWide()) return duo(`<div class="gh-cs four">${Object.keys(LISTS).map(counter).join('')}</div>${projectTiles()}`);
  const me = S.people[meId()]?.name?.trim().split(/\s/)[0];
  return { title: dayTitle(), compact: true, sub: S.ui.day === today() ? `Bonjour${me ? ' ' + esc(me) : ''}` : fromToday(), fabExtra: backToToday(), fab: 'capture', fabLabel: 'Noter quelque chose',
    html: `<div class="gh">${dayCard()}<div class="gh-cs">${counter('inbox')}${counter('dated')}</div>${projectTiles()}
      ${card(reviewLines() + ['waiting', 'someday'].map(k => line('#/' + k, LISTS[k][0], LISTS[k][3]().length)).join(''))}</div>` };
}

// ---------------------------------------------------------------------------
// Listes
// ---------------------------------------------------------------------------
const sunHint = () => (S.ui.day === today() ? 'Touche le soleil pour l’ajouter à ta journée.' : `Touche le soleil pour l’ajouter à ${S.ui.day === addDays(today(), 1) ? 'demain' : FMT_LONG.format(parseYmd(S.ui.day))}.`);

// À regarder : l'Inbox à trier, puis les actions qu'on vient de me confier, jusqu'à « Vu »
export function lookView() {
  S.ui.clarN = 0;
  const list = inboxItems(), mine = unseenAssigned().sort(byAge);
  const inbox = list.length ? card(`<a class="btn primary block" href="#/clarify">Trier (${list.length})</a>${list.map(it => `<div class="row" data-act="clarify-one" data-id="${it.id}">
      <div class="row-main"><div class="row-title">${esc(it.title) || '<i>Sans titre</i>'}</div>
      <div class="row-meta">${it.url ? `<span>${esc(domain(it.url))}</span>` : ''}${it.source === 'shortcut' ? '<span>Raccourci</span>' : ''}<span>${fmtAgo(it.created_at)}</span></div></div>
      ${it.image_path ? `<img class="thumb" data-img="${esc(it.image_path)}" alt="">` : ''}</div>`).join('')}`, 'À trier', list.length) : '';
  const seen = t => `<button class="chip" data-act="assign-seen" data-id="${t.id}">Vu</button>`;
  const given = [...new Set(mine.map(t => t.user_id))].map(u => {
    const ts = mine.filter(t => t.user_id === u);
    return card(ts.map(t => row(t, { note: true, extra: seen(t) + sunBtn(t) })).join(''), `Confiées par ${esc(firstName(u))}`, ts.length);
  }).join('');
  const ours = unseenShared().sort(byAge);
  const shared = [...new Set(ours.map(t => t.user_id))].map(u => {
    const ts = ours.filter(t => t.user_id === u);
    return card(ts.map(t => row(t, { extra: `<button class="chip" data-act="share-seen" data-id="${t.id}">Vu</button>` + sunBtn(t) })).join(''), `Partagées par ${esc(firstName(u))}`, ts.length);
  }).join('');
  return page(LISTS.inbox[0], inbox + given + shared || card(none('Rien à regarder. Tes idées notées et les actions qu’on te confie ou partage arrivent ici.')),
    { sub: mine.length || ours.length ? '« Vu » range l’action dans son projet.' : '' });
}

// À faire (« Choisir ») : les actions sans date, un groupe par projet, un seul ouvert à la fois
export function todoView() {
  const all = openTasks().filter(t => !dated(t)), ctxs = [...new Set(all.flatMap(t => t.contexts || []))].sort();
  const ctx = ctxs.includes(S.ui.ghCtx) ? S.ui.ghCtx : ''; // contexte choisi, oublié quand il n'a plus d'action
  const chip = (v, label, n) => `<button class="chip ${ctx === v ? 'on' : ''}" data-act="gh-ctx" data-v="${esc(v)}" aria-pressed="${ctx === v}">${label} <small>${n}</small></button>`;
  const bar = ctxs.length ? `<div class="chips scroll psecs" data-keepx="ghctx">${chip('', 'Toutes', all.length)}${ctxs.map(c => chip(c, esc(c), all.filter(t => t.contexts?.includes(c)).length)).join('')}</div>` : '';
  const list = all.filter(t => !ctx || t.contexts?.includes(ctx)).sort((a, b) => !!b.meta?.next - !!a.meta?.next || byAge(a, b));
  const groups = [null, ...[...new Set(list.map(projOf).filter(Boolean))].sort(byTitle)].map(p => [p, list.filter(t => projOf(t) === p)]).filter(([, ts]) => ts.length);
  const cur = (S.ui.ghOpen === '' || groups.some(([p]) => (p?.id || '-') === S.ui.ghOpen) ? S.ui.ghOpen : null) ?? (groups[0]?.[0]?.id || '-');
  const html = groups.map(([p, ts]) => {
    const k = p?.id || '-', on = cur === k;
    return `<button class="gh-g" data-act="gh-open" data-v="${k}" aria-expanded="${on}">${p ? projBadge(p) : `<i class="pj-ic" style="--c:var(--cover-6)" aria-hidden="true">${I.list}</i>`}<span><b>${p ? esc(p.title) || 'Sans titre' : 'Sans projet'}</b>${on ? '' : `<small>${esc(ts[0].title)}</small>`}</span><em>${ts.length}</em>${I.right}</button>
      ${on ? `<div class="gh-in-g">${ts.map(t => row(t, { noProject: true })).join('')}</div>` : ''}`;
  }).join('');
  return page('À faire', bar + card(html || none('Aucune action sans date. Note quelque chose pour commencer.')), { sub: list.length ? sunHint() : '' });
}

export function datedView() {
  const week = addDays(today(), 7), list = LISTS.dated[3](), soon = list.filter(t => firstDate(t) <= week), later = list.filter(t => firstDate(t) > week);
  const block = (ts, title) => (ts.length ? card(ts.map(t => row(t)).join(''), title, ts.length) : '');
  return page(LISTS.dated[0], block(soon, 'Cette semaine') + block(later, 'Plus tard') || card(none('Les actions avec une date arrivent ici.')), { sub: list.length ? sunHint() : '' });
}

export function waitingView() {
  const list = LISTS.waiting[3](), given = list.filter(givenAway), wait = list.filter(t => !givenAway(t));
  const block = (ts, title) => (ts.length ? card(ts.map(t => row(t, { extra: `<span class="gh-in">${fmtAgo(t.created_at)}</span>${sunBtn(t)}` })).join(''), title, ts.length) : '');
  return page(LISTS.waiting[0], block(given, 'Confiées') + block(wait, 'J’attends une réponse') || card(none('Ce que tu attends de quelqu’un apparaîtra ici.')));
}

export function somedayView() {
  const list = LISTS.someday[3]();
  const activate = i => (canEdit(i) ? `<button class="link" data-act="activate" data-id="${i.id}">Activer</button>` : '');
  const proj = p => `<div class="row-wrap">${projectRow(p)}${activate(p)}</div>`;
  return page(LISTS.someday[0], card(list.map(i => (i.kind === 'task' ? row(i, { extra: activate(i) + sunBtn(i) }) : proj(i))).join('') || none('Les envies et idées pour plus tard arriveront ici.')), { sub: list.length ? sunHint() : '' });
}

export const looseView = () => {
  const list = looseTasks();
  return page('Sans projet', card(list.map(t => row(t)).join('') || none('Toutes tes actions ont un projet.')), { sub: list.length ? sunHint() : '' });
};
