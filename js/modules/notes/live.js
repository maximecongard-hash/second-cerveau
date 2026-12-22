import { esc } from '../../core/util.js';

// ---------------------------------------------------------------------------
// Mise en forme en direct : un calque coloré sous le champ, au texte transparent.
// Chaque caractère saisi est repris tel quel, et rien ne doit changer sa largeur
// (gras par contour, titres à la même taille, pas d'italique), sinon le curseur se décale.
// ---------------------------------------------------------------------------
const dim = s => `<span class="dim">${s}</span>`;
const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(\[\[[^[\]]+\]\])|(https?:\/\/[^\s<)]+)|(^|\s)(#[\p{L}\d_-]+)/gu;

const inline = s => s.replace(INLINE, (m, code, bold, ital, wiki, url, sp, tag) => {
  if (code) return `<span class="code">${code}</span>`;
  if (bold) return `${dim('**')}<span class="b">${inline(bold.slice(2, -2))}</span>${dim('**')}`;
  if (ital) return `${dim('*')}${inline(ital.slice(1, -1))}${dim('*')}`;
  if (wiki) return `${dim('[[')}<span class="a">${wiki.slice(2, -2)}</span>${dim(']]')}`;
  if (url) return `<span class="a">${url}</span>`;
  return `${sp}<span class="a">${tag}</span>`;
});

function line(s) {
  let m;
  if ((m = s.match(/^(#{1,3}\s+)(.*)$/))) return `${dim(m[1])}<span class="h">${inline(m[2])}</span>`;
  if ((m = s.match(/^(\s*[-*]\s+\[( |x|X)\]\s+)(.*)$/))) return dim(m[1]) + (m[2] === ' ' ? inline(m[3]) : `<s>${inline(m[3])}</s>`);
  if ((m = s.match(/^(\s*(?:[-*]|\d+[.)])\s+)(.*)$/))) return dim(m[1]) + inline(m[2]);
  return inline(s);
}

// le dernier caractère invisible garde la hauteur d'une ligne vide en fin de texte
export const paint = src => esc(src || '').split('\n').map(line).join('\n') + '​';

export const liveField = (body, placeholder, rows = 12) => `<div class="live">
    <div class="live-paint" aria-hidden="true">${paint(body)}</div>
    <textarea class="notes-input" data-f="body" rows="${rows}" placeholder="${placeholder}">${esc(body)}</textarea>
  </div>`;

export function repaint(t) {
  const layer = t?.parentElement?.querySelector('.live-paint');
  if (layer) layer.innerHTML = paint(t.value);
}
