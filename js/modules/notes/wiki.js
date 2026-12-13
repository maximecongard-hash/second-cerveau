import { $, esc } from '../../core/util.js';
import { S, newItem, saveItem, patch, live, findByTitle, canEdit } from '../../core/store.js';
import { SH } from '../../core/ui.js';
import { kindLabel } from '../../core/links.js';
import { folderOf } from './folders.js';
import { repaint } from './live.js';

// ---------------------------------------------------------------------------
// Saisie d'un [[lien]] : pastilles de titres juste au-dessus du clavier
// ---------------------------------------------------------------------------
const RANK = { note: 0, bookmark: 1, project: 2, task: 3 };
const fold = s => s.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
let bar = null, area = null;

// « [[abc » non refermé juste avant le curseur
function pending(t) {
  if (t.selectionStart !== t.selectionEnd) return null;
  const m = t.value.slice(0, t.selectionStart).match(/\[\[([^[\]\n]{0,60})$/);
  return m ? { q: m[1], from: t.selectionStart - m[1].length - 2 } : null;
}
const isNoteBody = t => SH.mode === 'editor' && t?.tagName === 'TEXTAREA' && t.dataset.f === 'body' && t.closest('#sheet') && ['note', 'bookmark'].includes(S.items.get(SH.editingId)?.kind);

const hide = () => { if (bar) bar.hidden = true; area = null; };

// Lien sous le curseur : le texte se modifie, la barre sert à l'ouvrir
function linkAt(t) {
  const at = t.selectionStart, from = t.value.lastIndexOf('\n', at - 1) + 1;
  const end = t.value.indexOf('\n', at), line = t.value.slice(from, end < 0 ? t.value.length : end), pos = at - from;
  for (const m of line.matchAll(/\[\[([^[\]]+)\]\]|https?:\/\/[^\s<)]+/g)) {
    if (pos <= m.index || pos >= m.index + m[0].length) continue;
    return m[1] ? `<button class="chip" data-act="wiki" data-title="${esc(m[1])}">Ouvrir « ${esc(m[1])} »</button>`
      : `<a class="chip" href="${esc(m[0])}" target="_blank" rel="noopener">Ouvrir le lien</a>`;
  }
  return '';
}

// La barre suit le haut du clavier (la fenêtre visible rétrécit, pas la page)
function place() {
  const v = window.visualViewport;
  if (bar && !bar.hidden && v) bar.style.bottom = Math.max(0, window.innerHeight - v.height - v.offsetTop) + 'px';
}

function show(t) {
  if (!isNoteBody(t) || !canEdit(S.items.get(SH.editingId))) return hide();
  const open = t.selectionStart === t.selectionEnd && linkAt(t), p = !open && pending(t);
  if (!p && !open) return hide();
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'wiki-bar';
    // garde le clavier ouvert : la pastille ne doit pas prendre le curseur
    bar.addEventListener('mousedown', e => e.preventDefault());
    $('#sheet-wrap').appendChild(bar);
  }
  area = t;
  if (open) { bar.innerHTML = open; bar.hidden = false; place(); return; }
  const q = fold(p.q.trim());
  const hits = live()
    .filter(i => i.id !== SH.editingId && i.kind in RANK && i.title.trim() && !/[[\]]/.test(i.title) && fold(i.title).includes(q))
    .sort((a, b) => fold(b.title).startsWith(q) - fold(a.title).startsWith(q) || RANK[a.kind] - RANK[b.kind] || b.updated_at.localeCompare(a.updated_at))
    .slice(0, 8);
  const create = p.q.trim() && !findByTitle(p.q) ? `<button class="chip new" data-act="wiki-new">+ Créer « ${esc(p.q.trim())} »</button>` : '';
  bar.innerHTML = hits.map(i => `<button class="chip" data-act="wiki-pick" data-title="${esc(i.title.trim())}">${i.kind === 'note' ? '' : `<small>${esc(kindLabel(i.kind))}</small> `}${esc(i.title)}</button>`).join('') + create;
  bar.hidden = !bar.innerHTML;
  place();
}

function insert(title) {
  const p = area && pending(area);
  if (!p) return hide();
  const t = area;
  const end = t.selectionStart + (t.value.startsWith(']]', t.selectionStart) ? 2 : 0);
  t.setRangeText(`[[${title}]]`, p.from, end, 'end');
  patch(SH.editingId, { body: t.value });
  repaint(t);
  hide();
  t.focus();
}

export const wikiActs = {
  'wiki-pick': el => insert(el.dataset.title),
  'wiki-new': () => {
    const p = area && pending(area);
    const title = p?.q.trim();
    if (!title) return;
    const folder = folderOf(S.items.get(SH.editingId));
    saveItem(newItem({ kind: 'note', title, ...(folder ? { meta: { folder } } : {}) }));
    insert(title);
  }
};

export const wikiInput = t => { if (isNoteBody(t)) { repaint(t); show(t); } };

// curseur déplacé sans saisie, champ quitté, clavier qui bouge
document.addEventListener('selectionchange', () => { if (isNoteBody(document.activeElement)) show(document.activeElement); });
document.addEventListener('focusout', e => { if (e.target === area) setTimeout(() => { if (document.activeElement !== area) hide(); }, 150); });
// feuille redessinée ou fermée : le champ n'existe plus, la barre non plus
new MutationObserver(() => { if (area && !area.isConnected) hide(); }).observe($('#sheet'), { childList: true });
window.visualViewport?.addEventListener('resize', place);
window.visualViewport?.addEventListener('scroll', place);
