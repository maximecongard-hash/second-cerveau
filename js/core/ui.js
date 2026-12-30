import { $, esc, I, iconChoice, logo } from './util.js';
import { S, patch, canEdit } from './store.js';
import { syncClass, syncLabel } from './sync.js';
import { hydrateImages } from './images.js';
import { VIEWS, enabledModules, viewOwner, kindOwner, getModule, isEnabled, OPENED } from './modules.js';
import { viewLogin } from './views.js';
import { updateScene } from './scene.js';

// ---------------------------------------------------------------------------
// Routage : #/vue/argument. Les vues GTD gardent leurs adresses d'origine.
// ---------------------------------------------------------------------------
export const app = $('#app');
export function route() {
  const [name, arg] = location.hash.replace(/^#\/?/, '').split('/');
  const owner = viewOwner(name);
  if (VIEWS[name] && (!owner || isEnabled(owner))) return { name, arg };
  return { name: enabledModules()[0]?.home || 'settings', arg: undefined };
}
// Module affiché : celui de la vue, sinon le dernier ouvert (pour Recherche, Réglages…)
export function activeModule(r = route()) {
  const owner = viewOwner(r.name);
  if (owner) return owner;
  const last = getModule(S.ui.mod);
  return last && isEnabled(last) ? last : enabledModules()[0];
}

// ---------------------------------------------------------------------------
// Rendu principal
// ---------------------------------------------------------------------------
let renderQueued = false, pendingSyncRender = false, lastRouteKey = '', backTo = null; // backTo : position de l'écran quitté pour une page à retour
export function queueRender(fromSync = false) {
  if (fromSync) {
    const a = document.activeElement;
    if (a && app.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName)) { pendingSyncRender = true; return; }
  }
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; render(); });
}
export function flushPendingRender() {
  if (pendingSyncRender) { pendingSyncRender = false; setTimeout(() => queueRender(true), 50); }
}

const CORE_LINKS = [['search', 'Recherche', I.search], ['settings', 'Réglages', I.sliders]];
const badgeHtml = (n, cls) => (n ? `<b class="${cls}">${n}</b>` : '');

// Dernière page vue dans un module (le temps de la session) : on y revient depuis la barre des modules
function resume(m) {
  const path = S.ui.last[m.id]?.path;
  if (!path) return m.home;
  const [name, arg] = path.split('/');
  const status = S.items.get(arg)?.status;
  if (status === 'trashed' || (name === 'sport-live' && status === 'done')) return m.home;
  return path;
}

function sidebar(r, mod) {
  const mods = enabledModules().map(m => {
    const on = m === mod && !!viewOwner(r.name);
    const tab = m.tabOf?.[r.name] || r.name;
    const sub = m === mod && m.tabs.length > 1
      ? `<div class="side-sub">${m.tabs.map(([k, l, ic, badge]) => `<a href="#/${k}" class="${on && tab === k ? 'on' : ''}">${ic}<span>${l}</span>${badgeHtml(badge?.(), 'side-badge')}</a>`).join('')}</div>`
      : '';
    return `<a href="#/${on ? m.home : resume(m)}" class="side-mod ${on ? 'on' : ''}">${m.icon}<span>${esc(m.label)}</span>${m === mod ? '' : badgeHtml(m.badge?.(), m.alert ? 'side-badge alert' : 'side-badge')}</a>${sub}`;
  }).join('');
  const core = CORE_LINKS.map(([k, l, ic]) => `<a href="#/${k}" class="side-mod ${r.name === k ? 'on' : ''}">${ic}<span>${l}</span></a>`).join('');
  return `<aside class="side" aria-label="Modules">
      <div class="side-head"><img src="${iconChoice().touch}" alt=""><b>${logo()}</b></div>
      <div class="side-label">Modules</div>
      <nav class="side-nav">${mods}</nav>
      <nav class="side-nav side-foot">${core}</nav>
    </aside>
    <div class="side-scrim" data-act="side-close"></div>`;
}

