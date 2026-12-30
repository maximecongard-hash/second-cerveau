import { VERSION, SCHEMA_VERSION, CFG, sb } from './config.js';
import { $, esc, I, empty, sec, fRow, today, nowIso, plain, ICONS, iconChoice, setIcon, logo, switchBtn } from './util.js';
import { S, live, savePrefs, patch, persist, isMine, resetLocal, persistNow } from './store.js';
import { sync, syncClass, syncLine, dropStuck, checkInstall, schemaBehind, SCHEMA_MSG } from './sync.js';
import { hydrateImages } from './images.js';
import { pushSettings, pushState } from './push.js';
import { accountForms, usersSettings, isAdmin } from './users.js';
import { VIEWS, ACTS, FORMS, moduleOrder, enabledModules, getModule, kindOwner, fromModules } from './modules.js';
import { queueRender, render, toast } from './ui.js';
import { seriousness, sceneDirty, decorId } from './scene.js';
import { DECORS } from './decors.js';
import { iphoneBody } from './iphone.js';

// ---------------------------------------------------------------------------
// Vues communes à tous les modules
// ---------------------------------------------------------------------------
function genericRow(it) {
  return `<div class="row" data-act="edit" data-id="${it.id}"><div class="row-main"><div class="row-title">${esc(it.title) || '<i>Sans titre</i>'}</div></div></div>`;
}
function searchResults() {
  const q = S.ui.search.trim().toLowerCase();
  if (!q) return '<div class="muted pad">Tape pour chercher partout.</div>';
  const res = live()
    .filter(i => kindOwner(i.kind)?.searchable?.(i) !== false)
    .filter(i => (i.title + ' ' + i.body + ' ' + (i.tags || []).join(' ') + ' ' + (i.url || '') + ' ' + (i.meta?.author || '')).toLowerCase().includes(q))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 80);
  return res.length ? res.map(i => (kindOwner(i.kind)?.row || genericRow)(i)).join('') : empty('Aucun résultat');
}
VIEWS.search = () => ({
  title: 'Recherche',
  html: `<input id="search-q" class="search" type="search" placeholder="Tâches, projets, notes…" value="${esc(S.ui.search)}" data-live="search" autocomplete="off">
    <div id="search-results" class="list">${searchResults()}</div>`
});

// ---------------------------------------------------------------------------
// Réglages, présentés comme ceux de l'iPhone : un accueil (#/settings), une page par groupe (#/settings/<groupe>).
// Le contenu d'une page n'est calculé que lorsqu'elle est ouverte.
// ---------------------------------------------------------------------------
const note = html => `<div class="muted small pad">${html}</div>`;
const line = (label, right = '', detail = '') => `<div class="kv"><span class="row-main"><span class="row-title">${label}</span>${detail ? `<span class="muted small">${detail}</span>` : ''}</span>${right}</div>`;
const actRow = (act, label, cls = '') => `<button class="set-act ${cls}" data-act="${act}">${label}</button>`;
const box = html => `<div class="set-group">${html}</div>`;

function accountBody() {
  return box(accountForms()) +
    box(line(esc(S.user.email), `<span class="sync ${syncClass()}"></span>`, `<span class="sync-line">${esc(syncLine())}</span>`) + actRow('sync-now', 'Synchroniser maintenant')) +
    box(actRow('logout', 'Se déconnecter', 'danger'));
}

// Activation et ordre des modules
function modulesBody() {
  const list = moduleOrder();
  return box(list.map((x, i) => {
      const m = getModule(x.id);
      return `<div class="row mod-row ${x.on ? '' : 'off'}">
      <div class="row-icon mod-icon">${m.icon}</div>
      <div class="row-main"><div class="row-title">${esc(m.label)}</div>
        ${x.on ? '' : `<div class="muted small">${esc(m.description || '')}</div>`}</div>
      <div class="reorder">
        <button class="icon-btn" data-act="mod-move" data-v="${m.id}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Monter">${I.up}</button>
        <button class="icon-btn" data-act="mod-move" data-v="${m.id}" data-dir="1" ${i === list.length - 1 ? 'disabled' : ''} aria-label="Descendre">${I.down}</button>
      </div>
      ${switchBtn(x.on, 'mod-toggle', 'Activer ' + m.label, m.id)}
    </div>`;
    }).join('')) + note('Les flèches changent l’ordre dans la barre latérale ; le premier module s’ouvre au lancement. Désactiver un module masque ses écrans, sans effacer ses données.');
}

