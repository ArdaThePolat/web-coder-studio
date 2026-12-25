// The code tab: a textarea over a coloured copy of its text.
import { $ } from './dom.js';
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const RULES = /(\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|(?<![:"'\w])\/\/[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|(<\/?[A-Za-z][\w.-]*|\/?>)|\b(const|let|var|function|return|if|else|for|while|new|class|extends|import|export|from|true|false|null|undefined|typeof|await|async|switch|case|break|default|of|in)\b|(#[0-9a-fA-F]{3,8}\b|\b\d[\d.]*(?:px|rem|em|%|vh|vw|fr|s|ms|deg)?\b)/g;
const KIND = ['', 'c', 's', 't', 'k', 'n'];
const paint = (code) => {
  let out = '', last = 0;
  for (const m of code.matchAll(RULES)) { const i = m.slice(1).findIndex((x) => x !== undefined) + 1; out += esc(code.slice(last, m.index)) + `<i class="${KIND[i]}">${esc(m[0])}</i>`; last = m.index + m[0].length; }
  return out + esc(code.slice(last)) + '\n';
};
const area = $('code-text'), back = $('code-paint'), nums = $('code-lines');
let free = false, timer, saved = '', on = () => {};
const draw = () => { back.innerHTML = paint(area.value); const n = area.value.split('\n').length; if (nums.dataset.n !== String(n)) { nums.dataset.n = n; nums.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n'); } sync(); };
const sync = () => { back.style.transform = `translate(${-area.scrollLeft}px,${-area.scrollTop}px)`; nums.style.transform = `translateY(${-area.scrollTop}px)`; };
area.addEventListener('scroll', sync);
area.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(draw, area.value.length > 60000 ? 120 : 16); on(area.value !== saved); });
area.addEventListener('keydown', (e) => {
  // Escape, then Tab, leaves the editor: Tab alone writes spaces
  if (e.key === 'Escape') { free = true; return; }
  if (e.key === 'Tab' && !free && !area.readOnly) { e.preventDefault(); document.execCommand('insertText', false, '  '); }
  if (e.key !== 'Shift') free = false;
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $('code-run').click(); }
});
/** While the model writes the page, its code is only shown. */
export const lock = (yes) => { area.readOnly = yes; };
export const changed = (f) => { on = f; };
export const value = () => area.value;
export const dirty = () => area.value !== saved;
export function set(code, follow) { saved = code; area.value = code; draw(); on(false); if (follow) area.scrollTop = area.scrollHeight; }
export function goto(line) {
  const lines = area.value.split('\n'), from = lines.slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0);
  area.focus(); area.setSelectionRange(from, from + (lines[line - 1]?.length || 0));
  area.scrollTop = Math.max(0, (line - 8) * 18); sync();
}
