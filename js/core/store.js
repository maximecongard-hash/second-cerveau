import { LS_KEY } from './config.js';
import { uuid, nowIso, ymd } from './util.js';
import { scheduleSync } from './sync.js';
import { queueRender, toast } from './ui.js';
import { S, DEFAULT_PREFS, ITEM_DEFAULTS } from './state.js';
import { notifiesEnd } from './modules.js';
export { S, DEFAULT_PREFS, FIELDS, TEXT_FIELDS, NULLABLE } from './state.js';

// ---------------------------------------------------------------------------
// Persistance locale
// ---------------------------------------------------------------------------
let persistTimer = null;
export function persist() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(persistNow, 150);
}
export function persistNow() {
  try {
    const json = JSON.stringify({
      uid: S.uid, email: S.email, items: [...S.items.values()], shares: S.shares, grants: S.grants, people: S.people, prefs: S.prefs,
      dirty: [...S.dirty].map(([id, f]) => [id, f ? [...f] : null]),
      prefsDirty: S.prefsDirty, prefsBase: S.prefsBase, cursor: S.cursor, lastFullRead: S.lastFullRead, lastSync: S.lastSync
    });
    localStorage.setItem(LS_KEY, json);
    S.ui.storageFull = false;
  } catch (e) {
    // l'écriture a échoué : l'ancienne copie reste en place, les derniers changements ne survivraient pas à une fermeture
    console.warn('persist', e);
    if (!S.ui.storageFull) toast('Stockage du téléphone plein : tes derniers changements ne sont pas gardés hors ligne');
    S.ui.storageFull = true;
  }
}
export function restore() {
  S.prefs = { ...DEFAULT_PREFS };
  try {
    const d = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    if (!d) return;
    S.uid = d.uid || null;
    S.email = d.email || null;
    S.items = new Map((d.items || []).map(i => [i.id, i]));
    S.shares = d.shares || [];
    S.grants = d.grants || [];
    S.people = d.people || {};
    S.prefs = { ...DEFAULT_PREFS, ...(d.prefs || {}) };
    // ancien format : simple liste d'id, à envoyer en entier
    S.dirty = new Map((d.dirty || []).map(x => (Array.isArray(x) ? [x[0], x[1] ? new Set(x[1]) : null] : [x, null])));
    S.prefsDirty = !!d.prefsDirty;
    S.prefsBase = d.prefsBase || null;
    S.cursor = d.cursor || null;
    S.lastFullRead = d.lastFullRead || null;
    S.lastSync = d.lastSync || null;
  } catch (e) { console.warn('restore', e); }
}
export function resetLocal() {
  S.items = new Map(); S.shares = []; S.grants = []; S.people = {}; S.dirty = new Map(); S.stuck = new Map(); S.prefs = { ...DEFAULT_PREFS };
  S.prefsDirty = false; S.prefsBase = null; S.cursor = null; S.lastFullRead = null; S.lastSync = null;
}

