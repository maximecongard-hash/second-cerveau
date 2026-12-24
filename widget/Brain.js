// Brain : widget Scriptable « Ma liste »
// Grand : ma journée en haut ; dessous, mes prochaines tâches et la journée des calendriers choisis (ceux d'un proche).
// Moyen : ma journée à gauche, ces calendriers à droite.
// Tout se règle dans Brain (Réglages > iPhone), qui remplit aussi les quatre lignes ci-dessous quand on copie le code.

const APP_URL = 'https://maximecongard-hash.github.io/second-cerveau/';
const API = 'https://zqdvtbkjvfzkjqtaffbb.supabase.co';
const KEY = 'sb_publishable_JXRFdwQ2rHPpIWDs-fx2Pw_LLnUKoIp';
const TOKEN = '';
const TOKEN_KEY = 'brain.capture.token'; // clé saisie à la main, pour un code copié sans clé

const fm = FileManager.local();
const CACHE = fm.joinPath(fm.documentsDirectory(), 'brain-widget-2.json');
const readJson = path => { try { return fm.fileExists(path) ? JSON.parse(fm.readString(path)) : null; } catch { return null; } };
const writeJson = (path, v) => fm.writeString(path, JSON.stringify(v));

const shortcut = name => 'shortcuts://run-shortcut?name=' + encodeURIComponent(name);
const savedToken = () => TOKEN || (Keychain.contains(TOKEN_KEY) ? Keychain.get(TOKEN_KEY) : null);

const dyn = (l, d) => Color.dynamic(new Color(l), new Color(d));
const C = {
  bg: dyn('#fafaf7', '#1a1e27'), text: dyn('#1a2132', '#e6e7e1'), muted: dyn('#676d7e', '#8d93a3'), line: dyn('#d9dbd4', '#2a2f3a'),
  accent: dyn('#2c4c9e', '#93a9e6'), onAccent: dyn('#fafaf7', '#12151c'), danger: dyn('#a9463a', '#e08a7c'),
  ok: dyn('#4f7a5a', '#8fb197'), warn: dyn('#9a6438', '#d9a55a'), other: dyn('#6e5fa0', '#afa2da')
};

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = s => { const [y, m, j] = s.split('-').map(Number); return new Date(y, m - 1, j); };
const addDays = (s, n) => { const d = dateOf(s); d.setDate(d.getDate() + n); return ymd(d); };
const minutes = d => d.getHours() * 60 + d.getMinutes();
const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const hm = min => `${Math.floor(min / 60)}h${min % 60 ? pad(min % 60) : ''}`;
const fmt = (d, f) => { const x = new DateFormatter(); x.locale = 'fr-FR'; x.dateFormat = f; return x.string(d); };
const dur = min => (min < 60 ? `${min} min` : hm(min));
const lateLabel = (s, day) => fmt(dateOf(s), s > addDays(day, -7) ? 'EEEE' : 'd MMM').replace('.', '');
const dayLabel = s => fmt(dateOf(s), 'EEE d').replace('.', '');

// ---------------------------------------------------------------------------
// Données : la dernière réponse est gardée, une panne ne vide jamais le widget
// ---------------------------------------------------------------------------
async function call(token, day) {
  const r = new Request(`${API}/rest/v1/rpc/widget_today`);
  r.method = 'POST';
  r.headers = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
  r.body = JSON.stringify({ p_token: token, p_day: day });
  r.timeoutInterval = 10;
  const data = await r.loadJSON(), code = r.response.statusCode;
  if (code === 200) return { data };
  // Un refus n'efface jamais la clé
  if (data?.code === '28000') return { error: 'Clé refusée', final: true };
  return { error: 'Brain indisponible' };
}

async function load() {
  const day = ymd(new Date());
  const token = savedToken();
  let error = token ? null : 'Clé à saisir';
  for (let n = 0; token && n < 2; n++) {
    let res;
    try { res = await call(token, day); } catch { res = { error: 'Hors ligne' }; }
    if (res.data) {
      const kept = { data: res.data, at: Date.now() };
      writeJson(CACHE, kept);
      return kept;
    }
    error = res.error;
    if (res.final) break;
  }
  const kept = readJson(CACHE);
  return kept ? { ...kept, data: shift(kept.data, day), error } : { error };
}

