import { S, canEdit } from '../../core/store.js';
import { sheet, renderEditor } from '../../core/ui.js';
import { editMeta } from './model.js';
import { nearest } from './free.js';
import { mapState, drawLinks } from './notes.js';

// ---------------------------------------------------------------------------
// Déplacer une note sur la carte d'un livre. Souris : glisser. Doigt : appui long, pour garder le défilement.
// Les positions vont dans meta.map du livre : { id de la note: [x, y] }.
// La note déplacée n'est jamais recréée pendant le geste : sur iPhone, cela couperait le toucher.
// ---------------------------------------------------------------------------
const HOLD = 280, SLOP = 6, EDGE = 60;
let st = null, noClick = false;

document.addEventListener('pointerdown', e => {
  const el = e.target.closest?.('.bm[data-map] .bm-node');
  if (st || !el || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const svg = el.closest('.bm'), touch = e.pointerType !== 'mouse';
  st = { el, svg, book: svg.dataset.map, id: el.dataset.id, pid: e.pointerId, touch, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, started: false };
  if (touch) st.timer = setTimeout(begin, HOLD);
});

function begin() {
  const b = st && S.items.get(st.book);
  if (!b || !canEdit(b) || !st.svg.isConnected) { cancel(); return; }
  clearTimeout(st.timer);
  Object.assign(st, mapState(b), { started: true });
  const r = st.svg.getBoundingClientRect(), box = st.svg.parentElement, p = st.pos.get(st.id);
  // la carte peut s'agrandir pendant le geste : son bord gauche ne doit pas bouger
  st.svg.style.marginLeft = r.left - box.getBoundingClientRect().left + box.scrollLeft - parseFloat(getComputedStyle(box).paddingLeft) + 'px';
  st.grab = [st.x0 - r.left - p[0], st.y0 - r.top - p[1]];
  st.from = p.join();
  st.others = [...st.pos].filter(([id]) => id !== st.id).map(([, q]) => q);
  st.el.classList.add('lift');
  navigator.vibrate?.(8);
  drawLinks(st.svg, st.pos, st.edges);
  tick();
}

document.addEventListener('pointermove', e => {
  if (!st || e.pointerId !== st.pid) return;
  st.x = e.clientX; st.y = e.clientY;
  if (st.started) { e.preventDefault(); return; }
  if (Math.hypot(st.x - st.x0, st.y - st.y0) <= SLOP) return;
  if (st.touch) cancel(); // le doigt défile avant l'appui long
  else begin();
});
document.addEventListener('touchmove', e => { if (st?.started) e.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', e => { if (st?.touch) e.preventDefault(); });
document.addEventListener('pointerup', e => { if (st && e.pointerId === st.pid) finish(true); });
document.addEventListener('pointercancel', e => { if (st && e.pointerId === st.pid) finish(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && st?.started) { e.stopPropagation(); finish(false); } }, true);
document.addEventListener('click', e => { if (noClick) { e.preventDefault(); e.stopPropagation(); } }, true);

function cancel() { clearTimeout(st?.timer); st = null; }

// À chaque image : défilement près des bords, puis la note suit le pointeur
function tick() {
  if (!st?.started) return;
  if (!st.svg.isConnected) { cancel(); return; } // feuille fermée ou redessinée
  const box = st.svg.parentElement, view = sheet.getBoundingClientRect(), side = box.getBoundingClientRect();
  if (st.y < view.top + EDGE) sheet.scrollTop -= 8;
  else if (st.y > Math.min(view.bottom, innerHeight) - EDGE) sheet.scrollTop += 8;
  if (st.x < side.left + EDGE / 2) box.scrollLeft -= 8;
  else if (st.x > side.right - EDGE / 2) box.scrollLeft += 8;
  follow();
  requestAnimationFrame(tick);
}
function follow() {
  const r = st.svg.getBoundingClientRect(), p = nearest([st.x - r.left - st.grab[0], st.y - r.top - st.grab[1]], st.others);
  if (!p || p.join() === st.pos.get(st.id).join()) return;
  st.pos.set(st.id, p);
  drawLinks(st.svg, st.pos, st.edges);
}

function finish(apply) {
  if (apply && st.started && st.svg.isConnected) follow(); // dernier point touché
  const s = st;
  cancel();
  if (!s.started) return;
  noClick = true;
  setTimeout(() => { noClick = false; }, 60);
  const b = S.items.get(s.book), left = s.svg.parentElement?.scrollLeft || 0;
  if (apply && b && s.pos.get(s.id).join() !== s.from) editMeta(b.id, { map: { ...(b.meta?.map || {}), ...Object.fromEntries(s.pos) } });
  if (!s.svg.isConnected) return;
  renderEditor();
  const box = sheet.querySelector('.bm-scroll');
  if (box) box.scrollLeft = left;
}
