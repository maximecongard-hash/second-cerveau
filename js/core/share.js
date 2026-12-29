import { sb } from './config.js';
import { esc, I, uuid, empty, chip } from './util.js';
import { S, isMine, roleOf, persist, liveAll, patch, savePrefs } from './store.js';
import { ACTS, OPENED } from './modules.js';
import { SH, sheet, showSheet, closeSheet, openEditor, toast, queueRender } from './ui.js';

// ---------------------------------------------------------------------------
// Partage avec d'autres comptes (table shares, droits 'edit' ou 'view'). Tout se partage, sauf ce qui passe
// par le foyer (recettes, courses) et les morceaux d'un projet (sections, frise) qui suivent leur projet.
// Un élément partagé emporte ce qui y est rangé et ce qui y est lié directement (schéma 27, roleOf).
// Seul le propriétaire partage et gère les droits.
// ---------------------------------------------------------------------------
const NOT_SHAREABLE = new Set(['inbox', 'recipe', 'shop_item', 'week_dish', 'section', 'plog']);
const shareable = it => !NOT_SHAREABLE.has(it.kind);
const ROLES = { edit: 'Peut modifier', view: 'Lecture seule' };
const meId = () => S.user?.id || S.uid;
let back = false;

export const personName = id => (id === meId() ? 'toi' : S.people[id]?.name || S.people[id]?.email || 'un autre membre');
export const firstName = id => (S.people[id] || id === meId() ? personName(id).split(/[\s@]/)[0] : personName(id));
export const sharesOf = id => S.shares.filter(s => s.item_id === id && s.owner_id === meId());
// Éléments d'autrui partagés directement avec moi
export const sharedWithMe = () => S.shares.filter(s => s.user_id === meId()).map(s => S.items.get(s.item_id)).filter(i => i && i.status !== 'trashed');
// Pour moi : un élément d'autrui partagé directement avec moi (pas seulement par son projet ou un lien).
// Il va dans mon Agenda comme les miens ; une action d'un projet partagé n'y va pas (elle ira quand elle me sera confiée).
export const forMe = it => !isMine(it) && (it.meta?.assignee === meId() || S.shares.some(s => s.item_id === it.id && s.user_id === meId()));
export const myAgendaItems = () => liveAll().filter(i => isMine(i) || forMe(i));
// Tout ce que je reçois (partagé directement, rangé dans un élément partagé, ou lié à lui), d'un type donné
export const received = kind => liveAll().filter(i => !isMine(i) && (!kind || i.kind === kind));

// « Nouveau » : un projet ou une note qu'on vient de me partager, jusqu'à sa première ouverture.
// Les identifiants des partages vus sont une préférence du compte (shareSeen). Les partages d'avant cette fonction ne comptent pas.
const NEW_SINCE = '2026-12-29';
const newShare = id => S.shares.find(s => s.item_id === id && s.user_id === meId() && s.created_at >= NEW_SINCE && !(S.prefs.shareSeen || []).includes(s.id));
export const isNewShare = it => !!newShare(it.id);
// Notes qu'on vient de me partager (pastille de Notes) ; actions partagées sans m'être confiées, jusqu'à « Vu »
export const newNotes = () => received('note').filter(isNewShare);
export const unseenShared = () => received('task').filter(t => t.status !== 'done' && t.meta?.assignee !== meId() && isNewShare(t));
export function markShareSeen(id) {
  const s = newShare(id);
  if (!s) return;
  // on oublie les partages disparus
  S.prefs.shareSeen = [...(S.prefs.shareSeen || []).filter(x => S.shares.some(y => y.id === x)), s.id];
  savePrefs();
}
ACTS['share-seen'] = el => markShareSeen(el.dataset.id);
OPENED.push(id => { if (S.items.get(id)?.kind === 'note') markShareSeen(id); });

// Actions confiées (lot 3) : meta.assignee = compte à qui l'action est confiée, meta.assign_note = un mot pour lui,
// meta.assign_share = le partage direct a été créé en confiant (retiré si on reprend l'action).
// « Vu » est une préférence du compte qui reçoit (assignSeen), rien n'est écrit sur l'action d'autrui.
export const assigneeOf = it => (it?.kind === 'task' && it.meta?.assignee) || null;
export const assignedToMe = () => received('task').filter(t => t.meta?.assignee === meId() && t.status !== 'done');
// Nouvelles et sans date : dans « À regarder », avec pastille, jusqu'à « Vu » (une action datée va dans l'Agenda)
export const unseenAssigned = () => assignedToMe().filter(t => !t.scheduled_date && !(S.prefs.assignSeen || []).includes(t.id));
export const assignedByMe = () => liveAll().filter(t => isMine(t) && assigneeOf(t) && assigneeOf(t) !== meId() && t.status !== 'done');

