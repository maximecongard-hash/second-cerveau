import { esc, sec, empty, today, daysBetween, plural } from '../../core/util.js';
import { metaOf, stateOf, reading, toRead, readByYear } from './model.js';
import { received } from '../../core/share.js';

// ---------------------------------------------------------------------------
// L'étagère : livres en cours, pile à lire, livres lus par année
// ---------------------------------------------------------------------------
const titleOf = b => esc(b.title) || 'Sans titre';
// Couleur stable tirée de l'identifiant, pour les livres sans photo
const tone = b => [...b.id].reduce((n, c) => n + c.charCodeAt(0), 0) % 6 + 1;

export const cover = b => `<span class="bk-cover bk-c${tone(b)}"><span class="bk-cover-title">${titleOf(b)}</span>${metaOf(b).author ? `<span class="bk-cover-author">${esc(metaOf(b).author)}</span>` : ''}${b.image_path ? `<img data-img="${esc(b.image_path)}" alt="">` : ''}</span>`;
export const stars = n => (n ? `<span class="bk-stars" aria-label="${n} sur 5">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>` : '');

const tile = b => `<button class="bk-tile" data-act="edit" data-id="${b.id}" aria-label="${titleOf(b)}">${cover(b)}${stars(metaOf(b).rating)}</button>`;
const shelf = list => `<div class="bk-grid">${list.map(tile).join('')}</div>`;

function sinceText(b) {
  const s = metaOf(b).started;
  if (!s) return '';
  const n = daysBetween(s, today());
  return n > 0 ? `depuis ${plural(n, 'jour', 'jours')}` : 'commencé aujourd’hui';
}
const current = b => `<div class="bk-current">
    <button class="bk-tile" data-act="edit" data-id="${b.id}" aria-label="${titleOf(b)}">${cover(b)}</button>
    <div class="bk-current-main">
      <div class="row-title">${titleOf(b)}</div>
      <div class="muted small">${esc(metaOf(b).author || '')}</div>
      <div class="muted small">${sinceText(b)}</div>
      <button class="chip" data-act="bk-finish" data-id="${b.id}">J’ai fini</button>
    </div>
  </div>`;

// Ligne de la recherche et des liens
export const bookRow = b => `<div class="row" data-act="edit" data-id="${b.id}"><div class="row-main"><div class="row-title">${titleOf(b)}</div>
    <div class="row-meta">${metaOf(b).author ? `<span>${esc(metaOf(b).author)}</span>` : ''}<span>${{ toread: 'À lire', reading: 'En cours', read: 'Lu' }[stateOf(b)]}</span>${stars(metaOf(b).rating)}</div></div></div>`;

export const views = {
  library: () => {
    const now = reading(), pile = toRead(), years = readByYear(), got = received('book');
    const html = (now.length ? sec('Sur la table de chevet', now.map(current).join('')) : '') +
      (pile.length ? sec(`Pile à lire · ${pile.length}`, shelf(pile)) : '') +
      years.map(([y, list]) => sec(`${y ? 'Lus en ' + y : 'Lus'} · ${list.length}`, shelf(list))).join('') +
      (got.length ? sec(`Partagés avec moi · ${got.length}`, shelf(got)) : '');
    return {
      title: 'Bibliothèque',
      skin: 'cards',
      html: html || empty('Étagère vide', 'Touche + pour ajouter un livre à lire, en cours ou déjà lu.'),
      fab: 'book'
    };
  }
};
