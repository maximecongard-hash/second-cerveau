import { esc, I, cap, today, parseYmd, fmtShort, fmtDur, FMT_LONG } from '../../core/util.js';
import { S, savePrefs } from '../../core/store.js';
import { myAgendaItems } from '../../core/share.js';
import { isSchedulable, kindOwner } from '../../core/modules.js';
import { render } from '../../core/ui.js';
import { nameOf, untimedOn } from './views.js';

// ---------------------------------------------------------------------------
// Colonne « À placer » (tablette et ordinateur, masquée sur téléphone par le CSS) :
// un tiroir par projet, « Sans projet » en premier, avec recherche, filtre et tri.
// Les lignes se glissent dans la grille (dnd.js). Tiroirs, filtre et recherche ne durent que la session.
// ---------------------------------------------------------------------------
const MAX = 8; // tâches montrées avant « Voir les autres »
const NO_DOMAIN = 'Sans domaine';
const SORTS = [['due', 'Échéance'], ['top', 'Top 3 d’abord'], ['dur', 'Plus courtes'], ['az', 'De A à Z']];
const DATES = [['late', 'En retard'], ['due', 'Avec échéance'], ['none', 'Sans échéance']];

const ui = { open: new Set(['']), more: new Set(), find: '', filterOpen: false, on: { dom: new Set(), ctx: new Set(), date: new Set() } };

const parent = i => S.items.get(i.parent_id);
const projectOf = i => (parent(i)?.kind === 'project' && parent(i).status !== 'trashed' ? parent(i) : null);
const domainOf = i => { const p = projectOf(i), a = p ? S.items.get(p.parent_id) : parent(i); return a?.kind === 'area' ? a.title : NO_DOMAIN; };
// Date passée : jour prévu manqué, ou échéance dépassée
const missed = i => (i.kind === 'task' && i.scheduled_date && i.scheduled_date < today() ? i.scheduled_date : '');
const lateOf = i => missed(i) || (i.due_date && i.due_date < today() ? i.due_date : '');

const byDue = (x, y) => (x.due_date || '9999').localeCompare(y.due_date || '9999') || x.created_at.localeCompare(y.created_at);
const SORT_BY = {
  due: byDue,
  top: (x, y) => (x.focus || 9) - (y.focus || 9) || byDue(x, y),
  dur: (x, y) => (x.duration_min || 1e6) - (y.duration_min || 1e6) || byDue(x, y),
  az: (x, y) => nameOf(x).localeCompare(nameOf(y), 'fr')
};
const sortKey = () => (SORT_BY[S.prefs.agSort] ? S.prefs.agSort : 'due');
// les dates passées restent en tête, quel que soit le tri
const compare = (x, y) => (lateOf(x) || '9999').localeCompare(lateOf(y) || '9999') || SORT_BY[sortKey()](x, y);

const pool = () => myAgendaItems().filter(i => isSchedulable(i) && i.status === 'active' && (missed(i) || (!i.scheduled_date && !i.scheduled_time)));
const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
function matches(i) {
  const { dom, ctx, date } = ui.on, q = plain(ui.find.trim());
  return (!dom.size || dom.has(domainOf(i)))
    && (!ctx.size || (i.contexts || []).some(c => ctx.has(c)))
    && (!date.size || (date.has('late') && !!lateOf(i)) || (date.has('due') && !!i.due_date) || (date.has('none') && !i.due_date))
    && (!q || plain(`${nameOf(i)} ${projectOf(i)?.title || ''}`).includes(q));
}
const filters = () => ui.on.dom.size + ui.on.ctx.size + ui.on.date.size;

function row(i) {
  const late = lateOf(i), date = late || i.due_date;
  const ring = i.kind === 'task' ? `<span class="ag-ring" role="button" data-act="toggle" data-id="${i.id}" aria-label="Terminer"></span>` : '';
  const info = date ? `<em class="${late ? 'late' : ''}">${esc(fmtShort(date))}</em>` : i.duration_min ? `<em>${fmtDur(i.duration_min)}</em>` : '';
  return `<div class="ag-task ${i.focus ? 'top' : ''}" data-drag data-act="edit" data-id="${i.id}">${ring}<span class="ag-task-title">${esc(nameOf(i)) || '<i>Sans titre</i>'}</span>${info}</div>`;
}

