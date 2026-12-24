import { CFG, LS_KEY, sb } from '../../core/config.js';
import { esc, sec, fRow, FMT_TIME, plural } from '../../core/util.js';
import { S, savePrefs } from '../../core/store.js';
import { queueRender, render, toast } from '../../core/ui.js';

// ---------------------------------------------------------------------------
// Compte iCloud : connexion et échanges, par la route icloud de la fonction brain.
// Le mot de passe d'app part une fois vers la fonction, qui le garde chiffré. Il n'est jamais gardé ici.
// ---------------------------------------------------------------------------
const KEY = LS_KEY + '.icloud';
// acc : { connected, email, calendars: [{ id, name, color, write }], synced_at, error } ; null tant qu'on ne sait pas
const IC = { uid: null, acc: null, at: 0, busy: false, err: '' };
try { const d = JSON.parse(localStorage.getItem(KEY) || 'null'); if (d) Object.assign(IC, { uid: d.uid, acc: d.acc }); } catch { /* cache illisible */ }

export const account = () => (IC.acc?.connected && S.user && IC.uid === S.user.id ? IC.acc : null);

export async function call(action, data = {}) {
  if (!sb || !S.user) throw new Error('Connexion requise');
  const { data: s } = await sb.auth.getSession();
  let res;
  try {
    res = await fetch(`${CFG.url}/functions/v1/brain/icloud`, {
      method: 'POST', signal: AbortSignal.timeout(60000),
      headers: { 'Content-Type': 'application/json', apikey: CFG.key, Authorization: `Bearer ${s?.session?.access_token || ''}` },
      body: JSON.stringify({ action, ...data })
    });
  } catch { throw new Error('Pas de réseau : rien n’a été changé dans Calendrier'); }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    // fonction pas encore redéployée, ou base en retard
    const old = !out.code && res.status !== 401;
    throw Object.assign(new Error(old ? 'La fonction brain n’est pas à jour (Réglages > Installation)' : out.error || 'iCloud indisponible'), { code: out.code });
  }
  IC.acc = out; IC.uid = S.user.id; IC.at = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify({ uid: IC.uid, acc: IC.acc })); } catch { /* plein */ }
  return out;
}

// Relit iCloud au plus toutes les 5 minutes ; vrai si la copie a pu changer
export async function refresh(force = false) {
  if (IC.busy || (!force && Date.now() - IC.at < 5 * 60000)) return false;
  IC.busy = true; IC.at = Date.now();
  try {
    const known = account() || (await call('status')).connected;
    if (!known) return false;
    await call('sync');
    return true;
  } catch (e) {
    if (e.code === 'auth') await call('status').catch(() => {});
    if (force) throw e;
    return false;
  } finally { IC.busy = false; }
}

// ---------------------------------------------------------------------------
// Page « Calendriers iCloud »
// ---------------------------------------------------------------------------
const step = (n, html) => `<div class="kv ic-step"><b>${n}</b><div>${html}</div></div>`;

export function icloudPage() {
  const a = account();
  if (!a) return `<div class="set-page"><p class="muted pad">Brain lit tes calendriers et y ajoute tes événements.</p>
    <section class="sec">${step(1, 'Ouvre la page Apple, rubrique « Mots de passe pour application ».<br><a class="link" href="https://account.apple.com/account/manage" target="_blank" rel="noopener">Ouvrir account.apple.com</a>')}
      ${step(2, 'Crée un mot de passe et nomme-le « Brain ».')}${step(3, 'Colle-le ici, pas ton mot de passe Apple habituel.')}</section>
    <form data-form="ic-connect"><section class="sec">
      <div class="inline-add"><label for="ic-email">Adresse Apple</label><input type="email" id="ic-email" autocomplete="off" autocapitalize="none" placeholder="nom@icloud.com" required></div>
      <div class="inline-add"><label for="ic-pass">Mot de passe d’app</label><input type="password" id="ic-pass" autocomplete="off" placeholder="abcd-efgh-ijkl-mnop" required></div></section>
      <button class="btn primary block ic-go" type="submit">Connecter</button><p class="err pad" id="ic-err" role="alert">${esc(IC.err)}</p></form>
    <p class="muted small pad">Il est gardé chiffré et s’annule à tout moment sur la page Apple.</p></div>`;
  const can = a.calendars.filter(c => c.write), cur = S.prefs.agCal || can[0]?.id || 'brain';
  return `<div class="set-page">${a.error ? `<p class="err pad">${esc(a.error)} Déconnecte puis reconnecte le compte avec un nouveau mot de passe d’app.</p>` : ''}
    ${sec('Compte', `<div class="kv"><span>${esc(a.email)}</span></div>
      <div class="kv"><span>${plural(a.calendars.length, 'calendrier', 'calendriers')}</span><span class="muted">${a.synced_at ? `relus à ${FMT_TIME.format(new Date(a.synced_at))}` : ''}</span></div>
      ${fRow('Nouvel événement dans', `<select data-change="ic-default" aria-label="Nouvel événement dans"><option value="brain" ${cur === 'brain' ? 'selected' : ''}>Tâche Brain</option>${can.map(c => `<option value="${esc(c.id)}" ${cur === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`)}
      <button class="set-act" data-act="cal-refresh">Relire maintenant</button>
      <button class="set-act danger" data-act="ic-off">Déconnecter</button>`)}
    <p class="muted small pad">Les événements avec des invités et l’heure de toute une série se changent dans Calendrier.</p></div>`;
}

// after : relit la copie des événements une fois le compte connecté ou retiré
export const icloudActs = after => ({
  'ic-default': el => { S.prefs.agCal = el.value; savePrefs(); },
  'ic-off': async () => {
    if (!confirm('Déconnecter iCloud ? Tes événements restent dans Calendrier.')) return;
    try { await call('disconnect'); IC.err = ''; await after(); toast('iCloud déconnecté'); } catch (e) { toast(e.message); }
    render();
  }
});
export const icloudForms = after => ({
  'ic-connect': async f => {
    const btn = f.querySelector('.ic-go'), out = f.querySelector('#ic-err');
    if (btn.disabled) return;
    btn.disabled = true; btn.textContent = 'Connexion…'; out.textContent = '';
    try {
      const a = await call('connect', { email: f.querySelector('#ic-email').value, password: f.querySelector('#ic-pass').value, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
      await after();
      toast(`iCloud connecté, ${plural(a.calendars.length, 'calendrier', 'calendriers')}`);
      queueRender();
    } catch (e) { out.textContent = e.message; btn.disabled = false; btn.textContent = 'Connecter'; }
  }
});