// ---------------------------------------------------------------------------
// Modèle commun à tous les modules
// ---------------------------------------------------------------------------
export function newItem(fields = {}) {
  const now = nowIso();
  return { id: uuid(), user_id: S.user?.id || null, ...structuredClone(ITEM_DEFAULTS), created_at: now, updated_at: now, ...fields };
}
// ---------------------------------------------------------------------------
// Partage : mes éléments, ceux des autres qui m'ont été partagés, et mon droit sur chacun
// ---------------------------------------------------------------------------
export const meId = () => S.user?.id || S.uid;
// Compte agent : les éléments du propriétaire qui m'a désigné comptent comme les miens (je les vois et les modifie partout)
export const isMine = it => !it.user_id || it.user_id === meId() || S.grants.includes(it.user_id);
// Mêmes règles que row_role() de schema.sql : le partage suit le rangement (parent_id, à toutes les profondeurs)
// et les liens directs (un saut, « modifier » au plus ; un lien posé depuis l'élément d'un autre propriétaire ne compte pas)
const RANK = { owner: 3, edit: 2, view: 1 };
const best = (a, b) => ((RANK[b] || 0) > (RANK[a] || 0) ? b : a);
function treeRole(it) {
  if (isMine(it)) return 'owner';
  let role = null;
  const seen = new Set();
  for (let x = it, depth = 0; x && depth <= 12 && !seen.has(x.id); x = x.parent_id && S.items.get(x.parent_id), depth++) {
    seen.add(x.id);
    if (depth > 0 && isMine(x)) return 'owner'; // ce qu'un invité range dans mon élément
    const s = S.shares.find(s => s.item_id === x.id && s.user_id === meId());
    if (s) role = best(role, s.role);
  }
  return role;
}
// 'owner' (à moi, ou rangé par un invité dans mon élément), 'edit', 'view' ou null
export function roleOf(it) {
  let role = treeRole(it);
  if (role) return role;
  const via = [...(it.links || []).map(id => S.items.get(id))];
  for (const x of S.items.values()) if (x.links?.includes(it.id) && x.user_id === it.user_id) via.push(x);
  for (const l of via) {
    if (!l || l.id === it.id || l.status === 'trashed') continue;
    const r = treeRole(l);
    role = best(role, r === 'owner' ? 'edit' : r);
  }
  return role;
}
export const canEdit = it => ['owner', 'edit'].includes(roleOf(it));
// Ranger un élément ici est permis (mêmes règles que guard_item() du schéma 34) : il faut pouvoir modifier l'endroit,
// et l'élément d'un autre reste chez son propriétaire, sinon on garderait l'accès après la fin du partage.
export function canPlace(it, parentId) {
  const p = S.items.get(parentId);
  return !p || (canEdit(p) && (treeRole(it) === 'owner' || p.user_id === it.user_id));
}
const denied = () => toast('Lecture seule : ce partage ne permet pas de modifier');

// Instant de fin d'un créneau (heure locale de l'appareil) pour la notification de fin ; null s'il n'y a rien à notifier
export function endAt(it) {
  if (!S.prefs.endNotify || !notifiesEnd(it) || !['active', 'waiting'].includes(it.status) || !it.scheduled_date || !it.scheduled_time || !isMine(it)) return null;
  const [y, m, d] = it.scheduled_date.split('-').map(Number), [h, mi] = it.scheduled_time.split(':').map(Number);
  const end = new Date(y, m - 1, d, h, mi + (it.duration_min || 30));
  return end.getTime() > Date.now() ? end.toISOString() : null;
}
export const sameInstant = (a, b) => (a ? +new Date(a) : null) === (b ? +new Date(b) : null);

// Note ce qu'il faut envoyer : seuls les champs modifiés, pour ne pas écraser ce qu'un autre appareil a changé ailleurs.
// Sans liste (élément neuf, ou appel sans précision), la ligne entière part.
function markDirty(id, fields) {
  const cur = S.dirty.get(id);
  if (!fields || cur === null) S.dirty.set(id, null);
  else S.dirty.set(id, new Set([...(cur || []), ...fields]));
}
// fields : noms des champs que l'appelant vient de modifier sur `it`
export function saveItem(it, { render = true, fields = null } = {}) {
  const known = S.items.get(it.id);
  const parent = it.parent_id && S.items.get(it.parent_id);
  if (known ? !canEdit(known) : parent && !canEdit(parent)) { denied(); return it; }
  if (isMine(it)) {
    const end = endAt(it);
    if (fields && !sameInstant(it.end_at, end)) fields = [...fields, 'end_at'];
    it.end_at = end;
  }
  it.updated_at = nowIso();
  S.items.set(it.id, it);
  markDirty(it.id, known ? fields : null);
  S.stuck.delete(it.id); // une nouvelle modification retente l'envoi
  persist();
  scheduleSync();
  if (render) queueRender();
  return it;
}
export function patch(id, p, opts) {
  const it = S.items.get(id);
  if (!it) return null;
  if (!canEdit(it)) { denied(); return it; }
  if (p.parent_id && p.parent_id !== it.parent_id && !canPlace(it, p.parent_id)) { toast('Cet élément reste dans les projets de son propriétaire'); return it; }
  // Report : une date prévue déjà échue repoussée plus tard compte pour un report (meta.postponed)
  if (p.scheduled_date && it.scheduled_date && it.scheduled_date <= ymd(new Date()) && p.scheduled_date > it.scheduled_date && !('meta' in p)) {
    p = { ...p, meta: { ...(it.meta || {}), postponed: (it.meta?.postponed | 0) + 1 } };
  }
  Object.assign(it, p);
  return saveItem(it, { ...opts, fields: Object.keys(p) });
}
// Préférences modifiées : à envoyer, sans rien redessiner (les modules l'appellent pendant la synchro)
export function touchPrefs() {
  S.prefsDirty = true;
  S.prefsGen++;
}
export function savePrefs() {
  touchPrefs();
  persist();
  scheduleSync();
  queueRender();
}

