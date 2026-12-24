// Essais de la liaison iCloud, sans réseau ni compte : node scripts/test-icloud.mjs
// Un faux iCloud et une fausse base, en mémoire, répondent à la fonction brain.
import assert from 'node:assert/strict';

const ENV = { SUPABASE_URL: 'https://base.test', SUPABASE_SERVICE_ROLE_KEY: 'cle-de-test', SUPABASE_ANON_KEY: 'publique' };
globalThis.Deno = { env: { get: k => ENV[k] } };
const { handle, repeat, readEvents, toUtc, toWall, seal, unseal } = await import('../supabase/functions/brain/index.ts');

const USER = '11111111-1111-4111-8111-111111111111', PASS = 'abcd-efgh-ijkl-mnop', HOST = 'https://p42-caldav.icloud.com';
const files = new Map(), base = { account: null, events: [], n: 0 };
let version = 1;
const cals = { perso: ['Perso &amp; moi', '<d:write/>'], fetes: ['Jours fériés', '<d:read/>'] };
const seen = [];
const xml = t => new Response(`<?xml version="1.0"?><multistatus xmlns="DAV:">${t}</multistatus>`, { status: 207 });
const x = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

function icloud(url, init) {
  const u = new URL(url), body = init.body || '';
  seen.push(`${init.method} ${u.pathname}`);
  if (init.headers.Authorization !== 'Basic ' + btoa(`moi@icloud.com:${PASS}`)) return new Response('', { status: 401 });
  if (u.hostname === 'caldav.icloud.com' && u.pathname === '/') return xml('<response><href>/</href><propstat><prop><current-user-principal><href>/42/principal/</href></current-user-principal></prop></propstat></response>');
  if (u.pathname === '/42/principal/') return xml(`<response><propstat><prop><calendar-home-set xmlns="urn:ietf:params:xml:ns:caldav"><href xmlns="DAV:">${HOST}:443/42/calendars/</href></calendar-home-set></prop></propstat></response>`);
  if (u.pathname === '/42/calendars/') return xml('<response><href>/42/calendars/</href><propstat><prop><resourcetype><collection/></resourcetype></prop></propstat></response>'
    + Object.entries(cals).map(([id, [n, w]]) => `<response><href>/42/calendars/${id}/</href><propstat><prop><displayname>${n}</displayname><resourcetype><collection/><c:calendar xmlns:c="x"/></resourcetype><calendar-color xmlns="a">#2F7480FF</calendar-color><getctag xmlns="s">${id === 'perso' ? version : 1}</getctag><c:supported-calendar-component-set xmlns:c="x"><c:comp name="VEVENT"/></c:supported-calendar-component-set><current-user-privilege-set><privilege>${w.replace('d:', '')}</privilege></current-user-privilege-set></prop></propstat></response>`).join('')
    + '<response><href>/42/calendars/rappels/</href><propstat><prop><displayname>Rappels</displayname><resourcetype><collection/><calendar/></resourcetype><supported-calendar-component-set><comp name="VTODO"/></supported-calendar-component-set></prop></propstat></response>');
  if (init.method === 'REPORT') return xml([...files].filter(([k]) => k.startsWith(u.pathname)).map(([k, f]) => `<response><href>${k}</href><propstat><prop><getetag>"${f.v}"</getetag><calendar-data xmlns="c">${f.v % 2 ? x(f.ics) : `<![CDATA[${f.ics}]]>`}</calendar-data></prop></propstat></response>`).join(''));
  const f = files.get(u.pathname), im = init.headers['If-Match'];
  if (im && im !== `"${f?.v}"`) return new Response('', { status: 412 });
  if (init.method === 'PUT') { files.set(u.pathname, { v: ++version, ics: body }); return new Response('', { status: 201 }); }
  if (!f) return new Response('', { status: 404 });
  if (init.method === 'GET') return new Response(f.ics);
  if (init.method === 'DELETE') { files.delete(u.pathname); version++; return new Response(null, { status: 204 }); }
}
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  if (/icloud\.com/.test(url)) return icloud(url, init);
  const u = new URL(url), b = init.body ? JSON.parse(init.body) : null, ok = d => new Response(JSON.stringify(d));
  if (u.pathname === '/auth/v1/user') return init.headers.Authorization === 'Bearer ok' ? ok({ id: USER }) : new Response('', { status: 401 });
  const t = u.pathname.replace('/rest/v1/', '');
  if (t === 'push_config') return ok([{ cron_secret: 'secret' }]);
  if (t === 'rpc/icloud_store') { base.events = base.events.filter(e => e.cal_id !== b.p_cal).concat(b.p_rows.map(r => ({ ...r, calendar: b.p_name, cal_id: b.p_cal, id: `00000000-0000-4000-8000-${String(++base.n).padStart(12, '0')}` }))); return new Response(null, { status: 204 }); }
  if (t === 'rpc/icloud_keep') { base.events = base.events.filter(e => b.p_cals.includes(e.cal_id)); return new Response(null, { status: 204 }); }
  if (t === 'events') return ok(base.events.filter(e => `eq.${e.id}` === u.searchParams.get('id')));
  if (t === 'icloud_accounts') {
    if (init.method === 'POST') { base.account = b; return ok([b]); }
    if (init.method === 'PATCH') { Object.assign(base.account, b); return new Response(null, { status: 204 }); }
    if (init.method === 'DELETE') { base.account = null; return ok([]); }
    return ok(base.account ? [structuredClone(base.account)] : []);
  }
  throw new Error('adresse inattendue ' + url);
};
const call = async (body, headers = { Authorization: 'Bearer ok' }) => {
  const res = await handle(new Request('https://base.test/functions/v1/brain/icloud', { method: 'POST', headers, body: JSON.stringify(body) }));
  return { status: res.status, ...(await res.json()) };
};
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const find = t => base.events.filter(e => e.title === t);
const ics = (...l) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:a', ...l, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
const tests = [];
const test = (n, f) => tests.push([n, f]);
const U = (...a) => Date.UTC(...a), dates = a => a.map(t => new Date(t).toISOString().slice(0, 10)).join(' ');