// Ce qui part avec un élément : rangé dedans (toutes profondeurs) et lié directement (à lui ou à ce qui est rangé dedans)
export function goesWith(id) {
  const it = S.items.get(id);
  const live = [...S.items.values()].filter(i => i.status !== 'trashed' && i.id !== id);
  const inside = new Set(), queue = [id];
  while (queue.length) {
    const p = queue.shift();
    for (const x of live) if (x.parent_id === p && !inside.has(x.id)) { inside.add(x.id); queue.push(x.id); }
  }
  const tree = new Set([id, ...inside]), linked = new Set();
  for (const t of tree) {
    for (const l of S.items.get(t)?.links || []) linked.add(l);
    for (const x of live) if (x.links?.includes(t) && x.user_id === it?.user_id) linked.add(x.id);
  }
  for (const t of tree) linked.delete(t);
  const get = ids => [...ids].map(i => S.items.get(i)).filter(i => i && i.status !== 'trashed');
  return { inside: get(inside), linked: get(linked) };
}
const PLURAL = { task: ['action', 'actions'], project: ['projet', 'projets'], area: ['domaine', 'domaines'], section: ['section', 'sections'],
  plog: ['entrée de frise', 'entrées de frise'], work: ['créneau', 'créneaux'], note: ['note', 'notes'], bookmark: ['signet', 'signets'],
  book: ['livre', 'livres'], workout: ['séance', 'séances'], workout_log: ['séance faite', 'séances faites'], workout_tpl: ['modèle', 'modèles'] };
const KIND_ORDER = Object.keys(PLURAL);
const countText = list => {
  const by = {};
  for (const i of list) by[i.kind] = (by[i.kind] || 0) + 1;
  return Object.entries(by).sort(([a], [b]) => (KIND_ORDER.indexOf(a) + 1 || 99) - (KIND_ORDER.indexOf(b) + 1 || 99))
    .map(([k, n]) => { const [one, many] = PLURAL[k] || [k, k + 's']; return `${n} ${n > 1 ? many : one}`; }).join(', ');
};

// Pastille des listes : « de Camille » pour un élément reçu, nombre d'invités pour un élément donné
export function shareMeta(it) {
  if (!isMine(it)) return `<span class="m-share" title="Partagé par ${esc(personName(it.user_id))}">${I.users}${esc(firstName(it.user_id))}</span>`;
  const n = sharesOf(it.id);
  return n.length ? `<span class="m-share" title="Partagé avec ${esc(n.map(s => personName(s.user_id)).join(', '))}">${I.users}${n.length}</span>` : '';
}

// « → Léa » sur une action que j'ai confiée
export const assignMeta = it => {
  const a = assigneeOf(it);
  return a && a !== meId() && isMine(it) ? `<span class="m-assign" title="Confiée à ${esc(personName(a))}">→ ${esc(firstName(a))}</span>` : '';
};

// Bloc de l'éditeur
export function shareBlock(it) {
  if (!shareable(it)) return '';
  if (isMine(it)) {
    const n = sharesOf(it.id);
    return `<div class="sub-list"><div class="sub-title">Partage${n.length ? ` (${n.length})` : ''}</div>
      ${n.map(s => `<div class="sub-item">${esc(personName(s.user_id))} <span class="muted small">${ROLES[s.role]}</span></div>`).join('')}
      <button class="link small-link" data-act="share-open" data-id="${it.id}">${n.length ? 'Gérer le partage' : '+ Partager…'}</button></div>`;
  }
  const direct = S.shares.some(s => s.item_id === it.id && s.user_id === meId());
  return `<div class="sub-list"><div class="sub-title">Partage</div>
    <div class="sub-item">De ${esc(personName(it.user_id))} <span class="muted small">${roleOf(it) === 'view' ? ROLES.view : ROLES.edit}</span></div>
    ${direct ? `<button class="link small-link danger" data-act="share-leave" data-id="${it.id}">Quitter ce partage</button>` : ''}</div>`;
}

