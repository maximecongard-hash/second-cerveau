import { S, patch } from '../../core/store.js';
import { setField, render, toast } from '../../core/ui.js';
import { fmtDur, fmtDate, addDays } from '../../core/util.js';
import { isSchedulable } from '../../core/modules.js';
import { PX_MIN, DEFAULT_DUR, MIN_H, toMin, hhmm } from './views.js';
import { eventById, moveEvent, span } from './apple.js';

// ---------------------------------------------------------------------------
// Glisser-déposer dans la grille, aux pointeurs (souris, doigt, stylet) :
//   une tâche du panneau ou un créneau de la grille (data-drag) se déplace sur un jour et une heure,
//   un événement iCloud modifiable se déplace et s'allonge de la même façon,
//   une tâche déposée sur un jour (data-drop) y est prévue sans heure ; avec data-keep, elle garde celle qu'elle avait,
//   la poignée du bas d'un créneau (.ag-rs) change sa durée, le panneau « À placer » retire la date et l'heure.
// Souris : le glissement démarre après quelques pixels. Doigt : appui long, pour garder le défilement.
// ---------------------------------------------------------------------------
const SNAP = 15;     // minutes
const HOLD = 280;    // ms d'appui long au doigt
const SLOP = 6;      // px avant de considérer un glissement
const EDGE = 70;     // px du bord de l'écran où la page défile

let st = null;       // glissement en cours
let noClick = false; // le clic qui suit un glissement ne doit pas ouvrir l'éditeur

const snap = m => Math.round(m / SNAP) * SNAP;

document.addEventListener('pointerdown', e => {
  if (st || (e.pointerType === 'mouse' && e.button !== 0) || e.target.closest('.ag-act')) return;
  const rs = e.target.closest('.ag-rs');
  const el = rs ? rs.closest('[data-drag]') : e.target.closest('[data-drag]');
  const ev = el?.dataset.eid ? eventById(el.dataset.eid) : null, day = ev?.starts_at.slice(0, 10);
  const it = ev ? { id: ev.id, title: ev.title, duration_min: span(ev, day)[1] - span(ev, day)[0], scheduled_time: ev.starts_at.slice(11, 16) } : el && S.items.get(el.dataset.id);
  if (!it) return;
  const touch = e.pointerType !== 'mouse';
  const rect = el.getBoundingClientRect();
  st = {
    mode: rs ? 'resize' : 'move', id: it.id, ev: !!ev, day, title: it.title, el, pid: e.pointerId, touch,
    x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY,
    block: el.classList.contains('ag-ev'), grab: el.classList.contains('ag-ev') ? e.clientY - rect.top : 10,
    dur: it.duration_min || DEFAULT_DUR, start: it.scheduled_time ? toMin(it.scheduled_time) : null,
    started: false, target: null, timer: null
  };
  if (touch && !rs) st.timer = setTimeout(begin, HOLD);
});

function begin() {
  if (!st || st.started) return;
  clearTimeout(st.timer);
  st.started = true;
  document.body.classList.add('ag-dragging');
  st.el.classList.add('ag-lifted');
  if (st.mode === 'move') {
    const g = st.ghost = document.createElement('div');
    g.className = 'ag-ghost';
    g.textContent = st.title || '';
    document.body.append(g);
  }
  navigator.vibrate?.(8);
  tick();
}

