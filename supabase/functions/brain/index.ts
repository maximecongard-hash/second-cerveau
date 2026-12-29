// Brain : la seule Edge Function du projet. À déployer sous le nom « brain », « Verify JWT » désactivé :
// le flux de Calendrier et pg_cron n'envoient pas de JWT, chaque route vérifie elle-même qui appelle.
//
//   GET  /brain/ping                  fonction en place (lu par Réglages > Installation)
//   GET  /brain/calendrier?token=…    flux ICS pour l'abonnement de Calendrier (jeton calendrier)
//   POST /brain/reminders             envoi des notifications, chaque minute par pg_cron (x-cron-secret)
//   POST /brain/reminders {test:true} notification d'essai depuis l'app (compte connecté)
//   POST /brain/icloud                calendriers iCloud : connexion, lecture, écriture (compte connecté)
//   POST /brain/add-user              création d'un compte (administrateur connecté)
//
// Aucune dépendance et rien à configurer : URL et clés viennent de l'environnement de Supabase,
// les clés VAPID sont créées au premier passage et rangées dans la table push_config.

const env = (k: string) => (globalThis as any).Deno.env.get(k) as string;
const SUPABASE_URL = env('SUPABASE_URL');
const SERVICE_KEY = env('SUPABASE_SERVICE_ROLE_KEY');
const ANON_KEY = env('SUPABASE_ANON_KEY') || SERVICE_KEY;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// Accès à la base avec la clé de service (contourne RLS : réservé à cette fonction)
async function db(path: string, init: RequestInit = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json', Prefer: 'return=representation', ...(init.headers || {}) }
  });
  if (!res.ok) throw new Error(`${path} : ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

// Compte qui appelle, d'après son JWT ; null si la connexion n'est pas valable
async function caller(req: Request) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: ANON_KEY, Authorization: req.headers.get('Authorization') ?? '' }
  });
  return res.ok ? await res.json() as { id: string } : null;
}

// ---------------------------------------------------------------------------
// Flux ICS (Calendrier)
// ---------------------------------------------------------------------------
const DEFAULT_DUR = 30; // minutes, comme la grille de l'Agenda

type Row = {
  id: string;
  kind: string;
  status: string;
  title: string;
  body: string;
  scheduled_date: string; // 2026-11-02
  scheduled_time: string; // 09:30:00
  duration_min: number | null;
  project: string | null;
  updated_at: string;
};

// Texte d'une propriété : \ ; , et retours à la ligne échappés (RFC 5545, 3.3.11)
const escText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

// Lignes de 75 octets au plus, suite précédée d'un espace, sans couper un caractère
function fold(line: string) {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = '', size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > 75) { out.push(cur); cur = ' '; size = 1; }
    cur += ch; size += n;
  }
  out.push(cur);
  return out.join('\r\n');
}

const pad = (n: number) => String(n).padStart(2, '0');
// Heure « flottante » : sans fuseau, lue à l'heure locale de l'appareil, comme dans Brain
const floating = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00`;
const utcStamp = (iso: string) => {
  const d = new Date(iso);
  return isNaN(+d) ? floating(new Date()) + 'Z' : d.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
};

export function buildIcs(rows: Row[]) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Brain//Second Cerveau//FR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Brain',
    'X-WR-CALDESC:Créneaux planifiés dans Brain',
    'X-PUBLISHED-TTL:PT1H',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H'
  ];
  for (const r of rows) {
    const [y, m, d] = r.scheduled_date.split('-').map(Number);
    const [h, mi] = r.scheduled_time.split(':').map(Number);
    // calcul en UTC pour qu'un changement d'heure ne décale rien
    const start = new Date(Date.UTC(y, m - 1, d, h, mi));
    const end = new Date(+start + (r.duration_min || DEFAULT_DUR) * 60000);
    const title = (r.title || '').trim() || 'Sans titre';
    const desc = [r.project ? `Projet : ${r.project}` : '', (r.body || '').trim()].filter(Boolean).join('\n\n');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${r.id}@brain`,
      `DTSTAMP:${utcStamp(r.updated_at)}`,
      `LAST-MODIFIED:${utcStamp(r.updated_at)}`,
      `DTSTART:${floating(start)}`,
      `DTEND:${floating(end)}`,
      `SUMMARY:${escText(r.status === 'done' ? `✓ ${title}` : title)}`
    );
    if (desc) lines.push(`DESCRIPTION:${escText(desc)}`);
    lines.push('TRANSP:OPAQUE', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

// Appelle calendar_feed avec la clé publique : la fonction ne voit rien de plus qu'un raccourci
async function calendrier(req: Request) {
  const token = new URL(req.url).searchParams.get('token') || '';
  if (!/^[0-9a-f]{32,128}$/i.test(token)) return new Response('Lien d’agenda invalide', { status: 404 });
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/calendar_feed`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_token: token })
  });
  if (!res.ok) return new Response('Agenda indisponible', { status: 502 });
  const rows = await res.json() as Row[];
  return new Response(req.method === 'HEAD' ? null : buildIcs(rows), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="brain.ics"',
      'Cache-Control': 'private, max-age=300'
    }
  });
}

// ---------------------------------------------------------------------------
// Web Push (RFC 8291 + VAPID RFC 8292), fait à la main avec WebCrypto
// ---------------------------------------------------------------------------
const enc = new TextEncoder();
export const b64url = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64url = (s: string) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4));
  return Uint8Array.from(b, c => c.charCodeAt(0));
};
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
async function hmac(key: Uint8Array, data: Uint8Array) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

// Nouvelle paire VAPID : clé publique brute (base64url, pour l'app) et clé privée JWK (pour signer)
export async function newVapidKeys() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return {
    public_key: b64url(await crypto.subtle.exportKey('raw', kp.publicKey)),
    private_jwk: await crypto.subtle.exportKey('jwk', kp.privateKey)
  };
}