// ---------------------------------------------------------------------------
// Feuille « Partager »
// ---------------------------------------------------------------------------
// Résumé de ce qui part avec l'élément, détail à la demande
function goesBlock(id) {
  const { inside, linked } = goesWith(id);
  const kind = S.items.get(id)?.kind;
  const what = { project: 'le projet', area: 'le domaine', task: 'l’action', note: 'la note', book: 'le livre' }[kind] || 'l’élément';
  if (!inside.length && !linked.length) return `<div class="muted small pad">Seul cet élément est partagé.</div>`;
  const parts = [inside.length ? countText(inside) : '', linked.length ? `liés : ${countText(linked)}` : ''].filter(Boolean);
  const row = i => `<div class="mini-row"><span class="link-kind">${esc(kindName(i.kind))}</span>${esc(i.title) || '<i>Sans titre</i>'}</div>`;
  const detail = S.ui.shareDetail ? `<div class="share-detail">
      ${inside.length ? `<div class="sub-title">Rangés dedans · ${inside.length}</div>${inside.map(row).join('')}` : ''}
      ${linked.length ? `<div class="sub-title">Liés · ${linked.length}</div>${linked.map(row).join('')}` : ''}</div>` : '';
  return `<div class="sub-list"><b>Aussi partagés avec ${what}</b><div>${esc(parts.join(' ; '))}</div>
      <button class="link small-link" data-act="share-detail">${S.ui.shareDetail ? 'Masquer le détail' : 'Voir le détail'}</button>${detail}</div>
    <div class="muted small pad">Tout ce qui est rangé dedans, et ce qui y est lié directement, suit le partage. Pour garder une note privée, retire son lien.</div>`;
}
const kindName = k => (PLURAL[k] ? PLURAL[k][0][0].toUpperCase() + PLURAL[k][0].slice(1) : k);

function shareSheet(id) {
  const it = S.items.get(id);
  const list = sharesOf(id);
  const role = S.ui.shareRole || 'edit';
  const shared = new Set(list.map(s => s.user_id));
  const others = Object.values(S.people).filter(p => p.id !== meId() && !shared.has(p.id)).sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'fr'));
  sheet.innerHTML = `<div class="sheet-head"><button class="link" data-act="share-back">${back ? 'Retour' : 'Fermer'}</button><span class="sheet-kind">Partager</span><span></span></div>
    <div class="pad"><b>${esc(it?.title) || '<i>Sans titre</i>'}</b>
      ${it?.kind === 'foyer' ? '<div class="muted small">Les recettes et la liste de courses du foyer sont partagées avec lui.</div>' : ''}</div>
    ${it?.kind === 'foyer' ? '' : goesBlock(id)}
    <div class="list">${list.length ? list.map(s => `<div class="row"><div class="row-main"><div class="row-title">${esc(personName(s.user_id))}</div>
        <div class="row-meta"><span>${esc(S.people[s.user_id]?.email || '')}</span></div></div>
        <button class="chip" data-act="share-role" data-id="${s.id}">${ROLES[s.role]}</button>
        <button class="x link-x" data-act="share-del" data-id="${s.id}" aria-label="Retirer le partage">×</button></div>`).join('')
      : empty('Pas encore partagé')}</div>
    ${others.length ? `<div class="sub-title pad">Partager avec</div>
      <div class="chips wrap pad">${chip(ROLES.edit, role === 'edit', 'share-new-role', 'edit')}${chip(ROLES.view, role === 'view', 'share-new-role', 'view')}</div>
      <div class="list">${others.map(p => `<button class="row" data-act="share-pick" data-id="${id}" data-v="${esc(p.id)}"><div class="row-icon">${I.user}</div><div class="row-main"><div class="row-title">${esc(p.name || p.email)}</div></div><span class="chev">${I.plus}</span></button>`).join('')}</div>`
      : '<div class="muted small pad">Aucun autre compte à qui partager.</div>'}`;
}
export function openShare(id) {
  back = SH.mode === 'editor';
  S.ui.shareDetail = false;
  SH.mode = 'share';
  SH.shareId = id;
  shareSheet(id);
  showSheet();
  sheet.scrollTop = 0;
}
const refresh = () => { if (SH.mode === 'share') shareSheet(SH.shareId); queueRender(); persist(); };

