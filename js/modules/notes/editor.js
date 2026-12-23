import { esc, I, seg, md, domain, nowIso, createdTag } from '../../core/util.js';
import { S, NULLABLE, newItem, saveItem, patch, canEdit, isMine } from '../../core/store.js';
import { kindOwner } from '../../core/modules.js';
import { SH, openEditor, sheetHead, sheetBack } from '../../core/ui.js';
import { linksBlock, neighbours } from '../../core/links.js';
import { folderOf } from './folders.js';
import { liveField } from './live.js';
import { shareBlock, sharesOf } from '../../core/share.js';

// ---------------------------------------------------------------------------
// Éditeur des notes et des signets
// ---------------------------------------------------------------------------
const linkCard = url => `<a class="link-card" href="${esc(url)}" target="_blank" rel="noopener">${I.external}<span>${esc(domain(url))}</span></a>`;

// Notes et signets ont la même page : le texte dans une feuille encadrée, puis le classement et les liens
export function editorHTML(it) {
  const isBm = it.kind === 'bookmark';
  const head = sheetHead('', { leftHtml: sheetBack(it.id), midHtml: `<div class="seg small">${[['note', 'Note'], ['bookmark', 'Signet']].map(([v, l]) => `<button class="${it.kind === v ? 'on' : ''}" data-act="note-kind" data-v="${v}">${l}</button>`).join('')}</div>` });
  const title = `<div class="ed-title-row"><input class="title-input" data-f="title" id="f-title" data-old="${esc(it.title)}" value="${esc(it.title)}" placeholder="${isBm ? 'Titre (facultatif)' : 'Titre de la note'}" autocomplete="off">${createdTag(it)}</div>`;
  const url = isBm ? `<input type="url" class="card-url" data-f="url" id="f-url" value="${esc(it.url || '')}" placeholder="https://" aria-label="Lien" autocomplete="off">` : '';
  // en lecture seule, le texte mis en forme avec ses liens à toucher
  const body = canEdit(it)
    ? liveField(it.body, isBm ? 'Pourquoi le garder, extrait, résumé…' : 'Écris librement… [[Titre]] pour citer une note, une tâche ou un projet, #tag pour classer', 3)
    : `<div class="md note-preview">${md(it.body) || '<p class="muted">Vide</p>'}</div>`;
  const img = it.image_path ? `<img class="cap-img" data-img="${esc(it.image_path)}" alt="">` : '';

  const linkTask = kindOwner('task') ? `<form class="inline-add" data-form="note-task" data-id="${it.id}"><input id="ed-note-task" placeholder="+ Action liée" enterkeyhint="done" autocomplete="off"></form>` : '';
  const n = neighbours(it.id).length;
  const mapBtn = n ? `<button class="link small-link" data-act="map-open" data-id="${it.id}">Carte des liens (${n})</button>` : '';
  const p = it.parent_id && S.items.get(it.parent_id);
  const parent = p && p.status !== 'trashed' ? { item: p, act: 'note-unfile' } : null;

  return `<div class="note-ed">${head}
    <div class="note-card">${title}${url}${it.url ? linkCard(it.url) : ''}${body}${img}</div>
    ${pills(it)}
    ${linksBlock(it, mapBtn + (S.ui.noteTaskFor === it.id ? linkTask : ''), parent)}
    ${!isMine(it) || sharesOf(it.id).length ? shareBlock(it) : ''}
  </div>${bar(it, !!linkTask)}`;
}

// Classement : dossier et lien web pour une note, à lire / lu pour un signet, tags pour les deux (le projet est dans « Liés »)
function pills(it) {
  const folder = folderOf(it).split('/').join(' › ');
  const tags = (it.tags || []).join(', ');
  const field = (icon, f, value, label, type = 'text') =>
    `<label class="npill">${icon}<input type="${type}" data-f="${f}" id="f-${f}" value="${esc(value)}" placeholder="${label}" aria-label="${label}" size="${Math.min(24, Math.max(label.length, value.length))}" autocomplete="off"></label>`;
  const tagsF = field('<span aria-hidden="true">#</span>', 'tags', tags, 'Tags');
  if (it.kind === 'bookmark') {
    return `<div class="pills">${seg('status', it.status === 'done' ? 'done' : 'active', [['active', 'À lire'], ['done', 'Lu']])}${tagsF}</div>`;
  }
  return `<div class="pills">
    <button class="chip npill ${folder ? '' : 'empty-pill'}" data-act="folder-pick">${I.folder}${esc(folder || 'Dossier')}</button>
    ${tagsF}
    ${field(I.link, 'url', it.url || '', 'Lien web', 'url')}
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