const notifBody = () => pushSettings() + fromModules('notifSettings').join('');

// Données
const trashed = () => [...S.items.values()]
  .filter(i => i.status === 'trashed' && isMine(i) && (i.title || i.body || i.image_path || i.url))
  .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
function storageLine() {
  let chars = 0;
  try { for (let i = 0; i < localStorage.length; i++) chars += (localStorage.getItem(localStorage.key(i)) || '').length; } catch { /* stockage indisponible */ }
  const ko = Math.round(chars * 2 / 1024); // UTF-16 : deux octets par caractère
  return `${ko < 1024 ? ko + ' Ko' : (ko / 1024).toFixed(1).replace('.', ',') + ' Mo'} sur environ 5 Mo`;
}
function dataBody() {
  const trash = trashed(), shown = trash.slice(0, 30);
  const kindOf = i => kindOwner(i.kind)?.kindLabel?.[i.kind] || '';
  const stuck = [...S.stuck].map(([id, why]) => `<div class="kv"><span class="row-main"><span class="row-title">${esc(S.items.get(id)?.title || 'Sans titre')}</span><span class="err small">${esc(why)}</span></span><button class="btn" data-act="stuck-drop" data-v="${id}">Reprendre la version du serveur</button></div>`).join('');
  return (stuck ? sec('Non envoyés', `<div class="muted small pad">La base refuse ces éléments. Le reste se synchronise normalement.</div>${stuck}${actRow('sync-now', 'Réessayer')}`) : '') +
    sec('Corbeille', `<div class="muted small pad">Les éléments supprimés sont gardés 30 jours, puis effacés.</div>
      ${shown.map(i => `<div class="kv trash-row"><span class="row-main"><span class="row-title">${esc(i.title || plain(i.body).slice(0, 60)) || '<i>Sans titre</i>'}</span><span class="muted small">${esc(kindOf(i))}</span></span><button class="btn" data-act="trash-restore" data-v="${i.id}">Restaurer</button></div>`).join('') || '<div class="muted pad">Corbeille vide.</div>'}
      ${trash.length > shown.length ? line(`<span class="muted">Et ${trash.length - shown.length} de plus.</span>`) : ''}
      ${trash.length ? actRow('trash-empty', 'Vider la corbeille', 'danger') : ''}`) +
    sec('Sur cet appareil', `${S.ui.storageFull ? '<div class="err pad">Stockage plein : tes derniers changements ne sont pas gardés hors ligne. Reste en ligne le temps de synchroniser, puis vide la corbeille.</div>' : ''}
      <div class="kv"><span>Espace utilisé</span><span class="muted">${storageLine()}</span></div>
      <div class="kv"><span>Version</span><span class="muted">${VERSION}</span></div>
      ${actRow('export', 'Exporter (JSON)')}`);
}

