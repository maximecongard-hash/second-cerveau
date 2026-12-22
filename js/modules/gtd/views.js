import { pickChip, esc, I, empty, sec, chip, md, today, ymd, parseYmd, addDays, daysBetween, cap, domain, plural, fmtDate, fmtDur, fmtAgo, FMT_LONG } from '../../core/util.js';
import { S, live, liveAll, ofKind, ofKindAll, byTitle, canEdit, isMine } from '../../core/store.js';
import { kindOwner, viewOwner, isEnabled, fromModules } from '../../core/modules.js';
import { inboxItems, areas, projectsBy, nextActions, hasNextAction, topOf, sortTasks, timeStats, worksOn, clarDraft, clarSummary } from './model.js';
import { ef, projectChoices } from './sheets.js';
import { historyHTML } from './history.js';
import { actionsHTML, friseHTML, sectionOptions, sectionTree } from './frise.js';
import { taskRow, starBtn, projectRow, projectCard, planBtn, workRow } from './rows.js';
import { linkedSection, itemRow } from '../../core/links.js';
import { sharedWithMe, shareMeta, personName, firstName, received, forMe, unseenAssigned, assignedToMe, assignedByMe, assigneeOf } from '../../core/share.js';

// ---------------------------------------------------------------------------
// Vues GTD (adresses inchangées : #/inbox, #/today, #/project/<id>…)
// ---------------------------------------------------------------------------
export const views = {};

// Actions qu'on vient de me confier, sans date : en tête de l'Inbox, une section par personne, jusqu'à « Vu »
function assignedBlock() {
  const list = unseenAssigned().sort((a, b) => a.created_at.localeCompare(b.created_at));
  const by = [...new Set(list.map(t => t.user_id))];
  const seen = t => `<button class="chip" data-act="assign-seen" data-id="${t.id}">Vu</button>`;
  return by.map(u => {
    const ts = list.filter(t => t.user_id === u);
    return sec(`Confiées par ${esc(firstName(u))} · ${ts.length}`, `<div class="list">${ts.map(t => taskRow(t, { extra: seen(t), note: true })).join('')}</div>`);
  }).join('') + (list.length ? `<div class="muted small pad">« Vu » les range dans Actions › Reçues.</div>` : '');
}
views.inbox = () => {
  S.ui.clarN = 0;
  const list = inboxItems();
  const mine = assignedBlock();
  const html = mine + (list.length
    ? `<a class="btn primary block" href="#/clarify">Trier l'Inbox (${list.length})</a>
       <div class="list">${list.map(it => `<div class="row" data-act="clarify-one" data-id="${it.id}">
          <div class="row-main"><div class="row-title">${esc(it.title) || '<i>Sans titre</i>'}</div>
          <div class="row-meta">${it.url ? `<span>${esc(domain(it.url))}</span>` : ''}${it.source === 'shortcut' ? '<span>Raccourci</span>' : ''}<span>${fmtAgo(it.created_at)}</span></div></div>
          ${it.image_path ? `<img class="thumb" data-img="${esc(it.image_path)}" alt="">` : ''}
        </div>`).join('')}</div>`
    : mine ? '' : empty('Inbox vide', 'Capture une idée avec le raccourci iPhone ou le bouton +.'));
  return { title: 'Inbox', html, fab: 'capture' };
};