function drawers(all, list) {
  if (!list.length) return `<div class="ag-side-none">${all.length ? 'Aucune tâche ne correspond.' : 'Aucune tâche à placer.'}</div>`;
  const groups = new Map();
  for (const i of list) { const k = projectOf(i)?.id || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); }
  const title = k => S.items.get(k)?.title || 'Sans titre';
  const keys = [...groups.keys()].sort((a, b) => (a ? 1 : 0) - (b ? 1 : 0) || groups.get(b).length - groups.get(a).length || title(a).localeCompare(title(b), 'fr'));
  const forced = !!filters() || !!ui.find.trim(); // filtre ou recherche : tous les tiroirs sont ouverts
  return keys.map(k => {
    const ts = groups.get(k).sort(compare), on = forced || ui.open.has(k), max = ui.more.has(k) || ts.length <= MAX + 1 ? ts.length : MAX;
    const color = k ? kindOwner('project')?.colorOf?.(S.items.get(k)) || 'var(--accent)' : 'var(--muted)';
    return `<button class="ag-dr" data-act="ag-drawer" data-v="${k}" aria-expanded="${on}" ${forced ? 'disabled' : ''}><i style="--c:${color}"></i><span>${k ? esc(title(k)) : 'Sans projet'}</span><em>${ts.length}</em>${I.right}</button>`
      + (on ? `<div class="ag-dr-in">${ts.slice(0, max).map(row).join('')}${max < ts.length ? `<button class="link" data-act="ag-more-tasks" data-v="${k}">Voir les ${ts.length - max} autres</button>` : ''}</div>` : '');
  }).join('');
}

function filterBox(all) {
  const chip = (g, v, label) => `<button class="chip ${ui.on[g].has(v) ? 'on' : ''}" data-act="ag-filter" data-g="${g}" data-v="${esc(v)}" aria-pressed="${ui.on[g].has(v)}">${esc(label)}</button>`;
  // les choix actifs restent visibles même si plus aucune tâche ne les porte
  const doms = [...new Set([...all.map(domainOf), ...ui.on.dom])].sort((a, b) => (a === NO_DOMAIN) - (b === NO_DOMAIN) || a.localeCompare(b, 'fr'));
  const ctxs = [...new Set([...(S.prefs.contexts || []), ...all.flatMap(i => i.contexts || []), ...ui.on.ctx])];
  const block = (label, html) => (html ? `<div class="ag-side-sub">${label}</div><div class="chips wrap">${html}</div>` : '');
  return `<div class="ag-filter">${block('Domaine', doms.map(d => chip('dom', d, d)).join(''))}${block('Contexte', ctxs.map(c => chip('ctx', c, c)).join(''))}${block('Date', DATES.map(([v, l]) => chip('date', v, l)).join(''))}
    ${filters() ? '<button class="link" data-act="ag-filter-clear">Tout effacer</button>' : ''}</div>`;
}

const count = (all, list) => (list.length === all.length ? all.length : `${list.length} sur ${all.length}`);
const shownOf = day => { const here = new Set(day ? untimedOn(day).map(i => i.id) : []), all = pool().filter(i => !here.has(i.id)); return [all, all.filter(matches)]; };

// day : jour affiché (vues Jour et Mois sur petit écran), ou null
export function panel(day) {
  const here = day ? untimedOn(day).sort(compare) : [], [all, list] = shownOf(day), n = filters(), sort = sortKey();
  const top = day ? `<div class="ag-day" data-drop="${day}"><h2>${cap(FMT_LONG.format(parseYmd(day)))} <small>${here.length}</small></h2>${here.map(row).join('') || '<p>Dépose ici une tâche à faire ce jour, sans heure.</p>'}</div>` : '';
  return `<aside class="ag-side" aria-label="Tâches à placer">${top}<div class="ag-side-head"><h2>À placer <small id="ag-count">${count(all, list)}</small></h2>
    <div class="ag-side-ctl"><label class="ag-find">${I.search}<input id="ag-find" type="search" placeholder="Chercher" aria-label="Chercher une tâche" autocomplete="off" value="${esc(ui.find)}" data-day="${day || ''}"></label>
      <button class="${n ? 'on' : ''}" data-act="ag-filter-open" aria-expanded="${ui.filterOpen}">Filtrer${n ? ` · ${n}` : ''}</button>
      <label class="ag-sort">Trier<select id="ag-sort" data-agside="agSort" aria-label="Trier">${SORTS.map(([v, l]) => `<option value="${v}" ${v === sort ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
    ${ui.filterOpen ? filterBox(all) : ''}</div>
    <div class="ag-side-list" data-keepy="ag-side">${drawers(all, list)}</div></aside>`;
}

const flip = (set, v) => { if (!set.delete(v)) set.add(v); render(); };
export const panelActs = {
  'ag-drawer': el => flip(ui.open, el.dataset.v),
  'ag-more-tasks': el => flip(ui.more, el.dataset.v),
  'ag-filter-open': () => { ui.filterOpen = !ui.filterOpen; render(); },
  'ag-filter': el => flip(ui.on[el.dataset.g], el.dataset.v),
  'ag-filter-clear': () => { Object.values(ui.on).forEach(s => s.clear()); render(); }
};
// Recherche : seule la liste est redessinée, le champ garde le curseur
export function onInput(t) {
  if (t.id !== 'ag-find') return false;
  ui.find = t.value;
  const [all, list] = shownOf(t.dataset.day || null), side = t.closest('.ag-side');
  side.querySelector('.ag-side-list').innerHTML = drawers(all, list);
  side.querySelector('#ag-count').textContent = count(all, list);
  return true;
}
export function onPanelChange(t) {
  if (!t.dataset.agside) return false;
  S.prefs[t.dataset.agside] = t.value;
  savePrefs();
  render();
  return true;
}