// Copie d'un autre jour : ce qui était à venir devient aujourd'hui, ce qui n'était pas fait est à reprendre
function shift(d, day) {
  if (d.day === day) return d;
  const undone = (d.tasks || []).filter(t => !t.done).map(t => ({ ...t, date: d.day }));
  const next = d.upcoming || [];
  return {
    ...d, day, events: [],
    tasks: next.filter(t => t.date === day),
    late: [...next.filter(t => t.date < day), ...undone, ...(d.late || [])],
    upcoming: next.filter(t => t.date > day)
  };
}

// ---------------------------------------------------------------------------
// Lignes : { title, tone, lead, right, dot }. En colonne, lead (l'heure ou le jour) précède le titre, sinon un point de couleur ;
// en pleine largeur, le point est toujours là et right se place au bout. dot : point du calendrier, en plus de l'heure.
// ---------------------------------------------------------------------------
function mine(d, now) {
  const at = minutes(now), rows = [];
  for (const t of d.tasks) {
    if (t.done) continue;
    const s = t.time ? toMin(t.time) : null;
    // une tâche dont l'heure est passée reste là : elle n'est pas faite
    const over = s !== null && s + (t.duration || 30) < at;
    rows.push({ title: t.title, s, lead: s === null ? null : hm(s), right: s !== null ? hm(s) : t.duration ? dur(t.duration) : null, tone: over ? C.warn : t.sport ? C.ok : C.accent });
  }
  for (const e of d.events || []) {
    if (e.allDay) rows.push({ title: e.title, s: -1, lead: 'jour', right: 'jour', tone: C.muted });
    else if (toMin(e.end) > at || toMin(e.end) <= toMin(e.start)) rows.push({ title: e.title, s: toMin(e.start), lead: hm(toMin(e.start)), right: hm(toMin(e.start)), tone: C.muted });
  }
  const rank = r => (r.s === null ? 1e4 : r.s);
  rows.sort((a, b) => rank(a) - rank(b)); // tri stable : l'ordre choisi dans Brain reste
  const late = (d.late || []).map(t => ({ title: t.title, lead: null, right: t.date ? lateLabel(t.date, d.day) : null, tone: C.warn }));
  const next = (d.upcoming || []).map(t => ({ title: t.title, lead: dayLabel(t.date), tone: C.muted }));
  return { today: [...rows, ...late], next };
}

