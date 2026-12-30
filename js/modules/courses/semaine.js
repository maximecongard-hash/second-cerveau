import { esc, I, empty, fmtDur, nowIso } from '../../core/util.js';
import { S, savePrefs, newItem, saveItem, patch, ofKindAll, meId, canEdit } from '../../core/store.js';
import { metaOf } from './model.js';
import { foyer, inFoyer } from './foyer.js';

// ---------------------------------------------------------------------------
// Semaine : les recettes prévues (envoyées depuis le panier), à cocher quand elles sont faites. Rien ne s'efface tout seul.
// Un élément `week_dish` par plat, rangé dans le foyer : la semaine est la même pour tous ses membres.
// meta = { rid: recette, parts }, status active | done | trashed. Titre vide : un plat retiré n'encombre pas la Corbeille.
// Un élément par plat et des envois champ par champ : deux personnes peuvent modifier en même temps sans s'écraser.
// ---------------------------------------------------------------------------
export const WEEK_GOAL = 18; // portions à cuisiner minimum
// Identifiant d'un plat : le même sur tous les appareils pour un foyer (ou un compte) et une recette, donc pas de doublon
const dishId = rid => {
  const scope = (foyer()?.id || meId() || '').replace(/-/g, ''), r = rid.replace(/-/g, '');
  const h = [...r].map((c, i) => ((parseInt(c, 16) || c.charCodeAt(0)) ^ (parseInt(scope[i], 16) || 0)) & 15).map(n => n.toString(16)).join('').padEnd(32, '0');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
// Les plats du foyer (et les miens pas encore rangés dedans)
const dishes = () => {
  const f = foyer();
  return ofKindAll('week_dish').filter(d => !f || !d.parent_id || d.parent_id === f.id);
};

// Un plat par recette : { id: recette, parts, done, rows: éléments concernés }
export function weekEntries() {
  const byRecipe = new Map();
  for (const d of dishes().sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))) {
    const rid = d.meta?.rid, r = S.items.get(rid);
    if (!r || r.status === 'trashed') continue;
    const e = byRecipe.get(rid);
    if (e) e.rows.push(d);
    else byRecipe.set(rid, { id: rid, parts: d.meta.parts, done: d.status === 'done', rows: [d] });
  }
  return [...byRecipe.values()];
}
const entry = rid => weekEntries().find(e => e.id === rid);
export const inWeek = rid => !!entry(rid);
// Portions restant à cuisiner, en comptant à la place de leur plat les recettes de `sel` ([{ id, parts }]) en cours de sélection
export const weekParts = (sel = []) => weekEntries().filter(e => !e.done && !sel.some(s => s.id === e.id)).reduce((n, e) => n + e.parts, 0) + sel.reduce((n, s) => n + s.parts, 0);
export const partsLabel = n => `${n} / ${WEEK_GOAL} portions`;

const doneFields = done => ({ status: done ? 'done' : 'active', completed_at: done ? nowIso() : null });
const remove = e => e.rows.forEach(d => patch(d.id, { status: 'trashed' }, { render: false }));
// Ajoute un plat, ou remet à cuisiner celui qui est déjà là
function put(rid, parts) {
  const e = entry(rid);
  if (e) { e.rows.forEach(d => patch(d.id, { ...doneFields(false), meta: { ...d.meta, parts } }, { render: false })); return; }
  const id = dishId(rid), old = S.items.get(id);
  if (old) patch(id, { ...doneFields(false), meta: { rid, parts } }, { render: false });
  else saveItem(newItem({ id, kind: 'week_dish', meta: { rid, parts }, ...inFoyer() }), { render: false });
}
export const addToWeek = list => list.forEach(({ id, parts }) => put(id, parts));
export function toggleWeek(rid) {
  const e = entry(rid), r = S.items.get(rid);
  if (e) remove(e);
  else if (r) put(rid, metaOf(r).servings);
}
export function toggleDone(rid) {
  const e = entry(rid);
  e?.rows.forEach(d => patch(d.id, doneFields(!e.done), { render: false }));
}
export const clearDone = () => weekEntries().filter(e => e.done).forEach(remove);

// Après synchro : reprend une fois l'ancienne semaine des préférences (avant 0.45), puis range mes plats dans le foyer
export function syncWeek() {
  let changed = false;
  const f = foyer();
  if (f && !canEdit(f)) return false;
  const old = S.prefs.rcWeek?.l || [];
  if (old.length) {
    for (const { id: rid, parts, done } of old) {
      const r = S.items.get(rid);
      if (!r || r.status === 'trashed' || inWeek(rid) || S.items.has(dishId(rid))) continue;
      saveItem(newItem({ id: dishId(rid), kind: 'week_dish', meta: { rid, parts }, ...doneFields(done), ...inFoyer() }), { render: false });
    }
    S.prefs.rcWeek = { w: '', l: [] };
    savePrefs();
    changed = true;
  }
  if (f) for (const d of ofKindAll('week_dish')) if (!d.parent_id) { patch(d.id, { parent_id: f.id }, { render: false }); changed = true; }
  return changed;
}

function weekRow(e) {
  const r = S.items.get(e.id);
  const meta = [`${e.parts} parts`, r.duration_min ? fmtDur(r.duration_min) : ''].filter(Boolean).join(' · ');
  return `<div class="row wk-row ${e.done ? 'done' : ''}" data-act="wk-done" data-long="edit" data-id="${e.id}">
    <button type="button" class="check ${e.done ? 'on' : ''}" aria-label="${e.done ? 'Remettre à cuisiner' : 'Marquer comme faite'}"></button>
    <div class="row-main"><div class="row-title">${esc(r.title) || '<i>Sans titre</i>'}</div><div class="sh-from">${esc(meta)}</div></div>
    <button type="button" class="icon-btn sh-more" data-act="edit" data-id="${e.id}" aria-label="Détails de ${esc(r.title)}">${I.menu}</button>
  </div>`;
}

export function semaineView() {
  const es = weekEntries(), todo = es.filter(e => !e.done), done = es.filter(e => e.done);
  const n = weekParts(), ok = n >= WEEK_GOAL;
  const head = `<p class="wk-head muted small">${done.length} sur ${es.length} faites · <span class="${ok ? 'wk-ok' : ''}">${partsLabel(n)}</span> à cuisiner</p>`;
  if (!es.length) return { title: 'Semaine', skin: 'cards', html: empty('Rien de prévu', 'Coche des recettes dans la banque, puis prépare les courses : elles arrivent ici.') };
  return {
    title: 'Semaine',
    skin: 'cards',
    html: head
      + (todo.length ? `<section class="sec"><div class="sec-head"><h2>À cuisiner</h2><span class="muted small">${todo.length}</span></div>${todo.map(weekRow).join('')}</section>` : '')
      + (done.length ? `<section class="sec"><div class="sec-head"><h2>Faites</h2><button class="link" data-act="wk-clear">Vider</button></div>${done.map(weekRow).join('')}</section>` : '')
  };
}
