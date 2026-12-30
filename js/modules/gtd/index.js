import { esc, I, sec, today, switchBtn } from '../../core/util.js';
import { S, newItem, saveItem, touchPrefs } from '../../core/store.js';
import { registerModule } from '../../core/modules.js';
import { queueRender, route } from '../../core/ui.js';
import { unseenAssigned, unseenShared } from '../../core/share.js';
import { refreshEndAt, fmtClock, spentSec, DEFAULT_AREAS, inboxItems, areas, migrateAreas } from './model.js';
import { anyRow } from './rows.js';
import { views } from './views.js';
import { isWide, projColor } from './home.js';
import { projIcon } from './look.js';
import { editorHTML, setField } from './sheets.js';
import { acts, forms, fab, onChange, onInput, newWork } from './actions.js';

// ---------------------------------------------------------------------------
// Module « Organisation » : le GTD d'origine (inbox, aujourd'hui, actions, projets)
// Les notes et signets vivent dans le module Notes (js/modules/notes)
// ---------------------------------------------------------------------------
function settings() {
  return sec('Contextes', `<div class="chips wrap">${S.prefs.contexts.map(c => `<span class="chip on">${esc(c)}<button class="x" data-act="ctx-del" data-v="${esc(c)}" aria-label="Retirer">×</button></span>`).join('')}</div>
      <form class="inline-add" data-form="ctx-add"><input id="ctx-add" placeholder="+ Nouveau contexte (ex. @voiture)" autocomplete="off"></form>`) +
    sec('Domaines de vie', areas().map(a => `<div class="row" data-act="edit" data-id="${a.id}"><div class="row-main"><div class="row-title">${esc(a.title)}</div></div><span class="chev">${I.right}</span></div>`).join('') +
      `<form class="inline-add" data-form="area-add"><input id="area-add" placeholder="+ Nouveau domaine" autocomplete="off"></form>`);
}

const notifSettings = () => `<div class="kv"><span class="row-main"><span class="row-title">Fin de créneau</span><span class="muted small">Une notification quand le créneau d’une tâche (heure + durée) se termine.</span></span>${switchBtn(S.prefs.endNotify, 'end-notify', 'Notification de fin de créneau')}</div>`;

// Premier lancement : domaines par défaut ; anciens comptes : migration des domaines
function afterSync() {
  let changed = false;
  if (!S.prefs.seeded) {
    if (!areas().length) DEFAULT_AREAS.forEach(t => saveItem(newItem({ kind: 'area', title: t }), { render: false }));
    S.prefs.seeded = true;
    S.prefs.areasV2 = true;
    touchPrefs();
    changed = true;
  }
  if (!S.prefs.areasV2) {
    migrateAreas();
    S.prefs.areasV2 = true;
    touchPrefs();
    changed = true;
  }
  // fin de créneau : l'instant de fin suit la date, l'heure, la durée et le réglage
  refreshEndAt();
  return changed;
}

// Chronomètres affichés (lignes et éditeur) : mis à jour chaque seconde
setInterval(() => {
  for (const el of document.querySelectorAll('[data-timer]')) {
    const t = S.items.get(el.dataset.timer);
    if (t) el.textContent = fmtClock(spentSec(t));
  }
}, 1000);

// Une ou deux colonnes : on redessine seulement quand la largeur change de camp
let wide = isWide();
addEventListener('resize', () => { if (wide !== isWide()) { wide = !wide; queueRender(); } });

registerModule({
  id: 'gtd',
  label: 'Organisation',
  icon: I.checkCircle,
  description: 'Inbox, journée, prochaines actions et projets (méthode GTD).',
  defaultOn: true,
  home: 'today',
  // une seule page d'accueil : tout le reste s'ouvre depuis elle
  tabs: [['today', 'Organisation', I.checkCircle]],
  kinds: ['inbox', 'task', 'project', 'area', 'section', 'plog', 'work'],
  schedulable: ['work'],
  endNotify: ['work'],
  createKinds: ['work'],
  createAt: (kind, day, time) => newWork({ day, time }),
  kindLabel: { inbox: 'Inbox', task: 'Tâche', project: 'Projet', area: 'Domaine', section: 'Section', plog: 'Frise', work: 'Travail sur un projet' },
  views, acts, forms, fab,
  // touche N ; pendant un tri, les choix en cours ne sont pas remplacés
  quickAdd: () => (route().name === 'clarify' ? false : fab('capture')),
  prefs: {
    contexts: ['@maison', '@bureau', '@ordi', '@tél', '@courses', '@dehors'],
    lastReview: null,
    lastEvening: null,
    seeded: false,
    areasV2: false,
    endNotify: true
  },
  ui: { day: today(), reorder: false, review: new Set() },
  badge: () => inboxItems().length + unseenAssigned().length + unseenShared().length,
  menu: () => [
    ['#/evening', 'Revue du soir'],
    ['#/projects', 'Tous les projets'],
    ['#/review', 'Revue hebdo'],
    ['#/recap', 'Récap d’activité'],
    ['#/logbook', 'Terminé']
  ],
  editor: editorHTML,
  ownTrash: ['task'],
  setField,
  row: anyRow,
  colorOf: projColor,
  iconOf: projIcon,
  searchable: it => !['area', 'section', 'plog', 'work'].includes(it.kind),
  settings,
  tint: 1,
  notifSettings,
  afterSync,
  onChange,
  onInput,
  onResume: () => { if (S.ui.day < today()) { S.ui.day = today(); queueRender(); } }
});
