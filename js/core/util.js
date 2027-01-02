// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------
export const $ = (s, r = document) => r.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const uuid = () => crypto.randomUUID();
// Jeton secret (clé d'accès, lien d'abonnement au calendrier)
export const newToken = () => [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('');
// Égalité de valeurs JSON, sans tenir compte de l'ordre des clés (jsonb les réordonne)
const canon = v => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v);
export const same = (a, b) => JSON.stringify(canon(a ?? null)) === JSON.stringify(canon(b ?? null));
export const pad = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => ymd(new Date());
export const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
export const daysBetween = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 864e5);
export const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
export const nowIso = () => new Date().toISOString();
export const FMT_DAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
export const FMT_LONG = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
export const FMT_TIME = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });

export function fmtDate(s) {
  if (!s) return '';
  const t = today();
  if (s === t) return "Aujourd'hui";
  if (s === addDays(t, 1)) return 'Demain';
  if (s === addDays(t, -1)) return 'Hier';
  return FMT_DAY.format(parseYmd(s));
}
const FMT_SHORT = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
// Date courte « 3 nov. » (accepte une date AAAA-MM-JJ ou une date ISO)
export function fmtShort(s) {
  if (!s) return '';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? parseYmd(s) : new Date(s);
  return isNaN(d) ? '' : FMT_SHORT.format(d);
}
// Date discrète sous le titre : prévu ou échéance d'abord, puis « Modifiée » pour une note, sinon « Créé »
export function itemDate(it) {
  if (it.scheduled_date) return { label: 'Prévu', text: fmtShort(it.scheduled_date), late: it.scheduled_date < today() && it.status !== 'done' };
  if (it.due_date) return { label: 'Échéance', text: fmtShort(it.due_date), late: it.due_date < today() && it.status !== 'done' };
  if (it.kind === 'note') return { label: 'Modifiée', text: fmtShort(it.updated_at) };
  return { label: 'Créé', text: fmtShort(it.created_at) };
}
// before : précision affichée avant la date (section d'un projet)
export const itemDateHtml = (it, before = '') => { const d = itemDate(it); return d.text ? `<div class="row-date">${before ? `<b>${esc(before)}</b> · ` : ''}<span class="${d.late ? 'late' : ''}">${d.label} ${d.text}</span></div>` : ''; };
// Date de création à droite du titre, dans la fiche
export const createdTag = it => { const t = fmtShort(it.created_at); return t ? `<span class="ed-date">Créé ${t}</span>` : ''; };
export function fmtDur(m) {
  if (!m) return '';
  const h = Math.floor(m / 60), r = m % 60;
  return h ? (r ? `${h} h ${pad(r)}` : `${h} h`) : `${r} min`;
}
export function fmtAgo(iso) {
  const ms = Date.now() - Date.parse(iso);
  const d = Math.floor(ms / 864e5);
  if (d <= 0) { const h = Math.floor(ms / 36e5); return h <= 0 ? "à l'instant" : `il y a ${h} h`; }
  return d === 1 ? 'hier' : `il y a ${d} j`;
}
export function domain(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } }
// Adresse d'un élément, prête pour href : http et https seulement. Le reste (« javascript: »…) s'affiche sans pouvoir s'ouvrir.
export const webUrl = u => (/^https?:\/\//i.test(String(u ?? '').trim()) ? esc(String(u).trim()) : '');
export const urlCard = (u, icon) => (webUrl(u)
  ? `<a class="link-card" href="${webUrl(u)}" target="_blank" rel="noopener">${icon}<span>${esc(domain(u))}</span></a>`
  : `<span class="link-card">${icon}<span>${esc(u)}</span></span>`);
export const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

export const I = {
  inbox: '<svg viewBox="0 0 24 24"><path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5.5 5h13L21 13v6H3v-6z"/></svg>',
  sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  list: '<svg viewBox="0 0 24 24"><circle cx="5" cy="6" r="1.4"/><circle cx="5" cy="12" r="1.4"/><circle cx="5" cy="18" r="1.4"/><path d="M9 6h11M9 12h11M9 18h11"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/></svg>',
  note: '<svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h7"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
  menu: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
  left: '<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10-6.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13M16 5.5v13"/></svg>',
  bell: '<svg viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  calendar: '<svg viewBox="0 0 24 24"><rect x="4" y="5.5" width="16" height="14.5" rx="1.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M9 4h6l-1 5 3 3v2H7v-2l3-3z"/><path d="M12 14v6"/></svg>',
  external: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5H5V6h5"/></svg>',
  phone: '<svg viewBox="0 0 24 24"><rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></svg>',
  moon: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
  burger: '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  grid: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/></svg>',
  user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c1.2-3.6 3.8-5.5 7-5.5s5.8 1.9 7 5.5"/></svg>',
  users: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8.5" r="3.2"/><path d="M3 20c.9-3.3 3.1-5 6-5s5.1 1.7 6 5"/><path d="M15.5 5.6a3.2 3.2 0 0 1 0 5.8M17.5 15.3c1.7.7 2.9 2.3 3.5 4.7"/></svg>',
  image: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9.5" cy="9.5" r="1.5"/><path d="M20 15l-4.5-4.5L6 20"/></svg>',
  save: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14"/></svg>',
  keyboard: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M10.3 10h.01M13.7 10h.01M17 10h.01M8 14h8"/></svg>',
  sliders: '<svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>',
  checkCircle: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.8"/></svg>',
  dumbbell: '<svg viewBox="0 0 24 24"><path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/></svg>',
  run: '<svg viewBox="0 0 24 24"><circle cx="14.5" cy="5" r="1.8"/><path d="M9 21l2.5-5.5L9 13l2-4.5 3.5 2 2.5 1.5M8 11l-3 1.5M12.5 14.5l3.5 1.5 1 4"/></svg>',
  timer: '<svg viewBox="0 0 24 24"><circle cx="12" cy="13.5" r="7"/><path d="M12 13.5V9.5M9.5 3h5M18.5 6.5l1.2-1.2"/></svg>',
  trophy: '<svg viewBox="0 0 24 24"><path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5v1.5A3 3 0 0 0 8 10.5M16 6h3v1.5a3 3 0 0 1-3 3M12 13v4M8.5 20h7M10 17h4"/></svg>',
  minus: '<svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  flame: '<svg viewBox="0 0 24 24"><path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.2 2-4.2.2 1.2.8 2 1.6 2.4C10.2 8 10.5 5.5 12 3z"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.6 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/></svg>',
  book: '<svg viewBox="0 0 24 24"><path d="M12 6.5C10 5 7 4.6 3.5 5v13.5C7 18.1 10 18.5 12 20c2-1.5 5-1.9 8.5-1.5V5C17 4.6 14 5 12 6.5zM12 6.5V20"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20l1-4.5L16.5 4l3.5 3.5L8.5 19 4 20zM14 6.5l3.5 3.5"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/></svg>',
  cart: '<svg viewBox="0 0 24 24"><path d="M3 4h2l2.4 11h10.2L20 8H6.2"/><circle cx="9" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/></svg>'
};

// ---------------------------------------------------------------------------
// Markdown minimal (titres, gras, italique, listes, liens, [[wikiliens]], #tags)
// ---------------------------------------------------------------------------
// Sécurité : chaque code ou lien reconnu est mis de côté dès qu'il est fabriqué (repère \uE000n\uE001), puis remis à la fin.
// Une règle ne relit donc jamais le HTML d'une autre : un texte piégé ne peut pas sortir d'un attribut.
const styled = s => s
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
function inlineMd(s, known) {
  const kept = [];
  const keep = html => `\uE000${kept.push(html) - 1}\uE001`;
  const out = s.replace(/[\uE000\uE001]/g, '')
    .replace(/`([^`]+)`|\[\[([^\]]+)\]\]|\[([^\]]+)\]\((https?:[^)\s]+)\)|(^|\s)(https?:\/\/(?:[^\s<*]|\*(?=[\w/]))+)/g, (m, code, wiki, label, href, sp, url) => {
      if (code) return keep(`<code>${code}</code>`);
      if (wiki) return keep(`<a class="wiki${known && !known(wiki) ? ' missing' : ''}" data-act="wiki" data-title="${wiki}">${wiki}</a>`);
      if (label) return keep(`<a href="${href}" target="_blank" rel="noopener">${styled(label)}</a>`);
      return sp + keep(`<a href="${url}" target="_blank" rel="noopener">${url}</a>`);
    });
  return styled(out)
    .replace(/(^|\s)#([\p{L}\d_-]+)/gu, '$1<span class="tag">#$2</span>')
    .replace(/\uE000(\d+)\uE001/g, (m, n) => kept[n]);
}
// known(titre échappé) : dit si un [[titre]] mène quelque part ; sinon il est montré « à créer »
export function md(src, known = null) {
  const out = [];
  let list = null;
  const close = () => { if (list) { out.push(list === 'todo' ? '</ul>' : `</${list}>`); list = null; } };
  for (const raw of esc(src || '').split('\n')) {
    const line = raw.trimEnd();
    let m;
    if ((m = line.match(/^(#{1,3})\s+(.*)$/))) { close(); out.push(`<h${m[1].length + 2}>${inlineMd(m[2], known)}</h${m[1].length + 2}>`); }
    else if ((m = line.match(/^\s*[-*]\s+\[( |x)\]\s+(.*)$/i))) {
      if (list !== 'todo') { close(); out.push('<ul class="todo">'); list = 'todo'; }
      out.push(`<li class="${m[1] === ' ' ? '' : 'checked'}">${inlineMd(m[2], known)}</li>`);
    }
    else if ((m = line.match(/^\s*[-*]\s+(.*)$/))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inlineMd(m[1], known)}</li>`); }
    else if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inlineMd(m[1], known)}</li>`); }
    else if (!line.trim()) { close(); }
    else { close(); out.push(`<p>${inlineMd(line, known)}</p>`); }
  }
  close();
  return out.join('');
}
export const plain = s => (s || '').replace(/[#*`>\[\]]/g, '').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------------------
// Composants HTML partagés
// ---------------------------------------------------------------------------
export const empty = (title, sub = '') => `<div class="empty"><div class="empty-title">${title}</div>${sub ? `<div class="empty-sub">${sub}</div>` : ''}</div>`;
export const sec = (title, inner, right = '') => `<section class="sec"><div class="sec-head"><h2>${title}</h2>${right}</div>${inner}</section>`;
export const chip = (label, on, act, v, extra = '') => `<button class="chip ${on ? 'on' : ''}" data-act="${act}" data-v="${esc(v)}">${label}${extra}</button>`;
export const fRow = (label, inner) => `<div class="f-row"><label>${label}</label><div class="f-val">${inner}</div></div>`;
export const seg = (f, cur, opts) => `<div class="seg">${opts.map(([v, l]) => `<button type="button" class="${String(cur ?? '') === String(v) ? 'on' : ''}" data-act="set" data-f="${f}" data-v="${v}">${l}</button>`).join('')}</div>`;
export const switchBtn = (on, act, label, v = '') => `<button class="switch ${on ? 'on' : ''}" data-act="${act}" data-v="${esc(v)}" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}"></button>`;
// Choix en pastilles (écran Trier, fiche d'une action). pickChip : pastille posée sur un vrai sélecteur (date, heure, liste) de l'appareil.
export const pickChip = (label, on, control) => `<label class="chip pick-chip ${on ? 'on' : ''}"><span>${esc(label)}</span>${control}</label>`;
export const hasMouse = () => matchMedia('(hover: hover)').matches;
export const sel = (f, cur, opts) => `<select data-f="${f}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(cur ?? '') === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;

// ---------------------------------------------------------------------------
// Icône de l'écran d'accueil (choix propre à l'appareil, lu par iOS au moment de l'ajout)
// ---------------------------------------------------------------------------
export const ICONS = [
  { id: 'encre', label: 'Encre', touch: 'icons/icon-180.png', manifest: 'manifest.webmanifest' },
  { id: 'papier', label: 'Papier', touch: 'icons/papier-180.png', manifest: 'manifest-papier.webmanifest' }
];
const ICON_KEY = 'sc.icon';
export const iconChoice = () => {
  let id = null;
  try { id = localStorage.getItem(ICON_KEY); } catch {}
  return ICONS.find(i => i.id === id) || ICONS[0];
};
export function setIcon(id) {
  try { localStorage.setItem(ICON_KEY, id); } catch {}
  applyIcon();
}
// Logotype « Brain. » (point final au surligneur)
export const logo = () => 'Brain<span class="logo-dot">.</span>';
export function applyIcon() {
  const ic = iconChoice();
  document.querySelector('link[rel="apple-touch-icon"]')?.setAttribute('href', ic.touch);
  document.querySelector('link[rel="manifest"]')?.setAttribute('href', ic.manifest);
}
