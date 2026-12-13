import { esc } from '../../core/util.js';
import { S } from '../../core/store.js';
import { SH, sheet, showSheet, openEditor } from '../../core/ui.js';
import { neighbours, kindLabel } from '../../core/links.js';

// ---------------------------------------------------------------------------
// Carte des liens autour d'un élément : lui au centre, ses voisins en cercle,
// les voisins de ses voisins en points pâles. Toucher un point le met au centre.
// ---------------------------------------------------------------------------
const W = 340, H = 360, CX = W / 2, CY = H / 2, MAX = 12;
const short = (s, n = 18) => (s.length > n ? s.slice(0, n - 1) + '…' : s) || 'Sans titre';
const clamp = (v, max) => Math.min(max - 8, Math.max(8, v));
const line = (a, b) => `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`;
const dot = (x, [px, py], r, cls, label) => `<g data-act="map-go" data-id="${x.id}" class="map-node ${cls}"><circle class="hit" cx="${px}" cy="${py}" r="22"/><circle cx="${px}" cy="${py}" r="${r}"/>${label ? `<text x="${Math.min(W - 48, Math.max(48, px))}" y="${py + r + 13}">${esc(short(x.title))}</text>` : ''}</g>`;

function draw() {
  const it = S.items.get(S.ui.mapId);
  const all = neighbours(it.id);
  const ring = all.slice(0, MAX);
  const seen = new Set([it.id, ...all.map(x => x.id)]);
  let lines = '', nodes = '';
  ring.forEach((x, i) => {
    const a = -Math.PI / 2 + (i + .5) * 2 * Math.PI / ring.length;
    const r = ring.length > 7 && i % 2 ? 78 : 115;
    const p = [CX + Math.cos(a) * r, CY + Math.sin(a) * r];
    lines += line([CX, CY], p);
    neighbours(x.id).filter(y => !seen.has(y.id)).slice(0, 2).forEach((y, j) => {
      seen.add(y.id);
      const b = a + (j ? .26 : -.26);
      const q = [clamp(CX + Math.cos(b) * 172, W), clamp(CY + Math.sin(b) * 172, H)];
      lines += line(p, q);
      nodes += dot(y, q, 4, 'far');
    });
    nodes += dot(x, p, 9, x.kind === 'project' ? 'proj' : '', true);
  });
  nodes += dot(it, [CX, CY], 15, 'center', true);
  sheet.innerHTML = `<div class="sheet-head"><button class="link" data-act="map-back">Retour</button><span class="sheet-kind">Liens</span><span></span></div>
    <svg class="map" viewBox="0 0 ${W} ${H}">${lines}${nodes}</svg>
    ${all.length > MAX ? `<p class="muted">${all.length - MAX} autres liens dans la fiche.</p>` : ''}
    <button class="map-card" data-act="edit" data-id="${it.id}"><span class="link-kind">${esc(kindLabel(it.kind))}</span><b>${esc(it.title) || 'Sans titre'}</b><span class="muted">Ouvrir · ${all.length} lien${all.length > 1 ? 's' : ''}</span></button>`;
  sheet.scrollTop = 0;
}

export const mapActs = {
  'map-open': el => {
    SH.mode = 'link'; // sous-feuille de l'éditeur
    S.ui.mapId = el.dataset.id;
    draw();
    showSheet();
  },
  'map-go': el => { S.ui.mapId = el.dataset.id; draw(); },
  'map-back': () => openEditor(SH.editingId)
};
