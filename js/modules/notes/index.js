import { $, I } from '../../core/util.js';
import { S, newItem, saveItem, patch, findByTitle, canEdit } from '../../core/store.js';
import { registerModule } from '../../core/modules.js';
import { newNotes } from '../../core/share.js';
import { SH, sheet, route, hasDock, render, queueRender, markDock, renderEditor, closeSheet, toast } from '../../core/ui.js';
import { hydrateImages } from '../../core/images.js';
import { KINDS, views, anyRow, notesList, bookmarksList } from './views.js';
import { editorHTML, setField, createAndEdit } from './editor.js';
import { groupActs, groupForms } from './groups.js';
import { mapActs, isWide } from './map.js';
import { wikiActs, wikiInput } from './wiki.js';
import { renameCitations, projectsOf } from '../../core/links.js';

// ---------------------------------------------------------------------------
// Module « Notes » : notes Markdown, signets à lire, éléments épinglés
// Les liens avec les tâches et projets passent par le cœur (core/links.js).
// ---------------------------------------------------------------------------
const acts = {
  ...groupActs, ...mapActs, ...wikiActs,
  'note-edit': () => { SH.tab = 'edit'; renderEditor(); },
  // « OK » : retour à la lecture ; une note restée vide se ferme (et part à la corbeille, comme avant)
  'note-ok': () => {
    document.activeElement?.blur(); // titre modifié : ses citations suivent avant le nouveau rendu
    const it = S.items.get(SH.editingId);
    if (it && !it.title.trim() && !it.body.trim() && !it.url && !it.image_path) { closeSheet(); return; }
    SH.tab = 'read';
    renderEditor();
    sheet.scrollTop = 0;
  },
  'note-kind': el => {
    const it = S.items.get(SH.editingId);
    const kind = el.dataset.v;
    if (!it || it.kind === kind) return;
    // un signet « lu » redevient une note active, et inversement
    patch(it.id, { kind, status: 'active', completed_at: null });
    renderEditor();
  },
  // le champ « + Action liée » ne s'ouvre qu'à la demande, depuis la barre du bas
  'note-task-open': el => {
    S.ui.noteTaskFor = S.ui.noteTaskFor === el.dataset.id ? null : el.dataset.id;
    renderEditor();
    $('#ed-note-task')?.focus();
  },
  // retirer le projet depuis « Liés »
  'note-unfile': () => {
    const it = S.items.get(SH.editingId);
    if (!it || !canEdit(it)) return;
    const before = it.parent_id;
    patch(it.id, { parent_id: null });
    renderEditor();
    toast('Projet retiré', () => { patch(it.id, { parent_id: before }); if (SH.editingId === it.id) renderEditor(); });
  },
  'note-scope': el => { S.ui.noteScope = el.dataset.v; S.ui.noteTag = null; render(); },
  'note-tag': el => { S.ui.noteTag = S.ui.noteTag === el.dataset.v ? null : el.dataset.v; render(); },
  'loose-all': () => { S.ui.looseAll = true; render(); },
  'note-create': () => {
    const title = S.ui.noteQuery.trim();
    S.ui.noteQuery = '';
    render();
    createAndEdit({ kind: 'note', title });
    sheet.querySelector('textarea')?.focus({ preventScroll: true });
  },
  'bm-tag': el => { S.ui.bmTag = S.ui.bmTag === el.dataset.v ? null : el.dataset.v; render(); },
  'bm-filter': el => { S.ui.bmFilter = el.dataset.v; render(); }
};

const forms = {
  ...groupForms,
  // prochaine action liée à la note ou au signet (et rattachée à son projet)
  'note-task': f => {
    const input = f.querySelector('input'), v = input.value.trim();
    const it = S.items.get(f.dataset.id);
    if (!v || !it) return;
    saveItem(newItem({ kind: 'task', title: v, links: [it.id], parent_id: projectsOf(it)[0]?.id || null }));
    input.value = '';
    toast('Action ajoutée');
    if (SH.mode === 'editor') { renderEditor(); $('#ed-note-task')?.focus(); }
  }
};