async function vapidHeader(endpoint: string, publicKey: string, privateJwk: JsonWebKey) {
  const key = await crypto.subtle.importKey('jwk', privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64url(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: SUPABASE_URL
  })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${body}`));
  return `vapid t=${head}.${body}.${b64url(sig)}, k=${publicKey}`;
}

// Chiffrement aes128gcm du message pour un abonné (RFC 8291)
export async function encrypt(payload: Uint8Array, p256dh: string, auth: string, salt?: Uint8Array, local?: CryptoKeyPair) {
  const uaPublic = unb64url(p256dh);
  local ??= await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256));
  const prkKey = await hmac(unb64url(auth), shared);
  const ikm = await hmac(prkKey, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])));
  salt ??= crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, enc.encode('Content-Encoding: aes128gcm\0\x01'))).slice(0, 16);
  const nonce = (await hmac(prk, enc.encode('Content-Encoding: nonce\0\x01'))).slice(0, 12);
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(payload, new Uint8Array([2]))));
  const header = new Uint8Array(21);
  new DataView(header.buffer).setUint32(16, 4096);
  header.set(salt, 0);
  header[20] = asPublic.length;
  return concat(header, asPublic, cipher);
}

type Vapid = { public_key: string, private_jwk: JsonWebKey };

async function sendPush(sub: { endpoint: string, p256dh: string, auth: string }, message: unknown, vapid: Vapid) {
  const body = await encrypt(enc.encode(JSON.stringify(message)), sub.p256dh, sub.auth);
  return fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'high',
      Authorization: await vapidHeader(sub.endpoint, vapid.public_key, vapid.private_jwk)
    },
    body
  });
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------
async function config() {
  const [cfg] = await db('push_config?id=eq.1&select=public_key,private_jwk,cron_secret');
  if (!cfg) throw new Error('push_config vide : colle supabase/schema.sql');
  if (!cfg.public_key) {
    const keys = await newVapidKeys();
    await db('push_config?id=eq.1', { method: 'PATCH', body: JSON.stringify(keys) });
    return { ...cfg, ...keys };
  }
  return cfg;
}

// Envoie à tous les appareils d'un utilisateur ; oublie les abonnements expirés
async function notifyUser(userId: string, message: unknown, vapid: Vapid) {
  const subs = await db(`push_subscriptions?user_id=eq.${userId}&select=id,endpoint,p256dh,auth`);
  let sent = 0;
  for (const s of subs) {
    const res = await sendPush(s, message, vapid).catch(e => ({ ok: false, status: 0, text: () => String(e) }));
    if (res.ok) sent++;
    else if (res.status === 404 || res.status === 410) await db(`push_subscriptions?id=eq.${s.id}`, { method: 'DELETE' });
    else console.error('push', res.status, await res.text());
  }
  return { devices: subs.length, sent };
}

const firstLine = (s: string | null) => (s || '').split('\n').map(l => l.trim()).find(Boolean)?.slice(0, 140) || '';

// Créneaux qui viennent de finir (10 min de tolérance : un créneau ancien ne réveille personne)
async function endedSlots(now: string, cfg: Vapid) {
  const since = new Date(Date.now() - 10 * 60000).toISOString();
  const rows = await db(`items?select=id,user_id,title&end_at=lte.${now}&end_at=gte.${since}&end_notified_at=is.null&status=in.(active,waiting)&limit=100`);
  if (!rows.length) return 0;
  await db(`items?id=in.(${rows.map((i: { id: string }) => i.id).join(',')})`, { method: 'PATCH', body: JSON.stringify({ end_notified_at: now }), headers: { Prefer: 'return=minimal' } });
  for (const it of rows) {
    await notifyUser(it.user_id, { title: it.title || 'Créneau', body: 'Le créneau est terminé.', tag: `end-${it.id}`, url: `./#/open/${it.id}` }, cfg);
  }
  return rows.length;
}

// Avis en attente (action confiée, action confiée terminée), remplis par le trigger queue_notice (schéma 28).
// Un avis de plus d'un jour ne part plus.
async function sendNotices(now: string, cfg: Vapid) {
  const since = new Date(Date.now() - 86400000).toISOString();
  const rows = await db(`notices?select=id,user_id,item_id,title,body&sent_at=is.null&created_at=gte.${since}&order=created_at&limit=100`).catch(() => []);
  if (!rows.length) return 0;
  await db(`notices?id=in.(${rows.map((n: { id: string }) => n.id).join(',')})`, { method: 'PATCH', body: JSON.stringify({ sent_at: now }), headers: { Prefer: 'return=minimal' } });
  for (const n of rows) {
    await notifyUser(n.user_id, { title: n.title || 'Brain', body: n.body || '', tag: `notice-${n.id}`, url: n.item_id ? `./#/open/${n.item_id}` : './' }, cfg);
  }
  return rows.length;
}

async function reminders(req: Request) {
  const cfg = await config();
  const input = await req.json().catch(() => ({}));

  // Notification d'essai depuis l'app (Réglages)
  if (input.test) {
    const user = await caller(req);
    if (!user) return json({ error: 'Connexion requise' }, 401);
    return json(await notifyUser(user.id, { title: 'Brain', body: 'Les notifications fonctionnent.', tag: 'test', url: './#/settings/notif' }, cfg));
  }

  if (req.headers.get('x-cron-secret') !== cfg.cron_secret) return json({ error: 'Accès refusé' }, 403);

  const now = new Date().toISOString();
  const due = await db(`items?select=id,user_id,title,body,kind,parent_id&remind_at=lte.${now}&reminded_at=is.null&status=not.in.(done,trashed)&order=remind_at&limit=100`);
  const ended = await endedSlots(now, cfg);
  const notices = await sendNotices(now, cfg);
  if (!due.length) return json({ due: 0, ended, notices });
  // Marqué avant l'envoi : une notification ne part jamais deux fois
  await db(`items?id=in.(${due.map((i: { id: string }) => i.id).join(',')})`, { method: 'PATCH', body: JSON.stringify({ reminded_at: now }), headers: { Prefer: 'return=minimal' } });
  let sent = 0;
  for (const it of due) {
    // Action confiée ou partagée : voir remind_audience (schéma 32). Schéma ancien : le propriétaire.
    const who: string[] = await db('rpc/remind_audience', { method: 'POST', body: JSON.stringify({ p_item: it.id }) }).catch(() => [it.user_id]);
    for (const user of who) {
      const r = await notifyUser(user, {
        title: it.title || 'Rappel',
        body: firstLine(it.body) || 'Rappel Brain',
        tag: it.id,
        url: `./#/open/${it.id}`
      }, cfg);
      sent += r.sent;
    }
  }
  return json({ due: due.length, sent, ended, notices });
}