// Installation (administrateur) : l'état de chaque pièce et quoi faire si elle manque
async function pingFunction() {
  let state;
  try {
    const res = await fetch(`${CFG.url}/functions/v1/brain/ping`, { signal: AbortSignal.timeout(15000) });
    state = res.status === 200 ? 'ok' : res.status === 401 ? 'jwt' : 'absent';
  } catch { state = 'unreachable'; }
  S.ui.fnState = state;
  queueRender();
}
const check = (state, title, detail) => `<div class="check-row ${state}"><span class="check-dot"></span><div><div class="row-title">${title}</div><div class="muted small">${detail}</div></div></div>`;
function installBody() {
  if (S.ui.fnState === undefined) { S.ui.fnState = null; pingFunction(); }
  const st = S.ui.install;
  const fn = {
    ok: ['ok', 'Déployée et accessible.'],
    jwt: ['todo', 'Déployée, mais « Verify JWT » est activé : désactive-le dans Supabase > Edge Functions > brain > Details.'],
    absent: ['todo', 'Introuvable : crée la fonction brain avec supabase/functions/brain/index.ts (README, Installer, étape 5).'],
    unreachable: ['todo', 'Injoignable : fonction absente, « Verify JWT » activé, ou réseau coupé (README, Installer, étape 5).']
  }[S.ui.fnState] || ['', 'Vérification…'];
  const unknown = ['', 'Vérifié à la prochaine synchro.'];
  const row = (cond, ok, todo) => (!st ? unknown : cond ? ['ok', ok] : ['todo', todo]);
  const base = row(st?.schema >= SCHEMA_VERSION, `À jour (schéma ${st?.schema}).`, 'Recolle supabase/schema.sql dans Supabase > SQL Editor.');
  const cron = row(st?.cron && st?.url, 'Passage chaque minute.', 'Active pg_cron et pg_net dans Supabase > Database > Extensions, puis recolle supabase/schema.sql.');
  const vapid = row(st?.vapid, 'Clés créées.', 'Créées au premier passage des rappels : attends une minute une fois la fonction déployée.');
  const purge = row(st?.purge, 'Corbeille vidée chaque nuit après 30 jours.', 'Active pg_cron, puis recolle supabase/schema.sql.');
  return check(base[0], 'Base de données', base[1]) + check(fn[0], 'Fonction brain', fn[1]) + check(cron[0], 'Rappels', cron[1]) +
    check(vapid[0], 'Notifications', vapid[1]) + check(purge[0], 'Nettoyage', purge[1]) +
    actRow('install-check', 'Vérifier à nouveau');
}

