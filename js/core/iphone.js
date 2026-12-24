import { CFG, sb } from './config.js';
import { esc, sec, newToken } from './util.js';
import { S, savePrefs } from './store.js';
import { ACTS, FORMS, fromModules } from './modules.js';
import { queueRender, render, toast } from './ui.js';

// ---------------------------------------------------------------------------
// Réglages > iPhone, dans l'ordre où l'on s'installe : raccourcis, widget, clés d'accès
// ---------------------------------------------------------------------------
// [nom, à quoi il sert]
const SHORTCUTS = [
  ['Capturer', 'idée, dictée ou lien partagé, vers « À regarder »'],
  ['Capturer photo', 'photo prise ou partagée, vers « À regarder »'],
  ['Importer séance', 'séance de la montre partagée depuis COROS']
];
const SCRIPTABLE = 'https://apps.apple.com/app/id1405459188';
const WIDGET_KEY = 'Widget', PHONE_KEY = 'iPhone';

const step = (n, title, html) => sec(`<span>${n}</span>${title}`, html).replace('class="sec"', 'class="sec set-step"');
const note = html => `<div class="muted small pad">${html}</div>`;
const line = (title, detail, right = '') => `<div class="kv"><span class="row-main"><span class="row-title">${title}</span>${detail ? `<span class="muted small">${detail}</span>` : ''}</span>${right}</div>`;

// ---------------------------------------------------------------------------
// Clés d'accès
// ---------------------------------------------------------------------------
async function loadTokens() {
  const { data, error } = await sb.from('capture_tokens').select('token, name, uses, last_used_at, created_at').order('created_at');
  S.ui.tokens = error ? [] : data;
  S.ui.tokenErr = error ? error.message : null;
  queueRender();
}
const isWidgetKey = t => (t.name || '').trim().toLowerCase() === WIDGET_KEY.toLowerCase();

// Clé du widget ou des raccourcis, créée au premier besoin. Une clé sans nom ou renommée sert aux raccourcis.
async function keyFor(widget) {
  if (S.ui.tokenErr || !S.ui.tokens) await loadTokens();
  if (S.ui.tokenErr) throw new Error(S.ui.tokenErr);
  const found = S.ui.tokens.filter(t => isWidgetKey(t) === widget).sort((a, b) => (b.last_used_at || '').localeCompare(a.last_used_at || ''))[0];
  if (found) return found.token;
  const token = newToken(), name = widget ? WIDGET_KEY : PHONE_KEY;
  const { error } = await sb.from('capture_tokens').insert({ token, name });
  if (error) throw new Error(error.message);
  S.ui.tokens = [...S.ui.tokens, { token, name, uses: {}, last_used_at: null }];
  return token;
}

const DOORS = { capture: ['capture', 'captures'], activity: ['séance', 'séances'], widget: ['lecture du widget', 'lectures du widget'], agenda: ['envoi d’agenda', 'envois d’agenda'] };
const FMT_USE = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
function useLine(t) {
  const parts = Object.entries(DOORS).filter(([k]) => +t.uses?.[k]).map(([k, [one, many]]) => `${t.uses[k]} ${+t.uses[k] > 1 ? many : one}`);
  return parts.length ? parts.join(', ') + (t.last_used_at ? `, dernière fois le ${FMT_USE.format(new Date(t.last_used_at))}` : '') : 'Jamais utilisée';
}
function keyRow(t) {
  const v = `data-v="${esc(t.token)}"`, open = S.ui.tokenOpen === t.token;
  if (S.ui.tokenEdit === t.token) return `<form class="inline-add with-btn" data-form="token-rename" data-token="${esc(t.token)}"><input value="${esc(t.name || '')}" placeholder="Nom de cette clé" autocomplete="off" aria-label="Nom de cette clé"><button class="btn" type="submit">OK</button></form>`;
  return line(esc(t.name || 'Sans nom'), esc(useLine(t)), `<button class="btn" data-act="token-open" ${v} aria-expanded="${open}">${open ? 'Fermer' : 'Gérer'}</button>`) +
    (open ? `<div class="kv"><div class="btn-row"><button class="btn" data-act="copy" ${v}>Copier</button><button class="btn" data-act="token-name" ${v}>Renommer</button><button class="btn danger" data-act="token-del" ${v}>Révoquer</button></div></div>` : '');
}
function keysBody() {
  if (S.ui.tokens === undefined) { S.ui.tokens = null; loadTokens(); }
  if (S.ui.tokens === null) return note('Chargement…');
  return S.ui.tokens.map(keyRow).join('') +
    `<form class="inline-add with-btn" data-form="token-new"><input placeholder="Nouvelle clé (nom de l’appareil)" autocomplete="off" aria-label="Nom de la nouvelle clé"><button class="btn" type="submit">Créer</button></form>` +
    (S.ui.tokenErr ? `<div class="err pad">${esc(S.ui.tokenErr)}</div>` : '') +
    note('Une clé laisse un raccourci ou le widget parler à Brain sans ton mot de passe. Perdue ou partagée par erreur : révoque-la, puis réinstalle ce qui s’en servait.');
}

