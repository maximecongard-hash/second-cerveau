import { esc, I, plural } from '../../core/util.js';
import { S } from '../../core/store.js';
import { groupOf, groupName, groupsOf, colorsOf, allGroups, guessGroup, nameOfNote } from './groups.js';

// ---------------------------------------------------------------------------
// Vue « Plan » : un arbre par groupe. La note la plus reliée du groupe en tête, puis celles qui s'y rattachent, de proche en proche.
// Les notes sans lien dans le groupe suivent, au premier niveau. Le tracé vient des liens : rien à ranger à la main.
// ---------------------------------------------------------------------------
const MORE = 6; // notes à ranger montrées d'emblée

// Suite de [note, niveau] ; notes : déjà triées (épinglées puis récentes)
export function treeOf(notes, edges) {
  const near = new Map(notes.map(n => [n.id, []]));
  for (const e of edges) if (near.has(e.from) && near.has(e.to)) { near.get(e.from).push(e.to); near.get(e.to).push(e.from); }
  const byId = new Map(notes.map(n => [n.id, n])), seen = new Set(), out = [];
  const heads = [...notes].sort((a, b) => near.get(b.id).length - near.get(a.id).length);
  for (const h of heads) {
    if (seen.has(h.id)) continue;
    // de proche en proche : chaque note se rattache à la plus haute de celles qui la touchent
    const kids = new Map(), queue = [h.id];
    seen.add(h.id);
    for (const id of queue) {
      const next = near.get(id).filter(x => !seen.has(x) && seen.add(x));
      kids.set(id, next);
      queue.push(...next);
    }
    const put = (id, d) => { out.push([byId.get(id), d]); kids.get(id).forEach(x => put(x, d + 1)); };
    put(h.id, 0);
  }
  return out;
}

const line = ([n, d]) => `<button class="np-note" style="--d:${Math.min(d, 3)}" data-act="edit" data-id="${n.id}">${n.pinned ? `<span class="pin-mark" aria-label="Épinglé">${I.pin}</span>` : ''}${esc(nameOfNote(n))}</button>`;

export function planHTML(list, edges) {
  const groups = groupsOf(list), colors = colorsOf(allGroups().keys()); // tous les groupes : même couleur avec ou sans filtre
  return [...groups].map(([k, notes]) => {
    const shut = S.ui.shutGroups.includes(k);
    return `<section class="np-g" style="--c:${colors.get(k)}"><div class="np-head"><button data-act="group-fold" data-v="${esc(k)}" aria-expanded="${!shut}"><i class="g-dot"></i><b>${esc(groupName(k))}</b><span>${shut ? plural(notes.length, 'note', 'notes') : 'Replier'}</span></button>${k.startsWith('f:') ? `<button class="tree-more" data-act="group-edit" data-v="${esc(k.slice(2))}" aria-label="Renommer ou retirer le groupe">⋯</button>` : ''}</div>
      ${shut ? '' : `<div class="np-tree">${treeOf(notes, edges).map(line).join('')}</div>`}</section>`;
  }).join('') + looseHTML(list.filter(n => n.kind === 'note' && !groupOf(n)), list, edges);
}

// Notes sans groupe : un groupe conseillé à confirmer, ou à choisir
function looseHTML(loose, list, edges) {
  if (!loose.length) return '';
  const cut = !S.ui.looseAll && loose.length > MORE + 1, some = cut ? loose.slice(0, MORE) : loose;
  return `<div class="tree-head">À ranger · ${loose.length}</div><section class="np-g">${some.map(n => {
    const k = guessGroup(n, list, edges);
    return `<div class="np-loose"><button class="np-title" data-act="edit" data-id="${n.id}">${esc(nameOfNote(n))}</button><div class="np-acts">${k ? `<button class="chip np-go" data-act="group-put" data-id="${n.id}" data-v="${esc(k)}"><span>Mettre dans ${esc(groupName(k))}</span></button>` : ''}<button class="chip" data-act="group-pick" data-id="${n.id}">${k ? 'Autre' : 'Choisir un groupe'}</button></div></div>`;
  }).join('')}${cut ? `<button class="link np-more" data-act="loose-all">Voir les ${loose.length - MORE} autres</button>` : ''}</section>`;
}
