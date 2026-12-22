import { esc, I, fRow, seg, sel, md, domain, nowIso, createdTag } from '../../core/util.js';
import { S, NULLABLE, newItem, saveItem, patch, ofKind, byTitle, canEdit, isMine } from '../../core/store.js';
import { kindOwner } from '../../core/modules.js';
import { SH, openEditor, sheetHead } from '../../core/ui.js';
import { linksBlock, neighbours } from '../../core/links.js';
import { folderOf } from './folders.js';
import { liveField } from './live.js';
import { shareBlock, sharesOf } from '../../core/share.js';

// ---------------------------------------------------------------------------
// Éditeur des notes et des signets
// ---------------------------------------------------------------------------
function projectOptions(cur) {
  const ps = ofKind('project').filter(p => ['active', 'someday', 'clarify'].includes(p.status) || p.id === cur).sort(byTitle);
  return [['', 'Aucun'], ...ps.map(p => [p.id, p.title + (p.status === 'someday' ? ' (un jour)' : '')])];
}
const linkCard = url => `<a class="link-card" href="${esc(url)}" target="_blank" rel="noopener">${I.external}<span>${esc(domain(url))}</span></a>`;

export function editorHTML(it) {
  const isBm = it.kind === 'bookmark';
  const head = sheetHead('', { midHtml: `<div class="seg small">${[['note', 'Note'], ['bookmark', 'Signet']].map(([v, l]) => `<button class="${it.kind === v ? 'on' : ''}" data-act="note-kind" data-v="${v}">${l}</button>`).join('')}</div>` });
  const title = `<div class="ed-title-row"><input class="title-input" data-f="title" id="f-title" data-old="${esc(it.title)}" value="${esc(it.title)}" placeholder="${isBm ? 'Titre (facultatif)' : 'Titre de la note'}" autocomplete="off">${createdTag(it)}</div>`;
  const urlF = fRow('Lien', `<input type="url" data-f="url" id="f-url" value="${esc(it.url || '')}" placeholder="https://" autocomplete="off">`);
  const common = `${fRow('Projet', sel('parent_id', it.parent_id, projectOptions(it.parent_id)))}
    ${fRow('Tags', `<input data-f="tags" value="${esc((it.tags || []).join(', '))}" placeholder="séparés par des virgules" autocomplete="off">`)}
    ${fRow('Épingle', `<button class="chip ${it.pinned ? 'on' : ''}" data-act="pin" data-id="${it.id}">${it.pinned ? 'Épinglé' : 'Épingler en haut'}</button>`)}`;
  const linkTask = kindOwner('task') ? `<form class="inline-add" data-form="note-task" data-id="${it.id}"><input id="ed-note-task" placeholder="+ Action liée" enterkeyhint="done" autocomplete="off"></form>` : '';
  const img = it.image_path ? `<img class="cap-img" data-img="${esc(it.image_path)}" alt="">` : '';

  const n = neighbours(it.id).length;
  const mapBtn = n ? `<button class="link small-link" data-act="map-open" data-id="${it.id}">Carte des liens (${n})</button>` : '';
  const folderF = fRow('Dossier', `<button class="chip" data-act="folder-pick">${esc(folderOf(it).split('/').join(' › ') || 'Aucun')}</button>`);

  if (isBm) {
    return head + title +
      `<div class="fields">${urlF}</div>
      ${it.url ? linkCard(it.url) : ''}
      <textarea class="notes-input" data-f="body" rows="4" placeholder="Pourquoi le garder, extrait, résumé…">${esc(it.body)}</textarea>${img}
      <div class="fields">
        ${fRow('Statut', seg('status', it.status === 'done' ? 'done' : 'active', [['active', 'À lire'], ['done', 'Lu']]))}
        ${common}
      </div>
      ${linksBlock(it, linkTask)}
      ${mapBtn}
      ${shareBlock(it)}`;
  }
  return `<div class="note-ed">${head}${title}${pills(it)}` +
    // en lecture seule, le texte mis en forme avec ses liens à toucher
    (canEdit(it) ? liveField(it.body, 'Écris librement… [[Titre]] pour citer une note, une tâche ou un projet, #tag pour classer', 3)
      : `<div class="md note-preview">${md(it.body) || '<p class="muted">Vide</p>'}</div>`) + `
    ${img}${it.url ? linkCard(it.url) : ''}
    ${linksBlock(it, mapBtn + (S.ui.noteTaskFor === it.id ? linkTask : ''))}
    ${!isMine(it) || sharesOf(it.id).length ? shareBlock(it) : ''}
  </div>${bar(it, !!linkTask)}`;
}

// Dossier, projet, tags et lien : des pastilles sous le titre, en pointillés tant qu'elles sont vides
function pills(it) {
  const folder = folderOf(it).split('/').join(' › ');
  const projects = projectOptions(it.parent_id);
  const project = projects.find(([v]) => v && v === it.parent_id)?.[1];
  const tags = (it.tags || []).join(', ');
  const field = (icon, f, value, label, type = 'text') =>
    `<label class="npill">${icon}<input type="${type}" data-f="${f}" id="f-${f}" value="${esc(value)}" placeholder="${label}" aria-label="${label}" size="${Math.min(24, Math.max(label.length, value.length))}" autocomplete="off"></label>`;
  return `<div class="pills">
    <button class="chip npill ${folder ? '' : 'empty-pill'}" data-act="folder-pick">${I.folder}${esc(folder || 'Dossier')}</button>
    <label class="npill npill-select ${project ? '' : 'empty-pill'}">${I.list}<span>${esc(project || 'Projet')}</span><select data-f="parent_id" aria-label="Projet">${projects.map(([v, l]) => `<option value="${esc(v)}" ${v === (it.parent_id || '') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    ${field('<span aria-hidden="true">#</span>', 'tags', tags, 'Tags')}
    ${field(I.link, 'url', it.url || '', 'Lien', 'url')}
  </div>`;
}

// Barre du bas : épingler, action liée, partager, supprimer
function bar(it, withTask) {
  const btn = (act, icon, label, cls = '') => `<button type="button" class="${cls}" data-act="${act}" data-id="${it.id}" aria-label="${label}" title="${label}">${icon}</button>`;
  return `<div class="ed-foot note-bar">
    ${btn('pin', I.pin, it.pinned ? 'Retirer l’épingle' : 'Épingler en haut', it.pinned ? 'on' : '')}
    ${withTask ? btn('note-task-open', I.checkCircle, 'Action liée', S.ui.noteTaskFor === it.id ? 'on' : '') : ''}
    ${isMine(it) && shareBlock(it) ? btn('share-open', I.users, 'Partager') : ''}
    ${btn('trash', I.trash, 'Supprimer', 'danger')}
  </div>`;
}

// Le cœur relance l'éditeur après coup (setField de core/ui.js)
export function setField(id, f, v) {
  const it = S.items.get(id);
  if (!it) return;
  let val = v;
  if (f === 'tags') val = v.split(',').map(s => s.trim().replace(/^#/, '')).filter(Boolean);
  else if (NULLABLE.has(f)) val = v || null;
  const p = { [f]: val };
  if (f === 'status') p.completed_at = val === 'done' ? (it.completed_at || nowIso()) : null;
  patch(id, p);
}

export function createAndEdit(fields) {
  const it = saveItem(newItem(fields));
  SH.draftId = it.id;
  openEditor(it.id, { focus: fields.kind === 'bookmark' ? 'url' : 'title' });
}
