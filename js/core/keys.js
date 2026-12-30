import { $, esc } from './util.js';
import { S } from './store.js';
import { ACTS, viewOwner, kindOwner, enabledModules } from './modules.js';
import { app, route, render, sheet, sheetHead, showSheet, SH, isDocked, closeSheet, closeSide } from './ui.js';

// ---------------------------------------------------------------------------
// Raccourcis clavier (Mac). Ici ceux de toute l'app ; chaque module déclare les siens dans `keys` (voir modules.js).
// Jamais pendant une saisie (sauf `typing`), ni quand une feuille est ouverte (sauf `sheet` et la fiche ancrée).
// Aucun raccourci ne supprime. Échap et la validation des feuilles (SH.onSubmit) sont dans events.js.
// ---------------------------------------------------------------------------
const MAC = /Mac|iP(hone|ad|od)/.test(navigator.platform);
const TYPING = 'input:not([type="checkbox"], [type="radio"], [type="file"], [type="button"]), textarea, select, [contenteditable="true"]';
const typing = () => !!document.activeElement?.matches(TYPING);

// Nom de la touche : lettre en minuscule, 'mod+k' avec Cmd (Ctrl hors Mac), chiffre lu à sa place sur le clavier
// (sur un clavier français, la touche 1 donne « & »)
function keyName(e) {
  if (e.altKey) return '';
  const mod = MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (!mod && (e.metaKey || e.ctrlKey)) return '';
  const digit = !mod && e.code.match(/^(?:Digit|Numpad)([1-9])$/);
  if (digit) return digit[1];
  if (!mod && e.key === '?') return '?'; // avec Majuscule sur la plupart des claviers
  if (e.shiftKey) return '';
  return (mod ? 'mod+' : '') + (e.key.length === 1 ? e.key.toLowerCase() : e.key);
}

function openSearch() {
  if (SH.mode && !['editor', 'menu', 'keys'].includes(SH.mode)) return false; // feuille à remplir : rien ne se perd
  document.activeElement?.blur(); // champ en cours : enregistré comme en touchant ailleurs
  if (route().name !== 'search') history.pushState(null, '', '#/search');
  if (SH.mode) closeSheet();
  closeSide();
  render();
  const q = $('#search-q');
  q.focus();
  q.select();
}
// Même effet qu'un clic dans la barre des modules : dernière page vue, ou accueil si le module est déjà ouvert
function openModule(n) {
  const link = app.querySelectorAll('.side-nav:not(.side-foot) > .side-mod')[n];
  if (!link) return false;
  link.click();
}
// Le module affiché s'il sait ajouter, sinon le premier qui sait (Organisation : « Noter »)
const quickAdd = () => {
  const own = viewOwner(route().name), m = own?.quickAdd ? own : enabledModules().find(x => x.quickAdd);
  return m ? m.quickAdd() : false;
};

// Liste ouverte par « ? » (la même touche la ferme) : ceux de toute l'app, puis ceux des modules actifs (`keyHelp`)
const CMD = MAC ? '⌘' : 'Ctrl';
function openHelp() {
  if (SH.mode === 'keys') { closeSheet(); return; }
  const mods = enabledModules(), n = Math.min(9, mods.length);
  const group = (title, rows) => `<section><h3 class="sub-title">${esc(title)}</h3>${rows.map(([label, keys]) => `<div class="kv"><span>${esc(label)}</span><span class="keys-k">${keys.map(k => `<kbd>${esc(k.replace('mod', CMD))}</kbd>`).join('')}</span></div>`).join('')}</section>`;
  const all = [['Noter', ['N']], ['Rechercher', ['mod K']], ['Ouvrir un module', [n > 1 ? `1 à ${n}` : '1']], ['Fermer la fiche', ['Échap']], ['Cette liste', ['?']]];
  SH.mode = 'keys';
  sheet.innerHTML = `${sheetHead('', { leftHtml: '<h2 class="keys-title">Raccourcis clavier</h2>', ok: 'Fermer' })}
    <div class="keys">${group('Partout', all)}<div>${mods.filter(m => m.keyHelp).map(m => group(m.label, m.keyHelp)).join('')}</div></div>`;
  showSheet({ over: true });
}
ACTS['keys-help'] = openHelp; // ligne des Réglages

const CORE_KEYS = { n: { run: quickAdd }, '?': { run: openHelp }, 'mod+k': { typing: true, sheet: true, run: openSearch } };
for (let i = 1; i <= 9; i++) CORE_KEYS[i] = { run: () => openModule(i - 1) };

function findKey(k) {
  if (CORE_KEYS[k]?.sheet) return CORE_KEYS[k];
  if (k === '?' && SH.mode === 'keys') return CORE_KEYS[k];
  const it = SH.mode === 'editor' ? S.items.get(SH.editingId) : null;
  const inSheet = it && kindOwner(it.kind)?.keys?.[k];
  if (inSheet?.sheet) return inSheet;
  if (SH.mode && !(SH.mode === 'editor' && isDocked())) return null;
  const own = viewOwner(route().name)?.keys?.[k];
  return own && !own.sheet ? own : CORE_KEYS[k];
}

document.addEventListener('keydown', e => {
  if (!S.user || e.defaultPrevented || e.isComposing) return;
  const key = findKey(keyName(e));
  if (!key || (e.repeat && !key.repeat) || (typing() && !key.typing)) return;
  // run renvoie false s'il n'y avait rien à faire : la touche garde son effet habituel
  if (key.run() !== false) e.preventDefault();
});