// Les calendriers choisis : ce qui reste aujourd'hui. À partir de deux, un point donne la couleur du calendrier.
const chosen = d => d.widget?.cals || (d.widget?.cal ? [d.widget.cal] : []);
function others(d, now) {
  const several = chosen(d).length > 1;
  const stamp = `${d.day}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return (d.other || [])
    .filter(e => e.start.slice(0, 10) <= d.day && (e.end > stamp || (e.end === e.start && e.start >= stamp)))
    .map(e => ({ title: e.title, lead: e.allDay || e.start.slice(0, 10) < d.day ? 'jour' : hm(toMin(e.start.slice(11))), tone: C.muted,
      dot: several ? (/^#[0-9a-f]{6}$/i.test(e.color || '') ? new Color(e.color) : C.other) : null }));
}

// Prochain moment où l'affichage change. iOS limite les actualisations : les demander trop souvent les espace.
function refreshAt(d, now) {
  const at = minutes(now), marks = [];
  for (const t of d?.tasks || []) if (t.time && !t.done) marks.push(toMin(t.time) + (t.duration || 30) + 1);
  for (const e of d?.events || []) if (!e.allDay) marks.push(toMin(e.end) + 1);
  for (const e of d?.other || []) if (!e.allDay && e.end.slice(0, 10) === d.day) marks.push(toMin(e.end.slice(11)) + 1);
  const wait = Math.min(30, ...marks.map(m => m - at).filter(m => m >= 10), 24 * 60 - at + 1);
  return new Date(now.getTime() + Math.max(1, wait) * 60000);
}

// ---------------------------------------------------------------------------
// Rendu
// ---------------------------------------------------------------------------
const FONTS = {
  title: s => new Font('Georgia', s), ui: s => Font.regularSystemFont(s), mono: s => Font.regularMonospacedSystemFont(s)
};
function txt(stack, s, size, color, font = 'ui') {
  const t = stack.addText(String(s));
  t.font = FONTS[font](size);
  t.textColor = color;
  t.lineLimit = 1;
  return t;
}
function dot(stack, color) {
  const o = stack.addStack();
  o.size = new Size(5, 5);
  o.cornerRadius = 2.5;
  o.backgroundColor = color;
}

// Heure ou jour : largeur réservée, sinon un titre long la coupe
function stamp(line, s, color, end) {
  const box = line.addStack();
  box.size = new Size(Math.ceil(s.length * 6.1) + 1, 14);
  box.centerAlignContent();
  if (end) box.addSpacer();
  txt(box, s, 10, color, 'mono');
}

function row(col, r, w, wide) {
  const line = col.addStack();
  line.size = new Size(w, 18);
  line.centerAlignContent();
  line.spacing = 6;
  const tone = r.tone === C.warn ? C.warn : C.muted;
  if (r.dot) dot(line, r.dot);
  if (r.lead && !wide) stamp(line, r.lead, tone);
  else if (r.tone) dot(line, r.tone);
  txt(line, r.title || 'Sans titre', wide ? 13 : 12, r.quiet ? C.muted : C.text);
  line.addSpacer();
  if (wide && r.right) stamp(line, r.right, tone, true);
}

// Au plus n lignes ; la dernière dit combien il en reste
const cut = (rows, n) => (rows.length <= n ? rows : [...rows.slice(0, n - 1), { title: `+ ${rows.length - n + 1}`, quiet: true }]);

function columns(w, W, left, right, h) {
  const box = w.addStack();
  box.size = new Size(W, h);
  box.topAlignContent();
  const cw = Math.floor((W - 21) / 2);
  [left, right].forEach((c, i) => {
    if (i) {
      box.addSpacer(10);
      const bar = box.addStack();
      bar.size = new Size(1, h);
      bar.backgroundColor = C.line;
      box.addSpacer(10);
    }
    const col = box.addStack();
    col.layoutVertically();
    col.size = new Size(cw, h);
    const head = col.addStack();
    head.size = new Size(cw, 14);
    txt(head, c.name, 10, c.tone, 'mono');
    head.addSpacer();
    c.rows.forEach(r => row(col, r, cw));
    col.addSpacer();
  });
}

// Place utile selon l'écran. Largeur d'écran : [largeur du widget, hauteur du moyen, hauteur du grand]
const SIZES = { 320: [292, 141, 311], 375: [321, 148, 324], 390: [338, 158, 354], 402: [344, 160, 360], 414: [348, 157, 351], 428: [364, 170, 382], 440: [370, 172, 388] };
function room(family) {
  const w = Math.min(Device.screenSize().width, Device.screenSize().height);
  const k = Object.keys(SIZES).map(Number).filter(x => x <= w).pop() || 320;
  const [W, medium, large] = SIZES[k];
  return { W: W - 28, H: (family === 'large' ? large : medium) - 24 };
}

function footer(w, d, state, family) {
  const foot = w.addStack();
  foot.centerAlignContent();
  if (d?.inbox) txt(foot, `Inbox ${d.inbox}`, 10, C.accent, 'mono');
  foot.addSpacer();
  const when = state.at && new Date(state.at);
  const time = when && (ymd(when) === ymd(new Date()) ? hm(minutes(when)) : dayLabel(ymd(when)));
  if (state.error) txt(foot, `${state.error}${time ? ` · vu ${time}` : ''}`, 10, C.danger, 'mono');
  else txt(foot, family === 'small' ? time : `à jour à ${time}`, 10, C.muted, 'mono');
}

function render(family, state) {
  const now = new Date(), d = state.data;
  const w = new ListWidget();
  w.backgroundColor = C.bg;
  w.url = APP_URL + '#/today'; // dans Safari : iOS ne permet pas d'ouvrir une app web de l'écran d'accueil
  w.setPadding(12, 14, 12, 14);
  w.refreshAfterDate = refreshAt(d, now);

  if (!d) {
    txt(w, 'Brain', 17, C.text, 'title');
    w.addSpacer(4);
    const t = txt(w, state.error === 'Hors ligne' ? 'Hors ligne. Nouvel essai bientôt.' : `${state.error}. Dans Brain : Réglages > iPhone, recopie le code.`, 12, C.danger);
    t.lineLimit = 4;
    w.addSpacer();
    return w;
  }

  const me = mine(d, now);
  const small = family === 'small', large = family === 'large';
  const head = w.addStack();
  head.centerAlignContent();
  const date = fmt(now, large ? 'EEEE d MMMM' : 'EEEE d');
  txt(head, date[0].toUpperCase() + date.slice(1), 16, C.text, 'title').minimumScaleFactor = 0.7;
  head.addSpacer();

  if (small) { // un seul toucher possible : la liste, sans bouton
    w.addSpacer(4);
    const rows = me.today.length ? cut(me.today, 4) : [{ title: 'Rien de prévu', quiet: true }];
    rows.forEach(r => row(w, r, 124));
    w.addSpacer();
    footer(w, state.error ? null : d, state, family);
    return w;
  }

  const note = head.addStack();
  note.url = shortcut('Capturer');
  note.backgroundColor = C.accent;
  note.cornerRadius = 11;
  note.setPadding(3, 10, 3, 10);
  txt(note, '+ Noter', 12, C.onAccent);
  w.addSpacer(5);

  const { W, H } = room(family), own = d.widget || {};
  const or = (rows, s) => (rows.length ? rows : [{ title: s, quiet: true }]);
  const none = d.tasks.some(t => t.done) ? 'Tout est fait' : 'Rien de prévu';
  const right = n => ({
    name: own.label || 'Agenda', tone: C.other,
    rows: or(cut(others(d, now), n), chosen(d).length ? 'Rien aujourd’hui' : 'À choisir')
  });
  const free = H - 24 - 5 - 14 - 13 - 4; // en-tête, espace, noms des colonnes, pied

  if (large) {
    // Le bas garde trois lignes, et prend la place que la journée laisse
    const lines = Math.floor((free - 12) / 18);
    const low = Math.max(3, lines - Math.max(1, me.today.length));
    or(cut(me.today, lines - low), none).forEach(r => row(w, r, W, true));
    w.addSpacer(5);
    const line = w.addStack();
    line.size = new Size(W, 1);
    line.backgroundColor = C.line;
    w.addSpacer(6);
    columns(w, W, { name: 'Ensuite', tone: C.muted, rows: or(me.next.slice(0, low), 'Rien de prévu') }, right(low), 14 + low * 18);
  } else {
    // La place libre à gauche montre la suite
    const n = Math.max(1, Math.floor(free / 18));
    const left = me.today.length >= n ? cut(me.today, n) : [...or(me.today, none), ...me.next].slice(0, n);
    columns(w, W, { name: 'Moi', tone: C.accent, rows: left }, right(n), 14 + n * 18);
  }
  w.addSpacer();
  footer(w, d, state, family);
  return w;
}

// ---------------------------------------------------------------------------
// Lancé dans Scriptable : l'aperçu
// ---------------------------------------------------------------------------
async function askToken() {
  const a = new Alert();
  a.title = 'Clé d’accès';
  a.message = 'Le plus simple : dans Brain, Réglages > iPhone > Copier le code, qui contient déjà la clé. Sinon, colle une clé ici.';
  a.addTextField('Clé', '');
  a.addAction('Enregistrer');
  a.addCancelAction('Annuler');
  if ((await a.present()) === -1) return;
  const t = a.textFieldValue(0).trim();
  if (t) Keychain.set(TOKEN_KEY, t);
}

async function menu() {
  if (!savedToken()) await askToken();
  const a = new Alert();
  a.title = 'Widget Brain';
  a.addAction('Aperçu grand');
  a.addAction('Aperçu moyen');
  if (!TOKEN) a.addAction('Changer la clé d’accès');
  a.addCancelAction('Fermer');
  const i = await a.presentSheet();
  if (i === 0) await render('large', await load()).presentLarge();
  else if (i === 1) await render('medium', await load()).presentMedium();
  else if (i === 2) await askToken();
}

if (config.runsInWidget) Script.setWidget(render(config.widgetFamily || 'medium', await load()));
else await menu();
Script.complete();