// Appel serveur, ou simulation locale en mode démo
async function addShare(id, email, role) {
  const { data, error } = await sb.rpc('share_item', { p_item: id, p_email: email, p_role: role });
  if (error) throw new Error(error.message);
  S.people[data.user_id] = { ...S.people[data.user_id], id: data.user_id, email: data.email, name: data.name };
  return data;
}
const putShare = s => { S.shares = [...S.shares.filter(x => !(x.item_id === s.item_id && x.user_id === s.user_id)), { id: s.id, item_id: s.item_id, owner_id: s.owner_id, user_id: s.user_id, role: s.role }]; };

Object.assign(ACTS, {
  'share-open': el => openShare(el.dataset.id),
  'share-back': () => { const id = SH.shareId; if (back) openEditor(id); else closeSheet(); },
  'share-detail': () => { S.ui.shareDetail = !S.ui.shareDetail; shareSheet(SH.shareId); },
  'share-new-role': el => { S.ui.shareRole = el.dataset.v; shareSheet(SH.shareId); },
  'share-role': async el => {
    const s = S.shares.find(x => x.id === el.dataset.id);
    if (!s) return;
    try { putShare(await addShare(s.item_id, S.people[s.user_id]?.email || '', s.role === 'edit' ? 'view' : 'edit')); refresh(); }
    catch (e) { toast(e.message); }
  },
  'share-del': async el => {
    const s = S.shares.find(x => x.id === el.dataset.id);
    if (!s) return;
    {
      const { error } = await sb.from('shares').delete().eq('id', s.id);
      if (error) { toast('Erreur : ' + error.message); return; }
    }
    S.shares = S.shares.filter(x => x.id !== s.id);
    refresh();
    toast(`Partage retiré pour ${personName(s.user_id)}`);
  },
  'share-leave': async el => {
    const it = S.items.get(el.dataset.id);
    const s = S.shares.find(x => x.item_id === el.dataset.id && x.user_id === meId());
    if (!it || !s || !confirm(`Quitter « ${it.title || 'ce partage'} » ? Il disparaîtra de ton compte, sans être supprimé chez ${personName(it.user_id)}.`)) return;
    {
      const { error } = await sb.from('shares').delete().eq('id', s.id);
      if (error) { toast('Erreur : ' + error.message); return; }
    }
    S.shares = S.shares.filter(x => x.id !== s.id);
    // tout ce que ce partage ouvrait disparaît (rangé dedans, liens) ; ce qui reste accessible autrement est gardé
    for (const x of [...S.items.values()]) if (!isMine(x) && !roleOf(x)) { S.items.delete(x.id); S.dirty.delete(x.id); }
    closeSheet();
    persist();
    toast('Partage quitté');
    if (location.hash.startsWith('#/project/')) location.hash = '#/today';
  }
});
// ---------------------------------------------------------------------------
// Feuille « Confier à… » (lot 3)
// ---------------------------------------------------------------------------
let assignBack = false;
function assignSheet(id) {
  const it = S.items.get(id);
  const cur = assigneeOf(it);
  const pick = S.ui.assignPick === undefined ? cur : S.ui.assignPick;
  const others = Object.values(S.people).filter(p => p.id !== meId()).sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'fr'));
  const p = it?.parent_id && S.items.get(it.parent_id);
  const when = [p?.title, it?.scheduled_date ? `prévue ${fmtWhen(it)}` : 'sans date'].filter(Boolean).join(' · ');
  const access = uid => (S.shares.some(s => s.item_id === id && s.user_id === uid) ? 'a déjà accès à l’action'
    : 'l’action lui sera partagée, avec le droit de la modifier');
  const row = (uid, label, sub) => `<button class="row" data-act="assign-pick" data-v="${uid || ''}"><div class="row-icon">${I.user}</div>
    <div class="row-main"><div class="row-title">${esc(label)}</div>${sub ? `<div class="row-meta"><span>${esc(sub)}</span></div>` : ''}</div>
    ${(pick || '') === (uid || '') ? '<span class="chip on">Choisi</span>' : ''}</button>`;
  const name = pick ? firstName(pick) : '';
  sheet.innerHTML = `<div class="sheet-head"><button class="link" data-act="assign-back">${assignBack ? 'Retour' : 'Fermer'}</button><span class="sheet-kind">Confier à…</span><span></span></div>
    <div class="pad"><b>${esc(it?.title) || '<i>Sans titre</i>'}</b><div class="muted small">${esc(when)}</div></div>
    ${others.length ? `<div class="list">${others.map(o => row(o.id, o.name || o.email, access(o.id))).join('')}${row('', 'Personne', cur ? 'tu reprends l’action' : '')}</div>
      <div class="sub-title pad">Un mot (facultatif)</div>
      <div class="pad"><textarea class="notes-input" id="assign-note" rows="2" placeholder="Ce qu’il faut savoir">${esc(S.ui.assignNote ?? it?.meta?.assign_note ?? '')}</textarea></div>
      <div class="pad"><button class="btn primary block" data-act="assign-save" ${pick === cur && !cur ? 'disabled' : ''}>${pick ? `Confier à ${esc(name)}` : cur ? 'Reprendre l’action' : 'Confier'}</button>
      <div class="muted small">${pick ? `${esc(name)} reçoit une notification sur son iPhone. Avec une date, l’action va dans son Agenda ; sans date, dans « À regarder ».` : ''}</div></div>`
      : '<div class="muted small pad">Aucun autre compte à qui confier une action.</div>'}`;
}
const fmtWhen = it => (it.scheduled_time ? `le ${it.scheduled_date.split('-').reverse().slice(0, 2).join('/')} à ${it.scheduled_time}` : `le ${it.scheduled_date.split('-').reverse().slice(0, 2).join('/')}`);
export function openAssign(id) {
  assignBack = SH.mode === 'editor';
  S.ui.assignPick = undefined;
  S.ui.assignNote = undefined;
  SH.mode = 'assign';
  SH.shareId = id;
  assignSheet(id);
  showSheet();
  sheet.scrollTop = 0;
}
const assignDone = id => { if (assignBack) openEditor(id); else closeSheet(); queueRender(); persist(); };