// Trier : une fiche par élément. Les choix restent dans le brouillon S.ui.clar jusqu'à « Ranger ».
views.clarify = arg => {
  const list = inboxItems();
  if (!list.length) { S.ui.clarN = 0; return { title: 'Trier', html: empty('Tout est trié', '<a class="btn primary" href="#/today">Planifier ma journée</a>') }; }
  const it = (arg && list.find(i => i.id === arg)) || list[0];
  const d = clarDraft(it), n = S.ui.clarN || 0;
  const c = (k, v, label, on = (d[k] || '') === v) => `<button class="chip ${on ? 'on' : ''}" data-act="clar-set" data-k="${k}" data-v="${esc(v)}" aria-pressed="${on}">${esc(label)}</button>`;
  const kinds = [['task', 'Action'], ['project', 'Projet'], ...(kindOwner('note') ? [['note', 'Note']] : []), ...(kindOwner('bookmark') ? [['bookmark', 'Signet']] : [])];
  const task = d.kind === 'task';
  const { shown, more } = projectChoices(d.parent_id);
  const secs = d.parent_id ? sectionOptions(d.parent_id) : [];
  const text = (k, label, ph) => `<input class="ef-input" id="clar-${k}" data-clar="${k}" value="${esc(d[k])}" placeholder="${ph}" aria-label="${label}" autocomplete="off">`;
  return {
    title: 'Trier',
    html: `<div class="clarify">
      <div class="card">
        <div class="clar-head"><span>Capturé ${fmtAgo(it.created_at)}${it.source === 'shortcut' ? ' · raccourci' : ''}</span><span>${n + 1} / ${n + list.length}</span></div>
        <textarea class="clar-title" id="clar-title" rows="2" data-inline="title" data-id="${it.id}" aria-label="Titre">${esc(it.title)}</textarea>
        ${it.body ? `<div class="md">${md(it.body)}</div>` : ''}
        ${it.url ? `<a class="link-card" href="${esc(it.url)}" target="_blank" rel="noopener">${I.link}<span>${esc(domain(it.url))}</span></a>` : ''}
        ${it.image_path ? `<img class="cap-img" data-img="${esc(it.image_path)}" alt="">` : ''}
      </div>
      <div class="seg full clar-kind">${kinds.map(([v, l]) => `<button class="${d.kind === v ? 'on' : ''}" data-act="clar-set" data-k="kind" data-v="${v}" aria-pressed="${d.kind === v}">${l}</button>`).join('')}</div>
      ${task ? ef('Quand', c('when', '', 'Sans date') + c('when', 'today', "Aujourd'hui") + c('when', 'tomorrow', 'Demain')
        + pickChip(d.when === 'date' ? fmtDate(d.date) : 'Date…', d.when === 'date', `<input type="date" data-clar="date" value="${d.date}" aria-label="Choisir une date">`)
        + c('when', 'waiting', 'En attente') + c('when', 'someday', 'Un jour'), d.when === 'waiting' ? text('waiting_for', 'Attendu de', 'Attendu de… (personne, organisme)') : '') : ''}
      ${d.kind === 'project' ? ef('Première action', '', text('next', 'Première action', 'Par quoi commencer ?')) : ''}
      ${d.kind !== 'project' ? ef('Projet', shown.map(([v, l]) => c('parent_id', v, l)).join('') + (more.length ? pickChip('Autre…', false, `<select data-clar="parent_id" aria-label="Autre projet"><option value="" selected disabled>Autre projet</option>${more.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select>`) : '')) : ''}
      ${d.kind !== 'project' && secs.length > 1 ? ef('Section', secs.map(([v, l]) => c('sec', v, l)).join('')) : ''}
      ${task && S.prefs.contexts.length ? ef('Contexte', S.prefs.contexts.map(x => c('contexts', x, x, d.contexts.includes(x))).join('')) : ''}
      <div class="clar-foot">
        <div class="clar-sum">${esc(clarSummary(d))}</div>
        <button class="btn primary block" data-act="clar" data-v="save" data-id="${it.id}">${list.length > 1 ? 'Ranger et passer au suivant' : 'Ranger'}</button>
        <div class="clar-more"><button class="link" data-act="clar" data-v="done" data-id="${it.id}">Déjà fait</button><button class="link danger" data-act="clar" data-v="trash" data-id="${it.id}">Supprimer</button></div>
      </div>
    </div>`
  };
};

views.today = () => {
  const day = S.ui.day, t0 = today(), isToday = day === t0;
  // mes tâches et celles qu'on m'a partagées directement (comme dans l'Agenda)
  const ts = [...ofKind('task'), ...received('task').filter(forMe)];
  const late = isToday ? ts.filter(t => t.status === 'active' && t.scheduled_date && t.scheduled_date < day).sort(sortTasks) : [];
  const due = isToday ? ts.filter(t => t.status === 'active' && t.due_date && t.due_date <= day && t.scheduled_date !== day && !(t.scheduled_date && t.scheduled_date < day)).sort(sortTasks) : [];
  const planned = ts.filter(t => t.scheduled_date === day && (t.status === 'active' || t.status === 'waiting'));
  const top = topOf(day).filter(t => t.status !== 'someday');
  const timed = planned.filter(t => t.scheduled_time && !t.focus).sort((a, b) => a.scheduled_time.localeCompare(b.scheduled_time));
  const untimed = planned.filter(t => !t.scheduled_time && !t.focus).sort((a, b) => (a.day_order ?? 1e15) - (b.day_order ?? 1e15) || a.created_at.localeCompare(b.created_at));
  const doneDay = ts.filter(t => t.status === 'done' && !(t.focus && t.scheduled_date === day) && (t.scheduled_date === day || (t.completed_at && ymd(new Date(t.completed_at)) === day)));
  const total = planned.reduce((s, t) => s + (t.duration_min || 0), 0);

  let html = `<div class="daynav">
      <button class="icon-btn" data-act="day" data-d="-1" aria-label="Jour précédent">${I.left}</button>
      <button class="daylabel" data-act="day" data-d="0">${cap(FMT_LONG.format(parseYmd(day)))}${isToday ? '' : `<small>${fmtDate(day)}</small>`}</button>
      <button class="icon-btn" data-act="day" data-d="1" aria-label="Jour suivant">${I.right}</button>
    </div>
    <div class="summary">${plural(planned.length, 'tâche', 'tâches')}${total ? ` · ${fmtDur(total)} estimées` : ''}${doneDay.length ? ` · ${doneDay.length} faite${doneDay.length > 1 ? 's' : ''}` : ''}</div>`;

  const inboxN = inboxItems().length;
  if (isToday && inboxN) html += `<a class="banner" href="#/clarify">${plural(inboxN, 'élément', 'éléments')} dans l'Inbox à trier</a>`;
  const lr = S.prefs.lastReview;
  if (isToday && (!lr || daysBetween(lr, t0) >= 7)) html += `<a class="banner soft" href="#/review">${lr ? `Revue hebdo (dernière ${fmtAgo(parseYmd(lr).toISOString())})` : 'Première revue hebdo à faire'}</a>`;
  if (isToday && new Date().getHours() >= 17 && S.prefs.lastEvening !== t0) html += `<a class="banner evening" href="#/evening">${I.moon} Revue du soir · 5 min</a>`;

  const topDone = top.filter(t => t.status === 'done').length;
  html += sec(`Top 3${top.length ? ` <small>${topDone}/${top.length}</small>` : ''}`,
    top.length ? `<div class="top3">${top.map(t => taskRow(t, { showTime: true, extra: starBtn(t, day) })).join('')}</div>`
      : `<div class="muted pad small">Les 3 tâches qui feront de ${isToday ? 'cette journée' : 'ce jour'} une réussite. Touche l’étoile d’une tâche.</div>`);
  if (late.length) html += sec('En retard', late.map(t => taskRow(t, { showSched: true })).join(''), `<button class="link" data-act="carry">Tout mettre aujourd'hui</button>`);
  if (due.length) html += sec('Échéances', due.map(t => taskRow(t, { extra: planBtn(t) })).join(''));
  // module Agenda actif : lien vers la grille du même jour
  const ag = viewOwner('agenda');
  const agLink = ag && isEnabled(ag) ? `<a class="link" href="#/agenda" data-act="ag-open" data-d="${day}">Voir la grille</a>` : '';
  if (timed.length) html += sec('Agenda', `<div class="timeline">${timed.map(t => `<div class="slot"><div class="slot-time">${t.scheduled_time}</div>${taskRow(t, { extra: starBtn(t, day) })}</div>`).join('')}</div>`, agLink);

  // créneaux de travail sur un projet : ceux du jour, et ceux restés ouverts avant aujourd'hui
  const works = worksOn(w => (w.scheduled_date === day && (w.status === 'active' || w.status === 'done')) || (isToday && w.status === 'active' && w.scheduled_date < day))
    .sort((a, b) => (a.scheduled_date + (a.scheduled_time || '')).localeCompare(b.scheduled_date + (b.scheduled_time || '')));
  if (works.length) html += sec('Travail sur projet', works.map(w => workRow(w, { showDate: w.scheduled_date !== day })).join(''));

  // sections des autres modules actifs (séances de sport…)
  html += fromModules('todayRows', day).join('');

  const reorderBtn = untimed.length > 1 ? `<button class="link" data-act="reorder">${S.ui.reorder ? 'OK' : 'Réordonner'}</button>` : '';
  const rows = untimed.map((t, i) => taskRow(t, {
    extra: !S.ui.reorder ? starBtn(t, day) : `<div class="reorder"><button class="icon-btn" data-act="move" data-dir="-1" data-id="${t.id}" ${i === 0 ? 'disabled' : ''} aria-label="Monter">${I.up}</button><button class="icon-btn" data-act="move" data-dir="1" data-id="${t.id}" ${i === untimed.length - 1 ? 'disabled' : ''} aria-label="Descendre">${I.down}</button></div>`
  })).join('');
  html += sec('À faire', (rows || `<div class="muted pad">Rien de prévu. Choisis parmi tes prochaines actions.</div>`) +
    `<form class="inline-add" data-form="add-day"><input id="add-day" placeholder="+ Ajouter une tâche pour ce jour" enterkeyhint="done" autocomplete="off"></form>
     <button class="btn block" data-act="pick-open">Choisir dans mes prochaines actions</button>`, reorderBtn);

  if (doneDay.length) html += `<details class="done-sec"><summary>${plural(doneDay.length, 'tâche terminée', 'tâches terminées')}</summary>${doneDay.map(t => taskRow(t)).join('')}</details>`;
  return { title: isToday ? "Aujourd'hui" : fmtDate(day), html, fab: 'today' };
};

// Page Actions : quatre onglets. Une action datée (prévue ou échéance) est dans « Agenda », plus dans « À faire »
const ACT_TABS = [['todo', 'À faire'], ['received', 'Reçues'], ['agenda', 'Agenda'], ['delegated', 'Délégué'], ['someday', 'Un jour']];
// Onglet « Reçues » : les actions ouvertes qu'on m'a partagées (seules ou par un projet, un domaine, un lien)
const receivedTasks = () => received('task').filter(t => t.status !== 'done');
const dated = t => !!(t.scheduled_date || t.due_date);
const firstDate = t => [t.scheduled_date, t.due_date].filter(Boolean).sort()[0];
const byAge = (a, b) => a.created_at.localeCompare(b.created_at);
const projOf = t => { const p = t.parent_id && S.items.get(t.parent_id); return p && p.status !== 'trashed' ? p : null; };
// Ce que j'ai confié à quelqu'un se suit dans « Délégué », plus dans « À faire » ni « Agenda »
const givenAway = t => !!assigneeOf(t) && assigneeOf(t) !== S.user?.id && assigneeOf(t) !== S.uid;
const actList = tab => (tab === 'received' ? receivedTasks()
  : tab === 'delegated' ? [...ofKind('task').filter(t => t.status === 'waiting' && !givenAway(t)), ...assignedByMe()]
  : tab === 'someday' ? ofKind('task').filter(t => t.status === 'someday')
  : nextActions().filter(t => !givenAway(t) && dated(t) === (tab === 'agenda')));
// Regroupe en sections, dans l'ordre des clés données ; les groupes vides sont omis
function grouped(list, keys, keyOf, row) {
  return keys.map(k => [k, list.filter(t => keyOf(t) === k)]).filter(([, ts]) => ts.length)
    .map(([k, ts]) => sec(`${esc(k)} · ${ts.length}`, `<div class="list">${ts.map(row).join('')}</div>`)).join('');
}
// Un projet : les actions sans section, puis l'arbre des sections qui en contiennent
function projectGroup(p, list, row) {
  const tree = sectionTree(p.id), ids = new Set(tree.map(s => s.id));
  const secOf = t => (ids.has(t.meta?.sec) ? t.meta.sec : null);
  const subtree = i => { let j = i + 1; while (j < tree.length && tree[j].depth > tree[i].depth) j++; return tree.slice(i, j); };
  const body = list.filter(t => !secOf(t)).map(row).join('') + tree.map((s, i) => {
    if (!subtree(i).some(x => list.some(t => secOf(t) === x.id))) return '';
    return `<div class="act-sec" style="margin-left:${s.depth * 14}px">${esc(s.title) || '<i>Sans titre</i>'}</div>` + list.filter(t => secOf(t) === s.id).map(row).join('');
  }).join('');
  return sec(`${esc(p.title)} · ${list.length}`, `<div class="list">${body}</div>`);
}
views.actions = () => {
  const ctx = S.ui.ctx, tab = S.ui.tab, t0 = today();
  const all = actList(tab);
  let list = all;
  if (ctx === 'none') list = list.filter(t => !t.contexts.length);
  else if (ctx !== 'all') list = list.filter(t => t.contexts.includes(ctx));
  list = list.sort(byAge);
  const count = c => all.filter(t => t.contexts.includes(c)).length;
  const ctxs = [...new Set([...S.prefs.contexts, ...all.flatMap(t => t.contexts)])];
  const nRec = tab === 'received' ? all.length : receivedTasks().length;
  const tabs = `<div class="seg full">${ACT_TABS.filter(([v]) => v !== 'received' || nRec || tab === v)
    .map(([v, l]) => `<button class="${tab === v ? 'on' : ''}" data-act="act-tab" data-v="${v}">${l}${v === 'received' && nRec ? ` <small class="seg-n">${nRec}</small>` : ''}</button>`).join('')}</div>`;
  const chips = `<div class="chips scroll">${chip('Toutes', ctx === 'all', 'ctx-filter', 'all', ` <small>${all.length}</small>`)}${ctxs.map(c => chip(esc(c), ctx === c, 'ctx-filter', c, ` <small>${count(c)}</small>`)).join('')}${chip('Sans contexte', ctx === 'none', 'ctx-filter', 'none')}</div>`;
  const planToday = t => (t.status !== 'active' || givenAway(t) ? '' : t.scheduled_date === t0 ? '<span class="today-tag">Auj.</span>' : `<button class="plan-btn" data-act="plan-today" data-id="${t.id}" aria-label="Prévoir aujourd'hui">${I.sun}</button>`);
  const row = (t, o = {}) => taskRow(t, { showSched: t.scheduled_date !== t0, extra: planToday(t), ...o });
  const rows = ts => (ts.length ? `<div class="list">${ts.map(t => row(t)).join('')}</div>` : '');
  let groupBar = '', body = '';
  if (tab === 'received') {
    // groupées par projet ; les actions partagées seules d'abord
    // confiées à moi d'abord, puis le reste groupé par projet
    const mineA = list.filter(t => t.meta?.assignee === (S.user?.id || S.uid));
    const rest = list.filter(t => !mineA.includes(t));
    const loose = rest.filter(t => !projOf(t));
    const projs = [...new Set(rest.map(projOf).filter(Boolean))].sort(byTitle);
    // pas de bouton « Aujourd'hui » : prévoir une action reçue changerait sa date pour tout le monde
    const rrow = (t, o = {}) => taskRow(t, { showSched: true, ...o });
    body = (mineA.length ? sec(`Confiées à moi · ${mineA.length}`, `<div class="list">${mineA.map(t => rrow(t, { note: true })).join('')}</div>`) : '') +
      (loose.length ? sec(`Sans projet · ${loose.length}`, `<div class="list">${loose.map(t => rrow(t)).join('')}</div>`) : '') +
      projs.map(p => projectGroup(p, rest.filter(t => t.parent_id === p.id), t => rrow(t, { noProject: true }))).join('');
  } else if (tab === 'delegated') {
    const given = list.filter(givenAway), wait = list.filter(t => !givenAway(t));
    body = (given.length ? sec(`Confiées · ${given.length}`, rows(given)) : '') + (wait.length ? sec(`En attente · ${wait.length}`, rows(wait)) : '');
  } else if (tab === 'agenda') {
    const week = addDays(t0, 7);
    const sorted = [...list].sort((a, b) => firstDate(a).localeCompare(firstDate(b)) || (a.scheduled_time || '').localeCompare(b.scheduled_time || ''));
    body = grouped(sorted, ['En retard', "Aujourd'hui", 'Cette semaine', 'Plus tard'],
      t => { const d = firstDate(t); return d < t0 ? 'En retard' : d === t0 ? "Aujourd'hui" : d <= week ? 'Cette semaine' : 'Plus tard'; }, row);
  } else if (tab !== 'todo') body = rows(list);
  else {
    const grp = S.ui.group;
    groupBar = `<div class="chips scroll"><span class="muted small chips-label">Grouper</span>${[['none', 'Par défaut'], ['project', 'Projet'], ['date', 'Date']].map(([v, l]) => chip(l, grp === v, 'group-set', v)).join('')}</div>`;
    if (grp === 'project') {
      const loose = list.filter(t => !projOf(t));
      const projs = [...new Set(list.map(projOf).filter(Boolean))].sort(byTitle);
      body = (loose.length ? sec(`Sans projet · ${loose.length}`, rows(loose)) : '') +
        projs.map(p => projectGroup(p, list.filter(t => t.parent_id === p.id), t => row(t, { noProject: true }))).join('');
    } else if (grp === 'date') {
      // date d'ajout : depuis lundi, puis le reste du mois, puis avant
      const monday = addDays(t0, -((parseYmd(t0).getDay() + 6) % 7));
      body = grouped(list, ['Cette semaine', 'Ce mois-ci', 'Plus ancien'],
        t => { const d = ymd(new Date(t.created_at)); return d >= monday ? 'Cette semaine' : d.slice(0, 7) === t0.slice(0, 7) ? 'Ce mois-ci' : 'Plus ancien'; }, row);
    } else body = rows([...list.filter(t => !projOf(t)), ...list.filter(projOf)]);
  }
  const none = {
    todo: ['Aucune action ici', 'Trie ton Inbox ou ajoute une action avec +.'],
    received: ['Rien de reçu', 'Les actions qu’on te partage arriveront ici.'],
    agenda: ['Rien de daté', 'Les actions avec une date prévue ou une échéance arrivent ici.'],
    delegated: ['Rien en attente', 'Ce que tu as confié ou délégué apparaîtra ici.'],
    someday: ['Liste vide', 'Les actions « un jour » arriveront ici.']
  }[tab];
  return { title: 'Actions', html: tabs + (tab === 'received' ? '' : chips) + groupBar + (body || empty(...none)), fab: 'task' };
};

views.projects = () => {
  const act = projectsBy('active');
  const groups = areas().map(a => [a, act.filter(p => p.parent_id === a.id)]).filter(([, ps]) => ps.length);
  const orphan = act.filter(p => !p.parent_id || !S.items.get(p.parent_id) || S.items.get(p.parent_id).kind !== 'area' || S.items.get(p.parent_id).status === 'trashed');
  const clar = projectsBy('clarify');
  const cards = ps => `<div class="pgrid">${ps.map(projectCard).join('')}</div>`;
  let html = clar.length ? sec('À clarifier', cards(clar)) : '';
  html += groups.map(([a, ps]) => sec(esc(a.title), cards(ps))).join('');
  if (orphan.length) html += sec(groups.length ? 'Sans domaine' : 'Projets actifs', cards(orphan));
  // projets reçus (partagés directement, ou par un domaine) et autres éléments partagés directement avec moi
  const shared = [...new Set([...received('project').filter(p => p.status !== 'done'), ...sharedWithMe().filter(i => !['task', 'note', 'bookmark', 'book'].includes(i.kind))])];
  if (shared.length) html += sec('Partagés avec moi', shared.map(itemRow).join(''));
  if (!act.length && !clar.length && !shared.length) html += empty('Aucun projet actif', 'Un projet = tout résultat qui demande plus d’une action.');
  const some = projectsBy('someday'), done = projectsBy('done');
  if (some.length) html += `<details class="done-sec"><summary>Un jour / peut-être (${some.length})</summary>${some.map(projectRow).join('')}</details>`;
  if (done.length) html += `<details class="done-sec"><summary>Terminés (${done.length})</summary>${done.map(projectRow).join('')}</details>`;
  return { title: 'Projets', html, fab: 'project' };
};

views.project = id => {
  const p = S.items.get(id);
  if (!p || p.status === 'trashed') return { title: 'Projet', html: empty('Projet introuvable', '<a class="btn" href="#/projects">Retour aux projets</a>') };
  const ts = ofKindAll('task').filter(t => t.parent_id === id);
  const ro = !canEdit(p);
  const active = ts.filter(t => t.status === 'active').sort(sortTasks);
  const waiting = ts.filter(t => t.status === 'waiting');
  const some = ts.filter(t => t.status === 'someday');
  const done = ts.filter(t => t.status === 'done').sort((a, b) => (b.completed_at || '').localeCompare(a.completed_at || ''));
  // notes et signets rattachés au projet (module Notes, affichés via le registre)
  const notes = liveAll().filter(n => (n.kind === 'note' || n.kind === 'bookmark') && n.parent_id === id).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const area = p.parent_id && S.items.get(p.parent_id);
  const statusLabel = { active: 'Actif', someday: 'Un jour', done: 'Terminé', waiting: 'En attente', clarify: 'À clarifier' }[p.status];
  let html = `<a class="back" href="#/projects">${I.left} Projets</a>
    <div class="proj-head">
      <h2 class="proj-title">${esc(p.title) || '<i>Sans titre</i>'}</h2>
      <div class="row-meta"><span>${statusLabel}</span>${area ? `<span class="m-proj">${esc(area.title)}</span>` : ''}${p.due_date ? `<span class="m-due">Échéance ${fmtDate(p.due_date).toLowerCase()}</span>` : ''}${p.review_date ? `<span class="${p.review_date <= today() ? 'warn' : ''}">Revue ${fmtDate(p.review_date).toLowerCase()}</span>` : ''}${shareMeta(p)}${ro ? '<span>Lecture seule</span>' : ''}</div>
      ${p.outcome ? `<div class="outcome"><span>Résultat attendu</span>${esc(p.outcome)}</div>` : ''}
      ${p.body ? `<div class="md">${md(p.body)}</div>` : ''}
      <div class="btn-row"><button class="btn" data-act="edit" data-id="${p.id}">${ro ? 'Détails' : 'Modifier'}</button>${p.status !== 'done' && !ro ? `<button class="btn" data-act="work-new" data-id="${p.id}">Programmer</button>` : ''}${isMine(p) ? `<button class="btn" data-act="share-open" data-id="${p.id}">Partager</button>` : ''}${p.status !== 'done' && !ro ? `<button class="btn" data-act="proj-done" data-id="${p.id}">Projet terminé</button>` : ''}</div>
    </div>`;
  if (!isMine(p)) html += `<div class="banner soft">Projet de ${esc(personName(p.user_id))}</div>`;
  if (p.status === 'clarify') html += `<div class="banner warn">À clarifier : précise le résultat attendu et la prochaine action, puis passe le projet en Actif. <button class="link" data-act="proj-activate" data-id="${p.id}">Activer</button></div>`;
  else if (p.status === 'active' && !active.length) html += `<div class="banner warn">Aucune prochaine action : quelle est la prochaine étape concrète ?</div>`;
  html += actionsHTML(p, ts, ro);
  if (waiting.length) html += sec('En attente', waiting.map(t => taskRow(t, { noProject: true })).join(''));
  if (some.length) html += sec('Un jour / peut-être', some.map(t => taskRow(t, { noProject: true })).join(''));
  if (kindOwner('note')) html += sec('Notes', notes.map(itemRow).join('') || '<div class="muted pad">Aucune note.</div>', `<button class="link" data-act="new-note" data-id="${p.id}">+ Note</button>`);
  html += linkedSection(p, new Set([...ts, ...notes].map(x => x.id)));
  html += friseHTML(p, ro);
  const hOpen = S.ui.histOpen?.[id];
  html += `<section class="sec"><div class="sec-head"><h2>Historique</h2><button class="link" data-act="hist-toggle" data-id="${id}">${hOpen ? 'Masquer' : 'Afficher'}</button></div>${hOpen ? historyHTML(id) : ''}</section>`;
  return { title: 'Projet', html, fab: ro ? undefined : 'proj-task:' + p.id };
};


views.waiting = () => {
  const list = ofKind('task').filter(t => t.status === 'waiting').sort((a, b) => a.created_at.localeCompare(b.created_at));
  return { title: 'En attente', html: list.length ? `<div class="list">${list.map(t => taskRow(t, { extra: `<span class="muted small">${fmtAgo(t.created_at)}</span>` })).join('')}</div>` : empty('Rien en attente', 'Ce que tu as délégué ou attends de quelqu’un apparaîtra ici.') };
};

views.someday = () => {
  const list = live().filter(i => i.status === 'someday' && (i.kind === 'task' || i.kind === 'project')).sort(byTitle);
  const act = it => `<button class="link" data-act="activate" data-id="${it.id}">Activer</button>`;
  return {
    title: 'Un jour / peut-être',
    html: list.length ? `<div class="list">${list.map(it => it.kind === 'task' ? taskRow(it, { extra: act(it) }) : `<div class="row-wrap">${projectRow(it)}${act(it)}</div>`).join('')}</div>` : empty('Liste vide', 'Les envies et idées « plus tard » arriveront ici.')
  };
};

// Récap d'activité : les 7 derniers jours (tâches terminées, temps chronométré, séances) et les projets du moment
views.recap = () => {
  const t0 = today(), days = Array.from({ length: 7 }, (_, k) => addDays(t0, k - 6));
  const doneOn = d => ofKindAll('task').filter(t => t.status === 'done' && t.completed_at && ymd(new Date(t.completed_at)) === d);
  const per = days.map(d => { const ts = doneOn(d); return { d, n: ts.length, sec: ts.reduce((a, t) => a + (t.spent_sec || 0), 0), ts }; });
  const logs = ofKindAll('workout_log').filter(w => w.status !== 'trashed' && days.includes(w.scheduled_date));
  const nTasks = per.reduce((a, x) => a + x.n, 0), totalSec = per.reduce((a, x) => a + x.sec, 0);
  const byProj = {};
  per.forEach(x => x.ts.forEach(t => { const k = (t.parent_id && S.items.get(t.parent_id)?.title) || 'Sans projet'; byProj[k] = (byProj[k] || 0) + 1; }));
  const projs = Object.entries(byProj).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const late = ofKind('task').filter(t => t.status === 'active' && ((t.due_date && t.due_date < t0) || (t.scheduled_date && t.scheduled_date < t0))).length;
  const max = Math.max(1, ...per.map(x => x.n));
  const fmtSec = v => (v >= 3600 ? `${Math.floor(v / 3600)} h ${String(Math.floor(v % 3600 / 60)).padStart(2, '0')}` : `${Math.round(v / 60)} min`);
  const stat = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  const dayName = d => cap(new Intl.DateTimeFormat('fr-FR', { weekday: 'short' }).format(parseYmd(d)).replace('.', ''));
  const chart = `<div class="act-bars">${per.map(x => `<div class="act-bar ${x.d === t0 ? 'today' : ''}"><span class="act-n">${x.n || ''}</span><i style="height:${Math.round(x.n / max * 100)}%"></i><small>${dayName(x.d)}</small></div>`).join('')}</div>`;
  return {
    title: 'Récap',
    html: `<div class="muted small pad">Les 7 derniers jours, jusqu'à aujourd'hui.</div>
      <div class="ev-summary">${stat(nTasks, plural(nTasks, 'tâche faite', 'tâches faites').replace(/^\d+ /, ''))}${stat(totalSec ? fmtSec(totalSec) : '0', 'chronométrées')}${stat(logs.length, logs.length > 1 ? 'séances' : 'séance')}</div>` +
      sec('Tâches terminées par jour', chart) +
      sec('Projets les plus avancés', projs.length ? `<div class="list">${projs.map(([k, n]) => `<div class="row"><div class="row-main"><div class="row-title">${esc(k)}</div></div><span class="muted small">${plural(n, 'tâche', 'tâches')}</span></div>`).join('')}</div>` : `<div class="muted pad">Aucune tâche terminée cette semaine.</div>`) +
      (late ? sec('À surveiller', `<div class="muted pad">${plural(late, 'tâche en retard', 'tâches en retard')}. <a href="#/actions">Voir les actions</a></div>`) : '')
  };
};

views.logbook = () => {
  const list = live().filter(i => i.status === 'done' && i.completed_at && (i.kind === 'task' || i.kind === 'project')).sort((a, b) => b.completed_at.localeCompare(a.completed_at)).slice(0, 150);
  const groups = new Map();
  for (const it of list) { const d = ymd(new Date(it.completed_at)); if (!groups.has(d)) groups.set(d, []); groups.get(d).push(it); }
  const html = [...groups].map(([d, its]) => sec(cap(fmtDate(d)), its.map(it => it.kind === 'project' ? projectRow(it) : taskRow(it)).join(''))).join('');
  return { title: 'Terminé', html: html || empty('Rien de terminé pour l’instant') };
};

function timeDesc() {
  const { n, real, planned } = timeStats();
  if (!n) return 'Chronomètre une tâche estimée (éditeur > Chrono) pour comparer le réel au prévu.';
  return `${plural(n, 'tâche chronométrée', 'tâches chronométrées')} cette semaine : ${fmtDur(real)} réel pour ${fmtDur(planned)} prévu (${Math.round(real / planned * 100)} %).`;
}
views.review = () => {
  const r = S.ui.review;
  const noNext = projectsBy('active').filter(p => !hasNextAction(p));
  const clar = projectsBy('clarify');
  const dueReview = ofKind('project').filter(p => p.review_date && p.review_date <= today() && p.status !== 'done');
  const waitingN = ofKind('task').filter(t => t.status === 'waiting').length;
  const someN = live().filter(i => i.status === 'someday').length;
  const lateN = ofKind('task').filter(t => t.status === 'active' && ((t.scheduled_date && t.scheduled_date < today()) || (t.due_date && t.due_date < today()))).length;
  const step = (k, title, desc) => `<div class="step ${r.has(k) ? 'ok' : ''}"><button class="check" data-act="review-check" data-v="${k}" aria-label="Valider"></button><div class="row-main"><div class="row-title">${title}</div><div class="step-desc">${desc}</div></div></div>`;
  const steps = [
    step('collect', 'Rassembler', 'Notes papier, mails, messages, idées en tête : tout dans l’Inbox.'),
    step('inbox', 'Vider l’Inbox', `${plural(inboxItems().length, 'élément', 'éléments')} à trier. <a href="#/clarify">Trier</a>`),
    step('late', 'Retards et échéances', `${plural(lateN, 'tâche', 'tâches')} en retard ou échue(s). <a href="#/today">Voir</a>`),
    step('time', 'Temps réel', timeDesc()),
    ...fromModules('reviewStep').map(s => step(s.key, s.title, s.desc)),
    step('calendar', 'Calendrier', 'Revois la semaine passée et les 2 semaines à venir : quelque chose à préparer ?'),
    step('actions', 'Prochaines actions', 'Coche ce qui est fait, supprime ce qui n’a plus de sens. <a href="#/actions">Voir</a>'),
    step('projects', 'Projets', [
      noNext.length ? `Sans prochaine action : ${noNext.map(p => `<a href="#/project/${p.id}">${esc(p.title)}</a>`).join(', ')}` : 'Chaque projet actif a une prochaine action.',
      clar.length ? `À clarifier : ${clar.map(p => `<a href="#/project/${p.id}">${esc(p.title)}</a>`).join(', ')}` : '',
      dueReview.length ? `Date de revue atteinte : ${dueReview.map(p => `<a href="#/project/${p.id}">${esc(p.title)}</a>`).join(', ')}` : ''
    ].filter(Boolean).join('<br>')),
    step('waiting', 'En attente', `${waitingN} élément(s). Faut-il relancer quelqu’un ? <a href="#/waiting">Voir</a>`),
    step('someday', 'Un jour / peut-être', `${someN} élément(s). Quelque chose à activer ? <a href="#/someday">Voir</a>`),
    step('ideas', 'Nouvelles idées', 'Une dernière minute pour capturer ce qui te vient.')
  ].join('');
  const last = S.prefs.lastReview ? `Dernière revue : ${fmtDate(S.prefs.lastReview).toLowerCase()}` : 'Première revue';
  return { title: 'Revue hebdo', html: `<div class="muted small pad">${last}</div><div class="list">${steps}</div><button class="btn primary block" data-act="review-done">Revue terminée</button>` };
};

views.evening = () => {
  const t0 = today();
  const open = ofKind('task').filter(t => (t.status === 'active' || t.status === 'waiting') && t.scheduled_date && t.scheduled_date <= t0)
    .sort((a, b) => (a.focus || 9) - (b.focus || 9) || a.scheduled_date.localeCompare(b.scheduled_date) || (a.day_order ?? 1e15) - (b.day_order ?? 1e15));
  const doneToday = ofKind('task').filter(t => t.status === 'done' && t.completed_at && ymd(new Date(t.completed_at)) === t0);
  const top = topOf(t0);
  const inboxN = inboxItems().length;
  const card = t => `<div class="ev-card">${taskRow(t, { showSched: t.scheduled_date < t0 })}
    <div class="ev-actions">
      <button class="chip" data-act="ev" data-v="done" data-id="${t.id}">Fait</button>
      <button class="chip" data-act="ev" data-v="tomorrow" data-id="${t.id}">Demain</button>
      <button class="chip" data-act="ev" data-v="next" data-id="${t.id}">Sans date</button>
      <button class="chip" data-act="ev" data-v="waiting" data-id="${t.id}">En attente</button>
      <input type="date" class="ev-date" data-evdate="${t.id}" min="${addDays(t0, 1)}" aria-label="Autre date">
    </div></div>`;
  let html = `<div class="ev-summary"><div><b>${doneToday.length}</b><span>faite${doneToday.length > 1 ? 's' : ''}</span></div>
      <div><b>${top.filter(t => t.status === 'done').length}/${top.length || 0}</b><span>Top 3</span></div>
      <div><b>${open.length}</b><span>restante${open.length > 1 ? 's' : ''}</span></div></div>`;
  html += sec('1. Ce qui reste', open.length ? open.map(card).join('') + (open.length > 1 ? `<button class="btn block" data-act="ev-all">Tout reporter à demain</button>` : '')
    : '<div class="muted pad">Tout est traité ✓</div>');
  html += sec('2. Inbox', inboxN ? `<a class="btn block" href="#/clarify">Trier ${plural(inboxN, 'élément', 'éléments')}</a>` : '<div class="muted pad">Inbox vide ✓</div>');
  html += sec('3. Demain', `<div class="muted pad small">${plural(ofKind('task').filter(t => t.scheduled_date === addDays(t0, 1) && t.status === 'active').length, 'tâche prévue', 'tâches prévues')}. Choisis ton Top 3 dès maintenant pour démarrer vite.</div>
    <button class="btn block" data-act="plan-tomorrow">Préparer demain</button>`);
  html += fromModules('eveningHtml').join('');
  html += `<button class="btn primary block" data-act="evening-done">Revue du soir terminée</button>`;
  return { title: 'Revue du soir', html };
};
