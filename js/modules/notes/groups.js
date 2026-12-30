import { $, esc, domain } from '../../core/util.js';
import { S, patch, ofKind, live, linkedIds, canEdit } from '../../core/store.js';
import { SH, sheet, sheetHead, showSheet, closeSheet, openEditor, render, toast } from '../../core/ui.js';

// ---------------------------------------------------------------------------
// Groupes des notes, sans schéma. Une note est dans un seul groupe, trouvé dans cet ordre :
//   meta.group  : choisi à la main (identifiant d'un livre ou d'un projet, « - » pour aucun) ;
//   meta.folder : dossier, « Jardin » ou « Jardin/Arbres » ; il existe tant qu'une note est dedans ;
//   sinon le livre lié à la note, sinon son projet.
// Ranger ne pose jamais de lien : un lien vers un élément partagé montrerait la note aux invités.
// Clé d'un groupe : « f:chemin » pour un dossier, « i:identifiant » pour un livre ou un projet, '' sans groupe.
// ---------------------------------------------------------------------------
export const nameOfNote = n => n.title.trim() || (n.url ? domain(n.url) : 'Sans titre');
const HOSTS = ['book', 'project'];
const host = id => { const x = id && S.items.get(id); return x && x.status !== 'trashed' && HOSTS.includes(x.kind) ? x : null; };

export function groupOf(it) {
  const { group, folder } = it.meta || {};
  if (group === '-') return '';
  if (host(group)) return 'i:' + group;
  if (folder) return 'f:' + folder;
  const around = [it.parent_id, ...linkedIds(it.id)].map(host).filter(Boolean);
  const found = around.find(x => x.kind === 'book') || around[0];
  return found ? 'i:' + found.id : '';
}
export const groupName = key => (key.startsWith('f:') ? key.slice(2).split('/').join(' › ') : S.items.get(key.slice(2))?.title.trim() || 'Sans titre');
// Champs d'une note neuve à ranger dans le même groupe
export const groupMeta = key => (!key ? {} : key.startsWith('f:') ? { folder: key.slice(2) } : { group: key.slice(2) });

// Map clé → notes, dans l'ordre des noms ; les notes sans groupe n'y sont pas
export function groupsOf(list) {
  const map = new Map();
  for (const n of list) { const k = groupOf(n); if (k) map.set(k, [...(map.get(k) || []), n]); }
  return new Map([...map].sort(([a], [b]) => groupName(a).localeCompare(groupName(b), 'fr')));
}

// Couleur tirée de la clé ; deux groupes affichés ensemble évitent d'avoir la même
export function colorsOf(keys) {
  const used = new Set(), out = new Map();
  for (const k of keys) {
    let h = 0;
    for (const c of k) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    let n = h % 9;
    for (let i = 0; i < 9 && used.has(n); i++) n = (n + 1) % 9;
    used.add(n);
    out.set(k, `var(--cover-${n + 1})`);
  }
  return out;
}
export const allGroups = () => groupsOf([...ofKind('note'), ...ofKind('bookmark')]);

// Groupe conseillé : le plus fréquent parmi les notes liées, sinon celui d'une note dont l'une cite le titre de l'autre
export function guessGroup(n, notes, edges) {
  const near = edges.filter(e => e.from === n.id || e.to === n.id).map(e => S.items.get(e.from === n.id ? e.to : e.from));
  const votes = list => {
    const c = new Map();
    for (const x of list) { const k = x && groupOf(x); if (k) c.set(k, (c.get(k) || 0) + 1); }
    return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  };
  const text = x => (x.title + ' ' + x.body).toLowerCase();
  const says = (x, y) => y.title.trim().length > 4 && text(x).includes(y.title.trim().toLowerCase());
  return votes(near) || votes(notes.filter(x => x.id !== n.id && (says(n, x) || says(x, n))));
}

function setGroup(id, key) {
  const it = S.items.get(id);
  if (!it || !canEdit(it)) return;
  const before = it.meta || {}, meta = { ...before };
  delete meta.group;
  delete meta.folder;
  Object.assign(meta, groupMeta(key));
  // sans groupe : à noter seulement si un livre ou un projet reprendrait la note
  if (!key && groupOf({ ...it, meta })) meta.group = '-';
  patch(id, { meta });
  const again = () => { if (SH.mode === 'editor' && SH.editingId === id) openEditor(id); };
  toast(key ? `Rangée dans « ${groupName(key)} »` : 'Sans groupe', () => { patch(id, { meta: before }); again(); });
}