// ---------------------------------------------------------------------------
// Calendriers iCloud (CalDAV) : lire et écrire dans chaque calendrier du compte
// Le mot de passe d'app est chiffré avec une clé tirée de la clé de service, absente de la base.
// La table events garde une copie lisible hors ligne et par le widget ; iCloud reste la référence.
// ---------------------------------------------------------------------------
const ICLOUD = 'https://caldav.icloud.com/';
const DAY = 86400000;

class Refus extends Error {
  code: string; status: number;
  constructor(code: string, message: string, status = 400) { super(message); this.code = code; this.status = status; }
}

async function secretKey() {
  const base = await crypto.subtle.importKey('raw', enc.encode(SERVICE_KEY), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('brain'), info: enc.encode('icloud') },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function seal(text: string, userId: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(userId) }, await secretKey(), enc.encode(text));
  return b64url(concat(iv, new Uint8Array(data)));
}
export async function unseal(sealed: string, userId: string) {
  const raw = unb64url(sealed);
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12), additionalData: enc.encode(userId) }, await secretKey(), raw.slice(12)));
  } catch { throw new Refus('auth', 'Connexion à refaire : le mot de passe enregistré n’est plus lisible.', 409); }
}

// --- Échanges CalDAV ---
type Auth = { email: string, password: string };

// Redirections suivies à la main : les identifiants ne partent que vers icloud.com
async function dav(auth: Auth, method: string, url: string, body?: string, headers: Record<string, string> = {}) {
  for (let n = 0; n < 5; n++) {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !/(^|\.)icloud\.com$/.test(u.hostname)) throw new Refus('icloud', 'Adresse iCloud inattendue.', 502);
    const res = await fetch(url, {
      method, body, redirect: 'manual', signal: AbortSignal.timeout(20000),
      headers: {
        Authorization: 'Basic ' + btoa(String.fromCharCode(...enc.encode(`${auth.email}:${auth.password}`))),
        'User-Agent': 'Brain/1.0', 'Content-Type': 'application/xml; charset=utf-8', ...headers
      }
    });
    const to = res.headers.get('Location');
    if (res.status >= 300 && res.status < 400 && to) { url = new URL(to, url).href; continue; }
    if (res.status === 401) throw new Refus('auth', 'iCloud refuse la connexion : vérifie l’adresse et le mot de passe d’app.', 409);
    if (res.status === 403) throw new Refus('readonly', 'iCloud ne permet pas cette modification.', 409);
    if (res.status === 412) throw new Refus('conflict', 'L’événement a changé dans Calendrier entre-temps.', 409);
    if (!res.ok) throw new Refus(res.status === 404 ? 'missing' : 'icloud', `iCloud a répondu ${res.status}.`, 502);
    return { text: await res.text(), url };
  }
  throw new Refus('icloud', 'Trop de redirections iCloud.', 502);
}

