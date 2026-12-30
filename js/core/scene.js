// Fond d'écran : un décor dessiné sur un canvas derrière l'app (js/core/decors.js).
// Il suit un score de sérieux sur les 7 derniers jours (tâches faites, échéances tenues, séances de sport).
// Préférences : S.prefs.scene 'anim' (défaut) | 'still' (image fixe) | 'off', S.prefs.decor (bivouac par défaut).
import { S, ofKind, ofKindAll } from './store.js';
import { getModule, isEnabled } from './modules.js';
import { today, addDays, ymd } from './util.js';
import { DECORS } from './decors.js';

// ---------------------------------------------------------------------------
// Score
// ---------------------------------------------------------------------------
const SPORT_GOAL = 3; // séances par semaine visées quand rien n'est prévu
const clamp = v => Math.max(0, Math.min(1, v));
const dayOf = iso => ymd(new Date(iso));

// Renvoie { score 0-100, parts: [{ key, label, v 0-100, detail }] }
export function seriousness() {
  const t0 = today(), from = addDays(t0, -6);
  const inWeek = d => d && d >= from && d <= t0;
  const tasks = ofKind('task');
  const parts = [];

  // Tâches : volume fait (2 par jour = plein) et part des tâches faites face aux retards en cours
  const done = tasks.filter(t => t.status === 'done' && t.completed_at && inWeek(dayOf(t.completed_at)));
  const late = tasks.filter(t => t.status === 'active' && ((t.scheduled_date && t.scheduled_date < t0) || (t.due_date && t.due_date < t0)));
  const ratio = done.length + late.length ? done.length / (done.length + late.length) : 0.5;
  parts.push({ key: 'tasks', label: 'Tâches', v: Math.round(100 * (0.5 * clamp(done.length / 14) + 0.5 * ratio)),
    detail: `${done.length} faite${done.length > 1 ? 's' : ''}, ${late.length} en retard` });

  // Échéances : tâches dont l'échéance tombait cette semaine, faites à temps ; reports répétés pénalisés
  const due = tasks.filter(t => inWeek(t.due_date) && t.status !== 'someday');
  const onTime = due.filter(t => t.status === 'done' && t.completed_at && dayOf(t.completed_at) <= t.due_date).length;
  const pending = due.filter(t => t.status !== 'done' && t.due_date >= t0).length; // pas encore échues : neutres
  const counted = due.length - pending;
  const postponed = tasks.filter(t => t.status === 'active' && (t.meta?.postponed | 0) >= 2).length;
  const dueV = clamp((counted ? onTime / counted : 0.7) - Math.min(0.3, postponed * 0.05));
  parts.push({ key: 'due', label: 'Échéances', v: Math.round(100 * dueV),
    detail: `${onTime} tenue${onTime > 1 ? 's' : ''} sur ${counted}${postponed ? `, ${postponed} reportée${postponed > 1 ? 's' : ''} plusieurs fois` : ''}` });

  // Sport : séances faites face aux séances prévues (au moins l'objectif hebdo)
  const sport = getModule('sport');
  if (sport && isEnabled(sport)) {
    const logs = ofKindAll('workout_log').filter(w => inWeek(w.scheduled_date)).length;
    const planned = ofKind('workout').filter(w => inWeek(w.scheduled_date) && w.scheduled_date <= t0).length;
    const target = Math.max(planned, SPORT_GOAL);
    parts.push({ key: 'sport', label: 'Sport', v: Math.round(100 * clamp(logs / target)),
      detail: `${logs} séance${logs > 1 ? 's' : ''} sur ${target}` });
  }
  const score = Math.round(parts.reduce((a, p) => a + p.v, 0) / parts.length);
  return { score, parts };
}

// ---------------------------------------------------------------------------
// Boucle
// ---------------------------------------------------------------------------
// L'animation coûte cher en batterie : peu d'images par seconde, et elle s'arrête en douceur quand on ne touche plus à l'app
const FRAME_MS = 80, IDLE_MS = 8000, SLOW_MS = 1500;
let cv = null, ctx = null, layers = [], layerKey = '', raf = 0, timer = 0, lastDraw = 0;
let clock = 12, lastTouch = performance.now(); // clock : temps du décor en secondes, il n'avance que pendant l'animation
let target = 0.5, cur = null, lastScore = 0;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const dark = matchMedia('(prefers-color-scheme: dark)');
const mode = () => S.prefs.scene || 'anim';
export const decorId = () => DECORS[S.prefs.decor] ? S.prefs.decor : 'bivouac';
// En dessous de 20 la semaine est dessinée au plus mauvais, au-dessus de 80 au plus beau
const contrast = t => Math.max(0, Math.min(1, (t - 0.2) / 0.6));

// Place le dessin sur l'écran : échelle s, décalage vertical oy, zone visible V (en unités du dessin)
function geom(w, h, decor) {
  const narrow = w < 700;
  const s = narrow ? w / 390 : Math.min(1.35, Math.max(0.85, h / 800));
  // Sur téléphone, le bas du dessin s'arrête au-dessus de la barre d'onglets
  const tabs = narrow ? document.querySelector('.tabs')?.offsetHeight || 70 : 20;
  const oy = h - tabs - 690 * s;
  let [L, R] = decor.phone;
  if (!narrow) {
    // Sur grand écran, les deux sujets vont dans les marges libres à côté du contenu quand elles sont assez larges
    const box = document.querySelector('main')?.getBoundingClientRect();
    const free = box ? w - box.right : 0;
    const side = free > 170;
    L = (side ? box.left - Math.min(free * 0.5, box.left - 300) : w * 0.35) / s;
    R = (side ? box.right + free * 0.5 : w * 0.72) / s;
  } else R += w / s - 390;
  return { s, oy, V: { w: w / s, y0: -oy / s, y1: (h - oy) / s, L, R, nuit: dark.matches } };
}