document.addEventListener('pointermove', e => {
  if (!st || e.pointerId !== st.pid) return;
  st.x = e.clientX; st.y = e.clientY;
  if (!st.started) {
    if (Math.hypot(st.x - st.x0, st.y - st.y0) <= SLOP) return;
    if (st.touch && st.mode === 'move') cancel(); // le doigt défile avant l'appui long : ce n'est pas un glissement
    else begin();
    return;
  }
  e.preventDefault();
  update();
});
// Une fois le glissement lancé au doigt, la page ne doit plus défiler
document.addEventListener('touchmove', e => { if (st?.started) e.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', e => { if (st?.touch && e.target.closest('[data-drag]')) e.preventDefault(); });
document.addEventListener('pointerup', e => { if (st && e.pointerId === st.pid) finish(true); });
document.addEventListener('pointercancel', e => { if (st && e.pointerId === st.pid) finish(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && st) finish(false); });
document.addEventListener('click', e => { if (noClick) { e.preventDefault(); e.stopPropagation(); } }, true);

function cancel() { clearTimeout(st?.timer); st = null; }

// Défilement automatique près des bords, et mise à jour même sans mouvement du pointeur
function tick() {
  if (!st?.started) return;
  // grand écran : c'est la grille qui défile, pas la page
  const box = document.querySelector('.ag-wide .ag-main'), r = box?.getBoundingClientRect();
  const y = () => (box ? box.scrollTop : scrollY), was = y();
  const top = r ? r.top + (box.querySelector('.ag-heads')?.offsetHeight || 0) : 0, inside = !r || (st.x > r.left && st.x < r.right);
  const edge = box ? 30 : EDGE;
  if (inside && st.y < top + edge) (box || window).scrollBy(0, -14);
  else if (inside && st.y > (r ? r.bottom : innerHeight) - edge) (box || window).scrollBy(0, 14);
  if (st.mode === 'resize') st.y0 -= y() - was;
  update();
  requestAnimationFrame(tick);
}

function clearDrop() {
  document.querySelector('.ag-drop')?.remove();
  document.querySelectorAll('.ag-over').forEach(e => e.classList.remove('ag-over'));
}

function update() {
  if (!st?.started) return;
  if (st.mode === 'resize') {
    const start = st.start, max = Math.min(24 * 60 - start, 12 * 60);
    st.newDur = Math.max(SNAP, Math.min(max, snap(st.dur + (st.y - st.y0) / PX_MIN)));
    st.el.style.height = Math.max(MIN_H, st.newDur * PX_MIN - 2) + 'px';
    const t = st.el.querySelector('.ag-time');
    if (t) t.textContent = `${hhmm(start)} · ${fmtDur(st.newDur)}`;
    return;
  }
  st.ghost.style.transform = `translate(${st.x + 12}px, ${st.y + 12}px)`;
  const hit = document.elementFromPoint(st.x, st.y);
  const col = hit?.closest('.ag-col');
  clearDrop();
  if (col) {
    const a = +col.dataset.a, top = col.getBoundingClientRect().top;
    const room = col.offsetHeight / PX_MIN;
    const start = Math.max(a, Math.min(snap(a + (st.y - st.grab - top) / PX_MIN), a + room - SNAP, 24 * 60 - st.dur));
    st.target = { day: col.dataset.day, start };
    const d = document.createElement('div');
    d.className = 'ag-drop';
    d.style.cssText = `top:${(start - a) * PX_MIN}px;height:${Math.max(MIN_H, st.dur * PX_MIN)}px`;
    d.textContent = hhmm(start);
    col.append(d);
    return;
  }
  st.target = null;
  const it = st.ev ? null : S.items.get(st.id), drop = hit?.closest('[data-drop]'), list = hit?.closest('.ag-side');
  if (!it || !isSchedulable(it)) return;
  if (drop) {
    st.target = { day: drop.dataset.drop, time: 'keep' in drop.dataset ? it.scheduled_time : null };
    drop.classList.add('ag-over');
  } else if (list && it.kind !== 'work' && it.scheduled_date && !st.el.closest('.ag-side-list')) {
    st.target = { unplan: true };
    list.classList.add('ag-over');
  }
}

function finish(apply) {
  if (!st) return;
  const s = st;
  st = null;
  clearTimeout(s.timer);
  if (!s.started) return;
  s.ghost?.remove();
  s.el.classList.remove('ag-lifted');
  document.body.classList.remove('ag-dragging');
  clearDrop();
  noClick = true;
  setTimeout(() => { noClick = false; }, 60);
  if (s.ev) {
    const t = s.mode === 'resize' ? { day: s.day, start: s.start } : s.target, dur = s.mode === 'resize' ? s.newDur : s.dur;
    if (!apply || !t || !dur || t.unplan || (t.day === s.day && t.start === s.start && dur === s.dur)) return render();
    const at = m => (m >= 1440 ? `${addDays(t.day, 1)}T${hhmm(m - 1440)}` : `${t.day}T${hhmm(m)}`);
    moveEvent(s.id, at(t.start), at(t.start + dur));
    return;
  }
  const it = S.items.get(s.id);
  if (!it) return;
  if (s.mode === 'resize') {
    if (!apply || !s.newDur || s.newDur === s.dur) return render();
    const prev = it.duration_min;
    setField(s.id, 'duration_min', String(s.newDur), false);
    toast(`Durée ${fmtDur(s.newDur)}`, () => patch(s.id, { duration_min: prev }));
    return;
  }
  const t = s.target;
  if (!apply || !t) return;
  const prev = { scheduled_date: it.scheduled_date, scheduled_time: it.scheduled_time, day_order: it.day_order, focus: it.focus };
  if (t.unplan) {
    setField(s.id, 'scheduled_date', '', false);
    if (S.items.get(s.id).scheduled_time) setField(s.id, 'scheduled_time', '', false);
    toast('Remise dans « À placer »', () => patch(s.id, prev));
    return;
  }
  if ('time' in t) {
    if (it.scheduled_date === t.day && (it.scheduled_time || null) === (t.time || null)) return;
    if (it.scheduled_date !== t.day) setField(s.id, 'scheduled_date', t.day, false);
    if ((it.scheduled_time || null) !== (t.time || null)) setField(s.id, 'scheduled_time', t.time || '', false);
    toast(`Prévu ${fmtDate(t.day).toLowerCase()}`, () => patch(s.id, prev));
    return;
  }
  const time = hhmm(t.start);
  if (it.scheduled_date !== t.day) setField(s.id, 'scheduled_date', t.day, false);
  setField(s.id, 'scheduled_time', time, false);
  toast(`Placé à ${time}`, () => patch(s.id, prev));
}