// Lecture du XML par balise, quel que soit le préfixe d'espace de noms
const tagRe = (name: string, flags = '') => new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</(?:[\\w-]+:)?${name}\\s*>)`, flags);
const inner = (xml: string, name: string) => tagRe(name).exec(xml)?.[1] ?? '';
const blocks = (xml: string, name: string) => [...xml.matchAll(tagRe(name, 'g'))].map(m => m[1] ?? '');
const plain = (s: string) => {
  const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(s);
  if (cdata) return cdata[1];
  return s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
};
const value = (xml: string, name: string) => plain(inner(xml, name)).trim();
const NS = 'xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/" xmlns:s="http://calendarserver.org/ns/"';
const propfind = (props: string) => `<?xml version="1.0" encoding="utf-8"?><d:propfind ${NS}><d:prop>${props}</d:prop></d:propfind>`;

async function findHome(auth: Auth) {
  const root = await dav(auth, 'PROPFIND', ICLOUD, propfind('<d:current-user-principal/>'), { Depth: '0' });
  const me = value(inner(root.text, 'current-user-principal'), 'href');
  if (!me) throw new Refus('icloud', 'iCloud n’a pas donné l’adresse du compte.', 502);
  const princ = await dav(auth, 'PROPFIND', new URL(me, root.url).href, propfind('<c:calendar-home-set/>'), { Depth: '0' });
  const home = value(inner(princ.text, 'calendar-home-set'), 'href');
  if (!home) throw new Refus('icloud', 'Ce compte n’a pas de calendriers iCloud.', 502);
  return new URL(home, princ.url).href;
}

export type Cal = { id: string, name: string, color: string, write: boolean, ctag: string };

async function listCalendars(auth: Auth, home: string): Promise<Cal[]> {
  const { text, url } = await dav(auth, 'PROPFIND', home,
    propfind('<d:displayname/><d:resourcetype/><a:calendar-color/><s:getctag/><c:supported-calendar-component-set/><d:current-user-privilege-set/>'), { Depth: '1' });
  return blocks(text, 'response').filter(r => {
    const comps = inner(r, 'supported-calendar-component-set');
    // les listes de Rappels sont aussi des calendriers : seuls ceux qui portent des événements comptent
    return tagRe('calendar').test(inner(r, 'resourcetype')) && (!comps || /name=["']VEVENT["']/.test(comps));
  }).map(r => {
    const rights = inner(r, 'current-user-privilege-set');
    return {
      id: new URL(value(r, 'href'), url).href,
      name: value(r, 'displayname') || 'Calendrier',
      color: (/^#[0-9a-f]{6}/i.exec(value(r, 'calendar-color')) || [''])[0],
      write: !rights || /<(?:[\w-]+:)?(?:write|write-content|all)\s*\/>/.test(rights),
      ctag: value(r, 'getctag')
    };
  });
}

// --- Fichiers ICS : lus en arbre, réécrits sans perdre ce que Brain ne connaît pas ---
type Prop = { name: string, params: Record<string, string>, value: string };
type Comp = { name: string, props: Prop[], subs: Comp[] };

function parseLine(line: string): Prop {
  let i = 0, quoted = false;
  while (i < line.length && (quoted || line[i] !== ':')) { if (line[i] === '"') quoted = !quoted; i++; }
  const [name, ...ps] = line.slice(0, i).match(/(?:[^;"]|"[^"]*")+/g) || [''];
  const params: Record<string, string> = {};
  for (const p of ps) { const k = p.indexOf('='); params[p.slice(0, k).toUpperCase()] = p.slice(k + 1); }
  return { name: name.toUpperCase(), params, value: line.slice(i + 1) };
}
export function parseIcs(text: string): Comp {
  const root: Comp = { name: '', props: [], subs: [] }, stack = [root];
  for (const line of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const p = parseLine(line), top = stack[stack.length - 1];
    if (p.name === 'BEGIN') { const c = { name: p.value.trim().toUpperCase(), props: [], subs: [] }; top.subs.push(c); stack.push(c); }
    else if (p.name === 'END') { if (stack.length > 1) stack.pop(); }
    else top.props.push(p);
  }
  const cal = root.subs.find(c => c.name === 'VCALENDAR');
  if (!cal) throw new Refus('icloud', 'Événement illisible.', 502);
  return cal;
}
const lineOf = (p: Prop) => fold(p.name + Object.entries(p.params).map(([k, v]) => `;${k}=${v}`).join('') + ':' + p.value);
export const writeIcs = (c: Comp): string =>
  [`BEGIN:${c.name}`, ...c.props.map(lineOf)].join('\r\n') + '\r\n' + c.subs.map(writeIcs).join('') + `END:${c.name}\r\n`;

const get = (c: Comp, name: string) => c.props.find(p => p.name === name);
const drop = (c: Comp, ...names: string[]) => { c.props = c.props.filter(p => !names.includes(p.name)); };
const put = (c: Comp, name: string, v: string, params: Record<string, string> = {}) => {
  const at = c.props.findIndex(p => p.name === name);
  drop(c, name);
  c.props.splice(at < 0 ? c.props.length : at, 0, { name, params, value: v });
};
const unescText = (s: string) => s.replace(/\\([\\;,nN])/g, (_, ch) => (/n/i.test(ch) ? '\n' : ch));

// --- Heures. « Mur » : ce qu'affiche l'horloge du lieu, compté comme si c'était de l'UTC ---
const FMT: Record<string, Intl.DateTimeFormat | null> = {};
function zone(tz: string) {
  if (!(tz in FMT)) {
    try {
      FMT[tz] = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    } catch { FMT[tz] = null; }
  }
  return FMT[tz];
}
export function toWall(utc: number, tz: string) {
  const v: Record<string, number> = {};
  for (const p of zone(tz)!.formatToParts(utc)) v[p.type] = +p.value;
  return Date.UTC(v.year, v.month - 1, v.day, v.hour, v.minute, v.second);
}
export function toUtc(wall: number, tz: string) {
  const guess = wall - (toWall(wall, tz) - wall);
  return wall - (toWall(guess, tz) - guess);
}

// tz null : heure flottante ou journée entière, à prendre telle quelle
type When = { wall: number, tz: string | null, date: boolean };
function readWhen(v: string, params: Record<string, string>, home: string): When {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?/.exec(v.trim());
  if (!m) throw new Refus('icloud', 'Date illisible.', 502);
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  const id = (params.TZID || '').replace(/"/g, '');
  // fuseau au nom inconnu (invitations Outlook) : on prend celui de l'utilisateur
  return { wall, date: !m[4], tz: !m[4] ? null : m[7] ? 'UTC' : id ? (zone(id) ? id : home) : null };
}
const whenOf = (p: Prop, home: string) => readWhen(p.value, p.params, home);
const instant = (w: When) => (w.tz ? toUtc(w.wall, w.tz) : w.wall);
const local = (w: When, home: string) => (w.tz ? toWall(toUtc(w.wall, w.tz), home) : w.wall);
const stamp = (wall: number, date = false) => (date ? floating(new Date(wall)).slice(0, 8) : floating(new Date(wall)));
const iso = (wall: number) => new Date(wall).toISOString().slice(0, 16);

function duration(v: string) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m) return 0;
  return Math.max(0, (m[1] === '-' ? -1 : 1) * ((+(m[2] || 0) * 7 + +(m[3] || 0)) * DAY + +(m[4] || 0) * 3600000 + +(m[5] || 0) * 60000 + +(m[6] || 0) * 1000));
}
function lengthOf(ev: Comp, start: When, home: string) {
  const end = get(ev, 'DTEND'), dur = get(ev, 'DURATION');
  if (end) return Math.max(0, instant(whenOf(end, home)) - instant(start));
  return dur ? duration(dur.value) : start.date ? DAY : 0;
}

// Dates d'une répétition (RRULE), entre deux bornes, en heure « mur » du lieu de l'événement
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
export function repeat(start: number, rule: string, from: number, to: number, until?: number) {
  const r: Record<string, string> = {};
  for (const part of rule.split(';')) { const [k, v] = part.split('='); if (v) r[k.toUpperCase()] = v.toUpperCase(); }
  const every = Math.max(1, +(r.INTERVAL || 1)), count = +(r.COUNT || 0), clock = ((start % DAY) + DAY) % DAY, day0 = start - clock;
  const d0 = new Date(day0), nums = (k: string) => (r[k] ? r[k].split(',').map(Number) : null);
  const months = nums('BYMONTH'), mdays = nums('BYMONTHDAY'), pos = nums('BYSETPOS');
  const wdays = r.BYDAY ? r.BYDAY.split(',').map(x => { const m = /^([+-]?\d+)?(\w\w)$/.exec(x)!; return { n: +(m?.[1] || 0), d: DAYS.indexOf(m?.[2]) }; }) : null;
  const inMonth = (t: number) => !months || months.includes(new Date(t).getUTCMonth() + 1);
  const last = Math.min(to, until ?? Infinity);

  const monthDays = (y: number, mo: number) => {
    const size = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate(), out: number[] = [];
    for (let d = 1; d <= size; d++) {
      const t = Date.UTC(y, mo, d), wd = new Date(t).getUTCDay();
      if (mdays && !mdays.includes(d) && !mdays.includes(d - size - 1)) continue;
      if (wdays && !wdays.some(w => w.d === wd && (!w.n || w.n === Math.ceil(d / 7) || w.n === -Math.ceil((size - d + 1) / 7)))) continue;
      if (!mdays && !wdays && d !== d0.getUTCDate()) continue;
      out.push(t);
    }
    return out;
  };
  const step = (k: number): number[] => {
    const y = d0.getUTCFullYear(), mo = d0.getUTCMonth();
    switch (r.FREQ) {
      case 'DAILY': {
        const t = day0 + k * every * DAY, d = new Date(t).getUTCDate(), wd = new Date(t).getUTCDay();
        return inMonth(t) && (!mdays || mdays.includes(d)) && (!wdays || wdays.some(w => w.d === wd)) ? [t] : [];
      }
      case 'WEEKLY': {
        const first = Math.max(0, DAYS.indexOf(r.WKST || 'MO'));
        const monday = day0 - ((d0.getUTCDay() - first + 7) % 7) * DAY + k * every * 7 * DAY;
        const ds = wdays ? wdays.map(w => w.d) : [d0.getUTCDay()];
        return ds.map(d => monday + ((d - first + 7) % 7) * DAY).filter(inMonth).sort((a, b) => a - b);
      }
      case 'MONTHLY': { const t = new Date(Date.UTC(y, mo + k * every, 1)); return inMonth(+t) ? monthDays(t.getUTCFullYear(), t.getUTCMonth()) : []; }
      case 'YEARLY': return (months || [mo + 1]).slice().sort((a, b) => a - b).flatMap(m => monthDays(y + k * every, m - 1));
      default: return [];
    }
  };
  const out: number[] = [];
  let seen = 0;
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(r.FREQ)) return start >= from && start < to ? [start] : [];
  // sans nombre d'occurrences à compter, on saute directement près de la période demandée
  const size = ({ DAILY: 1, WEEKLY: 7, MONTHLY: 31, YEARLY: 366 } as Record<string, number>)[r.FREQ] * DAY * every;
  let k = count ? 0 : Math.max(0, Math.floor((from - start) / size) - 1);
  if (start >= from && start < to) out.push(start);
  if (count) seen = 1;
  for (let n = 0; n < 20000; k++, n++) {
    let set = step(k);
    if (pos) set = set.filter((_, i) => pos.includes(i + 1) || pos.includes(i - set.length));
    for (const t of set) {
      const at = t + clock;
      if (at <= start) continue;
      if (at > last || (count && seen >= count)) return out;
      seen++;
      if (at >= from && at < to) out.push(at);
    }
    if (day0 + (k - 1) * size > last && r.FREQ !== 'MONTHLY' && r.FREQ !== 'YEARLY') break;
    if ((r.FREQ === 'MONTHLY' && Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + k * every, 1) > last)
      || (r.FREQ === 'YEARLY' && Date.UTC(d0.getUTCFullYear() + k * every, 0, 1) > last)) break;
  }
  return out;
}

export type Ev = { title: string, location: string, notes: string, starts_at: string, ends_at: string, all_day: boolean, href: string, etag: string, occurrence: string | null, editable: boolean };

// Événements d'un fichier entre deux instants (heure de l'utilisateur), répétitions dépliées
export function readEvents(ics: string, home: string, from: number, to: number, href = '', etag = '', write = true): Ev[] {
  const evs = parseIcs(ics).subs.filter(c => c.name === 'VEVENT' && get(c, 'DTSTART'));
  const out: Ev[] = [], changed = new Set<number>();
  const series = evs.some(e => get(e, 'RRULE') || get(e, 'RDATE') || get(e, 'RECURRENCE-ID'));
  // un événement avec des invités ne se modifie que dans Calendrier : iCloud préviendrait tout le monde
  const editable = write && !evs.some(e => get(e, 'ATTENDEE'));
  const add = (e: Comp, w: When, len: number, id: number) => {
    if (get(e, 'STATUS')?.value.toUpperCase() === 'CANCELLED') return;
    const s = local(w, home), f = w.tz ? toWall(toUtc(w.wall, w.tz) + len, home) : w.wall + len;
    if (s >= to || (f <= from && s < from)) return;
    const text = (n: string, max: number) => unescText(get(e, n)?.value || '').trim().slice(0, max);
    out.push({ title: text('SUMMARY', 500), location: text('LOCATION', 500), notes: text('DESCRIPTION', 4000), starts_at: iso(s), ends_at: iso(f), all_day: w.date, href, etag, occurrence: series ? new Date(id).toISOString() : null, editable });
  };
  for (const e of evs.filter(x => get(x, 'RECURRENCE-ID'))) {
    const id = instant(whenOf(get(e, 'RECURRENCE-ID')!, home)), w = whenOf(get(e, 'DTSTART')!, home);
    changed.add(id);
    add(e, w, lengthOf(e, w, home), id);
  }
  for (const e of evs.filter(x => !get(x, 'RECURRENCE-ID'))) {
    const w = whenOf(get(e, 'DTSTART')!, home), len = lengthOf(e, w, home), rule = get(e, 'RRULE');
    const skip = new Set(e.props.filter(p => p.name === 'EXDATE').flatMap(p => p.value.split(',').map(v => instant(readWhen(v, p.params, home)))));
    let starts = [w.wall];
    if (rule) {
      const u = /UNTIL=([0-9TZ]+)/i.exec(rule.value);
      let until: number | undefined;
      if (u) {
        const x = readWhen(u[1], {}, home);
        until = x.date ? x.wall + DAY - 1 : x.tz === 'UTC' && w.tz ? toWall(x.wall, w.tz) : x.wall;
      }
      starts = repeat(w.wall, rule.value, from - len - DAY, to + DAY, until);
    }
    for (const p of e.props) if (p.name === 'RDATE') for (const v of p.value.split(',')) if (!v.includes('/')) starts.push(readWhen(v, p.params, home).wall);
    for (const s of new Set(starts)) {
      const at = { ...w, wall: s }, id = instant(at);
      if (!skip.has(id) && !changed.has(id)) add(e, at, len, id);
    }
  }
  return out;
}

// --- Écriture ---
type Input = { title?: string, location?: string, notes?: string, starts_at?: string, ends_at?: string, all_day?: boolean, rrule?: string };
const RULES = ['', 'FREQ=DAILY', 'FREQ=WEEKLY', 'FREQ=WEEKLY;INTERVAL=2', 'FREQ=MONTHLY', 'FREQ=YEARLY'];
// Règles d'heure d'été de l'Europe centrale ; ailleurs, l'heure est écrite en UTC
const PARIS = ['BEGIN:VCALENDAR', 'BEGIN:VTIMEZONE', 'TZID:Europe/Paris', 'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19810329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19961027T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD', 'END:VTIMEZONE', 'END:VCALENDAR'].join('\r\n');

const wallOf = (s: unknown) => {
  const m = /^(\d{4}-\d\d-\d\d)(?:T(\d\d:\d\d))?/.exec(String(s ?? ''));
  const t = m ? Date.parse(`${m[1]}T${m[2] || '00:00'}:00Z`) : NaN;
  if (isNaN(t)) throw new Refus('input', 'Date ou heure invalide.');
  return t;
};
function setTimes(cal: Comp, ev: Comp, x: Input, home: string) {
  const s = wallOf(x.starts_at), f = wallOf(x.ends_at);
  if (f < s || (x.all_day && f === s)) throw new Refus('input', 'La fin doit être après le début.');
  drop(ev, 'DURATION');
  const set = (name: string, wall: number) => {
    if (x.all_day) put(ev, name, stamp(wall, true), { VALUE: 'DATE' });
    else if (home === 'Europe/Paris') put(ev, name, stamp(wall), { TZID: home });
    else put(ev, name, stamp(toUtc(wall, home)) + 'Z');
  };
  set('DTSTART', s); set('DTEND', f);
  if (!x.all_day && home === 'Europe/Paris' && !cal.subs.some(c => c.name === 'VTIMEZONE' && get(c, 'TZID')?.value === home)) cal.subs.unshift(parseIcs(PARIS).subs[0]);
}
function setTexts(ev: Comp, x: Input) {
  const fields: [string, string | undefined, number][] = [['SUMMARY', x.title, 500], ['LOCATION', x.location, 500], ['DESCRIPTION', x.notes, 4000]];
  for (const [name, v, max] of fields) {
    if (v === undefined) continue;
    const t = String(v).trim().slice(0, max);
    if (t || name === 'SUMMARY') put(ev, name, escText(t || 'Sans titre')); else drop(ev, name);
    // l'ancien lieu gardait un point sur la carte : il ne vaut plus
    if (name === 'LOCATION') drop(ev, 'X-APPLE-STRUCTURED-LOCATION');
  }
  const now = stamp(Date.now()) + 'Z';
  put(ev, 'DTSTAMP', now); put(ev, 'LAST-MODIFIED', now);
  put(ev, 'SEQUENCE', String(+(get(ev, 'SEQUENCE')?.value || 0) + 1));
}

export function newIcs(uid: string, x: Input, home: string) {
  if (!RULES.includes(x.rrule || '')) throw new Refus('input', 'Répétition inconnue.');
  const cal: Comp = { name: 'VCALENDAR', props: [parseLine('VERSION:2.0'), parseLine('PRODID:-//Brain//Second Cerveau//FR'), parseLine('CALSCALE:GREGORIAN')], subs: [] };
  const ev: Comp = { name: 'VEVENT', props: [parseLine(`UID:${uid}`)], subs: [] };
  cal.subs.push(ev);
  setTimes(cal, ev, x, home); setTexts(ev, { title: '', ...x });
  put(ev, 'SEQUENCE', '0');
  if (x.rrule) put(ev, 'RRULE', x.rrule);
  return writeIcs(cal);
}

// Repère d'une occurrence, écrit dans le même format que le début de la série
function markOf(master: Comp, occurrence: string, home: string) {
  const p = get(master, 'DTSTART')!, w = whenOf(p, home), at = Date.parse(occurrence);
  const wall = w.tz ? toWall(at, w.tz) : at;
  return { value: stamp(wall, w.date) + (w.tz === 'UTC' ? 'Z' : ''), params: { ...p.params } };
}
const findOne = (cal: Comp, occurrence: string, home: string) =>
  cal.subs.find(c => c.name === 'VEVENT' && get(c, 'RECURRENCE-ID') && instant(whenOf(get(c, 'RECURRENCE-ID')!, home)) === Date.parse(occurrence));
const masterOf = (cal: Comp) => cal.subs.find(c => c.name === 'VEVENT' && !get(c, 'RECURRENCE-ID'));

// occurrence vide : l'événement simple, ou toute la série (textes seulement)
export function editIcs(ics: string, x: Input, occurrence: string | null, home: string) {
  const cal = parseIcs(ics), master = masterOf(cal);
  let ev = master;
  if (occurrence) {
    ev = findOne(cal, occurrence, home);
    if (!ev) {
      if (!master) throw new Refus('missing', 'Événement introuvable.', 404);
      ev = structuredClone(master);
      drop(ev, 'RRULE', 'RDATE', 'EXDATE');
      const m = markOf(master, occurrence, home);
      put(ev, 'RECURRENCE-ID', m.value, m.params);
      cal.subs.push(ev);
    }
  }
  if (!ev) throw new Refus('missing', 'Événement introuvable.', 404);
  if (x.starts_at !== undefined) {
    if (!occurrence && get(ev, 'RRULE')) throw new Refus('input', 'L’heure de toute une série se change dans Calendrier.');
    setTimes(cal, ev, x, home);
  }
  setTexts(ev, x);
  return writeIcs(cal);
}
// Retire une seule date d'une série
export function skipIcs(ics: string, occurrence: string, home: string) {
  const cal = parseIcs(ics), master = masterOf(cal), one = findOne(cal, occurrence, home);
  if (!master) throw new Refus('missing', 'Événement introuvable.', 404);
  if (one) cal.subs = cal.subs.filter(c => c !== one);
  const m = markOf(master, occurrence, home);
  master.props.push({ name: 'EXDATE', ...m });
  setTexts(master, {});
  return writeIcs(cal);
}

// --- Compte et copie dans la base ---
type Account = { user_id: string, email: string, secret: string, home: string, tz: string, calendars: Cal[], synced_at: string | null, error: string | null };
const shown = (a: Account) => ({ connected: true, email: a.email, synced_at: a.synced_at, error: a.error, calendars: a.calendars.map(({ id, name, color, write }) => ({ id, name, color, write })) });
const authOf = async (a: Account): Promise<Auth> => ({ email: a.email, password: await unseal(a.secret, a.user_id) });
const saveAccount = (id: string, change: Partial<Account>) =>
  db(`icloud_accounts?user_id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(change), headers: { Prefer: 'return=minimal' } });

