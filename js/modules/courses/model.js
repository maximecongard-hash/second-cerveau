import { uuid } from '../../core/util.js';
import { S } from '../../core/store.js';

// ---------------------------------------------------------------------------
// Modèle des recettes. Une recette est un élément `recipe` ; les étapes vivent dans `body`,
// les tags dans `tags`, le favori dans `pinned`, la durée dans `duration_min`, le reste dans `meta` :
//   { servings, seasons: ['Automne', ...], ingredients: [{ id, qty, unit, name }] }
// `seasons` vide = toute l'année. `qty` est un nombre ou null (« sel », « un peu de »).
// ---------------------------------------------------------------------------
export const KINDS = ['recipe', 'shop_item', 'foyer', 'week_dish'];
export const SEASONS = ['Printemps', 'Été', 'Automne', 'Hiver'];
export const QUICK_TAGS = ['Rapide', 'Batch cooking'];
export const UNITS = ['g', 'kg', 'mg', 'ml', 'cl', 'l', 'c. à s.', 'c. à c.', 'pincée', 'sachet', 'boîte', 'gousse', 'tranche', 'botte'];

// Saison d'une date : bascules aux 20 mars, 21 juin, 22 septembre, 21 décembre
export function seasonOf(d = new Date()) {
  const v = (d.getMonth() + 1) * 100 + d.getDate();
  return v >= 1221 || v < 320 ? 'Hiver' : v < 621 ? 'Printemps' : v < 922 ? 'Été' : 'Automne';
}
// Saison en cours d'abord, puis les suivantes dans l'ordre de l'année
export function seasonOrder(d = new Date()) {
  const i = SEASONS.indexOf(seasonOf(d));
  return [...SEASONS.slice(i), ...SEASONS.slice(0, i)];
}

export const defaultMeta = () => ({ servings: 4, seasons: [], ingredients: [] });
export const metaOf = it => ({ ...defaultMeta(), ...(it.meta || {}) });
export const ingredientsOf = it => metaOf(it).ingredients;
export const newIngredient = (name = '', qty = null, unit = '') => ({ id: uuid().slice(0, 8), qty, unit, name });

