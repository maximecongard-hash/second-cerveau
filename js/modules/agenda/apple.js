import { CFG, LS_KEY, sb } from '../../core/config.js';
import { esc, sec, today, addDays, FMT_TIME, switchBtn, newToken, plural } from '../../core/util.js';
import { S, live, savePrefs } from '../../core/store.js';
import { render, queueRender, toast } from '../../core/ui.js';
import { account, call, refresh } from './icloud.js';

// ---------------------------------------------------------------------------
// Événements de Calendrier, gardés à part des éléments (table events) :
//   iCloud connecté (icloud.js) : la fonction brain remplit la table, et écrit dans iCloud
//   sinon : le raccourci « Agenda Apple » la remplit, en lecture seule
// Brain vers Calendrier : lien d'abonnement ICS (fonction brain, route calendrier)
// ---------------------------------------------------------------------------
const EV_KEY = LS_KEY + '.events';
const EVERY = 5 * 60 * 1000;   // relecture au plus toutes les 5 minutes
const PAGE = 1000;             // lignes par requête, limite de Supabase
const EV = { list: [], at: 0, uid: null, loading: null };

try {
  const d = JSON.parse(localStorage.getItem(EV_KEY) || 'null');
  if (d) Object.assign(EV, { list: d.list || [], uid: d.uid || null, fetched: d.fetched || null });
} catch { /* cache illisible : il sera relu */ }

// Hors ligne : trois mois devant, sans les notes, pour laisser la place aux éléments
const save = () => {
  const a = addDays(today(), -14), b = addDays(today(), 92);
  const list = EV.list.filter(e => e.ends_at >= a && e.starts_at < b).map(({ notes, ...e }) => e);
  try { localStorage.setItem(EV_KEY, JSON.stringify({ uid: EV.uid, list, fetched: EV.fetched })); } catch { /* plein */ }
};

const BASE = 'id, calendar, title, location, starts_at, ends_at, all_day';
async function readTable() {
  const uid = S.user.id, get = async cols => {
    const list = [];
    for (let n = 0; ; n += PAGE) {
      const { data, error } = await sb.from('events').select(cols).gte('ends_at', addDays(today(), -62)).order('starts_at').order('id').range(n, n + PAGE - 1);
      if (error) throw error;
      list.push(...data);
      if (data.length < PAGE || n >= 9 * PAGE) return list;
    }
  };
  let list;
  try { list = await get(BASE + ', notes, cal_id, href, occurrence, editable'); }
  catch (e) { if (e.code !== '42703') throw e; list = await get(BASE); } // base pas encore mise à jour
  if (S.user?.id !== uid) return;
  Object.assign(EV, { list, uid, fetched: new Date().toISOString() });
  save();
  queueRender(true);
}

export async function loadEvents(force = false) {
  if (!sb || !S.user) return;
  if (EV.loading) { await EV.loading; if (!force) return; }
  if (!force && Date.now() - EV.at < EVERY) return;
  EV.at = Date.now();
  EV.loading = (async () => {
    try {
      await readTable();
      if (await refresh()) await readTable();
    } catch (e) { console.warn('events', e); }
  })();
  await EV.loading;
  EV.loading = null;
}

// ---------------------------------------------------------------------------
// Calendriers : nom, couleur, affiché ou non (préférence agHide)
// ---------------------------------------------------------------------------
const mine = () => (EV.uid && S.user && EV.uid !== S.user.id ? [] : EV.list);
export const calId = e => e.cal_id || `nom:${e.calendar}`;
const byName = (a, b) => a.name.localeCompare(b.name, 'fr');
export function calendars() {
  const a = account();
  if (a) return a.calendars;
  const names = new Map(mine().map(e => [calId(e), e.calendar || 'Calendrier']));
  return [...names].map(([id, name]) => ({ id, name, color: '', write: false })).sort(byName);
}
export const calById = id => calendars().find(c => c.id === id);
export const writable = () => (account() ? calendars().filter(c => c.write) : []);
// Couleur choisie dans Calendrier, sinon une couverture de la charte
export function colorOf(id) {
  if (id === 'brain') return 'var(--accent)';
  const n = calendars().findIndex(c => c.id === id), c = calendars()[n]?.color;
  return /^#[0-9a-f]{6}$/i.test(c || '') ? c : `var(--cover-${((n < 0 ? 0 : n) + 1) % 6 + 1})`;
}
export const isHidden = id => (S.prefs.agHide || []).includes(id);