export function render() {
  if (!S.user) { dockName = null; app.innerHTML = viewLogin(); updateScene(); return; }
  const r = route();
  const mod = activeModule(r);
  if (viewOwner(r.name)) S.ui.mod = mod.id;
  const key = r.name + '/' + (r.arg || '');
  const v = VIEWS[r.name](r.arg);
  const parent = v.up || v.back?.[0]; // page à retour : bouton à gauche (back : [adresse, libellé]) ou flèche dans l'en-tête compact (up)
  const enter = !!parent && !!lastRouteKey && key !== lastRouteKey;
  if (enter && !lastRouteKey.startsWith(parent.slice(2) + '/')) backTo = null;
  else if (enter && lastRouteKey === parent.slice(2) + '/') backTo = { key: lastRouteKey, y: window.scrollY };
  const keep = key === lastRouteKey ? window.scrollY : backTo?.key === key && lastRouteKey.startsWith(key) ? backTo.y : 0;
  const owner = viewOwner(r.name), prev = viewOwner(lastRouteKey.split('/')[0]);
  const left = prev && key !== lastRouteKey ? S.ui.last[prev.id] : null;
  if (left?.key === lastRouteKey) left.y = window.scrollY;
  const seen = owner && S.ui.last[owner.id];
  const resumed = seen && owner !== prev && seen.key === key ? seen.y : null;
  // ni le tri en cours, ni les pages ouvertes depuis les Réglages
  if (owner && !(r.name === 'clarify' && r.arg) && !v.back?.[0].startsWith('#/settings'))
    S.ui.last[owner.id] = { key, path: r.arg ? r.name + '/' + r.arg : r.name, y: resumed ?? (key === lastRouteKey ? seen?.y : 0) };
  const focusId = document.activeElement && app.contains(document.activeElement) ? document.activeElement.id : null;
  const tabs = viewOwner(r.name) && mod.tabs.length > 1 ? mod.tabs : [];
  const active = mod.tabOf?.[r.name] || r.name;
  const logoImg = app.querySelector('.side-head img'); // gardée d'un rendu à l'autre : évite le clignotement
  // rangées qui défilent de côté (data-keepx) : position gardée d'un rendu à l'autre
  const rowsX = key === lastRouteKey ? [...app.querySelectorAll('[data-keepx]')].map(e => [e.dataset.keepx, e.scrollLeft]) : [];
  // zones qui défilent dans la page (data-keepy) : position gardée, même en changeant de vue
  const rowsY = [...app.querySelectorAll('[data-keepy]')].map(e => [e.dataset.keepy, e.scrollTop]);
  app.innerHTML = `${sidebar(r, mod)}
    <div class="page ${tabs.length ? '' : 'no-tabs'} ${enter ? 'enter' : ''} ${v.dock ? 'has-dock' : ''}">
      ${v.back ? `<header class="top sub"><a class="top-back" href="${v.back[0]}">${I.left}${esc(v.back[1])}</a>${v.title ? `<h1>${esc(v.title)}</h1>` : '<span></span>'}${v.right || ''}</header>` : `<header class="top ${v.compact ? 'compact' : ''}">${v.up ? `<a class="icon-btn" href="${v.up}" aria-label="Retour">${I.left}</a>` : `<button class="icon-btn side-btn" data-act="side-open" aria-label="Modules">${I.burger}${enabledModules().some(m => m !== mod && m.alert && m.badge()) ? '<i class="side-dot"></i>' : ''}</button>`}${v.compact ? `<div class="top-t"><h1>${esc(v.title)}</h1>${v.sub ? `<div class="top-s">${v.sub}</div>` : ''}</div>` : `<h1>${esc(v.title)}</h1>`}<div class="top-actions">${v.right || ''}
        <span class="sync ${syncClass()}" title="${esc(syncLabel())}"></span>
        <a class="icon-btn" href="#/search" aria-label="Rechercher">${I.search}</a>
        ${v.menu || `<button class="icon-btn" data-act="menu" aria-label="Menu">${I.menu}</button>`}</div></header>`}
      <main id="main" class="${v.skin || ''}">${v.html}</main>
      ${v.dock ? `<div class="dock-empty"><p>${esc(v.dock)}</p></div>` : ''}
      ${v.foot || ''}
      ${v.fab && v.fabLabel ? `<div class="foot-bar">${v.fabExtra || ''}<button class="btn primary" data-act="fab" data-v="${esc(v.fab)}">${I.plus}${esc(v.fabLabel)}</button></div>` : v.fab ? `<button class="fab" data-act="fab" data-v="${esc(v.fab)}" aria-label="Ajouter">${I.plus}</button>` : ''}
      ${tabs.length ? `<nav class="tabs">${tabs.map(([k, l, ic, badge]) => `<a href="#/${k}" class="${active === k ? 'on' : ''}">${ic}<span>${l}</span>${badgeHtml(badge?.(), 'badge')}</a>`).join('')}</nav>` : ''}
    </div>`;
  const fresh = app.querySelector('.side-head img');
  if (logoImg && fresh && logoImg.getAttribute('src') === fresh.getAttribute('src')) fresh.replaceWith(logoImg);
  hydrateImages(app);
  for (const [k, x] of rowsX) { const e = app.querySelector(`[data-keepx="${k}"]`); if (e) e.scrollLeft = x; }
  for (const [k, y] of rowsY) { const e = app.querySelector(`[data-keepy="${k}"]`); if (e) e.scrollTop = y; }
  window.scrollTo(0, resumed ?? keep);
  lastRouteKey = key;
  if (focusId) { const el = document.getElementById(focusId); if (el) el.focus({ preventScroll: true }); }
  dockName = v.dock ? r.name : null;
  refreshDock();
  updateScene();
}