Object.assign(ACTS, {
  'assign-open': el => openAssign(el.dataset.id || SH.editingId),
  'assign-back': () => { const id = SH.shareId; if (assignBack) openEditor(id); else closeSheet(); },
  'assign-pick': el => { S.ui.assignNote = document.getElementById('assign-note')?.value; S.ui.assignPick = el.dataset.v || null; assignSheet(SH.shareId); },
  'assign-save': async () => {
    const id = SH.shareId, it = S.items.get(id);
    if (!it || !isMine(it)) return;
    const cur = assigneeOf(it), pick = S.ui.assignPick === undefined ? cur : S.ui.assignPick;
    const note = (document.getElementById('assign-note')?.value || '').trim();
    const meta = { ...(it.meta || {}) };
    // l'ancien partage créé en confiant part avec l'ancienne personne
    if (cur && cur !== pick && meta.assign_share) {
      const s = S.shares.find(x => x.item_id === id && x.user_id === cur);
      if (s) {
        const { error } = await sb.from('shares').delete().eq('id', s.id);
        if (error) { toast('Erreur : ' + error.message); return; }
        S.shares = S.shares.filter(x => x.id !== s.id);
      }
      delete meta.assign_share;
    }
    if (pick) {
      const direct = S.shares.find(x => x.item_id === id && x.user_id === pick);
      if (!direct || direct.role !== 'edit') {
        try { putShare(await addShare(id, S.people[pick]?.email || '', 'edit')); } catch (e) { toast(e.message); return; }
        if (!direct) meta.assign_share = true;
      }
      Object.assign(meta, { assignee: pick, assign_note: note || null });
    } else { delete meta.assignee; delete meta.assign_note; }
    patch(id, { meta });
    assignDone(id);
    toast(pick ? `Confiée à ${firstName(pick)}` : 'Action reprise');
  },
  // Côté de la personne qui reçoit : sortie de « À regarder », reste dans son projet et dans « À faire »
  'assign-seen': el => {
    const seen = new Set(S.prefs.assignSeen || []);
    seen.add(el.dataset.id);
    // on oublie ce qui n'existe plus
    S.prefs.assignSeen = [...seen].filter(x => S.items.has(x));
    savePrefs();
    queueRender();
  }
});

Object.assign(ACTS, {
  'share-pick': async el => {
    const who = S.people[el.dataset.v];
    if (!who) return;
    try {
      const s = await addShare(el.dataset.id, who.email, S.ui.shareRole || 'edit');
      putShare(s);
      refresh();
      toast(`Partagé avec ${personName(s.user_id)}`);
    } catch (e) { toast(e.message); }
  }
});
