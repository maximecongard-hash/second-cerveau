import { esc, empty } from '../../core/util.js';
import { S, savePrefs } from '../../core/store.js';
import { render, toast } from '../../core/ui.js';
import { AISLES, metaOf, fmtQty, qtyText, guessAisle, productKey, legacyKey, addQty } from './model.js';
import { addShop } from './shop.js';
import { addToWeek, weekParts, partsLabel } from './semaine.js';

// ---------------------------------------------------------------------------
// Panier : les recettes cochées, leurs ingrédients fusionnés, puis le tri « déjà là / à acheter » avant la liste.
// Les produits marqués « déjà là » sont retenus (S.prefs.rcHave) et pré-cochés la fois suivante.
// La sélection en cours est gardée dans les préférences (S.prefs.rcBasket = { sel: [id], parts: { id: n }, have: { ligne: bool } }) :
// elle survit à la fermeture de l'app et n'est vidée qu'à l'envoi vers la liste, par « Vider », ou quand on retire la dernière recette.
// ---------------------------------------------------------------------------
const emptyBasket = () => ({ sel: [], parts: {}, have: {} });
const basket = () => ({ ...emptyBasket(), ...S.prefs.rcBasket });
// une recette supprimée entre-temps est ignorée, puis oubliée à la prochaine modification du panier
export const selected = () => basket().sel.map(id => S.items.get(id)).filter(r => r && r.status !== 'trashed');
export const isSelected = id => basket().sel.includes(id);
export const partsOf = r => basket().parts[r.id] ?? metaOf(r).servings;
// Plus aucune recette : les réglages partent avec la sélection
function saveBasket(change) {
  const b = { ...basket(), ...change };
  b.sel = b.sel.filter(id => { const r = S.items.get(id); return r && r.status !== 'trashed'; });
  b.parts = Object.fromEntries(Object.entries(b.parts).filter(([id]) => b.sel.includes(id)));
  S.prefs.rcBasket = b.sel.length ? b : emptyBasket();
  savePrefs();
}
const setHave = (key, v) => saveBasket({ have: { ...basket().have, [key]: v } });

// Ingrédients des recettes cochées, fusionnés par produit (singulier et pluriel confondus) ; les unités qui se
// convertissent s'additionnent (200 g + 1 kg = 1,2 kg), une quantité absente rejoint la ligne du même produit.
export function basketLines() {
  const lines = [];
  for (const r of selected()) {
    const m = metaOf(r), k = partsOf(r) / (m.servings || 1);
    for (const g of m.ingredients) {
      if (!g.name?.trim()) continue;
      const pk = productKey(g.name), add = { qty: g.qty == null ? null : g.qty * k, unit: g.unit || '' };
      let l = null, sum = null;
      for (const x of lines) if (x.pk === pk && (sum = addQty(x, add))) { l = x; break; }
      if (l) Object.assign(l, sum);
      else { l = { pk, name: g.name.trim(), ...addQty({ qty: null, unit: '' }, add), from: [] }; lines.push(l); }
      if (!l.from.includes(r.title)) l.from.push(r.title);
    }
  }
  const rank = l => AISLES.indexOf(l.aisle);
  return lines.map(l => ({ ...l, key: l.pk + '|' + (lines.filter(x => x.pk === l.pk).indexOf(l)), qty: l.qty == null ? null : Math.round(l.qty * 100) / 100, aisle: guessAisle(l.name) }))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'fr'));
}
const haveOf = l => { const h = S.prefs.rcHave || []; return basket().have[l.key] ?? (h.includes(productKey(l.name)) || h.includes(legacyKey(l.name))); };

function line(l) {
  const have = haveOf(l), q = qtyText(l.qty, l.unit);
  return `<div class="pn-line ${have ? 'have' : ''}" data-act="pn-toggle" data-k="${esc(l.key)}"><div class="row-main"><div class="row-title">${esc(l.name)}${q ? ` <span class="sh-q">${esc(q)}</span>` : ''}</div><div class="sh-from">${esc(l.from.join(', '))}</div></div>
    <div class="seg small"><button type="button" class="${have ? 'on' : ''}" data-act="pn-set" data-k="${esc(l.key)}" data-v="1">Déjà là</button><button type="button" class="${have ? '' : 'on'}" data-act="pn-set" data-k="${esc(l.key)}" data-v="0">Acheter</button></div></div>`;
}