function frame(ms) {
  raf = 0;
  if (!cv || mode() === 'off') return;
  const still = mode() === 'still' || reduced.matches;
  const speed = still ? 0 : clamp((lastTouch + IDLE_MS + SLOW_MS - ms) / SLOW_MS); // 1 en marche, 0 en pause
  clock += Math.min(ms - lastDraw, FRAME_MS * 2) / 1000 * speed;
  lastDraw = ms;
  const w = innerWidth, h = innerHeight, id = decorId(), decor = DECORS[id];
  const d = Math.min(devicePixelRatio || 1, w >= 700 ? 2 : decor.trois ? 3 : 1.5); // les images 3D demandent la pleine finesse de l'iPhone
  if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); layerKey = ''; }
  cur = cur == null || still ? target : cur + (target - cur) * 0.05; // passage doux quand le score change
  const t = contrast(cur), { s, oy, V } = geom(w, h, decor);
  const place = c => c.setTransform(d * s, 0, 0, d * s, 0, d * oy);
  const key = `${id}:${w}x${h}@${d}:${Math.round(t * 50)}:${Math.round(V.L)}:${Math.round(V.R)}:${Math.round(oy)}:${V.nuit}`;
  const T = still ? 12 : clock;
  // Les plans fixes sont redessinés seulement quand le décor, la taille ou le score changent
  if (key !== layerKey) {
    layers = decor.plans.map((p, i) => {
      if (!p.fix) return null;
      const l = layers[i] || document.createElement('canvas');
      l.width = cv.width; l.height = cv.height;
      const c = l.getContext('2d'); place(c); p.fix(c, t, T, V);
      return l;
    });
    layerKey = key;
  }
  decor.plans.forEach((p, i) => {
    if (p.fix) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(layers[i], 0, 0); }
    else { place(ctx); ctx.save(); p.anim(ctx, t, T, V); ctx.restore(); }
  });
  const moves = decor.plans.some(p => p.anim) || Math.abs(target - cur) > 0.005; // un fond sans dessin ne bouge que si le score change
  if (speed && moves && !document.hidden) timer = setTimeout(kick, FRAME_MS - 10); // l'écran ajoute quelques millisecondes
}
// kick : redessine une image, même en pause ; wake : relance l'animation
function kick() { clearTimeout(timer); timer = 0; if (!raf) raf = requestAnimationFrame(frame); }
function wake() { lastTouch = performance.now(); if (cv && !raf && !timer) kick(); }

// Aperçus du décor (Réglages) : une image fixe du cœur de la scène, gardée tant que rien ne change
const previews = new Map();
function paintPreviews() {
  for (const el of document.querySelectorAll('canvas[data-decor]')) {
    const w = el.clientWidth, h = el.clientHeight, d = Math.min(devicePixelRatio || 1, 2), id = decorId();
    if (!w || !h) continue;
    const t = contrast(seriousness().score / 100), key = `${id}:${w}x${h}@${d}:${Math.round(t * 50)}:${dark.matches}`;
    let img = previews.get(key);
    if (!img) {
      const s = Math.max(1, w / 480), decor = DECORS[id], V = { w: w / s, y0: -84, y1: 760, L: decor.phone[0], R: decor.phone[1] + w / s - 390, nuit: dark.matches };
      if (decor.uni) { V.y0 = 560 - h / 2 / s; V.y1 = 560 + h / 2 / s; } // tout le dégradé tient dans l'aperçu
      img = document.createElement('canvas'); img.width = Math.round(w * d); img.height = Math.round(h * d);
      const c = img.getContext('2d');
      for (const p of decor.plans) { c.setTransform(d * s, 0, 0, d * s, 0, d * (h / 2 - 560 * s)); c.save(); (p.fix || p.anim)(c, t, 12, V); c.restore(); }
      previews.set(key, img);
    }
    el.width = img.width; el.height = img.height;
    el.getContext('2d').drawImage(img, 0, 0);
  }
}

// Appelé après chaque rendu de l'app
export function updateScene() {
  paintPreviews();
  const on = !!S.user && mode() !== 'off';
  document.body.classList.toggle('scene', on);
  if (!on) { if (cv) { cancelAnimationFrame(raf); clearTimeout(timer); raf = timer = 0; cv.remove(); cv = null; layers = []; } return; }
  if (!cv) {
    cv = document.createElement('canvas'); cv.id = 'scene'; cv.setAttribute('aria-hidden', 'true');
    document.body.prepend(cv); ctx = cv.getContext('2d'); layerKey = '';
  }
  const now = Date.now();
  if (now - lastScore > 10000 || cur == null) { target = seriousness().score / 100; lastScore = now; }
  if (S.ui.sceneTest != null) target = S.ui.sceneTest; // essai dans la console : S.ui.sceneTest = 0.1
  kick();
}
export const sceneDirty = () => { lastScore = 0; };

addEventListener('resize', () => { layerKey = ''; kick(); previews.clear(); paintPreviews(); });
addEventListener('decor-image', () => { layerKey = ''; kick(); previews.clear(); paintPreviews(); }); // une image du décor vient d'arriver
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
['pointerdown', 'pointermove', 'touchmove', 'wheel', 'keydown'].forEach(t => addEventListener(t, wake, { capture: true, passive: true }));
reduced.addEventListener?.('change', wake);
dark.addEventListener?.('change', () => { kick(); paintPreviews(); });