// ---------------------------------------------------------------------------
// Lecture par jour
// ---------------------------------------------------------------------------
const dayOf = ts => ts.slice(0, 10);
const timeOf = ts => ts.slice(11, 16);
const all = () => (S.prefs.agApple === false ? [] : mine().filter(e => !isHidden(calId(e))));
// Un créneau de Brain revenu par l'abonnement (calendrier renommé) : on ne l'affiche pas deux fois
const twin = (e, day) => !e.cal_id && live().some(i => i.scheduled_date === day && i.scheduled_time?.slice(0, 5) === timeOf(e.starts_at)
  && (i.title || '').trim().toLowerCase() === e.title.trim().toLowerCase());

export const eventById = id => mine().find(e => e.id === id);
// Dernier jour couvert : une fin à minuit compte pour la veille
export const lastDay = e => { const d = dayOf(e.ends_at); return d > dayOf(e.starts_at) && timeOf(e.ends_at) === '00:00' ? addDays(d, -1) : d; };
const covers = (e, day) => dayOf(e.starts_at) <= day && day <= lastDay(e);
// Un événement de plus d'une journée se lit mieux en haut que sur toute la grille
const isLong = e => e.all_day || Date.parse(e.ends_at.slice(0, 16) + 'Z') - Date.parse(e.starts_at.slice(0, 16) + 'Z') >= 864e5;
export const eventsOn = day => all().filter(e => covers(e, day) && !isLong(e) && !twin(e, day));
export const allDayOn = day => all().filter(e => covers(e, day) && isLong(e));
// Minutes depuis minuit ce jour-là, coupées aux bords de la journée
export function span(e, day) {
  const toMin = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  const s = dayOf(e.starts_at) < day ? 0 : toMin(timeOf(e.starts_at));
  const end = dayOf(e.ends_at) > day ? 24 * 60 : toMin(timeOf(e.ends_at));
  return [s, Math.max(end, s + 15)];
}

// ---------------------------------------------------------------------------
// Écriture dans iCloud : la table est relue juste après, les identifiants changent
// ---------------------------------------------------------------------------
export const findAgain = e => mine().find(x => x.href === e.href && (x.occurrence || null) === (e.occurrence || null));
export async function writeEvent(action, data) {
  await call(action, data);
  await readTable();
}
// Déplacement dans la grille : montré tout de suite, remis en place si iCloud refuse
export async function moveEvent(id, starts_at, ends_at) {
  const e = eventById(id);
  if (!e) return;
  const was = { starts_at: e.starts_at, ends_at: e.ends_at };
  Object.assign(e, { starts_at, ends_at });
  render();
  try {
    await writeEvent('update', { id, event: { starts_at, ends_at } });
    toast(`Placé à ${timeOf(starts_at)}`, () => { const x = findAgain(e); if (x) moveEvent(x.id, was.starts_at.slice(0, 16), was.ends_at.slice(0, 16)); });
  } catch (err) {
    Object.assign(e, was);
    render(); toast(err.message);
  }
}

// ---------------------------------------------------------------------------
// Réglages : affichage dans le groupe Agenda, abonnement dans iPhone et Calendrier
// ---------------------------------------------------------------------------
const feedUrl = t => `${CFG.url}/functions/v1/brain/calendrier?token=${t}`;

