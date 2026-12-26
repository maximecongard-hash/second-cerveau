// Essais du widget, sans iPhone ni réseau : node scripts/test-widget.mjs [apercu.html]
// Un faux Scriptable exécute widget/Brain.js ; avec un nom de fichier, il en dessine aussi un aperçu.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../widget/Brain.js', import.meta.url), 'utf8');
const Fn = Object.getPrototypeOf(async () => {}).constructor;
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

class Stack {
  constructor(vertical) { this.kids = []; this.vertical = vertical; }
  addStack() { const s = new Stack(false); this.kids.push(s); return s; }
  addText(text) { const t = { text }; this.kids.push(t); return t; }
  addImage(image) { const i = { image }; this.kids.push(i); return i; }
  addSpacer(n) { this.kids.push({ gap: n ?? null }); }
  layoutVertically() { this.vertical = true; }
  centerAlignContent() { this.align = 'center'; }
  topAlignContent() { this.align = 'flex-start'; }
  setPadding(...p) { this.pad = p; }
}
const css = (c, dark) => (c ? c[dark ? 1 : 0] : 'inherit');
function draw(n, dark, vertical) {
  if (n.text !== undefined) return `<span style="font:${n.font};color:${css(n.textColor, dark)};${n.lineLimit === 1 ? 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;' : ''}min-width:0;flex:0 1 auto">${esc(n.text)}</span>`;
  if (n.image !== undefined) return `<b style="flex:none;width:${n.imageSize.w}px;font:11px sans-serif;color:${css(n.tintColor, dark)}">${n.image === 'checkmark' ? '✓' : '⚑'}</b>`;
  if (n.gap !== undefined) return `<i style="flex:${n.gap === null ? '1 1 0' : `0 0 ${n.gap}px`}"></i>`;
  const size = n.size ? `width:${n.size.w}px;height:${n.size.h}px;flex:none;` : vertical ? '' : 'min-width:0;flex:0 0 auto;';
  return `<div style="display:flex;box-sizing:border-box;flex-direction:${n.vertical ? 'column' : 'row'};align-items:${n.align || 'stretch'};gap:${n.spacing || 0}px;${size}${n.pad ? `padding:${n.pad.map(x => x + 'px').join(' ')};` : ''}border-radius:${n.cornerRadius || 0}px;background:${n.backgroundColor ? css(n.backgroundColor, dark) : 'none'}">${n.kids.map(k => draw(k, dark, n.vertical)).join('')}</div>`;
}

async function run({ family = 'large', hour = 10, minute = 12, day = [2026, 11, 24], reply = data, status = 200, offline = false, files = {}, keys = { 'brain.capture.token': 'k' }, width = 393, code = src, symbols = true }) {
  let widget, calls = 0, sent;
  class Now extends Date { constructor(...a) { if (a.length) super(...a); else super(...day, hour, minute); } static now() { return +new Now(); } }
  class Color { constructor(h) { this.h = h; } static dynamic(l, d) { return [l.h, d.h]; } get 0() { return this.h; } get 1() { return this.h; } }
  class Font { constructor(n, s) { return `${s}px ${n},serif`; } static regularSystemFont(s) { return `${s}px -apple-system,sans-serif`; } static regularMonospacedSystemFont(s) { return `${s}px ui-monospace,Menlo,monospace`; } }
  const env = {
    Date: Now, Color, Font, Size: class { constructor(w, h) { Object.assign(this, { w, h }); } }, ListWidget: class extends Stack { constructor() { super(true); } },
    FileManager: { local: () => ({ documentsDirectory: () => '', joinPath: (a, b) => b, fileExists: p => p in files, readString: p => files[p], writeString: (p, v) => { files[p] = v; } }) },
    Keychain: { contains: k => k in keys, get: k => keys[k], set: (k, v) => { keys[k] = v; }, remove: k => { delete keys[k]; } },
    Request: class { async loadJSON() { calls++; sent = JSON.parse(this.body); if (offline) throw new Error('réseau'); this.response = { statusCode: status }; return reply; } },
    DateFormatter: class { string(d) { const o = { EEEE: { weekday: 'long' }, 'EEEE d': { weekday: 'long', day: 'numeric' }, 'EEEE d MMM': { weekday: 'long', day: 'numeric', month: 'short' }, 'd MMMM': { day: 'numeric', month: 'long' }, 'EEE d': { weekday: 'short', day: 'numeric' }, 'd MMM': { day: 'numeric', month: 'short' } }[this.dateFormat]; return new Intl.DateTimeFormat(this.locale, o).format(d); } },
    SFSymbol: { named: n => (symbols ? { image: n } : null) },
    Device: { screenSize: () => ({ width, height: 852 }) }, config: { runsInWidget: true, widgetFamily: family }, Script: { setWidget: w => { widget = w; }, complete() {} }, Alert: class {}
  };
  await new Fn(...Object.keys(env), code)(...Object.values(env));
  const texts = [], walk = n => { if (n.text !== undefined) texts.push(n.text); (n.kids || []).forEach(walk); };
  walk(widget);
  return { widget, texts, all: texts.join(' | '), files, keys, calls, sent, wait: (widget.refreshAfterDate - new Now()) / 60000 };
}