// Relit les calendriers qui ont changé (ctag), ou tous une fois par jour quand la période avance
async function syncAccount(a: Account, force: string[] = []) {
  try {
    const auth = await authOf(a), cals = await listCalendars(auth, a.home), now = Date.now();
    const fresh = a.synced_at?.slice(0, 10) === new Date(now).toISOString().slice(0, 10);
    const from = now - 62 * DAY, to = now + 366 * DAY;
    for (const c of cals) {
      const old = a.calendars.find(x => x.id === c.id);
      if (fresh && old && c.ctag && old.ctag === c.ctag && old.name === c.name && old.write === c.write && !force.includes(c.id)) continue;
      const { text, url } = await dav(auth, 'REPORT', c.id, `<?xml version="1.0" encoding="utf-8"?><c:calendar-query ${NS}><d:prop><d:getetag/><c:calendar-data/></d:prop>`
        + `<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${stamp(from)}Z" end="${stamp(to)}Z"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`, { Depth: '1' });
      const rows: Ev[] = [];
      for (const r of blocks(text, 'response')) {
        const ics = plain(inner(r, 'calendar-data'));
        if (!ics.trim()) continue;
        // un événement mal formé ne bloque pas les autres
        try { rows.push(...readEvents(ics, a.tz, from, to, new URL(value(r, 'href'), url).href, value(r, 'getetag'), c.write)); }
        catch (e) { console.warn('icloud : événement ignoré', (e as Error).message); }
      }
      await db('rpc/icloud_store', { method: 'POST', body: JSON.stringify({ p_user: a.user_id, p_cal: c.id, p_name: c.name, p_rows: rows }) });
    }
    await db('rpc/icloud_keep', { method: 'POST', body: JSON.stringify({ p_user: a.user_id, p_cals: cals.map(c => c.id) }) });
    const done = { calendars: cals, synced_at: new Date(now).toISOString(), error: null };
    await saveAccount(a.user_id, done);
    return { ...a, ...done };
  } catch (e) {
    // mot de passe refusé : on le note, et la relecture automatique s'arrête
    if (e instanceof Refus && e.code === 'auth') await saveAccount(a.user_id, { error: e.message });
    throw e;
  }
}

