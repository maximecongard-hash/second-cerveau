import { esc, I } from '../../core/util.js';
import { setMeta } from './frise.js';
import { renderEditor, queueRender } from '../../core/ui.js';
import { projColor } from './home.js';

// ---------------------------------------------------------------------------
// Couleur et icône d'un projet, choisies dans sa fiche : meta.color (numéro de --cover-N) et meta.icon (clé d'ICONS).
// Sans choix : couleur automatique (projColor) et dossier.
// ---------------------------------------------------------------------------
const svg = d => `<svg viewBox="0 0 24 24">${d}</svg>`;
const COLORS = [[1, 'Bleu'], [7, 'Sarcelle'], [3, 'Vert'], [8, 'Olive'], [4, 'Ocre'], [2, 'Brique'], [9, 'Prune'], [5, 'Violet']];
const ICONS = {
  folder: ['Dossier', I.folder],
  home: ['Maison', svg('<path d="M4 11.5L12 4.5l8 7"/><path d="M6 10v9.5h12V10M10 19.5V14h4v5.5"/>')],
  euro: ['Argent', svg('<circle cx="12" cy="12" r="9"/><path d="M15.5 8.8a4.2 4.2 0 1 0 0 6.4M7.5 10.8h5.5M7.5 13.2h5.5"/>')],
  car: ['Voiture', svg('<path d="M3.5 16.5v-4l2-5.5h11l3 5.5 1 .8v3.2h-2M5.5 16.5h-2M9.5 16.5h5M4 12h15.5"/><circle cx="7.5" cy="16.5" r="2"/><circle cx="16.5" cy="16.5" r="2"/>')],
  plane: ['Avion', svg('<path d="M15.5 10H20a2 2 0 0 1 0 4h-4.5L11.5 21h-3l2-7H7l-2 2.5H2.5L4 12 2.5 7.5H5L7 10h3.5l-2-7h3z"/>')],
  brain: ['Cerveau', svg('<path d="M12 6a2.8 2.8 0 0 0-5.5-.6A3 3 0 0 0 4.5 10a3.2 3.2 0 0 0 .2 5A3.3 3.3 0 0 0 9 19.3 2.5 2.5 0 0 0 12 17zM12 6a2.8 2.8 0 0 1 5.5-.6 3 3 0 0 1 2 4.6 3.2 3.2 0 0 1-.2 5 3.3 3.3 0 0 1-4.3 4.3A2.5 2.5 0 0 1 12 17z"/><path d="M8 10.5a2.5 2.5 0 0 0 2-1M16 10.5a2.5 2.5 0 0 1-2-1M8 15a2.5 2.5 0 0 1 2 .8M16 15a2.5 2.5 0 0 0-2 .8"/>')],
  work: ['Travail', svg('<rect x="3.5" y="7.5" width="17" height="12" rx="1.5"/><path d="M9 7.5V5h6v2.5M3.5 12.5h17M12 11.5v2"/>')],
  laptop: ['Ordinateur', svg('<rect x="5" y="5" width="14" height="10" rx="1.5"/><path d="M2.5 19h19"/>')],
  school: ['Études', svg('<path d="M12 5L2.5 9.5 12 14l9.5-4.5z"/><path d="M6.5 11.5V16c1.5 1.3 3.4 2 5.5 2s4-.7 5.5-2v-4.5M21.5 9.5V15"/>')],
  book: ['Livre', I.book],
  heart: ['Santé', I.heart],
  run: ['Course', I.run],
  users: ['Famille', I.users],
  gift: ['Cadeau', svg('<path d="M3.5 8.5h17v4h-17zM5 12.5V20h14v-7.5M12 8.5V20"/><path d="M12 8.5C10 8.5 7.5 8 7.5 6a2 2 0 0 1 2-2C11.5 4 12 7 12 8.5zM12 8.5c2 0 4.5-.5 4.5-2.5a2 2 0 0 0-2-2C12.5 4 12 7 12 8.5z"/>')],
  tools: ['Bricolage', svg('<path d="M14.5 9.5a4.5 4.5 0 0 1 5.8-5.8L17.5 6.5l.5 2 2 .5 2.5-2.7a4.5 4.5 0 0 1-5.9 5.7L8.5 20a2.1 2.1 0 0 1-3-3z"/>')],
  leaf: ['Nature', svg('<path d="M5 20c0-4 2-7.5 7-10"/><path d="M7 16.5C3 10 9 4.5 20 4.5c0 10-5 15.5-13 12z"/>')],
  camera: ['Photo', I.camera],
  star: ['Étoile', I.star]
};

// Couleur choisie, ou '' ; une valeur inconnue (projet partagé, vieille version) compte comme aucun choix
export const chosenColor = p => (COLORS.some(([n]) => n === p?.meta?.color) ? `var(--cover-${p.meta.color})` : '');
const iconKey = p => (Object.hasOwn(ICONS, p?.meta?.icon || '') ? p.meta.icon : 'folder');
export const projIcon = p => ICONS[iconKey(p)][1];
// Pastille carrée : l'icône sur la couleur du projet
export const projBadge = p => `<i class="pj-ic" style="--c:${projColor(p)}" aria-hidden="true">${projIcon(p)}</i>`;

export function lookPicker(p) {
  const color = projColor(p), icon = iconKey(p);
  const btn = (f, v, label, on, inner = '', style = '') => `<button type="button" class="${on ? 'on' : ''}" data-act="proj-look" data-id="${p.id}" data-f="${f}" data-v="${v}" ${style} aria-label="${esc(label)}" title="${esc(label)}" aria-pressed="${on}">${inner}</button>`;
  return `<div class="pj-look" style="--c:${color}"><div class="sub-title">Couleur</div>
    <div class="pj-colors">${COLORS.map(([n, l]) => btn('color', n, l, color === `var(--cover-${n})`, '', `style="--c:var(--cover-${n})"`)).join('')}</div>
    <div class="sub-title">Icône</div>
    <div class="pj-icons">${Object.entries(ICONS).map(([k, [l, ic]]) => btn('icon', k, l, k === icon, ic)).join('')}</div></div>`;
}
export const lookActs = {
  'proj-look': el => {
    const { id, f, v } = el.dataset;
    setMeta(id, f, f === 'color' ? +v : v);
    renderEditor();
    queueRender();
  }
};
