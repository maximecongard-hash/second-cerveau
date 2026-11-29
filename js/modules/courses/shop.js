import { newItem, saveItem, patch, ofKindAll } from '../../core/store.js';
import { toast } from '../../core/ui.js';
import { inFoyer } from './foyer.js';
import { shopFields, shopMeta, sameProduct, addQty } from './model.js';

// ---------------------------------------------------------------------------
// Ajout à la liste de courses : un produit déjà à prendre (singulier ou pluriel) dans une unité compatible voit sa quantité augmenter
// `from` : titres des recettes d'où vient le produit (affichés sous son nom)
// ---------------------------------------------------------------------------
export function addShop({ title, meta, from = [] }) {
  let twin = null, sum = null;
  for (const i of ofKindAll('shop_item')) if (i.status !== 'done' && sameProduct(i.title, title) && (sum = addQty(shopMeta(i), meta))) { twin = i; break; }
  if (!twin) { saveItem(newItem({ kind: 'shop_item', title, meta: { ...meta, from }, ...inFoyer() }), { render: false }); return; }
  const tm = shopMeta(twin), mf = [...new Set([...(tm.from || []), ...from])];
  if (meta.qty != null || mf.length !== (tm.from || []).length) patch(twin.id, { meta: { ...tm, ...sum, from: mf } }, { render: false });
  else toast('Déjà dans la liste');
}
// Produit déjà à prendre sous ce nom (toute unité) : sert à ouvrir sa fiche plutôt que d'ajouter un doublon
export const findOnList = text => { const n = shopFields(text).title; return ofKindAll('shop_item').find(i => i.status !== 'done' && sameProduct(i.title, n)); };
export const addProduct = text => addShop(shopFields(text));