async function icloud(req: Request) {
  if (req.method !== 'POST') return json({ error: 'Méthode non permise' }, 405);
  const x = await req.json().catch(() => ({}));

  // Relecture régulière, pour le widget
  if (x.action === 'cron') {
    const [cfg] = await db('push_config?id=eq.1&select=cron_secret');
    if (!cfg?.cron_secret || req.headers.get('x-cron-secret') !== cfg.cron_secret) return json({ error: 'Accès refusé' }, 403);
    const all = await db('icloud_accounts?error=is.null&select=*') as Account[];
    let done = 0;
    for (const a of all) await syncAccount(a).then(() => done++, e => console.error('icloud', (e as Error).message));
    return json({ accounts: all.length, done });
  }

  const user = await caller(req);
  if (!user) return json({ error: 'Connexion requise' }, 401);
  try {
    if (x.action === 'connect') {
      const auth = { email: String(x.email ?? '').trim(), password: String(x.password ?? '').trim() };
      if (!/^[^@\s:]+@[^@\s]+\.[^@\s]+$/.test(auth.email)) throw new Refus('input', 'Adresse invalide.');
      // forme des mots de passe d'app : le vrai mot de passe Apple n'est jamais envoyé ni gardé
      if (!/^[a-z]{4}(-?[a-z]{4}){3}$/i.test(auth.password)) throw new Refus('input', 'Il faut un mot de passe d’app, de la forme abcd-efgh-ijkl-mnop.');
      const tz = zone(String(x.tz || '')) ? String(x.tz) : 'Europe/Paris';
      const row = { user_id: user.id, email: auth.email, secret: await seal(auth.password, user.id), home: await findHome(auth), tz, calendars: [], synced_at: null, error: null };
      const [a] = await db('icloud_accounts?on_conflict=user_id', { method: 'POST', body: JSON.stringify(row), headers: { Prefer: 'resolution=merge-duplicates,return=representation' } });
      return json(shown(await syncAccount(a)));
    }
    const [a] = await db(`icloud_accounts?user_id=eq.${user.id}&select=*`) as Account[];
    if (!a) return x.action === 'status' ? json({ connected: false }) : json({ error: 'iCloud n’est pas connecté.', code: 'auth' }, 409);
    if (x.action === 'status') return json(shown(a));
    if (x.action === 'sync') return json(shown(await syncAccount(a)));
    if (x.action === 'disconnect') {
      await db('rpc/icloud_keep', { method: 'POST', body: JSON.stringify({ p_user: user.id, p_cals: [] }) });
      await db(`icloud_accounts?user_id=eq.${user.id}`, { method: 'DELETE' });
      return json({ connected: false });
    }

    const auth = await authOf(a), ICS = { 'Content-Type': 'text/calendar; charset=utf-8' };
    const target = (id: unknown) => {
      const c = a.calendars.find(k => k.id === id);
      if (!c) throw new Refus('input', 'Calendrier inconnu.');
      if (!c.write) throw new Refus('readonly', 'Ce calendrier est en lecture seule.');
      return c;
    };
    if (x.action === 'create') {
      const c = target(x.cal), uid = crypto.randomUUID();
      await dav(auth, 'PUT', new URL(`${uid}.ics`, c.id).href, newIcs(uid, x.event || {}, a.tz), { ...ICS, 'If-None-Match': '*' });
      return json(shown(await syncAccount(a, [c.id])));
    }
    if (x.action === 'update' || x.action === 'delete') {
      if (!/^[0-9a-f-]{36}$/i.test(String(x.id))) throw new Refus('input', 'Événement inconnu.');
      const [e] = await db(`events?id=eq.${x.id}&user_id=eq.${user.id}&select=cal_id,href,etag,occurrence,editable`);
      if (!e?.href) throw new Refus('missing', 'Événement introuvable : relis les calendriers.', 404);
      if (!e.editable) throw new Refus('readonly', 'Cet événement se modifie dans Calendrier.');
      const from = target(e.cal_id), match: Record<string, string> = e.etag ? { 'If-Match': e.etag } : {};
      const one = e.occurrence && !x.all ? new Date(e.occurrence).toISOString() : null;
      const read = async () => (await dav(auth, 'GET', e.href)).text;
      if (x.action === 'delete') {
        if (one) await dav(auth, 'PUT', e.href, skipIcs(await read(), one, a.tz), { ...ICS, ...match });
        else await dav(auth, 'DELETE', e.href, undefined, match);
        return json(shown(await syncAccount(a, [from.id])));
      }
      const next = editIcs(await read(), x.event || {}, one, a.tz), to = x.cal ? target(x.cal) : from;
      if (to.id === from.id) await dav(auth, 'PUT', e.href, next, { ...ICS, ...match });
      else {
        // changement de calendrier : écrit dans le nouveau avant de retirer de l'ancien
        if (e.occurrence) throw new Refus('input', 'Une série se change de calendrier dans Calendrier.');
        const copy = new URL(`${crypto.randomUUID()}.ics`, to.id).href;
        await dav(auth, 'PUT', copy, next, { ...ICS, 'If-None-Match': '*' });
        try { await dav(auth, 'DELETE', e.href, undefined, match); }
        catch (err) { await dav(auth, 'DELETE', copy).catch(() => {}); throw err; }
      }
      return json(shown(await syncAccount(a, [from.id, to.id])));
    }
    return json({ error: 'Action inconnue' }, 400);
  } catch (e) {
    if (e instanceof Refus) return json({ error: e.message, code: e.code }, e.status);
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Création d'un compte : réservée à l'administrateur (profiles.is_admin).
// Le compte est confirmé tout de suite, le mot de passe est provisoire.
// Le profil est créé par le trigger on_auth_user_created.
// ---------------------------------------------------------------------------
async function addUser(req: Request) {
  if (req.method !== 'POST') return json({ error: 'Méthode non permise' }, 405);
  const user = await caller(req);
  if (!user) return json({ error: 'Connexion requise' }, 401);
  const [prof] = await db(`profiles?id=eq.${user.id}&select=is_admin`);
  if (!prof?.is_admin) return json({ error: 'Réservé à l’administrateur' }, 403);

  let body: { email?: string; password?: string; name?: string };
  try { body = await req.json(); } catch { return json({ error: 'Requête invalide' }, 400); }
  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');
  const name = String(body.name ?? '').trim().slice(0, 80);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'Email invalide' }, 400);
  if (password.length < 8) return json({ error: 'Mot de passe trop court (8 caractères minimum)' }, 400);

  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true, user_metadata: name ? { name } : {} })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = String(data.msg || data.message || data.error_description || data.error || 'Création impossible');
    const dup = /already|registered|exists/i.test(msg + ' ' + (data.error_code || ''));
    return json({ error: dup ? 'Un compte existe déjà avec cet email' : msg }, dup ? 409 : 400);
  }
  return json({ id: data.id, email });
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------
export async function handle(req: Request) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    switch (new URL(req.url).pathname.split('/').filter(Boolean).pop()) {
      case 'ping': return json({ ok: true });
      case 'calendrier': return await calendrier(req);
      case 'reminders': return await reminders(req);
      case 'icloud': return await icloud(req);
      case 'add-user': return await addUser(req);
      default: return json({ error: 'Route inconnue' }, 404);
    }
  } catch (e) {
    console.error(e);
    return json({ error: String(e) }, 500);
  }
}

// Deno (Supabase) sert la fonction ; Node l'importe seulement pour la tester
(globalThis as any).Deno.serve?.(handle);