// ---------------------------------------------------------------------------
// Feuille « Groupe » d'une note : depuis la note (retour à elle) ou depuis la liste
// ---------------------------------------------------------------------------
let picked = null, fromNote = false;
function openPicker(id) {
  const it = S.items.get(id);
  if (!it || !canEdit(it)) return;
  picked = id;
  fromNote = SH.mode === 'editor' && SH.editingId === id;
  SH.mode = fromNote ? 'link' : 'folder';
  const cur = groupOf(it), used = [...allGroups().keys()], colors = colorsOf(used);
  const others = live().filter(x => HOSTS.includes(x.kind) && x.status !== 'done' && !used.includes('i:' + x.id)).sort((a, b) => a.title.localeCompare(b.title, 'fr'));
  const one = (k, label, c) => `<button class="chip ${k === cur ? 'on' : ''}" data-act="group-set" data-v="${esc(k)}">${c ? `<i class="g-dot" style="background:${c}"></i>` : ''}<span>${esc(label)}</span></button>`;
  const inItem = cur.startsWith('i:') && S.items.get(cur.slice(2));
  sheet.innerHTML = `<div class="sheet-head"><button class="link" data-act="group-back">${fromNote ? 'Retour' : 'Annuler'}</button><span class="sheet-kind">Groupe</span><span></span></div>
    <p class="muted small">Pour « ${esc(nameOfNote(it))} »</p>
    <div class="chips wrap g-pick">${used.map(k => one(k, groupName(k), colors.get(k))).join('')}${one('', 'Aucun')}</div>
    <form class="folder-new" data-form="group-new"><input id="group-name" placeholder="Nouveau groupe" aria-label="Nouveau groupe" autocomplete="off" enterkeyhint="done"><button class="btn primary">Créer et ranger</button></form>
    ${others.length ? `<div class="sub-title">Livres et projets</div><div class="chips wrap g-pick">${others.map(x => one('i:' + x.id, x.title || 'Sans titre')).join('')}</div>` : ''}
    ${inItem ? `<button class="link small-link" data-act="edit" data-id="${inItem.id}">Ouvrir « ${esc(inItem.title)} »</button>` : ''}`;
  showSheet({ over: !fromNote });
  sheet.scrollTop = 0;
}
function choose(key) {
  const id = picked;
  if (fromNote) { setGroup(id, key); openEditor(id); } else { closeSheet(); setGroup(id, key); }
}

// ---------------------------------------------------------------------------
// Feuille d'un dossier : renommer ou retirer (les notes remontent d'un niveau)
// ---------------------------------------------------------------------------
const nameOf = path => path.slice(path.lastIndexOf('/') + 1);
const parentOf = path => path.slice(0, Math.max(0, path.lastIndexOf('/')));
const inside = (path, root) => path === root || path.startsWith(root + '/');
const clean = s => s.replace(/\//g, ' ').replace(/\s+/g, ' ').trim();

function openFolder(path) {
  SH.mode = 'folder';
  sheet.innerHTML = `${sheetHead('Groupe', { ok: 'Fermer' })}
    <form class="folder-new" data-form="folder-rename" data-v="${esc(path)}">
      <input id="folder-name" value="${esc(nameOf(path))}" aria-label="Nom du groupe" autocomplete="off" enterkeyhint="done">
      <button class="btn primary">Renommer</button>
    </form>
    <button class="btn danger block" data-act="folder-remove" data-v="${esc(path)}">Retirer le groupe</button>
    <p class="muted">Les notes ne sont pas supprimées.</p>`;
  showSheet({ over: true });
}
// Remplace le préfixe `from` par `to` sur toutes les notes du dossier, annulable
function moveFolder(from, to, msg) {
  const before = ofKind('note').filter(n => inside(n.meta?.folder || '', from)).map(n => [n.id, n.meta]);
  for (const [id, m] of before) {
    const meta = { ...m }, path = [to, m.folder.slice(from.length + 1)].filter(Boolean).join('/');
    if (path) meta.folder = path; else delete meta.folder;
    patch(id, { meta });
  }
  closeSheet();
  toast(msg, () => before.forEach(([id, meta]) => patch(id, { meta })));
}

export const groupActs = {
  'group-fold': el => {
    const k = el.dataset.v, shut = S.ui.shutGroups;
    S.ui.shutGroups = shut.includes(k) ? shut.filter(x => x !== k) : [...shut, k];
    render();
  },
  'group-pick': el => openPicker(el.dataset.id),
  'group-back': () => (fromNote ? openEditor(picked) : closeSheet()),
  'group-set': el => choose(el.dataset.v),
  'group-put': el => setGroup(el.dataset.id, el.dataset.v),
  'group-edit': el => openFolder(el.dataset.v),
  'folder-remove': el => moveFolder(el.dataset.v, parentOf(el.dataset.v), 'Groupe retiré')
};

export const groupForms = {
  'group-new': () => {
    const name = clean($('#group-name').value);
    if (!name) return;
    // un groupe de ce nom existe déjà : on range dedans
    choose([...allGroups().keys()].find(k => groupName(k).toLowerCase() === name.toLowerCase()) || 'f:' + name);
  },
  'folder-rename': f => {
    const from = f.dataset.v, name = clean($('#folder-name').value);
    if (!name || name === nameOf(from)) return;
    moveFolder(from, [parentOf(from), name].filter(Boolean).join('/'), 'Groupe renommé');
  }
};