export function panierView() {
  const recipes = selected();
  if (!recipes.length) return { title: 'Panier', skin: 'cards', html: empty('Panier vide', 'Coche des recettes dans la banque, puis prépare les courses.') };
  const lines = basketLines(), buy = lines.filter(l => !haveOf(l)).length;
  const groups = AISLES.map(a => [a, lines.filter(l => l.aisle === a)]).filter(([, l]) => l.length);
  return {
    title: 'Panier',
    skin: 'cards',
    html: `<section class="sec"><div class="sec-head"><h2>Recettes</h2><span class="muted small">${partsLabel(weekParts(recipes.map(r => ({ id: r.id, parts: partsOf(r) }))))}</span></div>${recipes.map(r => `<div class="pn-rec"><div class="row-main"><div class="row-title">${esc(r.title)}</div></div>
        <span class="pn-step"><button type="button" class="icon-btn" data-act="pn-parts" data-id="${r.id}" data-d="-1" aria-label="Moins de parts">−</button><span>${partsOf(r)} parts</span><button type="button" class="icon-btn" data-act="pn-parts" data-id="${r.id}" data-d="1" aria-label="Plus de parts">+</button></span>
        <button type="button" class="link" data-act="rc-sel" data-id="${r.id}">Retirer</button></div>`).join('')}</section>
      <div class="muted small pad">Indique ce que tu as déjà : seul le reste ira dans la liste.</div>
      ${groups.map(([a, l]) => `<section class="sec grp"><div class="sec-head"><h2>${esc(a)}</h2></div>${l.map(line).join('')}</section>`).join('')}
      <div class="rc-bar"><span class="muted small">${buy} à acheter · ${lines.length - buy} déjà là</span><button class="btn primary" data-act="pn-send">Envoyer à la liste</button></div>`
  };
}

export const panierActs = {
  'rc-sel': el => {
    const id = el.dataset.id;
    // panier vide (ou dont toutes les recettes ont été supprimées) : on repart sans anciens réglages
    const b = selected().length ? basket() : emptyBasket();
    saveBasket({ ...b, sel: b.sel.includes(id) ? b.sel.filter(x => x !== id) : [...b.sel, id] });
    render();
  },
  'rc-sel-clear': () => { saveBasket(emptyBasket()); render(); },
  'rc-prepare': () => { location.hash = '#/panier'; },
  'pn-parts': el => {
    const r = S.items.get(el.dataset.id);
    if (r) saveBasket({ parts: { ...basket().parts, [r.id]: Math.max(1, Math.min(99, partsOf(r) + +el.dataset.d)) } });
    render();
  },
  // toute la ligne bascule entre « Déjà là » et « Acheter »
  'pn-toggle': el => { const l = basketLines().find(x => x.key === el.dataset.k); if (l) setHave(l.key, !haveOf(l)); render(); },
  'pn-set': el => { setHave(el.dataset.k, el.dataset.v === '1'); render(); },
  'pn-send': () => {
    const have = new Set(S.prefs.rcHave || []);
    addToWeek(selected().map(r => ({ id: r.id, parts: partsOf(r) })));
    let n = 0;
    for (const l of basketLines()) {
      const pk = productKey(l.name);
      if (haveOf(l)) { have.add(pk); continue; }
      have.delete(pk); have.delete(legacyKey(l.name));
      addShop({ title: l.name, meta: { qty: l.qty, unit: l.unit, aisle: l.aisle, stage: 'list' }, from: l.from });
      n++;
    }
    S.prefs.rcHave = [...have];
    saveBasket(emptyBasket());
    location.hash = '#/courses';
    toast(n ? `${n} produit${n > 1 ? 's' : ''} ajouté${n > 1 ? 's' : ''} à la liste` : 'Rien à acheter');
  }
};