// ---------------------------------------------------------------------------
// Fiche ancrée : sur grand écran, une vue qui donne `dock` (texte du volet vide) garde la fiche ouverte à droite de sa liste.
// S.ui.dock retient, par vue, la fiche à rouvrir. Les feuilles sans élément (menu, dossier) restent par-dessus (SH.over).
// ---------------------------------------------------------------------------
let dockName = null, dockHtml = '';
export const hasDock = () => !!dockName;
export const isDocked = () => !!dockName && !!SH.mode && !SH.over;
// Une fiche seulement affichée à droite ne retient pas l'app : une nouvelle version peut s'installer
export const sheetBusy = () => !!SH.mode && !(isDocked() && SH.mode === 'editor' && SH.tab !== 'edit');
function placeSheet() {
  const on = isDocked();
  sheetWrap.classList.toggle('docked', on);
  document.body.classList.toggle('noscroll', !!SH.mode && !on);
  markDock();
}
// Ligne de la liste correspondant à la fiche ouverte
export function markDock() {
  const id = isDocked() ? SH.editingId : null;
  app.querySelectorAll('.has-dock #main [data-act="edit"]').forEach(el => el.classList.toggle('sel', el.dataset.id === id));
  app.querySelector('.dock-empty')?.classList.toggle('off', !!id);
}
// Après chaque rendu : rouvre la fiche de la vue, ou la met à jour si elle a changé ailleurs (jamais pendant une saisie)
function refreshDock() {
  if (dockName && !SH.mode) {
    const id = S.ui.dock[dockName];
    if (id && !gone(id)) { openEditor(id); return; }
    delete S.ui.dock[dockName];
  } else if (isDocked() && SH.mode === 'editor' && !sheet.querySelector(':is(input, textarea, select):focus')) {
    if (gone(SH.editingId)) { closeSheet(); return; }
    if (editorHtml(S.items.get(SH.editingId)) !== dockHtml) renderEditor();
  }
  if (SH.mode) placeSheet(); else markDock();
}

// Tiroir des modules sur mobile (sur grand écran la barre est toujours visible)
export const openSide = () => document.body.classList.add('side-open');
export const closeSide = () => document.body.classList.remove('side-open');

