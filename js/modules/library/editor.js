import { esc, I, fRow } from '../../core/util.js';
import { S, patch } from '../../core/store.js';
import { SH, renderEditor, sheetHead, trailBack, toast } from '../../core/ui.js';
import { uploadImage } from '../../core/images.js';
import { linksBlock } from '../../core/links.js';
import { shareBlock } from '../../core/share.js';
import { metaOf, stateOf, finishedDay } from './model.js';
import { cover, stars } from './views.js';
import { notesTab, notesOf, isBookNote } from './notes.js';

// ---------------------------------------------------------------------------
// Fiche d'un livre : en-tête, puis deux onglets, Livre (auteur, statut, note, avis) et Notes (carte des idées)
// ---------------------------------------------------------------------------
const STATES = [['toread', 'À lire'], ['reading', 'En cours'], ['read', 'Lu']];

export function editorHTML(b) {
  const m = metaOf(b), state = stateOf(b);
  const stateSeg = `<div class="seg">${STATES.map(([v, l]) => `<button type="button" class="${state === v ? 'on' : ''}" data-act="bk-state" data-v="${v}">${l}</button>`).join('')}</div>`;
  const rating = `<div class="bk-rate">${[1, 2, 3, 4, 5].map(n => `<button type="button" class="${n <= (m.rating || 0) ? 'on' : ''}" data-act="bk-rate" data-v="${n}" aria-label="${n} sur 5">${n <= (m.rating || 0) ? '★' : '☆'}</button>`).join('')}</div>`;
  const tab = SH.tab === 'notes' ? 'notes' : 'livre', n = notesOf(b).length;
  const head = sheetHead('Livre', { leftHtml: trailBack() }) +
    `<div class="bk-top">${cover(b)}
      <div><input class="title-input" data-f="title" id="f-title" value="${esc(b.title)}" placeholder="Titre du livre" autocomplete="off">
        <div class="muted small">${esc(m.author || '')}</div>${stars(m.rating)}</div>
    </div>
    <div class="ptabs" role="tablist">${[['livre', 'Livre', 0], ['notes', 'Notes', n]].map(([v, l, c]) => `<button type="button" role="tab" aria-selected="${tab === v}" class="${tab === v ? 'on' : ''}" data-act="bk-tab" data-v="${v}">${l}${c ? `<small>${c}</small>` : ''}</button>`).join('')}</div>`;
  if (tab === 'notes') return head + notesTab(b);
  return head + `<div class="fields">
      ${fRow('Auteur', `<input data-bk="author" value="${esc(m.author || '')}" autocomplete="off">`)}
      ${fRow('Statut', stateSeg)}
      ${state === 'read' ? fRow('Fini le', `<input type="date" data-bk="finished" value="${finishedDay(b)}">`) : ''}
      ${fRow('Note', rating)}
    </div>
    <textarea class="notes-input" data-f="body" rows="5" placeholder="Ton avis, une phrase à garder…">${esc(b.body)}</textarea>
    <div class="bk-head-tools">
      <label class="btn">${I.camera} ${b.image_path ? 'Changer la couverture' : 'Ajouter la couverture'}<input type="file" accept="image/*" data-bk="photo" hidden></label>
      ${b.image_path ? '<button type="button" class="btn" data-act="bk-photo-del">Retirer</button>' : ''}
    </div>
    ${linksBlock(b, '', null, isBookNote)}${shareBlock(b)}`;
}

export function setField(id, f, v) {
  if (S.items.has(id)) patch(id, { [f]: v });
}

// Couverture : réduite puis envoyée (hors ligne : message, la fiche reste intacte)
export async function setPhoto(id, file) {
  if (!file) return;
  try {
    patch(id, { image_path: await uploadImage(file) });
  } catch (e) { toast(e.message || 'Envoi de la photo impossible'); return; }
  if (SH.editingId === id) renderEditor();
}
