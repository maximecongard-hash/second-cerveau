import { esc, I } from '../../core/util.js';
import { S } from '../../core/store.js';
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
  star: ['Étoile', I.star],
  cart: ['Courses', I.cart],
  dumbbell: ['Muscu', I.dumbbell],
  sun: ['Vacances', I.sun],
  food: ['Repas', svg('<path d="M7 3v18M4.5 3v5a2.5 2.5 0 0 0 5 0V3M17 21V3c-2.5 1.5-3.5 4.5-3.5 9H17"/>')],
  paw: ['Animaux', svg('<circle cx="6" cy="11" r="1.8"/><circle cx="9.5" cy="6.5" r="1.8"/><circle cx="14.5" cy="6.5" r="1.8"/><circle cx="18" cy="11" r="1.8"/><path d="M12 12c-2.5 0-5 3.5-5 5.5 0 2.5 3 1.5 5 1.5s5 1 5-1.5c0-2-2.5-5.5-5-5.5z"/>')],
  baby: ['Bébé', svg('<circle cx="12" cy="12" r="9"/><path d="M9 10.5h.01M15 10.5h.01M9 15c1.8 1.5 4.2 1.5 6 0M12 3c-1.5 2 0 3.5 1.5 2.5"/>')],
  key: ['Logement', svg('<circle cx="8" cy="15" r="4"/><path d="M11 12l8.5-8.5M16 7l3 3M13.5 9.5l2 2"/>')],
  doc: ['Papiers', svg('<path d="M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7"/>')],
  garden: ['Jardin', svg('<circle cx="12" cy="8" r="2.5"/><path d="M12 5.5A2.5 2.5 0 1 1 14.5 8 2.5 2.5 0 1 1 12 10.5 2.5 2.5 0 1 1 9.5 8 2.5 2.5 0 1 1 12 5.5M12 10.5V21M12 17c-4 0-5-3-5-3s4-.5 5 3"/>')],
  bike: ['Vélo', svg('<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-8h6l2 8M10 8l3 8H6M8.5 8h3M16 8l-1-3h2"/>')],
  mountain: ['Montagne', svg('<path d="M2.5 19.5L9 7l4 7 2.5-4 6 9.5z"/>')],
  tent: ['Camping', svg('<path d="M12 5L3 19.5h18zM12 11l-4 8.5M12 11l4 8.5M10 3l4 4M14 3l-4 4"/>')],
  party: ['Fête', svg('<path d="M4 4h16l-8 9zM12 13v7M8 20h8"/>')],
  music: ['Musique', svg('<circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/><path d="M9 18V5l11-2v13"/>')],
  art: ['Art', svg('<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.5-2.5s.5-2.5 2-2.5H18a3 3 0 0 0 3-3c0-5.5-4-10-9-10z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15" cy="8" r="1"/>')],
  game: ['Jeux', svg('<rect x="2.5" y="7" width="19" height="11" rx="5.5"/><path d="M7.5 10.5v4M5.5 12.5h4M15.5 11.5h.01M18 13.5h.01"/>')],
  idea: ['Idée', svg('<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.5.4.8 1 .8 1.6h5.4c0-.6.3-1.2.8-1.6A6 6 0 0 0 12 3z"/>')],
  target: ['Objectif', svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>')]
};
// Thèmes dépliants de la fiche : un seul ouvert, au départ celui de l'icône choisie
const THEMES = [
  ['Maison et papiers', ['folder', 'home', 'key', 'tools', 'garden', 'cart', 'food', 'doc', 'euro']],
  ['Travail et idées', ['work', 'laptop', 'brain', 'school', 'book', 'idea', 'target', 'star', 'camera']],
  ['Famille et loisirs', ['users', 'baby', 'paw', 'gift', 'party', 'music', 'art', 'game', 'heart']],
  ['Sport et voyages', ['run', 'dumbbell', 'bike', 'mountain', 'tent', 'leaf', 'sun', 'plane', 'car']]
];

// Couleur choisie, ou '' ; une valeur inconnue (projet partagé, vieille version) compte comme aucun choix
export const chosenColor = p => (COLORS.some(([n]) => n === p?.meta?.color) ? `var(--cover-${p.meta.color})` : '');
const iconKey = p => (Object.hasOwn(ICONS, p?.meta?.icon || '') ? p.meta.icon : 'folder');
export const projIcon = p => ICONS[iconKey(p)][1];
// Pastille carrée : l'icône sur la couleur du projet
export const projBadge = p => `<i class="pj-ic" style="--c:${projColor(p)}" aria-hidden="true">${projIcon(p)}</i>`;

export function lookPicker(p) {
  const color = projColor(p), icon = iconKey(p);
  const btn = (f, v, label, on, inner = '', style = '') => `<button type="button" class="${on ? 'on' : ''}" data-act="proj-look" data-id="${p.id}" data-f="${f}" data-v="${v}" ${style} aria-label="${esc(label)}" title="${esc(label)}" aria-pressed="${on}">${inner}</button>`;
  const open = S.ui.lookOpen?.id === p.id ? S.ui.lookOpen.theme : THEMES.findIndex(([, ks]) => ks.includes(icon));
  const theme = ([name, ks], n) => `<button type="button" class="pj-th" data-act="proj-look-theme" data-id="${p.id}" data-v="${n}" aria-expanded="${n === open}"><span>${name}</span>${ks.includes(icon) ? `<i aria-hidden="true">${ICONS[icon][1]}</i>` : ''}${I.right}</button>
    ${n === open ? `<div class="pj-icons">${ks.map(k => btn('icon', k, ICONS[k][0], k === icon, ICONS[k][1])).join('')}</div>` : ''}`;
  return `<div class="pj-look" style="--c:${color}"><div class="sub-title">Couleur</div>
    <div class="pj-colors">${COLORS.map(([n, l]) => btn('color', n, l, color === `var(--cover-${n})`, '', `style="--c:var(--cover-${n})"`)).join('')}</div>
    <div class="sub-title">Icône</div>
    ${THEMES.map(theme).join('')}</div>`;
}
export const lookActs = {
  'proj-look-theme': el => {
    const { id, v } = el.dataset;
    S.ui.lookOpen = { id, theme: el.getAttribute('aria-expanded') === 'true' ? -1 : +v };
    renderEditor();
  },
  'proj-look': el => {
    const { id, f, v } = el.dataset;
    setMeta(id, f, f === 'color' ? +v : v);
    renderEditor();
    queueRender();
  }
};