test('heure d’été et d’hiver', () => {
  assert.equal(toUtc(U(2026, 6, 1, 12), 'Europe/Paris'), U(2026, 6, 1, 10));
  assert.equal(toUtc(U(2026, 11, 24, 12), 'Europe/Paris'), U(2026, 11, 24, 11));
  assert.equal(toWall(U(2026, 2, 29, 1), 'Europe/Paris'), U(2026, 2, 29, 3));
});
test('répétitions', () => {
  const far = U(2030, 0, 1), s = U(2026, 0, 5, 9);
  assert.equal(dates(repeat(s, 'FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4', 0, far)), '2026-01-05 2026-01-07 2026-01-12 2026-01-14');
  assert.equal(dates(repeat(s, 'FREQ=WEEKLY;INTERVAL=2', U(2026, 1, 1), U(2026, 2, 1))), '2026-02-02 2026-02-16');
  assert.equal(dates(repeat(U(2026, 0, 31), 'FREQ=MONTHLY', 0, U(2026, 5, 1))), '2026-01-31 2026-03-31 2026-05-31');
  assert.equal(dates(repeat(U(2026, 0, 30), 'FREQ=MONTHLY;BYDAY=-1FR', 0, U(2026, 3, 1))), '2026-01-30 2026-02-27 2026-03-27');
  assert.equal(dates(repeat(U(2026, 0, 30), 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1', 0, U(2026, 3, 1))), '2026-01-30 2026-02-27 2026-03-31');
  assert.equal(dates(repeat(U(1980, 11, 25), 'FREQ=YEARLY', U(2026, 0, 1), U(2028, 0, 1))), '2026-12-25 2027-12-25');
  assert.equal(repeat(s, 'FREQ=DAILY', U(2026, 5, 1), U(2026, 5, 8)).length, 7);
});
test('lecture : fuseaux, série avec exceptions, journée entière, invités', () => {
  const f = U(2026, 0, 1), t = U(2027, 0, 1), read = s => readEvents(s, 'Europe/Paris', f, t);
  assert.equal(read(ics('DTSTART:20260701T100000Z', 'DTEND:20260701T110000Z', 'SUMMARY:Un\\, deux'))[0].starts_at, '2026-07-01T12:00');
  assert.equal(read(ics('DTSTART:20260701T100000Z', 'DTEND:20260701T110000Z', 'SUMMARY:Un\\, deux'))[0].title, 'Un, deux');
  assert.equal(read(ics('DTSTART;TZID="Romance Standard Time":20260701T100000', 'DURATION:PT90M'))[0].ends_at, '2026-07-01T11:30');
  const all = read(ics('DTSTART;VALUE=DATE:20261225', 'DTEND;VALUE=DATE:20261226'))[0];
  assert.deepEqual([all.all_day, all.starts_at, all.ends_at], [true, '2026-12-25T00:00', '2026-12-26T00:00']);
  const serie = read(ics('DTSTART;TZID=Europe/Paris:20260316T090000', 'DTEND;TZID=Europe/Paris:20260316T100000', 'RRULE:FREQ=WEEKLY;UNTIL=20260413T215959Z', 'EXDATE;TZID=Europe/Paris:20260323T090000', 'SUMMARY:Yoga',
    'END:VEVENT', 'BEGIN:VEVENT', 'UID:a', 'RECURRENCE-ID;TZID=Europe/Paris:20260406T090000', 'DTSTART;TZID=Europe/Paris:20260407T180000', 'DTEND;TZID=Europe/Paris:20260407T190000', 'SUMMARY:Yoga décalé'));
  assert.deepEqual(serie.map(e => e.starts_at).sort(), ['2026-03-16T09:00', '2026-03-30T09:00', '2026-04-07T18:00', '2026-04-13T09:00']);
  assert.equal(read(ics('DTSTART:20260701T100000Z', 'ATTENDEE:mailto:a@b.fr'))[0].editable, false);
});
test('mot de passe chiffré, lié au compte', async () => {
  const s = await seal(PASS, USER);
  assert.ok(!s.includes('abcd'));
  assert.equal(await unseal(s, USER), PASS);
  await assert.rejects(unseal(s, 'autre'));
});
test('refus : sans compte, mot de passe principal, mauvais mot de passe', async () => {
  assert.equal((await call({ action: 'status' }, {})).status, 401);
  assert.equal((await call({ action: 'connect', email: 'moi@icloud.com', password: 'MonVraiMotDePasse1' })).code, 'input');
  assert.equal((await call({ action: 'connect', email: 'moi@icloud.com', password: 'aaaa-bbbb-cccc-dddd' })).code, 'auth');
  assert.equal(base.account, null);
  assert.equal((await call({ action: 'cron' }, {})).status, 403);
});
test('connexion', async () => {
  const r = await call({ action: 'connect', email: 'moi@icloud.com', password: PASS, tz: 'Europe/Paris' });
  assert.deepEqual(r.calendars.map(c => [c.name, c.color, c.write]), [['Perso & moi', '#2F7480', true], ['Jours fériés', '#2F7480', false]]);
  assert.ok(!JSON.stringify(r).includes('secret') && !JSON.stringify(base.account).includes(PASS));
});
const P = HOST + '/42/calendars/perso/', F = HOST + '/42/calendars/fetes/';
test('créer, modifier, supprimer', async () => {
  const event = { title: 'Dîner ; Paul, et une ligne assez longue pour être coupée en deux morceaux à l’écriture', location: 'Chez lui', starts_at: `${day(3)}T19:30`, ends_at: `${day(3)}T21:00` };
  assert.equal((await call({ action: 'create', cal: P, event })).status, 200);
  assert.equal((await call({ action: 'create', cal: F, event })).code, 'readonly');
  assert.equal((await call({ action: 'create', cal: 'https://ailleurs.test/', event })).code, 'input');
  let [e] = find(event.title);
  assert.deepEqual([e.starts_at, e.ends_at, e.location, e.occurrence], [event.starts_at, event.ends_at, 'Chez lui', null]);
  assert.equal((await call({ action: 'update', id: e.id, event: { title: 'Déjeuner', starts_at: `${day(4)}T12:00`, ends_at: `${day(4)}T13:00` } })).status, 200);
  [e] = find('Déjeuner');
  assert.deepEqual([e.starts_at, e.location], [`${day(4)}T12:00`, 'Chez lui']);
  // modifié ailleurs entre-temps : rien n'est écrasé
  files.get(new URL(e.href).pathname).v = ++version;
  assert.equal((await call({ action: 'update', id: e.id, event: { title: 'Perdu' } })).code, 'conflict');
  await call({ action: 'sync' });
  [e] = find('Déjeuner');
  assert.equal((await call({ action: 'delete', id: e.id })).status, 200);
  assert.equal(files.size, 0);
});
test('série : une seule date modifiée, une supprimée, puis tout', async () => {
  await call({ action: 'create', cal: P, event: { title: 'Piscine', starts_at: `${day(1)}T08:00`, ends_at: `${day(1)}T09:00`, rrule: 'FREQ=WEEKLY' } });
  const total = find('Piscine').length;
  assert.ok(total > 50);
  assert.ok(find('Piscine').every(e => e.starts_at.endsWith('T08:00')), 'même heure après le changement d’heure');
  await call({ action: 'update', id: find('Piscine')[1].id, event: { title: 'Piscine tard', starts_at: `${day(8)}T20:00`, ends_at: `${day(8)}T21:00` } });
  assert.equal(find('Piscine').length, total - 1);
  assert.equal(find('Piscine tard')[0].starts_at, `${day(8)}T20:00`);
  await call({ action: 'delete', id: find('Piscine tard')[0].id });
  await call({ action: 'delete', id: find('Piscine')[0].id });
  assert.equal(base.events.length, total - 2);
  await call({ action: 'delete', id: find('Piscine')[0].id, all: true });
  assert.equal(base.events.length, 0);
});
test('changer de calendrier', async () => {
  cals.famille = ['Famille', '<d:write/>'];
  await call({ action: 'sync' });
  await call({ action: 'create', cal: P, event: { title: 'Noël', starts_at: `${day(2)}`, ends_at: `${day(3)}`, all_day: true } });
  await call({ action: 'update', id: find('Noël')[0].id, cal: HOST + '/42/calendars/famille/', event: { title: 'Noël' } });
  assert.equal(files.size, 1);
  assert.deepEqual(find('Noël').map(e => [e.cal_id, e.all_day]), [[HOST + '/42/calendars/famille/', true]]);
});
test('relecture : rien si rien n’a changé, puis mot de passe annulé, puis déconnexion', async () => {
  await call({ action: 'sync' });
  seen.length = 0;
  await call({ action: 'cron' }, { 'x-cron-secret': 'secret' });
  assert.equal(seen.filter(s => s.startsWith('REPORT')).length, 0);
  base.account.secret = await seal('aaaa-bbbb-cccc-dddd', USER);
  assert.equal((await call({ action: 'sync' })).code, 'auth');
  assert.ok((await call({ action: 'status' })).error);
  assert.equal((await call({ action: 'disconnect' })).connected, false);
  assert.deepEqual([base.account, base.events.length], [null, 0]);
});

let bad = 0;
for (const [n, f] of tests) {
  try { await f(); console.log('ok   ', n); } catch (e) { bad++; console.log('ÉCHEC', n, '\n', e.message, e.stack.split('\n').find(l => l.includes('test-icloud'))); }
}
process.exit(bad ? 1 : 0);
