import { $, esc, I } from '../../core/util.js';
import { S, patch, ofKind, canEdit } from '../../core/store.js';
import { SH, sheet, sheetHead, showSheet, closeSheet, openEditor, render, toast } from '../../core/ui.js';

// ---------------------------------------------------------------------------
// Dossiers des notes, sans schéma : chemin « Jardin/Arbres » dans meta.folder.
// Un dossier existe tant qu'au moins une note est rangée dedans.
// ---------------------------------------------------------------------------
export const folderOf = it => it.meta?.folder || '';
const nameOf = path => path.slice(path.lastIndexOf('/') + 1);
const parentOf = path => path.slice(0, Math.max(0, path.lastIndexOf('/')));
const inside = (path, root) => path === root || path.startsWith(root + '/');
const clean = s => s.replace(/\//g, ' ').replace(/\s+/g, ' ').trim();

// Tous les dossiers, parents compris, dans l'ordre de l'arbre
function folders(list = ofKind('note')) {
  const set = new Set();
  for (const n of list) {
    const parts = folderOf(n).split('/').filter(Boolean);
    parts.forEach((_, i) => set.add(parts.slice(0, i + 1).join('/')));
  }
  return [...set].sort((a, b) => {
    const x = a.split('/'), y = b.split('/');
    for (let i = 0; i < Math.min(x.length, y.length); i++) { const c = x[i].localeCompare(y[i], 'fr'); if (c) return c; }
    return x.length - y.length;
  });
}

const leaf = (n, depth) => `<div class="tree-note" style="--d:${depth}" data-act="edit" data-id="${n.id}">${n.pinned ? `<span class="pin-mark" aria-label="Épinglé">${I.pin}</span>` : ''}${esc(n.title) || '<i>Sans titre</i>'}</div>`;

// Notes et signets rangés par projet, en tête de la liste ; un élément lié à deux projets figure sous les deux
export function projectsHTML(list, projectsOf) {
  const groups = new Map();
  for (const n of list) for (const p of projectsOf(n)) groups.set(p, [...(groups.get(p) || []), n]);
  const open = new Set(S.ui.openFolders);
  return [...groups].sort(([a], [b]) => a.title.localeCompare(b.title, 'fr')).map(([p, notes]) => {
    const key = 'projet:' + p.id, on = open.has(key);
    return `<div class="tree-folder ${on ? 'open' : ''}" style="--d:0"><button class="tree-toggle" data-act="folder-toggle" data-v="${key}" aria-expanded="${on}"><span class="chev">${I.right}</span><span>${esc(p.title) || 'Sans titre'}</span><em>${notes.length}</em></button></div>${on ? notes.map(n => leaf(n, 1)).join('') : ''}`;
  }).join('');
}

// list : notes déjà triées ; loose : titre posé avant les notes sans dossier
export function treeHTML(list, loose = '') {
  const open = new Set(S.ui.openFolders);
  const level = (parent, depth) => folders(list).filter(f => parentOf(f) === parent).map(f => {
    const on = open.has(f);
    return `<div class="tree-folder ${on ? 'open' : ''}" style="--d:${depth}">
        <button class="tree-toggle" data-act="folder-toggle" data-v="${esc(f)}" aria-expanded="${on}"><span class="chev">${I.right}</span><span>${esc(nameOf(f))}</span><em>${list.filter(n => inside(folderOf(n), f)).length}</em></button>
        <button class="tree-more" data-act="folder-edit" data-v="${esc(f)}" aria-label="Renommer ou retirer le dossier">⋯</button>
      </div>${on ? level(f, depth + 1) + list.filter(n => folderOf(n) === f).map(n => leaf(n, depth + 1)).join('') : ''}`;
  }).join('');
  const rest = list.filter(n => !folderOf(n));
  return `<div class="tree">${level('', 0)}${rest.length ? loose : ''}${rest.map(n => leaf(n, 0)).join('')}</div>`;
}

function setFolder(n, path) {
  const meta = { ...(n.meta || {}) };
  if (path) meta.folder = path; else delete meta.folder;
  patch(n.id, { meta });
}

// ---------------------------------------------------------------------------
// Feuille « Dossier » d'une note (sous-feuille de l'éditeur, comme « Lier à… »)
// ---------------------------------------------------------------------------
function openPicker() {
  const it = S.items.get(SH.editingId);
  if (!it || !canEdit(it)) return;
  SH.mode = 'link';
  const cur = folderOf(it);
  const all = folders();
  const row = (path, label, depth) => `<button class="tree-pick ${path === cur ? 'on' : ''}" style="--d:${depth}" data-act="folder-set" data-v="${esc(path)}">${esc(label)}</button>`;
  sheet.innerHTML = `<div class="sheet-head"><button class="link" data-act="folder-back">Retour</button><span class="sheet-kind">Dossier</span><span></span></div>
    <div class="tree">${row('', 'Aucun', 0)}${all.map(f => row(f, nameOf(f), f.split('/').length - 1)).join('')}</div>
    <form class="folder-new" data-form="folder-new">
      <input id="folder-name" placeholder="Nouveau dossier" autocomplete="off" enterkeyhint="done">
      ${all.length ? `<select id="folder-parent" aria-label="Ranger le nouveau dossier dans"><option value="">Au premier niveau</option>${all.map(f => `<option value="${esc(f)}" ${f === cur ? 'selected' : ''}>Dans ${esc(f.split('/').join(' › '))}</option>`).join('')}</select>` : ''}
      <button class="btn primary">Créer et ranger</button>
    </form>`;
  showSheet();
  sheet.scrollTop = 0;
}
function choose(path) {
  const it = S.items.get(SH.editingId);
  if (!it) return;
  setFolder(it, path);
  // le dossier reste ouvert dans la liste
  if (path) S.ui.openFolders = [...new Set([...S.ui.openFolders, ...path.split('/').map((_, i, a) => a.slice(0, i + 1).join('/'))])];
  openEditor(it.id);
}

// ---------------------------------------------------------------------------
// Feuille d'un dossier : renommer ou retirer (les notes remontent d'un niveau)
// ---------------------------------------------------------------------------
function openFolder(path) {
  SH.mode = 'folder';
  sheet.innerHTML = `${sheetHead('Dossier', { ok: 'Fermer' })}
    <form class="folder-new" data-form="folder-rename" data-v="${esc(path)}">
      <input id="folder-name" value="${esc(nameOf(path))}" autocomplete="off" enterkeyhint="done">
      <button class="btn primary">Renommer</button>
    </form>
    <button class="btn danger block" data-act="folder-remove" data-v="${esc(path)}">Retirer le dossier</button>
    <p class="muted">Les notes ne sont pas supprimées : elles remontent d’un niveau.</p>`;
  showSheet({ over: true });
}
// Remplace le préfixe `from` par `to` sur toutes les notes du dossier, annulable
function moveFolder(from, to, msg) {
  const before = ofKind('note').filter(n => inside(folderOf(n), from)).map(n => [n.id, folderOf(n)]);
  for (const [id, path] of before) setFolder(S.items.get(id), [to, path.slice(from.length + 1)].filter(Boolean).join('/'));
  S.ui.openFolders = S.ui.openFolders.map(f => (inside(f, from) ? [to, f.slice(from.length + 1)].filter(Boolean).join('/') : f)).filter(Boolean);
  closeSheet();
  toast(msg, () => { before.forEach(([id, path]) => setFolder(S.items.get(id), path)); });
}

export const folderActs = {
  'folder-toggle': el => {
    const f = el.dataset.v, open = S.ui.openFolders;
    S.ui.openFolders = open.includes(f) ? open.filter(x => x !== f) : [...open, f];
    render();
  },
  'folder-pick': () => openPicker(),
  'folder-back': () => openEditor(SH.editingId),
  'folder-set': el => choose(el.dataset.v),
  'folder-edit': el => openFolder(el.dataset.v),
  'folder-remove': el => moveFolder(el.dataset.v, parentOf(el.dataset.v), 'Dossier retiré')
};

export const folderForms = {
  'folder-new': () => {
    const name = clean($('#folder-name').value);
    if (name) choose([$('#folder-parent')?.value, name].filter(Boolean).join('/'));
  },
  'folder-rename': f => {
    const from = f.dataset.v, name = clean($('#folder-name').value);
    if (!name || name === nameOf(from)) return;
    moveFolder(from, [parentOf(from), name].filter(Boolean).join('/'), 'Dossier renommé');
  }
};
