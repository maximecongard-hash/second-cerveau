import { esc, I, seg, md, domain, nowIso, createdTag } from '../../core/util.js';
import { S, NULLABLE, newItem, saveItem, patch, canEdit, isMine, linked, liveAll } from '../../core/store.js';
import { kindOwner } from '../../core/modules.js';
import { SH, openEditor, dropDraft, hasDock, sheetBack, trailBack, route } from '../../core/ui.js';
import { allEdges, kindLabel } from '../../core/links.js';
import { aroundHTML, listHTML } from './map.js';
import { groupOf, groupName, allGroups, colorsOf } from './groups.js';
import { liveField } from './live.js';
import { shareBlock, sharesOf } from '../../core/share.js';

// ---------------------------------------------------------------------------
// Éditeur des notes et des signets
// ---------------------------------------------------------------------------
const linkCard = url => `<a class="link-card" href="${esc(url)}" target="_blank" rel="noopener">${I.external}<span>${esc(domain(url))}</span></a>`;

// Écriture : onglet « edit » de la fiche (le retour, le classement et « Lier à… » gardent cet onglet)
const editing = it => canEdit(it) && (SH.tab === 'edit' || (!SH.tab && !it.title.trim() && !it.body.trim()));
const isIdea = x => x.kind === 'note' || x.kind === 'bookmark';

// Notes et signets ont la même page : le texte dans une feuille encadrée, puis ce qui l'entoure.
// Lecture d'abord (texte mis en forme, liens à toucher) ; « Modifier » passe au texte brut et au classement.
export function editorHTML(it) {
  const isBm = it.kind === 'bookmark', edit = editing(it);
  if (edit) SH.tab = 'edit'; // une note neuve reste en écriture une fois remplie
  const left = sheetBack(it.id) || trailBack() || (hasDock() ? '<button class="link" data-act="close">Fermer</button>' : '') || `<button class="link sheet-back" data-act="close">${I.left}${['notes', 'bookmarks', 'pinned'].includes(route().name) ? 'Notes' : 'Retour'}</button>`;
  const head = `<div class="sheet-head">${left}${edit
    ? `<div class="seg small">${[['note', 'Note'], ['bookmark', 'Signet']].map(([v, l]) => `<button class="${it.kind === v ? 'on' : ''}" data-act="note-kind" data-v="${v}">${l}</button>`).join('')}</div><button class="link strong" data-act="note-ok">OK</button>`
    : canEdit(it) ? `<button class="link strong note-edit" data-act="note-edit">${I.edit}Modifier</button>` : '<span></span>'}</div>`;
  const linkTask = kindOwner('task') ? `<form class="inline-add" data-form="note-task" data-id="${it.id}"><input id="ed-note-task" placeholder="+ Action liée" enterkeyhint="done" autocomplete="off"></form>` : '';
  const img = it.image_path ? `<img class="cap-img" data-img="${esc(it.image_path)}" alt="">` : '';
  const all = allEdges(), edges = all.filter(e => e.from === it.id || e.to === it.id);
  return `<div class="note-ed">${head}
    <div class="note-card ${edit ? 'writing' : ''}">${edit ? writeHTML(it, isBm) : readHTML(it)}${img}</div>
    ${edit ? pills(it) : sorted(it)}
    ${around(it, edges, edit)}
    ${edit ? `<div class="note-links"><button class="link small-link" data-act="link-open" data-id="${it.id}">+ Lier à…</button></div>` : linksHTML(it, edges, all)}
    ${S.ui.noteTaskFor === it.id ? linkTask : ''}
    ${!isMine(it) || sharesOf(it.id).length ? shareBlock(it) : ''}
  </div>${bar(it, !!linkTask)}`;
}

function writeHTML(it, isBm) {
  return `<div class="ed-title-row"><input class="title-input" data-f="title" id="f-title" data-old="${esc(it.title)}" value="${esc(it.title)}" placeholder="${isBm ? 'Titre (facultatif)' : 'Titre de la note'}" autocomplete="off">${createdTag(it)}</div>
    ${isBm ? `<input type="url" class="card-url" data-f="url" id="f-url" value="${esc(it.url || '')}" placeholder="https://" aria-label="Lien" autocomplete="off">` : ''}
    ${liveField(it.body, isBm ? 'Pourquoi le garder, extrait, résumé…' : 'Écris librement… [[Titre]] pour citer une note, une tâche ou un projet, #tag pour classer', 3)}`;
}
function readHTML(it) {
  const known = new Set(liveAll().map(x => esc(x.title.trim()).toLowerCase()));
  const body = md(it.body, t => known.has(t.trim().toLowerCase()));
  return `<h2 class="note-title">${esc(it.title.trim() || (it.url ? domain(it.url) : 'Sans titre'))}</h2>${createdTag(it)}${groupPill(it)}${it.url ? linkCard(it.url) : ''}
    ${body ? `<div class="md note-preview">${body}</div>` : canEdit(it) ? '<button class="note-empty" data-act="note-edit">Ajouter un texte</button>' : ''}`;
}