export const fmtQty = n => (n == null ? '' : n.toLocaleString('fr-FR', { maximumFractionDigits: 2 }));
export const parseQty = v => {
  const s = String(v ?? '').trim().replace(',', '.');
  if (!s) return null;
  const f = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  const n = f ? +f[1] / +f[2] : parseFloat(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};
// Quantité affichée : « 3 gousses », « 1,2 kg », « 2 » ; les unités en mots prennent un s au-delà de 1
export const qtyText = (qty, unit) => [fmtQty(qty), unit && qty > 1 && /^[a-zà-ü]{3,}$/i.test(unit) && !/[sx]$/.test(unit) ? unit + 's' : unit].filter(Boolean).join(' ');
export const ingredientText = g => [fmtQty(g.qty), g.unit, g.name].filter(Boolean).join(' ');

// Unité canonique : pluriels, abréviations et variantes ramenés à une seule forme
// (« gousses » → « gousse », « c. à soupe » → « c. à s. », « pièce » → '' car on compte simplement)
export function normUnit(u) {
  let x = strip(String(u || '')).replace(/\s+/g, ' ').trim().replace(/\.$/, '');
  if (!x) return '';
  const c = x.replace(/[ .]/g, '');
  if (/^(cs|cas|c\.?a?s|cuil+(ere)?s?(a)?soupe|ca?soupe|cuilleresasoupe|cuillereasoupe|cuillerasoupe)$/.test(c) || /soupe/.test(x)) return 'c. à s.';
  if (/^(cc|cac|c\.?a?c)$/.test(c) || /cafe/.test(x)) return 'c. à c.';
  if (/^(pieces?|pcs?|pc|u|unites?)$/.test(x)) return '';
  if (/^(grammes?|gr)$/.test(x)) return 'g';
  if (/^(kilos?|kilogrammes?)$/.test(x)) return 'kg';
  if (/^(litres?)$/.test(x)) return 'l';
  if (/^(pincee|pincees)$/.test(x)) return 'pincée';
  if (/^(boite|boites)$/.test(x)) return 'boîte';
  if (/^(grosse|grosses|gros|petite?s?|moyens?|moyennes?)$/.test(x)) return '';
  return x.replace(/s$/, '');
}
// Conversion vers une unité de base pour additionner (g, ml) ; autre unité = pas de conversion
const BASE = { mg: ['g', 0.001], g: ['g', 1], kg: ['g', 1000], ml: ['ml', 1], cl: ['ml', 10], dl: ['ml', 100], l: ['ml', 1000] };
export const unitFamily = u => (BASE[normUnit(u)] || [normUnit(u)])[0];
export const toBase = (qty, u) => (qty == null ? null : qty * ((BASE[normUnit(u)] || [, 1])[1]));
// Quantité en unité de base → forme lisible (1 500 g → 1,5 kg ; 250 ml → 25 cl)
export function fromBase(qty, family) {
  if (qty == null) return { qty: null, unit: family };
  const r = n => Math.round(n * 100) / 100;
  if (family === 'g') return qty >= 1000 ? { qty: r(qty / 1000), unit: 'kg' } : { qty: r(qty), unit: 'g' };
  if (family === 'ml') return qty >= 1000 ? { qty: r(qty / 1000), unit: 'l' } : qty >= 10 && qty % 10 === 0 ? { qty: r(qty / 10), unit: 'cl' } : { qty: r(qty), unit: 'ml' };
  return { qty: r(qty), unit: family };
}

const UNIT_RE = 'kg|mg|g|ml|cl|dl|l|c\\. ?à ?s\\.?|c\\. ?à ?c\\.?|cs|cc|càs|càc|cuill[eè]res? à (?:soupe|café)|c\\. à (?:soupe|café)|pincées?|sachets?|boîtes?|gousses?|tranches?|bottes?|pièces?';
const FRAC = { '½': 0.5, '¼': 0.25, '¾': 0.75 };
// « 250 g de farine » → { qty: 250, unit: 'g', name: 'farine' } ; « sel » → { qty: null, unit: '', name: 'sel' }
export function parseIngredient(text) {
  const t = text.trim();
  const m = t.match(new RegExp(`^(\\d+(?:[.,]\\d+)?(?:\\s*/\\s*\\d+)?|[½¼¾])?\\s*(?:(${UNIT_RE})(?=\\s|$))?\\s*(?:de |d['’] ?|du |des )?(.*)$`, 'i'));
  if (!m) return newIngredient(t);
  const qty = m[1] ? (FRAC[m[1]] ?? parseQty(m[1])) : null;
  const name = m[3].trim();
  if (!name) return newIngredient(t);
  return newIngredient(name, qty, qty == null ? '' : normUnit(m[2] || ''));
}

// Recette visible pour une saison : elle la cite, ou elle n'a pas de saison (toute l'année)
export const inSeason = (it, s) => { const ss = metaOf(it).seasons; return !ss.length || ss.includes(s); };

// ---------------------------------------------------------------------------
// Liste de courses. Un produit est un élément `shop_item` : nom dans `title`, `status` active (à prendre) ou done (pris),
// `meta` = { qty, unit, aisle, stage }. `stage` vaut 'list' (la vraie liste) ; 'check' sert au tri des ingrédients (à venir).
// ---------------------------------------------------------------------------
export const AISLES = ['Fruits et légumes', 'Boucherie et poisson', 'Boulangerie', 'Frais', 'Épicerie', 'Surgelés', 'Boissons', 'Maison', 'Autre'];
const strip = s => s.toLowerCase().replace(/œ/g, 'oe').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Dictionnaire des rayons : mots ou expressions (sans accents, au singulier). Quand plusieurs entrées
// correspondent, la plus longue l'emporte : « lait de coco » (Épicerie) passe devant « lait » (Frais),
// « concentre de tomate » devant « tomate ».
const AISLE_WORDS = {
  'Fruits et légumes': 'pomme|poire|banane|fraise|orange|clementine|mandarine|citron|pamplemousse|kiwi|ananas|mangue|peche|abricot|prune|cerise|melon|pasteque|raisin|framboise|myrtille|grenade|figue|datte fraiche|tomate|tomate cerise|oignon|oignon rouge|ail|echalote|carotte|courgette|aubergine|poivron|champignon|salade|laitue|mache|roquette|endive|potimarron|potiron|butternut|courge|persil|basilic|coriandre|menthe|ciboulette|aneth|estragon|thym frais|romarin frais|gingembre|gingembre frais|avocat|concombre|poireau|haricot vert|chou|chou fleur|chou rouge|chou blanc|chou vert|chou de bruxelles|brocoli|epinard|pomme de terre|patate|patate douce|panais|navet|radis|betterave|celeri|celeri rave|fenouil|artichaut|asperge|petits pois frais|blette|citron vert|piment frais|legume|fruit|herbe fraiche|germe de soja|pousse',
  'Boucherie et poisson': 'poulet|cuisse de poulet|filet de poulet|blanc de poulet|escalope|boeuf|boeuf hache|steak|steak hache|hache|viande hachee|viande a hacher|porc|filet mignon|cote de porc|roti|veau|agneau|gigot|lardon|jambon|jambon cuit|jambon cru|bacon|saucisse|saucisse de montbeliard|saucisse de toulouse|merguez|chipolata|chorizo|dinde|canard|magret|pintade|caille|lapin|volaille|poisson|poisson blanc|filet de poisson|saumon|pave de saumon|cabillaud|lieu|lieu noir|colin|merlu|thon frais|truite|dorade|bar|sole|maquereau|sardine fraiche|crevette|moule|calamar|seiche|noix de saint jacques|gambas|viande',
  'Boulangerie': 'pain|baguette|brioche|croissant|viennoiserie|pain de mie|pain a burger|pain burger|pain complet|pain rassis|pita|pain pita|tortilla|wrap|naan|biscotte',
  'Frais': 'lait|lait entier|lait demi ecreme|creme|creme fraiche|creme liquide|beurre|yaourt|yaourt nature|fromage blanc|skyr|petit suisse|fromage|fromage a burger|fromage rape|mozzarella|parmesan|gruyere|emmental|comte|cheddar|feta|halloumi|chevre|brie|camembert|reblochon|raclette|ricotta|mascarpone|burrata|roquefort|bleu|oeuf|jaune d oeuf|blanc d oeuf|pate fraiche|pate sablee|pate brisee|pate feuilletee|pate a pizza|tofu|tofu ferme|tofu soyeux|bechamel|jus d orange frais|houmous|tarama|surimi|gnocchi|ravioli frais|lardon allumette',
  'Épicerie': 'farine|sucre|sucre roux|sucre glace|sel|poivre|sel et poivre|riz|riz basmati|pate|spaghetti|tagliatelle|penne|fusilli|coquillette|lasagne|nouille|vermicelle|lentille|lentille corail|lentille verte|haricot|haricot rouge|haricot blanc|pois chiche|pois casse|quinoa|boulgour|semoule|ble|polenta|flocon d avoine|avoine|muesli|cereale|chapelure|panko|paprika|curry|cumin|curcuma|epice|muscade|cannelle|origan|thym|thym seche|romarin|laurier|herbe de provence|piment|piment d espelette|piment doux|gingembre en poudre|ras el hanout|garam masala|cardamome|clou de girofle|vanille|levure|levure boulangere|levure chimique|bicarbonate|maizena|fecule|conserve|en boite|bocal|concentre de tomate|pulpe de tomate|tomate concassee|coulis de tomate|sauce tomate|passata|tomate pelee|chocolat|cacao|cafe|the|tisane|moutarde|mayonnaise|ketchup|sauce|sauce soja|sauce worcestershire|nuoc mam|pesto|tahini|miel|confiture|sirop d erable|pate a tartiner|huile|huile d olive|huile neutre|huile de tournesol|huile de sesame|vinaigre|vinaigre balsamique|bouillon|cube|fond de veau|lait de coco|creme de coco|coco|noix|noisette|amande|cacahuete|noix de cajou|pignon|graine|sesame|raisin sec|datte|pruneau|olive|cornichon|capre|biscuit|gateau|chips|compote|thon|thon en boite|sardine|maquereau en boite|mais|petits pois|confit|cuisse de canard confite|canard confit',
  'Surgelés': 'surgele|glace|frite|epinard surgele|petits pois surgeles|poisson pane|pizza surgelee|legume surgele',
  'Boissons': 'eau|eau gazeuse|jus|jus d orange|jus de pomme|vin|vin blanc|vin rouge|biere|soda|cola|sirop|limonade|cidre|lait vegetal|boisson',
  'Maison': 'papier|papier toilette|papier sulfurise|papier aluminium|film alimentaire|essuie tout|eponge|lessive|liquide vaisselle|vaisselle|pastille lave vaisselle|savon|gel douche|dentifrice|brosse a dent|shampoing|shampooing|deodorant|coton|mouchoir|sac poubelle|sac congelation|pile|ampoule|detecteur de fumee|nettoyant|javel|desodorisant|couche|lingette'
};
// mot au singulier pour comparer : chaque mot perd son s ou son x final (« pommes de terre » → « pomme de terre »)
const sing = w => w.length > 3 && /(eau|au|eu|ou)x$/.test(w) ? w.slice(0, -1) : w.length > 2 && /[^s]s$/.test(w) ? w.slice(0, -1) : w;
const words = s => strip(s).replace(/['’\-]/g, ' ').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).map(sing);
const AISLE_INDEX = Object.entries(AISLE_WORDS).flatMap(([a, list]) => list.split('|').map(p => [words(p).join(' '), a]));
// Rayon choisi par l'utilisateur dans Réglages > Courses (S.prefs.rcAisles : clé du produit → { n: nom, a: rayon }), prioritaire sur tout le reste
export const aisleFor = (name, fallback) => {
  const m = S.prefs.rcAisles || {}, a = (m[productKey(name)] || m[legacyKey(name)])?.a;
  return a && AISLES.includes(a) ? a : fallback;
};
export function guessAisle(name) {
  const n = ' ' + words(name).join(' ') + ' ';
  let best = null;
  for (const [p, a] of AISLE_INDEX) if (n.includes(' ' + p + ' ') && (!best || p.length > best[0].length)) best = [p, a];
  return aisleFor(name, best ? best[1] : 'Autre');
}
export const shopMeta = it => ({ qty: null, unit: '', aisle: 'Autre', stage: 'list', price: null, store: '', ...(it.meta || {}) });
// Magasins proposés pour trier la liste par magasin
export const STORES = ['Inter', 'Lidl', 'Leclerc'];
// Champs d'un produit à partir d'un texte (« 2 l de lait », « sel »)
export function shopFields(text) {
  const g = parseIngredient(text);
  return { kind: 'shop_item', title: g.name, meta: { qty: g.qty, unit: g.unit, aisle: guessAisle(g.name), stage: 'list' } };
}
// Clé de rapprochement d'un produit (sans accents, chaque mot au singulier) : sert à fusionner les lignes,
// à retenir le placard et les rayons imposés. « Pommes de terre » et « pomme de terre » ont la même clé.
export const productKey = name => words(name).join(' ');
// Additionne deux quantités d'un même produit : unités converties (g et kg, ml, cl et l), quantité inconnue absorbée.
// Renvoie null si les unités ne se convertissent pas (gousse et g par exemple) : les deux lignes restent séparées.
export function addQty(a, b) {
  if (a.qty == null) return { qty: b.qty, unit: b.qty == null ? normUnit(a.unit) : normUnit(b.unit) };
  if (b.qty == null) return { qty: a.qty, unit: normUnit(a.unit) };
  const f = unitFamily(a.unit);
  if (f !== unitFamily(b.unit)) return null;
  return fromBase(toBase(a.qty, a.unit) + toBase(b.qty, b.unit), f);
}
// Ancienne clé (avant 0.43 : seul le dernier s tombait), relue pour garder le placard et les rayons déjà enregistrés
export const legacyKey = name => strip(name).replace(/s$/, '').trim();
export const sameProduct = (a, b) => productKey(a) === productKey(b);