// ---------------------------------------------------------------------------
// Widget : ses réglages voyagent avec les préférences, widget_today les lui donne
// ---------------------------------------------------------------------------
// Calendriers choisis ; « cal », un seul, vient des réglages d'avant la 0.66.0
const widgetCals = () => { const w = S.prefs.widget || {}; return w.cals || (w.cal ? [w.cal] : []); };
function widgetBody() {
  const label = S.prefs.widget?.label || '', on = widgetCals(), cals = fromModules('calendars').flat();
  // calendrier choisi puis disparu (iCloud déconnecté) : il reste visible, pour pouvoir le décocher
  for (const id of on) if (!cals.some(c => c.id === id)) cals.push({ id, name: 'Calendrier absent' });
  const row = c => `<div class="kv"><button class="ag-cal ${on.includes(c.id) ? 'on' : ''}" style="--c:${/^#[0-9a-f]{6}$/i.test(c.color || '') ? c.color : 'var(--muted)'}" data-act="widget-cal" data-v="${esc(c.id)}" role="switch" aria-checked="${on.includes(c.id)}"><i></i><span>${esc(c.name)}</span></button></div>`;
  return (cals.length
    ? `<div class="inline-add"><label for="widget-label">Nom affiché</label><input id="widget-label" data-change="widget-label" value="${esc(label)}" maxlength="20" placeholder="Prénom" autocomplete="off"></div>` +
      cals.map(row).join('') + note('Coche les calendriers à montrer sous ce nom. À partir de deux, un point de la couleur du calendrier précède chaque rendez-vous.')
    : '<a class="kv" href="#/icloud"><span>Calendriers affichés</span><span class="muted">Connecter iCloud</span></a>') +
    line('App Scriptable', 'gratuite, elle affiche le widget', `<a class="btn" href="${SCRIPTABLE}" target="_blank" rel="noopener">Ouvrir</a>`) +
    line('Code du widget', 'ta clé est déjà dedans, garde-le pour toi', '<button class="btn" data-act="widget-copy">Copier</button>') +
    note('Dans Scriptable : touche +, colle le code, nomme le script « Brain ». Sur l’écran d’accueil, ajoute un widget Scriptable et choisis ce script. Les réglages ci-dessus suivent ensuite tout seuls. Toucher le widget ouvre Brain dans Safari, où il faut se connecter une fois : iOS ne laisse pas un widget ouvrir une app web.');
}

export function iphoneBody() {
  return step(1, 'Raccourcis', SHORTCUTS.map(([name, what]) => line(name, what, `<button class="btn" data-act="shortcut-install" data-v="${name}" aria-label="Installer ${name}">Installer</button>`)).join('') +
      note('Installer copie ta clé et ouvre Safari : télécharge le fichier, ouvre-le, puis colle la clé quand l’iPhone la demande. Brain reste ouvert ici.')) +
    step(2, 'Widget', widgetBody()) +
    step(3, 'Clés d’accès', keysBody()) +
    fromModules('accessSettings').join('');
}