async function loadCalTokens() {
  const { data, error } = await sb.from('calendar_tokens').select('token, created_at').order('created_at');
  S.ui.calTokens = error ? [] : data;
  S.ui.calErr = error ? error.message : null;
  queueRender();
}

export function appleSettings() {
  const on = S.prefs.agApple !== false;
  const n = EV.list.filter(e => dayOf(e.starts_at) >= today()).length;
  const status = EV.fetched ? `${n} événement${n > 1 ? 's' : ''} à venir · relu à ${FMT_TIME.format(new Date(EV.fetched))}`
    : 'Aucun événement reçu pour l’instant.';
  const a = account();
  return `<section class="sec"><a class="kv" href="#/icloud"><span>Calendriers iCloud</span><span class="muted">${a ? (a.error ? 'À reconnecter' : plural(a.calendars.length, 'calendrier', 'calendriers')) : 'Connecter'}</span></a></section>` +
    sec('Événements de Calendrier', `<div class="kv"><span>Afficher dans la grille</span>${switchBtn(on, 'cal-toggle', 'Afficher les événements de Calendrier')}</div>
    <div class="kv"><span>${esc(status)}</span><button class="btn" data-act="cal-refresh">Relire</button></div>`);
}

// Dans les deux sens : lien d'abonnement (Brain vers Calendrier), raccourci (Calendrier vers Brain)
export function calendarAccess() {
  let feed;
  {
    if (S.ui.calTokens === undefined) { S.ui.calTokens = null; loadCalTokens(); }
    const ts = S.ui.calTokens;
    feed = ts === null ? '<div class="muted pad">Chargement…</div>'
      : ts.length ? ts.map(t => `<div class="btn-row"><a class="btn" href="${esc(feedUrl(t.token).replace(/^https:/, 'webcal:'))}">S’abonner</a>
          <button class="btn" data-act="copy" data-v="${esc(feedUrl(t.token))}">Copier le lien</button>
          <button class="btn danger" data-act="cal-token-del" data-v="${esc(t.token)}">Révoquer</button></div>`).join('')
      : '<button class="set-act" data-act="cal-token-new">Créer le lien d’abonnement</button>';
    if (S.ui.calErr) feed += `<div class="err pad">${esc(S.ui.calErr)}</div>`;
  }
  return sec('Calendrier Apple', `<div class="muted small pad">Brain dans Calendrier : tes créneaux avec une heure apparaissent dans un calendrier « Brain », mis à jour toutes les heures. Touche « S’abonner » sur l’iPhone, ou colle le lien dans Calendrier > Fichier > Nouvel abonnement sur Mac.</div>
    ${feed}
    <div class="muted small pad">${account() ? 'Calendrier dans Brain : iCloud est connecté, le raccourci « Agenda Apple » ne sert plus.' : 'Calendrier dans Brain : connecte iCloud dans Réglages > Agenda. Sans connexion, le raccourci « Agenda Apple » envoie tes prochains événements, en lecture seule (voir le README).'}</div>`);
}

export const appleActs = {
  'cal-toggle': () => { S.prefs.agApple = S.prefs.agApple === false; savePrefs(); },
  'cal-refresh': async () => {
    try { await refresh(true); await readTable(); toast('Événements relus'); } catch (e) { toast(e.message || 'Relecture impossible'); }
    render();
  },
  'cal-token-new': async () => {
    const { error } = await sb.from('calendar_tokens').insert({ token: newToken() });
    if (error) { toast('Erreur : ' + error.message); return; }
    S.ui.calTokens = undefined; render(); toast('Lien créé');
  },
  'cal-token-del': async el => {
    if (!confirm('Révoquer ce lien ? Le calendrier « Brain » se videra dans Calendrier.')) return;
    const { error } = await sb.from('calendar_tokens').delete().eq('token', el.dataset.v);
    if (error) { toast('Erreur : ' + error.message); return; }
    S.ui.calTokens = undefined; render();
  }
};

