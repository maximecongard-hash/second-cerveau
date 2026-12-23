import { esc, plural, fRow, today } from '../../core/util.js';
import { S, ofKindAll, patch } from '../../core/store.js';

// ---------------------------------------------------------------------------
// Sections, sous-sections et frise d'un projet (sans changement de schéma)
//  - section  : kind `section`, parent_id = projet, meta.sup = id de la section parente (sous-section)
//  - action   : reste rattachée au projet (parent_id), meta.sec = id de sa section
//  - entrée de frise : kind `plog`, parent_id = projet, title, body = recap,
//    meta = { types: ['feature'|'code'|'fix'|'design'], date: 'YYYY-MM-DD', version }
// ---------------------------------------------------------------------------
export const TYPES = [['feature', 'Fonctionnalité'], ['code', 'Code'], ['fix', 'Correction'], ['design', 'Design']];
export const typeLabel = Object.fromEntries(TYPES);

export const sectionsOf = pid => ofKindAll('section').filter(s => s.parent_id === pid);
export const subsOf = (pid, sid) => sectionsOf(pid).filter(s => (s.meta?.sup || null) === sid).sort((a, b) => a.created_at.localeCompare(b.created_at));
// Section d'une action, null si elle n'en a pas ou si la section n'existe plus
export const secOf = (t, ids) => (t.meta?.sec && ids.has(t.meta.sec) ? t.meta.sec : null);

// Options du champ « Section » de la fiche d'une action
export function sectionOptions(pid) {
  const out = [['', 'Aucune']];
  const walk = (sid, depth) => subsOf(pid, sid).forEach(s => { out.push([s.id, '— '.repeat(depth) + s.title]); walk(s.id, depth + 1); });
  walk(null, 0);
  return out;
}
// Mise à jour d'un champ de meta sans écraser les autres
export const setMeta = (id, f, v) => patch(id, { meta: { ...(S.items.get(id)?.meta || {}), [f]: v } });

// Sections d'un projet dans l'ordre de l'arbre
export function sectionTree(pid, sup = null, depth = 0) {
  return subsOf(pid, sup).flatMap(s => [{ id: s.id, title: s.title, depth }, ...sectionTree(pid, s.id, depth + 1)]);
}
// Une section et toutes ses sous-sections
export const branchOf = (pid, sid) => new Set([sid, ...sectionTree(pid, sid).map(s => s.id)]);

// ---------------------------------------------------------------------------
// Frise : entrées du projet, plus récentes d'abord (onglet Journal)
// ---------------------------------------------------------------------------
export const logDate = e => e.meta?.date || e.created_at.slice(0, 10);
export const logsOf = pid => ofKindAll('plog').filter(e => e.parent_id === pid).sort((a, b) => logDate(b).localeCompare(logDate(a)) || b.created_at.localeCompare(a.created_at));

// Éditeur d'une section et d'une entrée de frise
export function sectionEditor(it) {
  const pid = it.parent_id, n = pid ? ofKindAll('task').filter(t => t.parent_id === pid && t.meta?.sec === it.id && t.status !== 'trashed').length : 0;
  return `<input class="title-input" data-f="title" id="f-title" value="${esc(it.title)}" placeholder="Nom de la section" autocomplete="off">
    <div class="muted small pad">${plural(n, 'action', 'actions')} dans cette section</div>`;
}
export function logEditor(it) {
  const m = it.meta || {}, types = m.types || [];
  return `<input class="title-input" data-f="title" id="f-title" value="${esc(it.title)}" placeholder="Titre court" autocomplete="off">
    <textarea class="notes-input" data-f="body" rows="3" placeholder="Recap en une ou deux phrases">${esc(it.body)}</textarea>
    <div class="fields">
      ${fRow('Types', `<div class="chips wrap">${TYPES.map(([v, l]) => `<button class="chip t-${v} ${types.includes(v) ? 'on' : ''}" data-act="plog-type" data-v="${v}"><i class="pdot"></i>${l}</button>`).join('')}</div>`)}
      ${fRow('Date', `<input type="date" data-f="pl_date" value="${m.date || today()}">`)}
      ${fRow('Version', `<input data-f="pl_version" value="${esc(m.version || '')}" placeholder="0.28.0" autocomplete="off">`)}
    </div>`;
}