// ---------------------------------------------------------------------------
// Feuilles (éditeur, menu, et feuilles propres aux modules)
// ---------------------------------------------------------------------------
// mode : 'editor' | 'menu' | 'link' | autre valeur choisie par un module
// onSubmit : action lancée par Cmd/Ctrl + Entrée
// linkFrom, linkBack : feuille « Lier à… » (élément d'origine, retour à son éditeur)
// En-tête commun. Les éditeurs enregistrent au fil de la saisie : ils n'ont que « OK », à droite.
// midHtml remplace le titre (sélecteur de type) ; leftHtml occupe la gauche ; cancel ajoute « Annuler » à gauche ; ok: null retire le bouton de droite.
export const sheetHead = (title, { midHtml = '', leftHtml = '', cancel = false, ok = 'OK', okAct = 'close' } = {}) =>
  `<div class="sheet-head">${cancel ? '<button class="link" data-act="close">Annuler</button>' : leftHtml || '<span></span>'}${midHtml || `<span class="sheet-kind">${esc(title)}</span>`}${ok ? `<button class="link strong" data-act="${okAct}">${ok}</button>` : '<span></span>'}</div>`;
// back : bouton de retour à gauche de la fiche { id, act, label } ; flow : fiche ouverte à la suite d'un écran, avec son propre
// pied { id, foot(it) }, sans animation (toucher deux fois au même endroit) ; onClose : une fois, à la fermeture
export const sheetBack = id => (SH.back?.id === id ? `<button class="link sheet-back" data-act="${SH.back.act}">${I.left}${esc(SH.back.label)}</button>` : '');
// tab : onglet ouvert dans la fiche (remis au premier quand on ouvre un autre élément)
// trail : fiches traversées avant celle-ci, pour y revenir { id, tab, y }
export const SH = { trail: [], mode: null, tab: null, editingId: null, draftId: null, onSubmit: null, linkFrom: null, linkBack: false, back: null, flow: null, onClose: null, over: false };
const gone = id => (S.items.get(id)?.status ?? 'trashed') === 'trashed';
const trailTop = () => { while (SH.trail.length && gone(SH.trail.at(-1).id)) SH.trail.pop(); return SH.trail.at(-1); };
export const trailBack = () => {
  const t = trailTop(), title = t && (S.items.get(t.id).title.trim() || 'Retour');
  return t ? `<button class="link sheet-back" data-act="trail-back">${I.left}${esc(title.length > 20 ? title.slice(0, 19) + '…' : title)}</button>` : '';
};
export function goBack() {
  const t = trailTop();
  if (!t) { closeSheet(); return; }
  SH.trail.pop();
  openEditor(t.id, { tab: t.tab, back: true });
  sheet.scrollTop = t.y;
}
export const sheet = $('#sheet');
const sheetWrap = $('#sheet-wrap');
let sheetGen = 0;
// Élément créé puis laissé vide : il part à la corbeille
export function dropDraft() {
  const d = S.items.get(SH.draftId);
  SH.draftId = null;
  if (d && !d.title.trim() && !d.body.trim() && !d.image_path && !d.url) patch(d.id, { status: 'trashed' });
}
// over : feuille sans élément, jamais ancrée à droite
export function showSheet({ over = false } = {}) {
  sheetGen++;
  SH.over = over;
  if (over && dockName) dropDraft();
  sheetWrap.classList.toggle('now', !!SH.flow);
  sheetWrap.hidden = false;
  if (SH.flow) sheetWrap.classList.add('open'); else requestAnimationFrame(() => sheetWrap.classList.add('open'));
  placeSheet();
}
export function closeSheet() {
  const docked = isDocked();
  if (docked && route().name === dockName) delete S.ui.dock[dockName];
  if ((SH.mode === 'editor' || SH.mode === 'link') && SH.draftId) {
    const d = S.items.get(SH.draftId);
    if (d && !d.title.trim() && !d.body.trim() && !d.image_path && !d.url) patch(d.id, { status: 'trashed' }, { render: false });
  }
  SH.draftId = null;
  const gen = ++sheetGen;
  sheetWrap.classList.remove('open');
  document.body.classList.remove('noscroll');
  const hide = () => { if (gen === sheetGen) { sheetWrap.hidden = true; sheet.innerHTML = ''; } };
  if (SH.flow || docked) hide(); else setTimeout(hide, 220);
  const { onClose } = SH;
  Object.assign(SH, { trail: [], mode: null, editingId: null, onSubmit: null, back: null, flow: null, onClose: null, over: false });
  sheet.classList.remove('in-flow');
  onClose?.();
  queueRender();
}