// live / ofKind : mes éléments (planification personnelle) ; liveAll / ofKindAll y ajoutent ceux qu'on m'a partagés
export const liveAll = () => [...S.items.values()].filter(i => i.status !== 'trashed');
export const live = () => liveAll().filter(isMine);
export const ofKind = k => live().filter(i => i.kind === k);
export const ofKindAll = k => liveAll().filter(i => i.kind === k);
export const byTitle = (a, b) => a.title.localeCompare(b.title, 'fr');
// Tags d'un élément : champ tags + #mots du texte
export function itemTags(it) {
  const set = new Set(it.tags || []);
  for (const m of (it.body || '').matchAll(/(^|\s)#([\p{L}\d_-]+)/gu)) set.add(m[2]);
  return [...set];
}

// ---------------------------------------------------------------------------
// Liens entre éléments, tous modules confondus : stockés d'un seul côté, lus dans les deux sens
// ---------------------------------------------------------------------------
export function linkedIds(id) {
  const out = new Set(S.items.get(id)?.links || []);
  for (const x of S.items.values()) if (x.links?.includes(id)) out.add(x.id);
  out.delete(id);
  return [...out];
}
export const linked = id => linkedIds(id).map(i => S.items.get(i)).filter(i => i && i.status !== 'trashed');
export function link(a, b) {
  let it = S.items.get(a), to = S.items.get(b);
  if (!it || a === b || !to || linkedIds(a).includes(b)) return false;
  // Un lien posé sur l'élément d'un autre y donnerait un accès durable : il se pose de mon côté, et ouvre alors le mien
  if (treeRole(it) !== 'owner' && treeRole(to) === 'owner') {
    if (!confirm(`Ce lien rendra « ${to.title || 'Sans titre'} » visible par les personnes qui ont accès à « ${it.title || 'Sans titre'} ». Continuer ?`)) return false;
    [it, to] = [to, it];
  }
  patch(it.id, { links: [...(it.links || []), to.id] });
  return true;
}
export function unlink(a, b) {
  for (const [x, y] of [[a, b], [b, a]]) {
    const it = S.items.get(x);
    if (it?.links?.includes(y)) patch(x, { links: it.links.filter(i => i !== y) });
  }
}
// Éléments dont le texte cite [[titre]]
export function mentionsOf(it) {
  const key = it.title && `[[${it.title.toLowerCase()}]]`;
  return key ? live().filter(x => x.id !== it.id && x.body?.toLowerCase().includes(key)) : [];
}
// Cible d'un [[wikilien]] : titre exact, de préférence une note, puis un projet, puis le reste
const WIKI_ORDER = ['note', 'project', 'task'];
export const wikiRank = i => { const r = WIKI_ORDER.indexOf(i.kind); return r < 0 ? WIKI_ORDER.length : r; };
// owner : chercher parmi les éléments de ce compte (texte partagé), sinon parmi les miens
export function findByTitle(t, owner = null) {
  const k = t.trim().toLowerCase();
  return (owner ? liveAll().filter(i => i.user_id === owner) : live()).filter(i => i.kind !== 'area' && i.title.trim().toLowerCase() === k).sort((a, b) => wikiRank(a) - wikiRank(b))[0] || null;
}