// ---------------------------------------------------------------------------
// Copier, et ouvrir hors de l'app
// ---------------------------------------------------------------------------
// Promesse donnée au presse-papiers : iOS accepte la copie malgré l'attente du réseau
async function copyLater(promise) {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': promise.then(t => new Blob([t], { type: 'text/plain' })) })]);
  } catch { await navigator.clipboard.writeText(await promise); }
}
// Un fichier de Brain s'ouvrirait à la place de l'app installée, sans retour possible : on le confie à Safari.
function openOutside(url) {
  if (!navigator.standalone) { location.href = url; return; }
  const gone = new AbortController();
  document.addEventListener('visibilitychange', () => gone.abort(), { once: true, signal: gone.signal });
  setTimeout(() => {
    if (!gone.signal.aborted) toast('Safari ne s’est pas ouvert : ouvre Brain dans Safari pour installer');
    gone.abort();
  }, 2500);
  location.href = url.replace(/^https:/, 'x-safari-https:');
}

const setWidget = change => { S.prefs.widget = { ...S.prefs.widget, ...change }; savePrefs(); };
Object.assign(ACTS, {
  'shortcut-install': async el => {
    const url = new URL(`raccourcis/${encodeURIComponent(el.dataset.v)}.shortcut`, document.baseURI.split('#')[0]).href;
    try { await copyLater(keyFor(false)); toast('Clé copiée'); }
    catch { toast(S.ui.tokenErr ? 'Clé indisponible : ' + S.ui.tokenErr : 'Copie impossible : copie la clé plus bas'); return; }
    openOutside(url);
  },
  'widget-cal': el => {
    const id = el.dataset.v, on = widgetCals(), cals = on.includes(id) ? on.filter(x => x !== id) : [...on, id];
    setWidget({ cals, cal: cals[0] || null }); // cal : lu tant que la base n'est pas à jour
    render();
  },
  'widget-label': el => setWidget({ label: el.value.trim() || null }),
  'widget-copy': async () => {
    const code = Promise.all([keyFor(true), fetch('widget/Brain.js', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(r.status); return r.text(); })])
      .then(([token, t]) => Object.entries({ APP_URL: new URL('./', location.href).href, API: CFG.url, KEY: CFG.key, TOKEN: token })
        .reduce((s, [k, v]) => s.replace(new RegExp(`const ${k} = '[^']*'`), () => `const ${k} = '${v}'`), t));
    try { await copyLater(code); toast('Code copié'); } catch { toast('Copie impossible'); }
    queueRender();
  },
  copy: async el => { try { await navigator.clipboard.writeText(el.dataset.v); toast('Copié'); } catch { toast('Copie impossible'); } },
  'token-open': el => { S.ui.tokenOpen = S.ui.tokenOpen === el.dataset.v ? null : el.dataset.v; render(); },
  'token-name': el => { S.ui.tokenEdit = el.dataset.v; render(); document.querySelector('[data-form="token-rename"] input')?.focus(); },
  'token-del': async el => {
    if (!confirm('Révoquer cette clé ? Les raccourcis et widgets qui l’utilisent ne marcheront plus.')) return;
    const { error } = await sb.from('capture_tokens').delete().eq('token', el.dataset.v);
    if (error) { toast('Erreur : ' + error.message); return; }
    S.ui.tokens = undefined; render();
  }
});
Object.assign(FORMS, {
  'token-new': async f => {
    const name = f.querySelector('input').value.trim();
    const { error } = await sb.from('capture_tokens').insert({ token: newToken(), name: name || null });
    if (error) { toast('Erreur : ' + error.message); return; }
    S.ui.tokens = undefined; render(); toast('Clé créée');
  },
  'token-rename': async f => {
    const { error } = await sb.from('capture_tokens').update({ name: f.querySelector('input').value.trim() || null }).eq('token', f.dataset.token);
    if (error) { toast('Erreur : ' + error.message); return; }
    S.ui.tokens = undefined; S.ui.tokenEdit = null; render();
  }
});