// L'éditeur est fourni par le module qui gère le type de l'élément
// Supprimer reste loin de « OK » : en bas de la feuille, jamais à portée d'un toucher rapide
function editorHtml(it) {
  const m = kindOwner(it.kind);
  return m.editor(it) + (SH.flow?.id === it.id ? SH.flow.foot(it) : m.keepKinds?.includes(it.kind) || m.ownTrash?.includes(it.kind) ? '' : `<div class="sheet-foot"><button class="btn danger block" data-act="trash" data-id="${it.id}">Supprimer</button></div>`);
}
export function renderEditor() {
  const it = S.items.get(SH.editingId);
  const m = it && kindOwner(it.kind);
  if (!m) { closeSheet(); return; }
  const st = sheet.scrollTop;
  sheet.classList.toggle('in-flow', SH.flow?.id === it.id);
  sheet.innerHTML = dockHtml = editorHtml(it);
  // partage en lecture seule : champs et boutons de modification désactivés
  if (!canEdit(it)) sheet.querySelectorAll('input, textarea, select, .seg button, .pj-look button, button.chip, .ed-foot button, [data-act="trash"], [data-act="kind"], form button').forEach(el => { el.disabled = true; });
  sheet.scrollTop = st;
  hydrateImages(sheet);
}
// fresh : ouvert depuis une liste, sans retour vers la fiche précédente
export function openEditor(id, { focus, tab, back, fresh } = {}) {
  if (fresh && SH.draftId && SH.draftId !== id) dropDraft();
  const moved = !!SH.mode && !!SH.editingId && SH.editingId !== id;
  if (fresh) SH.trail = [];
  else if (moved && !back && !SH.flow) SH.trail.push({ id: SH.editingId, tab: SH.tab, y: sheet.scrollTop });
  SH.mode = 'editor';
  if (SH.editingId !== id) SH.tab = null;
  if (tab) SH.tab = tab;
  SH.editingId = id;
  if (dockName && route().name === dockName) S.ui.dock[dockName] = id;
  OPENED.forEach(f => f(id));
  renderEditor();
  if (moved) sheet.scrollTop = 0;
  showSheet();
  const it = S.items.get(id);
  const f = focus ? document.getElementById('f-' + focus) : (!it?.title ? document.getElementById('f-title') : null);
  if (f) f.focus();
}
export function setField(id, f, v, rerender) {
  const it = S.items.get(id);
  if (!it) return;
  kindOwner(it.kind)?.setField(id, f, v);
  if (rerender) renderEditor();
}

export function openMenu() {
  SH.mode = 'menu';
  const mod = activeModule();
  const item = (href, label, count = '') => `<a class="row" href="${href}" data-act="close-go"><div class="row-main"><div class="row-title">${label}</div></div>${count !== '' ? `<span class="muted">${count}</span>` : ''}<span class="chev">${I.right}</span></a>`;
  const own = mod?.menu?.() || [];
  // la recherche a déjà son bouton dans la barre du haut
  const core = CORE_LINKS.filter(([k]) => k !== 'search');
  sheet.innerHTML = `${sheetHead(mod?.label || 'Menu', { ok: 'Fermer' })}
    <div class="list">${own.map(([h, l, c]) => item(h, l, c)).join('')}${core.map(([k, l]) => item('#/' + k, l)).join('')}</div>`;
  showSheet({ over: true });
}

// ---------------------------------------------------------------------------
// Toast
// ---------------------------------------------------------------------------
let toastTimer = null, lastUndo = null;
export function toast(msg, undo) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button data-act="undo">Annuler</button>' : ''}`;
  t.hidden = false;
  lastUndo = undo || null;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; lastUndo = null; }, 4000);
}
export function runUndo() {
  lastUndo?.();
  lastUndo = null;
  $('#toast').hidden = true;
}
