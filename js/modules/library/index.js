import { I } from '../../core/util.js';
import { S, patch, saveItem } from '../../core/store.js';
import { registerModule } from '../../core/modules.js';
import { SH, openEditor, renderEditor, toast } from '../../core/ui.js';
import { newBook, metaOf, editMeta, setState, setFinished } from './model.js';
import { views, bookRow } from './views.js';
import { noteActs } from './notes.js';
import './drag.js';
import { editorHTML, setField, setPhoto } from './editor.js';

// ---------------------------------------------------------------------------
// Module « Bibliothèque » : les livres à lire, en cours et lus, avec note et avis.
// ---------------------------------------------------------------------------
const acts = {
  ...noteActs,
  'bk-state': el => { setState(SH.editingId, el.dataset.v); renderEditor(); },
  // retoucher la note actuelle l'efface
  'bk-rate': el => {
    const b = S.items.get(SH.editingId), n = +el.dataset.v;
    if (!b) return;
    editMeta(b.id, { rating: metaOf(b).rating === n ? 0 : n });
    renderEditor();
  },
  'bk-photo-del': () => { patch(SH.editingId, { image_path: null }); renderEditor(); },
  'bk-finish': el => {
    const b = S.items.get(el.dataset.id);
    if (!b) return;
    const before = { status: b.status, completed_at: b.completed_at, meta: b.meta };
    setState(b.id, 'read');
    toast('Ajouté aux livres lus', () => patch(b.id, before));
  }
};

function onInput(t) {
  if (t.dataset.bk !== 'author') return false;
  editMeta(SH.editingId, { author: t.value }, { render: false });
  return true;
}
function onChange(t) {
  if (t.dataset.bk === 'finished') { setFinished(SH.editingId, t.value); return true; }
  if (t.dataset.bk === 'photo') {
    const file = t.files?.[0];
    t.value = '';
    setPhoto(SH.editingId, file);
    return true;
  }
  return false;
}

function fab() {
  const b = saveItem(newBook());
  SH.draftId = b.id;
  openEditor(b.id, { focus: 'title' });
}

registerModule({
  id: 'library',
  label: 'Bibliothèque',
  icon: I.book,
  description: 'Tes livres à lire, en cours et lus, avec ta note, ton avis et la couverture.',
  defaultOn: false,
  home: 'library',
  tabs: [['library', 'Bibliothèque', I.book]],
  kinds: ['book'],
  kindLabel: { book: 'Livre' },
  views, acts, fab, onInput, onChange,
  ui: { bkSel: null, bkTag: '', bkRel: 'example' },
  editor: editorHTML,
  setField,
  row: bookRow,
  searchable: () => true
});