const task = (title, time = null, more = {}) => ({ title, time, duration: null, focus: null, done: false, sport: false, ...more });
const data = {
  day: '2026-12-24', inbox: 2, overdue: 1, widget: { cal: 'c1', label: 'Proche' },
  tasks: [task('Appeler le notaire', '14:30'), task('Jambes, gainage et tractions', null, { sport: true, duration: 40 }), task('Cirer chaussures'), task('Charger lampes vélo')],
  late: [{ title: 'Footing facile et handstand', date: '2026-12-22', sport: true }],
  upcoming: [{ title: 'Marché', date: '2026-12-25', time: null }, { title: 'Sortie longue 55 min', date: '2026-12-27', time: null, sport: true }, { title: 'Coiffeur', date: '2026-12-31', time: '16:10' }, { title: 'Faire les comptes', date: '2027-01-02', time: null }],
  events: [],
  other: [{ title: 'Dentiste', start: '2026-12-24T17:00', end: '2026-12-24T17:30', allDay: false }, { title: 'Réveillon chez ses parents', start: '2026-12-24T20:00', end: '2026-12-25T01:00', allDay: false }, { title: 'Yoga', start: '2026-12-26T10:00', end: '2026-12-26T11:00', allDay: false }]
};
const ev = (title, start, end, color) => ({ title, start: `2026-12-24T${start}`, end: `2026-12-24T${end}`, allDay: false, color });
const two = { ...data, widget: { cals: ['c1', 'c2'], cal: 'c1', label: 'Proche' }, other: [ev('Réunion', '11:00', '12:00', '#7F77DD'), ev('Déjeuner Léa', '12:30', '13:30', '#1D9E75'), ev('Dentiste', '14:00', '14:30', '#7F77DD'), ev('Yoga du soir', '19:00', '20:00', '#1D9E75')] };
const pad2 = n => String(n).padStart(2, '0');
const tests = {
  'grand : ma journée, la suite, et le calendrier choisi seulement aujourd’hui': async () => {
    const r = await run({});
    for (const s of ['Appeler le notaire', 'Cirer chaussures', '40 min', 'Ensuite', 'Coiffeur', 'Proche', 'Dentiste', '17h', 'à jour à 10h12', 'demain', '31 décembre, 16h10', 'Inbox 2']) assert.ok(r.texts.includes(s), s);
    assert.ok(!r.texts.includes('Yoga'));
    assert.deepEqual(r.sent, { p_token: 'k', p_day: '2026-12-24' });
  },
  'sport : la séance du jour à part, ni les manquées ni les prochaines': async () => {
    for (const family of ['small', 'medium', 'large']) {
      const r = await run({ family });
      assert.equal(r.texts.filter(t => t === 'Jambes, gainage et tractions').length, 1);
      assert.ok(r.texts.indexOf('Jambes, gainage et tractions') < r.texts.indexOf('Appeler le notaire'));
      assert.ok(!/Footing|Sortie longue/.test(r.all));
    }
    const only = { ...data, late: [], tasks: [task('Séance A', null, { sport: true, done: true })] };
    const done = await run({ reply: only });
    assert.ok(done.texts.includes('Séance A') && done.texts.includes('fait') && done.texts.includes('Rien d’autre'));
    const both = await run({ reply: { ...only, tasks: [...only.tasks, task('Séance B', '18:00', { sport: true })] } });
    assert.ok(both.texts.includes('Séance B') && both.texts.includes('18h + 1') && !both.texts.includes('Séance A'));
    assert.ok((await run({ symbols: false })).texts.includes('Jambes, gainage et tractions'));
    assert.ok(!(await run({ reply: { ...data, tasks: [task('Seule')] } })).texts.includes('40 min'));
  },
  'retards : trois jours au plus': async () => {
    const late = [21, 20, 5].map(n => ({ title: 'Retard ' + n, date: `2026-12-${pad2(n)}`, sport: false }));
    const r = await run({ reply: { ...data, late } });
    assert.ok(r.texts.includes('Retard 21') && !r.texts.includes('Retard 20') && !r.texts.includes('Retard 5'));
  },
  'en haut : l’Inbox, même vide, et + Noter qui lance Capturer': async () => {
    for (const family of ['large', 'medium']) {
      const r = await run({ family, reply: { ...data, inbox: 0 } }), urls = [], walk = n => { if (n.url) urls.push(n.url); (n.kids || []).forEach(walk); };
      walk(r.widget);
      assert.ok(r.texts.includes('Inbox 0') && urls.some(u => u.endsWith('#/inbox')) && urls.includes('shortcuts://run-shortcut?name=Capturer'));
    }
  },
  'colonne : le titre avant l’heure, le reste compté': async () => {
    const r = await run({ family: 'medium', reply: two });
    assert.ok(r.texts.indexOf('Réunion') < r.texts.indexOf('11h') && r.texts.includes('+ 1') && r.texts.includes('+ 3'));
  },
  'petit et moyen': async () => {
    const m = await run({ family: 'medium' }), s = await run({ family: 'small' });
    assert.ok(m.texts.includes('Moi') && m.texts.includes('Dentiste') && !m.texts.includes('Yoga'));
    assert.ok(s.texts.includes('Appeler le notaire') && !s.texts.includes('+ Noter'));
  },
  'journée chargée : le reste est compté': async () => {
    const r = await run({ reply: { ...data, tasks: Array.from({ length: 30 }, (_, i) => task('T' + i)) } });
    const shown = r.texts.filter(t => /^T\d/.test(t)).length;
    assert.ok(r.texts.includes(`+ ${30 - shown}`));
  },
  'clé refusée : la clé et la journée restent': async () => {
    const { files } = await run({});
    const r = await run({ files, status: 403, reply: { code: '28000', message: 'Clé' } });
    assert.ok(r.keys['brain.capture.token'] && r.texts.includes('Cirer chaussures') && /Clé refusée · vu 10h12/.test(r.all));
    assert.equal(r.calls, 1);
  },
  'serveur en panne ou hors ligne : deux essais, puis la copie': async () => {
    const { files } = await run({});
    const a = await run({ files, status: 500, reply: { message: 'x' } }), b = await run({ files, offline: true });
    assert.ok(a.calls === 2 && a.texts.includes('Cirer chaussures') && b.texts.includes('Cirer chaussures') && /Hors ligne/.test(b.all));
  },
  'copie d’un autre jour : la suite devient aujourd’hui, le reste est à reprendre': async () => {
    const { files } = await run({});
    const r = await run({ files, offline: true, day: [2026, 11, 26], hour: 8 });
    assert.ok(r.texts.includes('Yoga') && !r.texts.includes('Dentiste') && r.texts.includes('jeudi'));
    const s = await run({ files, offline: true, day: [2026, 11, 27], hour: 8 });
    assert.ok(s.texts.indexOf('Sortie longue 55 min') < s.texts.indexOf('Ensuite'));
  },
  'clé glissée dans le code copié, toucher ouvre Brain': async () => {
    const r = await run({ keys: {}, code: src.replace("const TOKEN = ''", "const TOKEN = 'abc'") });
    assert.equal(r.sent.p_token, 'abc');
    assert.match(r.widget.url, /^https:.*#\/today$/);
  },
  'rien n’a jamais été reçu, pas de clé': async () => {
    assert.match((await run({ offline: true })).all, /Hors ligne/);
    const r = await run({ keys: {} });
    assert.match(r.all, /Clé à saisir/); assert.equal(r.calls, 0);
  },
  'rendez-vous finis masqués, journée faite, calendrier pas choisi': async () => {
    const r = await run({ hour: 18, reply: { ...data, late: [], tasks: [task('Fini', null, { done: true })] } });
    assert.ok(!r.texts.includes('Dentiste') && r.texts.includes('Réveillon chez ses parents') && r.texts.includes('Tout est fait') && !r.texts.includes('Fini'));
    assert.ok((await run({ reply: { ...data, widget: null, other: [] } })).texts.includes('À choisir'));
  },
  'plusieurs calendriers : tous dans l’ordre des heures, avec leur couleur ; un seul : sans point': async () => {
    const dots = r => { const out = [], walk = n => { if (n.size?.w === 5 && n.backgroundColor?.h) out.push(n.backgroundColor.h); (n.kids || []).forEach(walk); }; walk(r.widget); return out; };
    const r = await run({ reply: two });
    assert.deepEqual(dots(r), ['#7F77DD', '#1D9E75', '#7F77DD', '#1D9E75']);
    assert.ok(['Réunion', 'Déjeuner Léa', 'Dentiste', 'Yoga du soir'].every((t, i, a) => r.texts.includes(t) && (!i || r.texts.indexOf(a[i - 1]) < r.texts.indexOf(t))));
    assert.deepEqual(dots(await run({})), []);
    const plain = await run({ reply: { ...two, other: two.other.map(({ color, ...e }) => e) } });
    assert.ok(plain.texts.includes('Réunion'));
    assert.ok((await run({ reply: { ...two, widget: { cals: [], cal: null }, other: [] } })).texts.includes('À choisir'));
  },
  'actualisation : entre 1 et 30 minutes, à la fin d’un rendez-vous, à minuit': async () => {
    assert.equal((await run({})).wait, 30);
    assert.equal((await run({ hour: 17, minute: 15 })).wait, 16);
    assert.equal((await run({ hour: 23, minute: 50 })).wait, 11);
  }
};
for (const [name, test] of Object.entries(tests)) { await test(); console.log('ok', name); }

if (process.argv[2]) {
  const S = { small: [158, 158], medium: [338, 158], large: [338, 354] };
  const busy = { ...data, tasks: [...data.tasks, ...Array.from({ length: 12 }, (_, i) => task('Tâche numéro ' + (i + 1)))] };
  const twice = { ...data, tasks: [...data.tasks, task('Yoga', null, { sport: true })] }, done = { ...data, tasks: data.tasks.map(t => ({ ...t, done: t.sport })) };
  const empty = { ...data, tasks: [], late: [], upcoming: [], other: [], inbox: 0 };
  let html = '<!DOCTYPE html><meta charset="utf-8"><body style="margin:0;background:#8b93a5;display:flex;flex-wrap:wrap;gap:14px;padding:14px;line-height:1.2">';
  for (const [family, reply, dark, width] of [['large', two, 0], ['large', two, 1], ['medium', two, 0], ['large', data, 0], ['large', data, 1], ['large', busy, 0], ['large', empty, 0], ['medium', data, 0], ['medium', data, 1], ['medium', busy, 0], ['small', data, 0], ['small', done, 1], ['large', twice, 0], ['large', done, 1], ['large', busy, 0, 375], ['medium', busy, 1, 375]]) {
    const { widget } = await run({ family, reply, width });
    const [w, h] = width === 375 ? { medium: [321, 148], large: [321, 324] }[family] : S[family];
    widget.size = { w, h }; widget.cornerRadius = 22;
    html += `<div class="w" style="overflow:hidden;border-radius:22px;height:${h}px">${draw(widget, dark, true)}</div>`;
  }
  fs.writeFileSync(process.argv[2], html);
}
