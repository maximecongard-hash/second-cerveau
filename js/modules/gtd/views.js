import { esc, empty, sec, today, ymd, parseYmd, addDays, cap, plural, fmtDate, fmtDur } from '../../core/util.js';
import { S, live, ofKind, ofKindAll } from '../../core/store.js';
import { fromModules } from '../../core/modules.js';
import { inboxItems, areas, projectsBy, hasNextAction, topOf, timeStats } from './model.js';
import { clarifyView } from './trier.js';
import { projectView, projectList } from './project.js';
import { homeView, lookView, todoView, datedView, waitingView, somedayView, looseView, page } from './home.js';
import { taskRow, projectRow } from './rows.js';
import { itemRow } from '../../core/links.js';
import { sharedWithMe, received } from '../../core/share.js';

// ---------------------------------------------------------------------------
// Vues GTD (adresses inchangées : #/inbox, #/today, #/project/<id>…)
// ---------------------------------------------------------------------------
export const views = {};

views.today = homeView;
views.inbox = lookView;
views.actions = todoView;
views.dated = datedView;
views.waiting = waitingView;
views.someday = somedayView;
views.loose = looseView;
views.clarify = clarifyView;

views.projects = () => {
  const act = projectsBy('active');
  const groups = areas().map(a => [a, act.filter(p => p.parent_id === a.id)]).filter(([, ps]) => ps.length);
  const orphan = act.filter(p => !p.parent_id || !S.items.get(p.parent_id) || S.items.get(p.parent_id).kind !== 'area' || S.items.get(p.parent_id).status === 'trashed');
  const clar = projectsBy('clarify');
  const group = (title, ps) => `<section class="pgroup"><h2>${title}</h2>${projectList(ps)}</section>`;
  let html = clar.length ? group('À clarifier', clar) : '';
  html += groups.map(([a, ps]) => group(esc(a.title), ps)).join('');
  if (orphan.length) html += group(groups.length ? 'Sans domaine' : 'Projets actifs', orphan);
  // projets reçus (partagés directement, ou par un domaine) et autres éléments partagés directement avec moi
  const shared = [...new Set([...received('project').filter(p => p.status !== 'done'), ...sharedWithMe().filter(i => !['task', 'note', 'bookmark', 'book'].includes(i.kind))])];
  const sharedP = shared.filter(i => i.kind === 'project'), others = shared.filter(i => i.kind !== 'project');
  if (sharedP.length) html += group('Partagés avec moi', sharedP);
  if (others.length) html += sec(sharedP.length ? 'Autres éléments partagés' : 'Partagés avec moi', others.map(itemRow).join(''));
  if (!act.length && !clar.length && !shared.length) html += empty('Aucun projet actif', 'Un projet = tout résultat qui demande plus d’une action.');
  const some = projectsBy('someday'), done = projectsBy('done');
  if (some.length) html += `<details class="done-sec"><summary>Un jour / peut-être (${some.length})</summary>${projectList(some)}</details>`;
  if (done.length) html += `<details class="done-sec"><summary>Terminés (${done.length})</summary>${projectList(done)}</details>`;
  return page('Tous les projets', html, { fab: ['project', 'Nouveau projet'] });
};

views.project = projectView;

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
    title: 'Récap', compact: true, up: '#/today',
    html: `<div class="muted small pad">Les 7 derniers jours, jusqu'à aujourd'hui.</div>
      <div class="ev-summary">${stat(nTasks, plural(nTasks, 'tâche faite', 'tâches faites').replace(/^\d+ /, ''))}${stat(totalSec ? fmtSec(totalSec) : '0', 'chronométrées')}${stat(logs.length, logs.length > 1 ? 'séances' : 'séance')}</div>` +
      sec('Tâches terminées par jour', chart) +
      sec('Projets les plus avancés', projs.length ? `<div class="list">${projs.map(([k, n]) => `<div class="row"><div class="row-main"><div class="row-title">${esc(k)}</div></div><span class="muted small">${plural(n, 'tâche', 'tâches')}</span></div>`).join('')}</div>` : `<div class="muted pad">Aucune tâche terminée cette semaine.</div>`) +
      (late ? sec('À surveiller', `<div class="muted pad">${plural(late, 'tâche en retard', 'tâches en retard')}. <a href="#/today">Voir</a></div>`) : '')
  };
};

views.logbook = () => {
  const list = live().filter(i => i.status === 'done' && i.completed_at && (i.kind === 'task' || i.kind === 'project')).sort((a, b) => b.completed_at.localeCompare(a.completed_at)).slice(0, 150);
  const groups = new Map();
  for (const it of list) { const d = ymd(new Date(it.completed_at)); if (!groups.has(d)) groups.set(d, []); groups.get(d).push(it); }
  const html = [...groups].map(([d, its]) => sec(cap(fmtDate(d)), its.map(it => it.kind === 'project' ? projectRow(it) : taskRow(it)).join(''))).join('');
  return { title: 'Terminé', compact: true, up: '#/today', html: html || empty('Rien de terminé pour l’instant') };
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
    step('collect', 'Rassembler', 'Notes papier, mails, messages, idées en tête : tout dans « À regarder ».'),
    step('inbox', 'Vider « À regarder »', `${plural(inboxItems().length, 'élément', 'éléments')} à trier. <a href="#/clarify">Trier</a>`),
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
  return { title: 'Revue hebdo', compact: true, up: '#/today', html: `<div class="muted small pad">${last}</div><div class="list">${steps}</div><button class="btn primary block" data-act="review-done">Revue terminée</button>` };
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
  html += sec('2. À regarder', inboxN ? `<a class="btn block" href="#/clarify">Trier ${plural(inboxN, 'élément', 'éléments')}</a>` : '<div class="muted pad">Rien à trier ✓</div>');
  html += sec('3. Demain', `<div class="muted pad small">${plural(ofKind('task').filter(t => t.scheduled_date === addDays(t0, 1) && t.status === 'active').length, 'tâche prévue', 'tâches prévues')}. Choisis ton Top 3 dès maintenant pour démarrer vite.</div>
    <button class="btn block" data-act="plan-tomorrow">Préparer demain</button>`);
  html += fromModules('eveningHtml').join('');
  html += `<button class="btn primary block" data-act="evening-done">Revue du soir terminée</button>`;
  return { title: 'Revue du soir', compact: true, up: '#/today', html };
};