function installLabel() {
  const st = S.ui.install;
  if (schemaBehind()) return 'À mettre à jour';
  if (!st) return '';
  return st.cron && st.url && st.vapid && st.purge && (S.ui.fnState || 'ok') === 'ok' ? '<span class="set-ok"></span>En ordre' : 'À regarder';
}
// Groupes de l'accueil. Une page : [icône, couleur (--cover-N), titre, valeur affichée à droite, contenu]
// Sans contenu, la ligne lance l'action donnée ensuite ; elle ne s'affiche que sur grand écran
function settingsGroups() {
  const admin = isAdmin(), trash = trashed().length;
  const mods = enabledModules().filter(m => m.settings).map(m => ['mod-' + m.id, [m.icon, m.tint || 6, m.label, () => esc(m.settingsMeta?.() || ''), m.settings]]);
  return [
    [['account', [I.user, 1, 'Compte', () => `<span class="sync ${syncClass()}"></span>${{ ok: 'À jour', busy: 'En cours', off: 'Hors ligne', err: 'À regarder' }[syncClass()]}`, accountBody]],
      admin && ['users', [I.users, 5, 'Utilisateurs', () => Object.keys(S.people).length, usersSettings]]],
    [['modules', [I.grid, 1, 'Modules', () => { const n = enabledModules().length; return `${n} actif${n > 1 ? 's' : ''}`; }, modulesBody]], ...mods],
    [['iphone', [I.phone, 6, 'iPhone', () => 'Raccourcis, widget', iphoneBody]],
      ['keys', [I.keyboard, 7, 'Raccourcis clavier', () => 'Touche ?', null, 'keys-help']],
      ['icon', [I.image, 5, 'Icône', () => iconChoice().label, iconSettings]]],
    [['data', [I.save, 6, 'Données', () => (S.stuck.size ? `Non envoyés : ${S.stuck.size}` : trash ? `Corbeille : ${trash}` : ''), dataBody]],
      admin && ['install', [I.checkCircle, 3, 'Installation', installLabel, installBody]]]
  ].map(g => g.filter(Boolean));
}
const PUSH_LABEL = { on: 'Activées', off: 'Désactivées', denied: 'Refusées', none: 'Indisponibles' };
// Raccourcis du haut : fond d'écran, notifications, puis ceux des modules (settingsTile)
function settingsTiles() {
  const off = S.prefs.scene === 'off', push = pushState();
  const tile = ({ icon, label, value, on, act, href }) => {
    const inner = `${icon}<span><b>${label}</b><small>${value}</small></span>`;
    return act ? `<button class="set-tile ${on ? 'on' : ''}" data-act="${act}" role="switch" aria-checked="${!!on}">${inner}</button>` : `<a class="set-tile" href="${href}">${inner}</a>`;
  };
  return `<div class="set-tiles">
    <a class="set-tile hero ${off ? 'off' : ''}" href="#/settings/scene">${off ? I.image : '<canvas data-decor aria-hidden="true"></canvas>'}<span><b>${off ? 'Sans fond' : DECORS[decorId()].nom}</b><small>Fond d’écran · ta semaine ${seriousness().score} / 100</small></span></a>
    ${[{ icon: I.bell, label: 'Notifications', value: PUSH_LABEL[push], on: push === 'on', href: '#/settings/notif' }, ...fromModules('settingsTile')].map(tile).join('')}
  </div>`;
}
VIEWS.settings = arg => {
  const groups = settingsGroups();
  // Notifications n'a pas de ligne dans la liste : elle s'ouvre par le raccourci du haut
  const pages = new Map([...groups.flat(), ['notif', [I.bell, 2, 'Notifications', () => PUSH_LABEL[pushState()], notifBody]]]);
  const page = arg === 'scene' ? [null, 0, 'Fond d’écran', null, sceneBody] : pages.get(arg);
  if (page?.[4]) return { title: page[2], back: ['#/settings', 'Réglages'], html: `<div class="set-page">${page[4]()}</div>` };
  const row = ([id, [icon, tint, title, value, , act]]) => `<${act ? `button class="set-row wide" data-act="${act}"` : `a class="set-row" href="#/settings/${id}"`}><span class="set-icon" style="background:var(--cover-${tint})">${icon}</span><span class="set-label">${esc(title)}</span><span class="set-value">${value()}</span><span class="chev">${I.right}</span></${act ? 'button' : 'a'}>`;
  return {
    title: 'Réglages',
    html: `${schemaBehind() ? `<a class="banner soft" href="#/settings/install">${esc(SCHEMA_MSG)}</a>` : ''}${settingsTiles()}${groups.map(g => `<nav class="set-list">${g.map(row).join('')}</nav>`).join('')}`
  };
};
// Fond d'écran : le décor suit le score de sérieux des 7 derniers jours (js/core/scene.js)
const SCENE_SHORT = { anim: 'Animé', still: 'Fixe', off: 'Sans fond' };
function sceneBody() {
  const cur = S.prefs.scene || 'anim', id = decorId(), { score, parts } = seriousness();
  const word = DECORS[id].mots[score >= 75 ? 0 : score >= 50 ? 1 : score >= 25 ? 2 : 3];
  const opts = (list, on, label) => list.map(k => `<option value="${k}" ${k === on ? 'selected' : ''}>${label(k)}</option>`).join('');
  const decors = (label, ok) => `<optgroup label="${label}">${opts(Object.keys(DECORS).filter(k => ok(DECORS[k])), id, k => DECORS[k].nom)}</optgroup>`;
  return box(`${cur === 'off' ? '' : `<div class="set-scene"><canvas data-decor aria-hidden="true"></canvas></div>
      ${fRow('Décor', `<select data-change="decor-set" aria-label="Décor">${decors('Fonds dessinés', d => !d.trois && !d.uni)}${decors('Couleurs seules', d => d.uni)}${decors('Fonds 3D', d => d.trois)}</select>`)}`}
      ${fRow('Affichage', `<select data-change="scene-set" aria-label="Affichage">${opts(Object.keys(SCENE_SHORT), cur, k => SCENE_SHORT[k])}</select>`)}`) +
    box(line('Ta semaine', `<span class="muted">${score} / 100</span>`) + parts.map(p => line(p.label, `<span class="muted">${p.v}</span>`, esc(p.detail))).join('')) +
    note(`${word} Le décor s’embellit quand tu termines tes tâches, tiens tes échéances et fais tes séances de sport (objectif : 3 par semaine si rien n’est prévu). Calculé sur les 7 derniers jours.`);
}
// iOS lit l'icône au moment de « Sur l'écran d'accueil » puis la fige
function iconSettings() {
  const cur = iconChoice().id;
  const installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  return `<div class="icon-pick">${ICONS.map(i => `<button class="icon-opt ${i.id === cur ? 'on' : ''}" data-act="icon-set" data-v="${i.id}" aria-pressed="${i.id === cur}"><img src="${i.touch}" alt="" width="60" height="60"><span>${i.label}</span></button>`).join('')}</div>
    <div class="muted small pad">${installed
      ? 'L’icône est fixée à l’ajout sur l’écran d’accueil. Pour en changer : choisis-la ici, supprime l’app de l’écran d’accueil, puis ajoute-la à nouveau depuis Safari. Tes données restent synchronisées.'
      : 'Choisis l’icône avant de faire Partager > Sur l’écran d’accueil dans Safari.'}</div>`;
}
export function viewLogin(msg = '') {
  return `<div class="login">
    <div class="login-logo"><img src="${iconChoice().touch}" alt=""></div>
    <h1>${logo()}</h1>
    <p class="muted">Capture. Trie. Planifie.</p>
    <form data-form="login">
      <input type="email" id="login-email" autocomplete="username" placeholder="Email" required>
      <input type="password" id="login-pass" autocomplete="current-password" placeholder="Mot de passe" required>
      <button class="btn primary block" type="submit">Se connecter</button>
      <p class="err" id="login-err">${esc(msg)}</p>
    </form>
  </div>`;
}