function onInput(t) {
  wikiInput(t);
  const live = t.dataset.live;
  if (live !== 'notes' && live !== 'bookmarks') return false;
  const box = $(live === 'notes' ? '#notes-list' : '#bm-list');
  if (live === 'notes') { S.ui.noteQuery = t.value; box.innerHTML = notesList(); }
  else { S.ui.bmQuery = t.value; box.innerHTML = bookmarksList(); }
  hydrateImages(box);
  markDock();
  return true;
}

// Titre d'une note ou d'un signet modifié : ses citations suivent
function onChange(t) {
  if (SH.mode !== 'editor' || t.id !== 'f-title' || !KINDS.includes(S.items.get(SH.editingId)?.kind)) return false;
  renameCitations(SH.editingId, t.dataset.old || '', t.value);
  t.dataset.old = t.value;
  return false;
}

function fab(v) {
  if (v === 'bookmark') createAndEdit({ kind: 'bookmark', tags: S.ui.bmTag ? [S.ui.bmTag] : [] });
  else createAndEdit({ kind: 'note', tags: S.ui.noteTag ? [S.ui.noteTag] : [] });
}

// Raccourcis clavier. Haut et bas : note voisine dans la liste (deux colonnes seulement).
// Une note peut être listée deux fois (deux projets) : on repart de la ligne où l'on était.
let lastRow = -1;
function step(d) {
  if (!hasDock()) return false;
  const rows = [...document.querySelectorAll('#main [data-act="edit"]')];
  if (!rows.length) return false;
  const cur = rows[lastRow]?.classList.contains('sel') ? lastRow : rows.findIndex(r => r.classList.contains('sel'));
  const i = cur < 0 ? (d > 0 ? 0 : rows.length - 1) : cur + d;
  if (!rows[i]) return;
  lastRow = i;
  rows[i].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); // un point de la carte n'a pas de click()
  rows[i].scrollIntoView({ block: 'nearest' });
}
const press = sel => { const b = sheet.querySelector(sel); if (!b) return false; b.click(); };
const keys = {
  ArrowUp: { run: () => step(-1), repeat: true },
  ArrowDown: { run: () => step(1), repeat: true },
  e: { sheet: true, run: () => { if (press('[data-act="note-edit"]') === false) return false; sheet.querySelector('textarea')?.focus({ preventScroll: true }); } },
  // « OK », sauf dans le champ « + Action liée » : son texte n'est pas encore enregistré
  'mod+Enter': { sheet: true, typing: true, run: () => (document.activeElement?.closest('form') ? false : press('[data-act="note-ok"]')) }
};

// Une ou deux colonnes : on redessine quand la largeur change de camp, et la carte dès que la fenêtre change
let wide = isWide();
addEventListener('resize', () => { if (wide !== isWide() || (wide && $('.np-map'))) { wide = isWide(); queueRender(); } });

registerModule({
  id: 'notes',
  label: 'Notes',
  icon: I.note,
  description: 'Notes en Markdown, signets à lire, éléments épinglés. Reliés aux tâches et aux projets.',
  defaultOn: true,
  home: 'notes',
  alert: true,
  badge: () => newNotes().length,
  tabs: [
    ['notes', 'Notes', I.note],
    ['bookmarks', 'Signets', I.link],
    ['pinned', 'Épinglés', I.pin]
  ],
  kinds: KINDS,
  ownTrash: KINDS,
  kindLabel: { note: 'Note', bookmark: 'Signet' },
  views, acts, forms, fab, keys,
  keyHelp: [['Note voisine', ['↑', '↓']], ['Modifier', ['E']], ['Terminer', ['mod Entrée']]],
  quickAdd: () => fab(route().name === 'bookmarks' ? 'bookmark' : 'note'),
  ui: { noteScope: 'mine', noteTag: null, noteQuery: '', bmFilter: 'todo', bmTag: null, bmQuery: '', noteView: 'plan', shutGroups: [], looseAll: false, mapGroup: null, noteLinks: 'phrases', noteFar: false, relOpen: null, noteTaskFor: null },
  editor: editorHTML,
  setField,
  row: anyRow,
  searchable: () => true,
  onInput, onChange
});
