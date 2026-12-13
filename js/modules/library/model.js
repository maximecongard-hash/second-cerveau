import { nowIso, today, ymd, parseYmd } from '../../core/util.js';
import { S, newItem, patch, ofKind, byTitle } from '../../core/store.js';

// ---------------------------------------------------------------------------
// Un livre : kind `book`, titre dans `title`, avis dans `body`, couverture dans `image_path`,
// `meta` = { author, rating (1 à 5), reading, started }.
// Seuls les statuts `active` et `done` servent : « à lire » et « en cours » se distinguent par
// meta.reading, pour ne pas gonfler les listes « Un jour » et « En attente » d'Organisation.
// ---------------------------------------------------------------------------
export const metaOf = b => b.meta || {};
export const stateOf = b => (b.status === 'done' ? 'read' : metaOf(b).reading ? 'reading' : 'toread');

export const newBook = () => newItem({ kind: 'book', meta: { author: '', rating: 0, reading: false, started: null } });
export const editMeta = (id, p, opts) => {
  const b = S.items.get(id);
  if (b) patch(id, { meta: { ...metaOf(b), ...p } }, opts);
};

// Change l'état d'un livre et garde les dates cohérentes
export function setState(id, state) {
  const b = S.items.get(id);
  if (!b || stateOf(b) === state) return;
  const m = metaOf(b);
  patch(id, {
    status: state === 'read' ? 'done' : 'active',
    completed_at: state === 'read' ? nowIso() : null,
    meta: { ...m, reading: state === 'reading', started: state === 'toread' ? null : m.started || (state === 'reading' ? today() : null) }
  });
}

// Date de fin : saisie en jour, gardée dans completed_at (midi, pour ne pas changer de jour avec le fuseau)
export const finishedDay = b => (b.completed_at ? ymd(new Date(b.completed_at)) : '');
export const setFinished = (id, day) => {
  if (!day) { patch(id, { completed_at: null }); return; }
  const d = parseYmd(day);
  d.setHours(12);
  patch(id, { completed_at: d.toISOString() });
};

export const byState = state => ofKind('book').filter(b => stateOf(b) === state);
export const reading = () => byState('reading').sort((a, b) => (metaOf(b).started || '').localeCompare(metaOf(a).started || '') || byTitle(a, b));
export const toRead = () => byState('toread').sort((a, b) => b.created_at.localeCompare(a.created_at));
// Livres lus groupés par année de fin, la plus récente d'abord, « sans date » à la fin
export function readByYear() {
  const groups = new Map();
  const list = byState('read').sort((a, b) => (b.completed_at || '').localeCompare(a.completed_at || '') || byTitle(a, b));
  for (const b of list) {
    const y = finishedDay(b).slice(0, 4);
    if (!groups.has(y)) groups.set(y, []);
    groups.get(y).push(b);
  }
  return [...groups];
}
