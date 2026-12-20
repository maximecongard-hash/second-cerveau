import { esc, I, fRow } from '../../core/util.js';
import { S, patch } from '../../core/store.js';
import { SH, renderEditor, sheetHead, toast } from '../../core/ui.js';
import { uploadImage } from '../../core/images.js';
import { linksBlock } from '../../core/links.js';
import { shareBlock } from '../../core/share.js';
import { metaOf, stateOf, finishedDay } from './model.js';
import { cover } from './views.js';

// ---------------------------------------------------------------------------
// Fiche d'un livre : couverture, titre, auteur, statut, date de fin, note, avis
// ---------------------------------------------------------------------------
const STATES = [['toread', 'À lire'], ['reading', 'En cours'], ['read', 'Lu']];

export function editorHTML(b) {
  const m = metaOf(b), state = stateOf(b);
  const stateSeg = `<div class="seg">${STATES.map(([v, l]) => `<button type="button" class="${state === v ? 'on' : ''}" data-act="bk-state" data-v="${v}">${l}</button>`).join('')}</div>`;
  const rating = `<div class="bk-rate">${[1, 2, 3, 4, 5].map(n => `<button type="button" class="${n <= (m.rating || 0) ? 'on' : ''}" data-act="bk-rate" data-v="${n}" aria-label="${n} sur 5">${n <= (m.rating || 0) ? '★' : '☆'}</button>`).join('')}</div>`;
  return sheetHead('Livre') +
    `<div class="bk-head">${cover(b)}
      <div class="bk-head-tools">
        <label class="btn">${I.camera} ${b.image_path ? 'Changer' : 'Couverture'}<input type="file" accept="image/*" data-bk="photo" hidden></label>
        ${b.image_path ? '<button type="button" class="btn" data-act="bk-photo-del">Retirer</button>' : ''}
      </div>
    </div>
    <input class="title-input" data-f="title" id="f-title" value="${esc(b.title)}" placeholder="Titre du livre" autocomplete="off">
    <div class="fields">
      ${fRow('Auteur', `<input data-bk="author" value="${esc(m.author || '')}" autocomplete="off">`)}
      ${fRow('Statut', stateSeg)}
      ${state === 'read' ? fRow('Fini le', `<input type="date" data-bk="finished" value="${finishedDay(b)}">`) : ''}
      ${fRow('Note', rating)}
    </div>
    <textarea class="notes-input" data-f="body" rows="5" placeholder="Ton avis, une phrase à garder…">${esc(b.body)}</textarea>
    ${linksBlock(b)}${shareBlock(b)}`;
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