// Groupe de la note : le toucher en change
function groupPill(it) {
  if (it.kind !== 'note' || !isMine(it)) return '';
  const k = groupOf(it);
  return `<button class="npill np-pill ${k ? '' : 'empty-pill'}" data-act="group-pick" data-id="${it.id}">${k ? `<i class="g-dot" style="background:${colorsOf(allGroups().keys()).get(k)}"></i><span>${esc(groupName(k))}</span>` : 'Choisir un groupe'}</button>`;
}

// Classement en lecture : tags, statut d'un signet
function sorted(it) {
  const tags = it.tags || [];
  const status = it.kind === 'bookmark' ? seg('status', it.status === 'done' ? 'done' : 'active', [['active', 'À lire'], ['done', 'Lu']]) : '';
  return tags.length || status ? `<div class="note-sorted">${status}${tags.map(t => `<span class="m-tag">#${esc(t)}</span>`).join('')}</div>` : '';
}

// Ce qui entoure la note sans être une idée : livre, projet, action… (cité dans le texte, il est aussi sur la carte)
function around(it, edges, edit) {
  const p = it.parent_id && S.items.get(it.parent_id), parent = p && p.status !== 'trashed' ? p : null;
  const list = [...(parent ? [parent] : []), ...linked(it.id).filter(x => x.id !== parent?.id && !isIdea(x) && x.kind !== 'area')];
  // le livre ou le projet qui sert de groupe est déjà sous le titre (sa feuille permet de l'ouvrir)
  const top = !edit && it.kind === 'note' && isMine(it) ? groupOf(it) : '';
  return list.filter(x => 'i:' + x.id !== top).map(x => `<div class="note-in"><button data-act="edit" data-id="${x.id}"><span>${x.kind === 'book' ? 'Dans le livre' : esc(kindLabel(x.kind))}</span><b>${esc(x.title) || 'Sans titre'}</b></button>${edit ? `<button class="x" data-act="${x === parent ? 'note-unfile' : 'link-del'}" data-id="${x.id}" aria-label="Retirer le lien">×</button>` : ''}</div>`).join('');
}

function linksHTML(it, own, all) {
  const edges = own.filter(e => e.type !== 'link' || isIdea(S.items.get(e.from === it.id ? e.to : e.from)));
  const map = S.ui.noteLinks === 'carte';
  return `<section class="note-links"><div class="nl-head"><span class="sub-title">Liens${edges.length ? ` (${edges.length})` : ''}</span></div>
    ${edges.length ? `<div class="seg full">${[['phrases', 'Phrases'], ['carte', 'Carte']].map(([v, l]) => `<button class="${map === (v === 'carte') ? 'on' : ''}" data-act="links-view" data-v="${v}">${l}</button>`).join('')}</div>` : ''}
    ${edges.length ? (map ? aroundHTML(it, edges, all) : listHTML(it, edges)) : '<p class="muted small">Aucun lien. Écris [[ dans le texte, ou relie une note ici.</p>'}
    ${canEdit(it) ? `<button class="link small-link" data-act="link-open" data-id="${it.id}">+ Lier à…</button>` : ''}</section>`;
}

// Classement en écriture : dossier et lien web pour une note, à lire / lu pour un signet, tags pour les deux
function pills(it) {
  const tags = (it.tags || []).join(', ');
  const field = (icon, f, value, label, type = 'text') =>
    `<label class="npill">${icon}<input type="${type}" data-f="${f}" id="f-${f}" value="${esc(value)}" placeholder="${label}" aria-label="${label}" size="${Math.min(24, Math.max(label.length, value.length))}" autocomplete="off"></label>`;
  const tagsF = field('<span aria-hidden="true">#</span>', 'tags', tags, 'Tags');
  if (it.kind === 'bookmark') {
    return `<div class="pills">${seg('status', it.status === 'done' ? 'done' : 'active', [['active', 'À lire'], ['done', 'Lu']])}${tagsF}</div>`;
  }
  return `<div class="pills">
    ${groupPill(it)}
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
  dropDraft();
  const it = saveItem(newItem(fields));
  SH.draftId = it.id;
  openEditor(it.id, { focus: fields.kind === 'bookmark' ? 'url' : 'title', tab: 'edit', fresh: true });
}