function exportJSON() {
  const blob = new Blob([JSON.stringify({ exported_at: nowIso(), prefs: S.prefs, items: [...S.items.values()] }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `second-cerveau-${today()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function liveSearch(value) {
  S.ui.search = value;
  $('#search-results').innerHTML = searchResults();
  hydrateImages($('#search-results'));
}

// ---------------------------------------------------------------------------
// Actions communes
// ---------------------------------------------------------------------------
function saveModules(list) {
  S.prefs.modules = list;
  savePrefs();
}
Object.assign(ACTS, {
  'mod-toggle': el => {
    const list = moduleOrder();
    const x = list.find(m => m.id === el.dataset.v);
    if (x.on && list.filter(m => m.on).length === 1) { toast('Garde au moins un module actif'); return; }
    x.on = !x.on;
    saveModules(list);
  },
  'mod-move': el => {
    const list = moduleOrder();
    const i = list.findIndex(m => m.id === el.dataset.v), j = i + +el.dataset.dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    saveModules(list);
  },
  // demande explicite : tout relire, sans attendre la prochaine relecture complète
  'sync-now': async () => { S.lastError = null; S.stuck.clear(); S.lastFullRead = null; render(); await sync(); render(); },
  'stuck-drop': el => dropStuck(el.dataset.v),
  'trash-restore': el => { patch(el.dataset.v, { status: 'active' }); toast('Restauré'); },
  'trash-empty': async () => {
    const ids = trashed().map(i => i.id);
    if (!ids.length || !confirm(`Effacer définitivement ${ids.length} élément${ids.length > 1 ? 's' : ''} ? Impossible à annuler.`)) return;
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await sb.from('items').delete().in('id', ids.slice(i, i + 100));
      if (error) { toast('Erreur : ' + error.message); return; }
    }
    for (const id of ids) { S.items.delete(id); S.dirty.delete(id); S.stuck.delete(id); }
    persist();
    render();
    toast('Corbeille vidée');
  },
  'install-check': async () => {
    S.ui.fnState = undefined; S.ui.install = null;
    render();
    await checkInstall();
    render();
  },
  logout: async () => {
    if ((S.dirty.size || S.prefsDirty) && !confirm('Des modifications ne sont pas encore synchronisées et seront perdues. Se déconnecter quand même ?')) return;
    // cet appareil seulement : les autres restent connectés
    const { error } = await sb.auth.signOut({ scope: 'local' });
    if (error) { toast('Déconnexion impossible hors ligne : réessaie avec du réseau'); return; }
    resetLocal(); S.uid = null; S.email = null; persistNow();
    location.reload(); // repart d'un état d'affichage vierge
  },
  'scene-set': el => { S.prefs.scene = el.value; sceneDirty(); savePrefs(); },
  'decor-set': el => { S.prefs.decor = el.value; savePrefs(); },
  'icon-set': el => { setIcon(el.dataset.v); render(); toast('Icône choisie'); },
  export: () => exportJSON()
});

Object.assign(FORMS, {
  login: async f => {
    const err = $('#login-err');
    err.textContent = '';
    const btn = f.querySelector('button'); btn.disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email: $('#login-email').value.trim(), password: $('#login-pass').value });
    btn.disabled = false;
    if (error) err.textContent = error.message === 'Invalid login credentials' ? 'Email ou mot de passe incorrect.' : error.message;
  }
});
