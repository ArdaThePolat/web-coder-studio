// The studio: a conversation on the left, the page and its versions on the right.
import { $, h, fill, toast, ago, clock } from './dom.js';
import { engine, complete, turn, health } from './model.js';
import * as store from './store.js';
import { ask as tell, native, setting } from './store.js';
import { extractHtml, titleOf, components, component, draft, compile, findScript, palette, recolour, repair, culprit, dropOwnParts, rowsFor, sizeIcons } from './page.js';
import * as P from './prompt.js';
import { parseTable, describe, decode } from './data.js';
import * as web from './web.js';
import * as viewer from './viewer.js';
import * as code from './code.js';
import * as hand from './edit.js';
import { STARTERS, sampleData, ideas } from './starters.js';

// job: the request the model is on, for job.project, which need not be the page on screen. queue: the ones after it.
const S = { project: null, projects: [], job: null, queue: [], paused: false, mode: 'build', target: null, chosen: null, tab: 'preview', problems: [], broken: null };
const uid = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
const blank = () => ({ id: uid(), title: '', created: Date.now(), updated: Date.now(), messages: [], versions: [], current: -1, data: {} });
const page = (p = S.project) => p.versions[p.current]?.html || '';
/** The model is working on the page on screen. */
const working = () => S.job?.project === S.project;
const opt = { get temperature() { return setting.get('temperature', 0.7); }, get thinking() { return setting.get('thinking', true); }, get style() { return setting.get('style', ''); } };

// ---------------------------------------------------------------- projects

const saving = new Map();
function save(now, p = S.project) {
  const empty = !p.messages.length && !p.versions.length && !Object.keys(p.data).length && !p.photos?.length && S.job?.project !== p && !S.queue.some((q) => q.project === p);
  if (empty && !S.projects.includes(p)) return;
  p.updated = Date.now();
  // what was taken out of a page that holds nothing else is not left behind on the disk
  if (empty) S.projects = S.projects.filter((x) => x !== p); else if (!S.projects.includes(p)) S.projects.unshift(p);
  if (p === S.project) setting.set('last', p.id);
  clearTimeout(saving.get(p.id)?.[0]); saving.delete(p.id);
  const write = () => { saving.delete(p.id); return (empty ? store.remove(p) : store.put(p)).catch((e) => toast('This page could not be saved: ' + (e.message || e), true)); };
  if (now) return write();
  saving.set(p.id, Object.assign([setTimeout(write, 400)], { write }));
}
/** Write what is still waiting to be written: the window is closing. */
let closing = false;
const flush = () => { closing = true; try { settle(); } catch { /* closing goes on */ } setting.set('showing', ''); return Promise.all([...saving.values()].map((x) => { clearTimeout(x[0]); return x.write(); })); };
/** Code typed in the Code tab and not run yet becomes a version, so that nothing replaces it unseen. */
const settle = () => { commitTyped(); if (code.dirty() && !working()) runCode(); };
function openProject(p) {
  settle();
  editing(false); S.project = p; S.target = S.plot = null; S.problems = []; S.broken = null;
  viewer.clear(); setting.set('last', p.id);
  setMode('build'); drawAll(); showPage(false);
  if (working() && S.job.it.kind === 'new') { cover('writing'); if (S.job.draft && !viewer.show(S.job.draft, p, { quiet: true }).error) cover('draft'); }
  $('ask').focus();
}
function drawProjects() {
  const list = S.projects.toSorted((a, b) => b.updated - a.updated);
  const name = S.projects.includes(S.project) && h('label', { class: 'name' }, h('span', { class: 'soft' }, 'Name'), h('input', { type: 'text', value: S.project.title, 'aria-label': 'Name of this page', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); closePops(); } }, onchange: (e) => rename(e.target.value) }));
  fill($('projects'), name, list.length ? list.map((p) => h('div', { class: 'item' + (p === S.project ? ' on' : '') },
    h('button', { onclick: () => { closePops(); openProject(p); } }, h('b', null, p.title || 'Untitled page'), h('small', null, S.job?.project === p ? 'Being written now' : S.queue.some((q) => q.project === p) ? 'Waiting for its turn' : `${ago(p.updated)}, ${p.versions.length} version${p.versions.length === 1 ? '' : 's'}`)),
    h('button', { title: native ? 'Move to the Trash' : 'Delete', 'aria-label': 'Delete ' + (p.title || 'Untitled page'), onclick: (e) => removeProject(p, e.currentTarget) }, '×'))) : h('p', { class: 'soft', style: 'margin:8px 10px' }, 'Pages you make are kept here.'));
}
/** A name given by hand stays; an emptied one goes back to the page's own title. */
function rename(to) {
  const p = S.project; p.named = !!to.trim(); p.title = to.trim() || titleOf(page()) || p.title;
  save(); drawTitle();
}
async function removeProject(p, button) {
  if (S.job?.project === p) return toast('Stop the page being written first.');
  if (button.textContent === '×') { button.textContent = 'Delete?'; setTimeout(() => { button.textContent = '×'; }, 2500); return; }
  clearTimeout(saving.get(p.id)?.[0]); saving.delete(p.id); S.queue = S.queue.filter((q) => q.project !== p);
  try { await store.remove(p); } catch (e) { return toast(String(e.message || e), true); }
  S.projects = S.projects.filter((x) => x !== p);
  if (p === S.project) openProject(blank());
  drawProjects();
}

// ---------------------------------------------------------------- the page

let alive;
function showPage(keep = true) {
  const html = page();
  S.problems = []; S.broken = null;
  drawProblems(); drawVersions();
  code.set(html);
  $('export').disabled = !html;
  // the panel stays open with what is being written, until its part is found on the new page
  if (S.editing && S.target && $('note-text').value.trim() && !$('note').hidden) { const mine = writing = { target: S.target }; setTimeout(() => { if (writing === mine) { writing = null; drawNote(); } }, 6000); }
  S.chosen = null; S.spot = null; drawHand(); drawNote();
  if (!html) { viewer.clear(); if (!working()) cover('empty'); return; }
  if (S.held === S.project.id) { viewer.clear(); return cover('held'); }
  // a page can keep the whole window from answering. One that did is not opened by itself the next time
  if (!closing) setting.set('showing', S.project.id);
  clearTimeout(alive); alive = setTimeout(() => setting.set('showing', ''), 4000);
  const out = viewer.show(html, S.project, { keep });
  if (out.error) { viewer.clear(); S.broken = out.error; cover('broken'); } else cover('');
}
function cover(kind) {
  const c = $('cover'); c.className = '';
  if (kind === 'empty') fill(c, h('div', null, h('p', null, 'The page appears here.')));
  else if (kind === 'writing') fill(c, h('div', null, h('div', { class: 'shimmer', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')), h('p', { id: 'cover-text' }, 'Planning the page'), h('p', { id: 'cover-time' })));
  else if (kind === 'draft') { c.className = 'over'; fill(c, h('span', { id: 'cover-text' }, 'Draft')); }
  else if (kind === 'held') fill(c, h('div', null, h('p', null, 'The studio stopped while this page was open, so it was not opened again by itself.'), h('div', { class: 'made', style: 'justify-content:center' }, h('button', { onclick: () => { S.held = ''; showPage(); } }, 'Show it'), h('button', { onclick: () => setTab('code') }, 'Look at its code'))));
  else if (kind === 'broken') {
    const { line, message } = S.broken, lines = page().split('\n'), from = Math.max(0, line - 4);
    fill(c, h('div', null, h('p', { class: 'oops' }, `The code has a mistake on line ${line}: ${message}`),
      h('pre', null, lines.slice(from, line + 2).map((l, i) => h(from + i + 1 === line ? 'mark' : 'span', null, `${String(from + i + 1).padStart(5)}  ${l}\n`))),
      h('div', { class: 'made', style: 'justify-content:center' }, h('button', { onclick: fix }, 'Ask the model to fix it'), h('button', { onclick: () => { setTab('code'); code.goto(line); } }, 'Fix it in the code'))));
  } else fill(c);
}
function addVersion(html, label, p = S.project) {
  p.versions.push({ id: uid(), html, label, at: Date.now() });
  // pages are ~60 KB each: keep the last 60 versions
  if (p.versions.length > 60) p.versions.splice(0, p.versions.length - 60);
  p.current = p.versions.length - 1;
  if (!p.named) p.title = titleOf(html) || p.title;
}
function goVersion(i) {
  const to = S.project.versions[i];
  if (working() || !to) return;
  settle(); S.held = ''; const was = page();
  S.project.current = Math.max(0, S.project.versions.indexOf(to)); goAlong(S.project, was, page(), false); S.target = null; save(); drawChips(); showPage(); drawMessages(false);
}
function drawVersions() {
  const { versions, current } = S.project;
  $('versions').hidden = !versions.length;
  $('version').textContent = `Version ${current + 1} of ${versions.length}`;
  $('older').disabled = working() || current <= 0; $('newer').disabled = working() || current >= versions.length - 1;
  fill($('version-list'), versions.map((v, i) => h('button', { class: 'item' + (i === current ? ' on' : ''), onclick: () => { closePops(); goVersion(i); } }, h('b', null, `${i + 1}. ${v.label}`), h('small', null, ago(v.at)))).reverse());
}
function drawProblems() {
  const box = $('problems'), list = S.problems;
  box.hidden = !list.length;
  if (!list.length) return;
  const bad = list.some((p) => p.bad);
  fill(box, h('ul', null, list.slice(-6).map((p) => h('li', { class: p.bad ? 'bad' : 'soft' }, p.text, p.times > 1 ? ` (${p.times} times)` : ''))),
    bad && h('button', { onclick: fix, disabled: working() }, 'Fix it'), h('button', { 'aria-label': 'Hide problems', onclick: () => { S.problems = []; drawProblems(); } }, 'Hide'));
}
function problem(text, bad, at) {
  const same = S.problems.find((p) => p.text === text);
  if (same) same.times++; else S.problems.push({ text, bad, at, times: 1 });
  drawProblems();
}
viewer.listen((m) => {
  if (m.studio === 'error') problem(m.at ? `${m.message} (in ${m.at})` : m.message, true, m.at);
  else if (m.studio === 'missing' && m.what === 'img') problem(`A picture did not load${/^https?:\/\/([^/]+)/.test(m.url) ? ' from ' + new URL(m.url).host : ''}. Press Edit and click it to put in one of yours, or delete it.`, false);
  else if (m.studio === 'missing' && m.what === 'script') problem(`A script did not load: ${m.url}`, true);
  else if (m.studio === 'blocked') problem(`The page wanted to connect to ${/^https?:\/\/([^/]+)/.exec(m.url)?.[1] || 'another place'}. The viewer does not allow that; an exported page does.`, false);
  else if (m.studio === 'size' && m.over > 8) problem(`The page is ${m.over} px wider than this screen, so it scrolls sideways.`, false);
  else if (['link', 'print'].includes(m.studio) && !((navigator.userActivation?.isActive ?? true) && document.activeElement?.tagName === 'IFRAME')) { /* only a click in the page may open something, not the page by itself */ }
  else if (m.studio === 'link') { toast('Opening ' + new URL(m.url).host); native ? tell('link', { text: m.url }) : window.open(m.url, '_blank', 'noopener'); }
  else if (m.studio === 'print') doExport('pdf');
  else if (m.studio === 'unpick') editing(false);
  else if (m.studio === 'typed' && !S.editing && !working() && performance.now() - left < 1000 && m.id !== kept) { typed = m; commitTyped(true); }       // the last letters, on their way while Done was pressed
  else if (!S.editing) { /* the rest only counts while the page is being changed by hand */ }
  else if (m.studio === 'hold') held = byHand();
  else if (/^(?:sized|dropped|typed|typing|key|nudge)$/.test(m.studio) && !byHand() && !(held && /^(?:sized|dropped)$/.test(m.studio))) { /* nobody touched anything: the page made this up */ }
  else if (m.studio === 'spot') { S.spot = m.none ? null : m; placeNote(); }
  else if (m.studio === 'key' && m.key === 'write') { const t = $('note-text'); if (document.activeElement !== t) letters = 0;
    // the few letters typed until the panel has the keyboard; a page that writes more than that made them up
    if (!$('note').hidden && ++letters <= 8) { t.focus(); t.value = (t.value + String(m.letter).slice(0, 2)).trimStart(); growNote(); } }
  else if (working() && m.studio !== 'picked') toast('The model is changing this page. You can already say what comes next.');
  else if (m.studio === 'picked' && !m.quiet && !byHand()) { /* nobody clicked */ }
  else if (m.studio === 'picked') {
    S.chosen = m.none ? null : m;
    S.target = m.component && component(page(), m.component) ? aimAt(m) : null;
    viewer.chosen(S.chosen); setMode('build'); drawChips(); drawHand(); drawNote();
  } else if (m.studio === 'typing') typed = m.none ? null : m;
  else if (m.studio === 'typed') { if (m.id !== kept) { typed = m; commitTyped(); } }
  else if (m.studio === 'sized') { held = false; if (+m.s === S.chosen?.s) look(m); }
  else if (m.studio === 'nudge') nudged(m);
  else if (m.studio === 'over') { const r = tryMove(m); viewer.can({ id: m.id, ok: !r.error, why: r.error }); }
  else if (m.studio === 'dropped') { held = false; S.chosen = S.chosen && { ...S.chosen, s: m.s }; applyEdit(() => tryMove(m), false); }
  else if (m.studio === 'nowhere') toast(String(m.why || 'Drop it beside another part: a line shows where it goes. With ⌥ held it moves freely.').slice(0, 200));
  else if (m.studio === 'notext') toast('There is no text of its own here. Double-click the words themselves.');
  else if (m.studio === 'empty') toast('To take it away, choose it and press Delete.');
  else if (m.studio === 'key') ({ delete: () => act('remove'), duplicate: () => act('duplicate'), up: () => act('move', { by: -1 }), down: () => act('move', { by: 1 }), undo, redo })[m.key]?.();
});

// ---------------------------------------------------------------- changing it by hand

let typed = null, kept = 0, left = 0;      // words being typed over, and the last ones that were kept
/** Keep the words being typed: whatever is pressed next works on the page with them in it. */
function commitTyped(late) {
  commitNudge(); const m = typed; typed = null;
  if (!m || !(S.editing || late) || !m.now || m.now === m.was) return;
  kept = m.id;
  applyEdit((c) => {
    const out = hand.setText(c, window.Babel, { start: m.s, was: String(m.was), now: String(m.now), nth: m.nth, of: m.of });
    // words that come from a list above the chosen part move it along
    if (S.chosen && !out.error) { let i = 0; while (i < c.length && c[i] === out.code[i]) i++; if (i < S.chosen.s) out.start = S.chosen.s + out.code.length - c.length; }
    return out;
  });
}
/** What a request about the chosen part goes with: enough to find the part again after other changes. */
function aimAt(m) {
  // the page says which part; what is known about it comes from the source
  const s = findScript(page()), at = +m.s, own = s && hand.snippet(s.code, window.Babel, at), n = Math.min(999, Math.max(1, Math.trunc(+m.of) || 1)), nth = Math.min(n - 1, Math.max(0, Math.trunc(+m.nth) || 0));
  return { name: String(m.component), s: at, jsx: own?.jsx, nth, words: !!m.words, chart: own && /^(?:DataChart$|\w+By[A-Z])/.test(own.tag) ? String(m.chart || '') : '', tag: String(m.tag), classes: [], text: String(m.text || ''), entry: n > 1 ? { n, src: hand.entryOf(s.code, window.Babel, { start: at, nth, of: n }) } : null };
}
const nameOf = (t) => say(t.name) + (t.tag ? (t.chart ? ' chart' : NAMES[t.tag] ? ' ' + NAMES[t.tag] : '') : '');
const tryMove = (m) => { const s = findScript(page()); try { return hand.moveTo(s.code, window.Babel, { start: +m.s, section: String(m.section), nth: +m.nth, of: +m.of, to: { start: +m.to.s, section: String(m.to.section), nth: +m.to.nth, of: +m.to.of }, side: m.side === 'after' ? 'after' : 'before' }); } catch (e) { return { error: 'It cannot go there.' }; } };
/** Whether the person has just clicked or typed: a page cannot pretend that. */
const byHand = () => navigator.userActivation?.isActive ?? true;
let held = false, nudge = null, letters = 0;
/** The arrow keys: one edit for a run of them, and never lost to whatever is done next. */
function nudged(m) {
  if (nudge && nudge.s !== +m.s) { const was = findScript(page()).code; commitNudge(); m = { ...m, s: hand.follow(was, findScript(page()).code, +m.s) }; }
  clearTimeout(nudge?.timer); nudge = { s: +m.s, translate: String(m.translate), timer: setTimeout(commitNudge, 450) };
}
function commitNudge() { const n = nudge; nudge = null; if (!n) return; clearTimeout(n.timer); if (S.editing && !working()) look({ s: n.s, style: { translate: n.translate } }); }
/** Sizes and places the mouse tried out. The page says them, so only plain values count. */
const LOOKS = { width: /^\d{1,4}px$/, maxWidth: /^100%$/, height: /^(?:\d{1,4}px|auto)$/, minHeight: /^\d{1,4}px$/, fontSize: /^\d{1,3}(?:\.\d)?px$/, aspectRatio: /^\d{1,4} \/ \d{1,4}$/, flex: /^0 0 auto$/, translate: /^-?\d{1,4}px -?\d{1,4}px$/ };
function look({ s, style = {}, height }) {
  s = +s;
  const plain = Object.fromEntries(Object.entries(style).filter(([k, v]) => LOOKS[k]?.test(v)));
  if (/^\d{2,3}$/.test(height || '') && !/^(?:DataChart$|\w+By[A-Z])/.test(hand.snippet(findScript(page())?.code || '', window.Babel, s)?.tag || '')) return;
  if (/^\d{2,3}$/.test(height || '')) { if (S.chosen?.chart) S.chosen.chart = S.chosen.chart.split(' ')[0] + ' ' + height; applyEdit((c) => hand.setAttribute(c, window.Babel, { start: s, name: 'height', value: height })); }
  else if (Object.keys(plain).length) { if (plain.translate === '0px 0px') plain.translate = null; if (S.chosen && plain.fontSize) S.chosen.style.fontSize = parseFloat(plain.fontSize); applyEdit((c) => hand.setStyle(c, window.Babel, { start: s, style: plain })); }
}
// ---- the panel beside the chosen part
let writing = null;      // { target }: a request being written while the page is drawn anew under it
const drafts = new Map(), keyOf = (p, t) => `${p.id} ${t.name} ${t.s} ${t.nth || 0}`;       // words not sent yet, by the part they are about
const growNote = () => { const t = $('note-text'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 110) + 'px'; placeNote(); };
function drawNote() {
  const t = S.editing && S.tab === 'preview' && S.chosen && S.target, box = $('note'), was = box.dataset.for, now = t ? keyOf(S.project, t) : '';
  if (!t && writing && S.editing && S.tab === 'preview') return;
  box.dataset.for = now;
  if (was !== now && !(now && writing && keyOf(S.project, writing.target) === now)) { $('note-text').value = (now && drafts.get(now)?.text) || ''; $('note-one').firstElementChild.checked = !!t && !!t.entry?.src; }
  writing = null;
  box.hidden = !t; if (!t) return;
  $('note-what').textContent = nameOf(t) + (t.text && !t.chart ? `: ${t.text.slice(0, 60)}` : '');
  $('note-text').placeholder = /^(?:h\d|p|span|a|button|li|strong|em|small)$/.test(t.tag) ? 'Change the colour of this to green' : 'What should be different here?';
  $('note-one').hidden = !t.entry; if (t.entry) { $('note-one').lastElementChild.textContent = t.entry.src ? `Only this one of ${t.entry.n} alike` : `All ${t.entry.n} alike change together`; $('note-one').firstElementChild.disabled = !t.entry.src; $('note-one').firstElementChild.hidden = !t.entry.src; }
  growNote();
}
/** Below the part, or above it, or over its lower edge when it fills the view; always inside the viewer. */
function placeNote() {
  const box = $('note'), p = S.spot && viewer.spot(S.spot); if (box.hidden) return;
  const busy = document.activeElement === $('note-text');       // hidden, it would lose the keyboard
  if (!p) { if (!writing && !busy) box.style.visibility = 'hidden'; return; }
  const w = box.offsetWidth, h = box.offsetHeight, below = p.y + p.h + 14, above = p.y - h - 30, right = p.x + p.w + 16, left = p.x - w - 16, side = right + w < p.W - 8 ? right : left > 8 ? left : 0;
  const y = side ? Math.min(p.y, p.H - h - 60) : below + h < p.H - 8 ? below : above > 8 ? above : Math.min(p.H - h - 60, Math.max(8, p.y + p.h - h - 14)), x = side || p.x + p.w - w;
  Object.assign(box.style, { visibility: !busy && (p.y + p.h < -20 || p.y > p.H + 20) ? 'hidden' : 'visible', left: Math.max(8, Math.min(x, p.W - w - 8)) + 'px', top: Math.max(8, y) + 'px' });
}
$('note').addEventListener('submit', (e) => {
  e.preventDefault(); const text = $('note-text').value.trim(), t = (S.chosen && S.target) || writing?.target; if (!text || !t) return;
  if (!ready()) return;
  drafts.delete(keyOf(S.project, t)); $('note-text').value = ''; growNote();
  submit(text, { mode: 'build', target: t, plot: null, stay: true });
});
$('note-text').addEventListener('input', () => { const t = (S.chosen && S.target) || writing?.target, text = $('note-text').value; if (t) text.trim() ? drafts.set(keyOf(S.project, t), { project: S.project, target: t, text }) : drafts.delete(keyOf(S.project, t)); growNote(); });
// it goes where its part goes, also while the page is slid or zoomed
$('pan').addEventListener('scroll', () => placeNote(), { passive: true }); new ResizeObserver(() => placeNote()).observe($('room'));
$('note-text').addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('note').requestSubmit(); } else if (e.key === 'Escape') { e.stopPropagation(); viewer.say('focus'); } });

function editing(on) {
  if (!on) { commitTyped(); if (S.editing) left = performance.now(); }
  if (on && (!page() || S.broken || (working() && S.job.it.kind === 'new'))) return toast('There is no finished page to change yet.');
  if (on) settle();
  S.editing = on; S.chosen = null; if (!on) S.target = null;
  $('pick').setAttribute('aria-pressed', on); viewer.edit(on, working()); drawHand(); drawChips(); drawNote();
  if (on) setTab('preview');
}
/** Hand edits of one sitting are one version, with an undo of their own. */
const sitting = { id: '', past: [], next: [] };
function keep(html, label = 'Edited by hand', inPlace = true) {
  const p = S.project, v = p.versions[p.current];
  if (html === v.html || working()) return false;
  goAlong(p, v.html, html, inPlace);
  if (v.id === sitting.id && p.current === p.versions.length - 1) { sitting.past.push(v.html); v.html = html; v.at = Date.now(); } else { const was = v.html; addVersion(html, label); Object.assign(sitting, { id: p.versions[p.current].id, past: [was] }); }
  sitting.next = []; save(); drawVersions(); drawMessages(false);
  return true;
}
/** Whether this version is the one being changed by hand: an older one is left as it was. */
const inHand = (v) => v.id === sitting.id && v === S.project.versions.at(-1);
function undo() {
  if (working()) return;
  settle(); const v = S.project.versions[S.project.current]; if (!v || working()) return;
  if (!inHand(v) || !sitting.past.length) return S.project.current > 0 ? (goVersion(S.project.current - 1), toast('Back to version ' + (S.project.current + 1))) : toast('Nothing to undo');
  const was = v.html; sitting.next.push(was); v.html = sitting.past.pop(); goAlong(S.project, was, v.html, false); save(); redraw();
}
function redo() {
  if (working()) return;
  settle(); const v = S.project.versions[S.project.current]; if (!v || working()) return;
  if (!inHand(v) || !sitting.next.length) return goVersion(S.project.current + 1);
  const was = v.html; sitting.past.push(was); v.html = sitting.next.pop(); goAlong(S.project, was, v.html, false); save(); redraw();
}
/** Draw the page again from its source, with the same part still chosen. */
function redraw(start, nth) {
  const was = S.chosen; showPage();
  if (was && S.editing) { S.chosen = { ...was, s: start ?? was.s, nth: nth ?? was.nth }; viewer.chosen(S.chosen); drawHand(); }
}
/** Apply one of edit.js's changes to the page's code. */
function applyEdit(f, inPlace = true) {
  if (working()) return toast('The model is changing this page. You can already say what comes next.');
  const html = page(), s = findScript(html); if (!s) return toast('This page cannot be changed by hand. Use the Code tab.');
  let out; try { out = f(s.code); } catch (e) { out = { error: 'This part could not be changed: ' + e.message }; }
  const next = !out.error && html.slice(0, s.from) + out.code + html.slice(s.to);
  if (!out.error && compile(findScript(next).code, window.Babel).error) out = { error: 'That would break the page, so nothing was changed.' };
  if (out.error) { toast(out.error, true); return redraw(); }
  if (keep(next, undefined, inPlace)) redraw(out.start, out.nth);
}
const act = (what, more = {}) => { if (working()) return applyEdit(); commitTyped(); const c = S.chosen; if (!c) return; if (what === 'remove') S.chosen = null; applyEdit((code) => hand[what](code, window.Babel, { start: c.s, section: c.component, nth: c.nth, of: c.of, ...more }), false); if (what === 'remove') toast('Removed. ⌘Z brings it back'); };
const restyle = (style) => { if (working()) return applyEdit(); commitTyped(); if (S.chosen) { Object.assign(S.chosen.style, style.fontSize ? { fontSize: parseFloat(style.fontSize) } : {}); applyEdit((code) => hand.setStyle(code, window.Babel, { start: S.chosen.s, style })); } };
const hexOf = (css) => { const m = /rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)(?:[,/ ]+([\d.]+))?/.exec(css || ''); return m && m[4] !== '0' ? '#' + [m[1], m[2], m[3]].map((n) => (+n).toString(16).padStart(2, '0')).join('') : '#ffffff'; };
const NAMES = { h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', p: 'text', span: 'text', small: 'text', strong: 'text', em: 'text', a: 'link', button: 'button', img: 'picture', li: 'item', ul: 'list', ol: 'list', table: 'table', td: 'cell', th: 'cell', svg: 'drawing', input: 'field', label: 'label' };
/** Three lines of text, set left, centred or right. */
function lines(to) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('width', 15); s.setAttribute('height', 13); s.innerHTML = [15, 9, 12].map((w, i) => `<rect x="${to === 'left' ? 0 : to === 'right' ? 15 - w : (15 - w) / 2}" y="${i * 5}" width="${w}" height="2" fill="currentColor"/>`).join(''); return s; }
/** The bar above the page with what can be done to the chosen part. */
function drawHand() {
  const box = $('hand'), c = S.chosen; box.hidden = !S.editing || S.tab !== 'preview';
  if (box.hidden) return;
  if (!c) return void fill(box, h('span', { class: 'soft' }, 'Click a part to change it, drag to move it, double-click words to type.'), h('button', { onclick: undo, title: 'Undo (⌘Z)' }, 'Undo'), h('button', { class: 'go', onclick: () => editing(false) }, 'Done'));
  if (working()) return void fill(box, h('b', null, nameOf(c.component ? { name: c.component, tag: c.tag, chart: c.chart } : { name: '' })), h('span', { class: 'soft' }, 'The model is changing this page. You can already say what comes next.'), c.up && h('button', { title: 'Choose the part around it', onclick: () => viewer.say('wider') }, 'Wider'), h('button', { class: 'go', onclick: () => editing(false) }, 'Done'));
  const s = findScript(page()), can = s ? hand.about(s.code, window.Babel, c.s, c.component, c.nth, c.of) : {}, st = c.style || {}, size = st.fontSize || 16;
  const b = (text, title, onclick, more = {}) => h('button', { title, 'aria-label': title, onclick, ...more }, text);
  const tint = (label, key, now) => h('label', { class: 'tint', title: label }, label, h('input', { type: 'color', 'aria-label': label, value: hexOf(now), onchange: (e) => restyle({ [key]: e.target.value }) }));
  const next = { left: 'center', center: 'right', right: 'left', start: 'center', justify: 'left' }[st.textAlign] || 'center';
  const set = (name, value) => { commitTyped(); applyEdit((code) => hand.setAttribute(code, window.Babel, { start: S.chosen.s, name, value })); };
  const [type, tall] = (c.chart || '').split(' ');
  fill(box, h('b', null, say(can.whole || c.component || '') + (can.whole ? '' : c.chart ? ' chart' : ` ${NAMES[c.tag] || ''}`)), c.of > 1 && !can.entry && h('span', { class: 'soft', title: 'The page draws them with the same line of its code' }, `all ${c.of} alike`),
    c.chart && [h('select', { 'aria-label': 'Kind of chart', onchange: (e) => { c.chart = `${e.target.value} ${tall}`; set('type', e.target.value); } }, [['bar', 'Bars'], ['line', 'Line'], ['area', 'Area'], ['donut', 'Donut'], ['pie', 'Pie']].map(([v, t]) => h('option', { value: v, ...(v === type ? { selected: true } : {}) }, t))),
      b('Lower', 'Make the chart lower', () => { const n = String(Math.max(160, tall - 60)); c.chart = `${type} ${n}`; set('height', n); }), b('Taller', 'Make the chart taller', () => { const n = String(Math.min(900, +tall + 60)); c.chart = `${type} ${n}`; set('height', n); }),
      h('label', { class: 'tint', title: 'Colour' }, 'Colour', h('input', { type: 'color', 'aria-label': 'Colour', value: '#257de0', onchange: (e) => set('colors', e.target.value) }))],
    c.tag === 'img' && b('Replace picture', 'Use a picture of your own', () => $('picture').click()),
    c.words && b('Type', 'Type over the words (Enter)', () => viewer.say('type')),
    c.words && [b('A−', 'Smaller text', () => restyle({ fontSize: Math.max(8, Math.round(size / 1.12)) + 'px' })), b('A+', 'Larger text', () => restyle({ fontSize: Math.round(Math.max(size + 1, size * 1.12)) + 'px' })),
      b('B', 'Bold', () => restyle({ fontWeight: st.bold ? 400 : 700 }), { style: 'font-weight:700', 'aria-pressed': !!st.bold }), b(lines(next), `Align ${next}`, () => restyle({ textAlign: next }))],
    !c.chart && c.tag !== 'img' && tint('Text', 'color', st.color), !c.chart && c.tag !== 'img' && tint('Fill', 'backgroundColor', st.background),
    h('i'), b('↑', 'Move up (⌥↑)', () => act('move', { by: -1 }), { disabled: !can.up }), b('↓', 'Move down (⌥↓)', () => act('move', { by: 1 }), { disabled: !can.down }),
    b('Copy', 'Put a copy after it (⌘D)', () => act('duplicate'), { disabled: !can.move }), b('Delete', can.why || 'Take it away (⌫)', () => act('remove'), { disabled: !can.remove }),
    h('i'), c.up && b('Wider', 'Choose the part around it', () => viewer.say('wider')), b('Ask', 'Say in words what should change here', () => $('note-text').focus()), b('Undo', 'Undo (⌘Z)', undo), h('button', { class: 'go', onclick: () => editing(false) }, 'Done'));
}

/** Ask for a repair, of one section when the error says which one. */
function fix() {
  settle();
  let html = page(), what, name;
  const slip = S.broken && repair(html, window.Babel);
  if (slip) { addVersion(slip.html, 'Put a slip right'); goAlong(S.project, html, slip.html, false); save(); drawAll(); showPage(); if (slip.clean) return; html = page(); }
  if (S.broken) {
    what = `Fix this syntax error: ${S.broken.message}. The line is: ${html.split('\n')[S.broken.line - 1]?.trim()}`;
    const at = html.split('\n').slice(0, S.broken.line).join('\n').length;
    name = components(html).find((n) => { const c = component(html, n); return c && at >= c.from && at <= c.to + 2; });
  } else {
    const p = S.problems.filter((x) => x.bad);
    what = 'Fix this error: ' + p.map((x) => x.text).slice(0, 3).join('; ');
    name = p.find((x) => x.at && component(html, x.at))?.at || p.map((x) => culprit(html, x.text)).find(Boolean);
  }
  submit(what, { mode: 'build', target: name ? { name, tag: '', classes: [], text: '' } : null });
}

/** The page's own palette, to change by hand: seen at once, kept as one version per sitting. */
function drawColours() {
  settle();
  const list = palette(page()), box = $('colour-list');
  if (!list.length) return fill(box, h('p', { class: 'soft', style: 'margin:8px 10px' }, page() ? 'This page does not name its colours. Describe the change instead.' : 'There is no page yet.'));
  const set = {};
  fill(box, list.map(({ name, hex }) => h('label', { class: 'colour' }, h('input', { type: 'color', value: hex, disabled: working(), oninput: (e) => { set[name] = e.target.value; e.target.nextSibling.nextSibling.textContent = e.target.value; viewer.vars({ [name]: e.target.value }); }, onchange: () => keepColours(set) }), h('span', null, name.slice(2).replace(/-/g, ' ')), h('small', { class: 'num' }, hex))));
}
function keepColours(set) {
  if (working()) return;
  const next = recolour(page(), set);
  if (keep(next, 'New colours')) code.set(next);       // the preview shows them already
}

// ---------------------------------------------------------------- asking the model

/** A component's name for people: VisitSection → Visit section. */
const say = (n = '') => { const t = n.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const ready = () => engine.phase === 'ready' || void toast(engine.phase === 'starting' ? 'The model is still loading.' : 'The model is not running yet.');
/** Ask for something: now, or after what the model is doing. */
function submit(text, { project = S.project, mode = S.mode, target = S.target, fresh = false, plot = S.plot, stay = false } = {}) {
  text = text.trim();
  if (!text || !ready()) return;
  if (project === S.project) settle();
  if (target?.entry && target === S.target) target = { ...target, one: $('note-one').firstElementChild.checked && !!target.entry.src };
  const ask = { id: uid(), project, text, mode, target, fresh, plot, web: setting.get('web', false) };
  if (!ask.web && web.links(text).length) toast('Turn on Web to let it read that link.');
  if (stay) settle();
  else if (project === S.project) { editing(false); S.target = S.plot = null; if ($('ask').value.trim() === text) $('ask').value = ''; grow(); drawChips(); }
  // after a stop the others go on waiting: what is asked now comes first
  if (S.job) { S.queue.push(ask); save(false, project); return drawQueue(); }
  run(ask);
}
/** The next request in line. */
function proceed() {
  S.paused = false;
  const ask = !S.job && S.queue.shift(); drawQueue();
  if (ask) run(ask);
}
async function run({ project: p, text, mode, target, fresh, plot, web: online }) {
  if (p === S.project) { settle(); if (!page(p) || fresh || mode === 'ask') editing(false); }
  if (p === S.project && S.tab === 'data' && mode === 'build') setTab('preview');
  const me = { role: 'me', text, about: target ? nameOf(target) : undefined, target, mode, web: online, ...(plot ? { plot } : {}) };
  const it = { role: 'it', mode, steps: [], live: true };
  p.messages.push(me, it);
  if (!p.named && !page(p)) p.title = text.slice(0, 60);
  const job = S.job = { project: p, stop: new AbortController(), it, drafts: 0, shownAt: 0 };
  // a section that is gone by now is looked for again
  if (target && !component(page(p), target.name)) target = null;
  if (working()) { drawAll(); if (S.editing) viewer.edit(true, true); }
  save(true, p); busy(true);
  try {
    if (mode === 'ask') await answer(job, me);
    else if (!page(p) || fresh) await write(job, me);
    else await change(job, me, target);
  } catch (e) { if (e instanceof Stopped) it.note = mode === 'ask' ? 'Stopped.' : 'Stopped. The page is as it was.'; else { it.error = e.message; console.error(e); } }
  const stopped = job.stop.signal.aborted;
  const next = p === S.project && S.editing && S.chosen && S.target?.jsx ? { ...S.target, nth: S.chosen.nth } : null;       // chosen meanwhile
  it.live = false; it.looking = ''; S.job = null; delete p.unfinished; S.held = '';
  save(true, p); if (p === S.project) viewer.asking(false);
  const here = p === S.project;
  if (here) { $('said').textContent = it.error || (mode === 'ask' ? 'Answered' : `Version ${p.current + 1} is ready`); drawAll(); if (mode === 'build') { showPage(it.kind !== 'new'); if (it.version && ['part', 'add'].includes(it.kind)) viewer.flash(it.steps[0]); if (S.editing) chooseAgain(next, job); } } else toast(`${p.title || 'The page'} is ${it.error ? 'not finished: ' + it.error : 'ready'}`, !!it.error);
  // after a stop or a failure the person decides whether the rest still makes sense
  if (stopped || it.error) S.paused = S.queue.length > 0; else if (S.queue.length && !S.paused) return proceed();
  busy(false); drawQueue();
}
/** What waits for the model, above the composer: to be changed, moved forward or taken out. */
function drawQueue() {
  const box = $('queue'), other = S.job && !working() && S.job.project;
  box.hidden = !other && !S.queue.length;
  fill(box, other && h('div', { class: 'busy' }, h('span', null, `Writing “${other.title || 'a page'}”`), h('button', { type: 'button', onclick: () => openProject(other) }, 'Show'), h('button', { type: 'button', onclick: () => S.job?.stop.abort() }, 'Stop')),
    S.paused && S.queue.length > 0 && h('div', { class: 'busy' }, h('span', null, 'The next requests are waiting.'), h('button', { type: 'button', class: 'go', onclick: proceed }, 'Go on')),
    S.queue.map((q, i) => h('div', { class: 'wait' }, h('span', { class: 'num soft' }, i + 1), h('button', { type: 'button', class: 'words', title: 'Change this request', onclick: () => { if (q.project !== S.project) openProject(q.project); drop(q); setMode(q.mode); S.target = q.target; S.plot = q.plot; $('ask').value = q.text; grow(); drawChips(); $('ask').focus(); } }, q.text, q.project !== S.project && h('span', { class: 'soft' }, ', on “' + (q.project.title || 'New page').slice(0, 30) + '”')),
      i > 0 && h('button', { type: 'button', 'aria-label': 'Do this one sooner', title: 'Do this one sooner', onclick: () => { [S.queue[i - 1], S.queue[i]] = [S.queue[i], S.queue[i - 1]]; drawQueue(); } }, '↑'), h('button', { type: 'button', 'aria-label': 'Take it out', title: 'Take it out', onclick: () => drop(q) }, '×'))));
  drawSend();
}
function drop(q) { S.queue = S.queue.filter((x) => x !== q); if (!S.queue.length) S.paused = false; drawQueue(); }
/** One continuation, with its time and tokens added to the reply being made. */
async function call(job, prompt, { on, before = '', ...more } = {}) {
  const it = job.it, tokens = it.tokens || 0, seconds = it.seconds || 0;
  const add = (o) => { it.tokens = tokens + o.tokens; it.seconds = seconds + o.seconds; if (o.speed) it.speed = o.speed; it.reading = o.raw ? undefined : o.reading; };
  const out = await complete({ prompt, temperature: opt.temperature, signal: job.stop.signal, ...more, on: (o) => { add(o); on?.(before + o.raw); live(); } });
  add(out); it.reading = undefined; out.text = before + out.raw;
  if (out.error) throw new Error(out.error);
  if (out.finish === 'stopped') throw new Stopped();
  return out;
}
class Stopped extends Error {}
/** Whether the text has begun to repeat itself: its last lines for the fifth time. */
const circles = (raw) => raw.length > 4000 && raw.length % 50 < 8 && raw.split(raw.slice(-260)).length > 5;

/**
 * The way to a small, exact answer: a plan of limited length that starts with `lead`, then each of
 * `parts` in turn, a code block whose first words are given: { open, first, limit }, or a function of
 * the texts so far that returns one. Resolves to the texts, or null when one did not end.
 */
async function steps(job, [system, user], lead, parts, temperature = 0.2) {
  const it = job.it, longer = opt.thinking && setting.get('thinkEdits', false);
  let prompt = `${turn(system, user)}<think>\n${lead}`;
  const plan = await call(job, prompt, { stop: longer ? ['</think>'] : ['</think>', '\n\n'], limit: longer ? 1200 : 130, temperature, on: (t) => { it.think = lead + t; } });
  prompt += plan.text.trim() + '\n</think>\n\n';
  const got = [];
  for (const part of parts) {
    const { open, first = '', limit, stop = ['\n```'] } = typeof part === 'function' ? part(got) : part;
    prompt += open + first;
    const out = await call(job, prompt, { before: first, stop, limit, temperature });
    if (out.finish === 'length') return null;
    prompt += out.raw; got.push(out.text);
  }
  return got;
}
const CSS_PART = { open: '\n```\n\nCSS rules for it:\n```css\n', limit: 1600 };

const NOTHING = { text: '', lead: '', decided: '', photos: [] };
/** With the Web switch on: ask the model what it needs, fetch it, and keep a record in the chat. */
async function research(job, me) {
  const it = job.it, p = job.project, links = web.links(me.text);
  if (!me.web) return NOTHING;
  it.looking = 'Deciding what to look up'; live();
  const ask = web.plan(me.text, !page(p) && me.mode === 'build');
  const start = `${turn(ask.system, ask.user)}<think>\nWhat must be looked up for this? `;
  const thought = await call(job, start, { stop: ['</think>'], limit: 100, temperature: 0.3 });
  const out = await call(job, start + thought.text.trim() + '\n</think>\n\n', { limit: 120, temperature: 0, grammar: ask.grammar });
  const plan = web.parsePlan(out.text);
  if (me.mode === 'ask') plan.photos = [];
  it.looking = 'Looking up ' + ([...links.map((u) => new URL(u).host), ...plan.facts, ...plan.photos.map((x) => 'photos of ' + x)].join(', ') || 'nothing'); live();
  const began = performance.now(), found = await web.lookUp({ ...plan, links, name: web.subject(me.text) || web.subject(p.messages[0]?.text || ''), request: me.text });
  it.seconds += (performance.now() - began) / 1000; it.looking = '';
  it.web = { sources: found.sources.map(({ title, url }) => ({ title, url })), photos: found.photos.map(({ title, page }) => ({ title, url: page })), failed: found.failed };
  live();
  const kept = p.photos || [], from = kept.length;
  if (found.photos.length) p.photos = [...kept, ...found.photos];
  if (me.mode === 'build' && found.sources.length) it.note = 'Check hours, prices and dates before you share this: the model sometimes adds details its sources do not have.';
  return { text: web.webPrompt(found, from), lead: web.lead(found, from), decided: web.decided(found, from), from, photos: found.photos.map((x, i) => ({ ...x, n: from + i + 1 })) };
}

/** A whole new page, shown section by section as it is written. */
async function write(job, me) {
  const it = job.it; it.kind = 'new';
  if (working()) cover('writing');
  const extra = withOwn(job.project, await research(job, me)); job.known = extra.text;
  const charts = setting.get('charts', true), data = job.project.data;
  let prompt = `${turn(...P.brief({ text: [full(me), extra.text].filter(Boolean).join('\n\n'), data, style: opt.style, charts, compact: setting.get('compact', false) }))}<think>\n`;
  if (opt.thinking) {
    const lead = extra.lead + P.lead({ data });
    // most plans end by themselves before 3,000 tokens; one that does not is going round in circles
    const plan = await call(job, prompt + lead, { before: lead, stop: ['</think>'], limit: 3500, on: (t) => { it.think = t; } });
    prompt += plan.text.trim();
    prompt += extra.decided;
    if (Object.keys(data).length) prompt += P.decided({ data });
  }
  // the page is begun for it, or it may go on planning inside the page
  let before = '<!doctype html>\n<html lang="en">\n', last = '';
  prompt += '\n</think>\n\n';
  try {
    if (Object.keys(data).length || extra.photos.length) {
      const top = await call(job, prompt + before, { before, stop: [P.SCRIPT], limit: 18000, done: circles, on: (t) => { last = t; progress(job, t); } });
      before = P.closeTop(top.text) + P.scriptStart(data, extra.photos);
    }
    // a page that computes has more to get wrong than to vary; and without the word svg it uses the charts it is given
    const computed = Object.keys(data).length > 0, how = computed ? { temperature: Math.min(opt.temperature, 0.6), ban: ['svg', ' svg'] } : {};
    let out, from = before.length;
    for (let n = 0; n < 12; n++) {
      const hand = (t) => computed && P.handChart(t, from);
      out = await call(job, prompt + before, { before, ...how, on: (t) => { last = t; progress(job, t); }, limit: 32000, done: (raw) => /<\/html>/i.test(raw) || circles(raw) || hand(before + raw) });
      const chart = hand(out.text);
      if (!chart) break;
      before = out.text.slice(0, chart.at) + chart.body; from = before.length;
    }
    finish(job, withPhotos(out.text, extra), me.text, out.finish);
  } catch (e) {
    if (!(e instanceof Stopped)) it.error = e.message;
    finish(job, last, me.text, 'stopped');
  }
}
/** The person's own pictures come first, and count like photos that were looked up. */
function withOwn(p, extra) {
  const mine = (p.photos || []).map((x, i) => ({ ...x, n: i + 1 })).filter((x) => x.own && !x.off);
  if (!mine.length) return extra;
  const own = { sources: [], photos: mine };
  return { ...extra, text: [extra.text, web.webPrompt(own)].filter(Boolean).join('\n\n'), lead: extra.lead + web.lead(own), decided: web.decided(own) + extra.decided, photos: [...mine, ...extra.photos] };
}
/** The page, with a section of the photos that were looked up when it placed none. */
function withPhotos(text, { photos }) {
  const { html, complete: whole } = extractHtml(text);
  if (!whole || !photos.length || /<Photo\b/.test(html) || photos.some((p) => html.includes(p.url)) || /photo-\d+\.jpg/.test(html)) return text;
  const own = web.photoSection(photos.map((x) => x.n));
  return P.applyAdd(html, own.jsx, own.css, 'Add photographs')?.html || text;
}
function progress(job, text) {
  const { html } = extractHtml(text);
  if (!html) return;
  const it = job.it, names = components(html);
  it.steps = ['Styles', ...names].filter((_, i) => i === 0 || findScript(html));
  if (working() && S.tab === 'code' && !code.dirty() && performance.now() - job.shownAt > 400) { code.set(html, true); job.shownAt = performance.now(); }
  // a new draft each time another section is complete, but not more often than every 3 seconds
  if (names.length <= (job.names || 0) || performance.now() - (job.draftAt || -9e9) < 3000) return;
  const d = draft(html);
  if (!d || d.done || d.sections.length <= job.drafts) return;
  job.names = names.length; job.draftAt = performance.now();
  job.draft = web.placePhotos(d.html, job.project.photos);
  // kept as it grows: closing the window in the middle does not lose the finished sections
  job.project.unfinished = job.draft; save(false, job.project);
  if (!working()) job.drafts = d.sections.length;
  else if (!viewer.show(job.draft, job.project, { quiet: true }).error) { if (!job.drafts) cover('draft'); job.drafts = d.sections.length; }
}
/** Keep what was written: the page, or the sections that were ready when it ended early. */
function finish(job, text, label, how) {
  const it = job.it, { html, complete: whole } = extractHtml(text);
  if (whole) { made(job, html, label); it.steps = components(html).filter((n) => n !== 'App'); return; }
  const d = html && draft(html);
  if (d && !d.done && compile(findScript(d.html).code, window.Babel).js) {
    made(job, d.html, label + ' (unfinished)'); it.steps = d.sections;
    it.note = how === 'stopped' ? 'Stopped. The finished sections were kept.' : 'The model ended before the page did. The finished sections were kept.';
  } else if (how === 'stopped') it.note = it.error ? '' : 'Stopped.';
  else it.error = html ? 'The page ended before any section was finished. Try again, or ask for a smaller page.' : 'The model answered without a page. Try again, or say what kind of page it should be.';
}
function made(job, html, label, exact) {
  const { it, project: p } = job, me = p.messages[p.messages.indexOf(it) - 1];
  html = web.placePhotos(dropOwnParts(html, [...P.partsOf(p.data).names, ...(p.photos?.length ? ['Photo'] : [])], page(p)), p.photos);
  if (!exact) html = sizeIcons(P.spell(html, full(me || { text: '' }), page(p)));
  // a slip of one character is put right here: the model would copy it
  const fixed = compile(findScript(html)?.code || '', window.Babel).error && repair(html, window.Babel);
  if (fixed) { html = fixed.html; if (fixed.clean) it.note = [it.note, 'A small slip in the code was put right.'].filter(Boolean).join(' '); }
  const lost = P.lost(html, full(me || { text: '' }));
  if (lost.length) it.note = [it.note, `${lost.map((w) => `“${w}”`).join(', ')} from your request ${lost.length > 1 ? 'are' : 'is'} not on the page: the model may have written ${lost.length > 1 ? 'them' : 'it'} differently.`].filter(Boolean).join(' ');
  const odd = P.strange(html, page(p), p.data, full(me || { text: '' }) + ' ' + (job.known || ''));
  if (odd.length) it.note = [it.note, `Not in your data or its totals: ${odd.slice(0, 6).join(', ')}${odd.length > 6 ? ' and more' : ''}. Check ${odd.length > 1 ? 'them' : 'it'} before you share this.`].filter(Boolean).join(' ');
  if (Object.keys(p.data).length && !['new', 'chart'].includes(it.kind) && /chart|graph/i.test(me?.text || '') && P.isLooks(me.text)) it.note = [it.note, 'A chart’s kind, size and colour can be set exactly by hand: press Edit and click the chart.'].filter(Boolean).join(' ');
  if (it.kind === 'new') it.note = [it.note, Object.keys(p.data).length ? 'The charts and totals come from your data. Read the sentences around them once: the model wrote those.'
    : job.known ? '' : 'Names, addresses, prices and dates you did not give are made up. Press Edit and double-click to type in yours.' + (/<form\b/.test(html) ? ' The form on it sends nothing yet.' : '')].filter(Boolean).join(' ');
  const was = page(p); addVersion(html, label, p); it.version = p.versions.at(-1).id; goAlong(p, was, html, !!exact);
}

/**
 * Requests that wait, and words not sent yet, are about parts of the page. When its code changes from
 * `a` to `b` they go along. inPlace: only within parts, so places can be counted; after a move or a
 * removal a part is known by its own code. One that cannot be found is lost: its request says so.
 */
function goAlong(p, a, b, inPlace) {
  const Babel = window.Babel, A = findScript(a)?.code, B = findScript(b)?.code; if (!A || !B || A === B) return;
  const trace = (t) => {
    if (!t?.jsx) return t;
    try {
      const to = hand.follow(A, B, t.s), there = to >= 0 && hand.snippet(B, Babel, to);
      let at = there && (there.jsx === t.jsx || (inPlace && there.tag === hand.snippet(A, Babel, t.s)?.tag)) ? to : hand.find(B, Babel, { start: t.s, jsx: t.jsx });
      if (at < 0) return { ...t, lost: true };
      const nth = t.entry?.src ? hand.placeOf(B, Babel, { start: at, of: t.entry.n, entry: t.entry.src, nth: t.nth }) : t.nth;
      return { ...t, s: at, jsx: hand.snippet(B, Babel, at).jsx, nth: nth < 0 && inPlace ? t.nth : nth, lost: nth < 0 && !inPlace };
    } catch { return { ...t, lost: true }; }
  };
  for (const q of S.queue) if (q.project === p) q.target = trace(q.target);
  for (const [key, d] of [...drafts]) if (d.project === p) { drafts.delete(key); d.target = trace(d.target); if (!d.target.lost) drafts.set(keyOf(p, d.target), d); else if (d.text.trim()) handBack(d.text); }
  if (p === S.project && S.target?.jsx) S.target = trace(S.target);
  if (writing) writing = S.target && !S.target.lost ? { target: S.target } : null;
}
/** Words whose part is gone: into the request box, not into nothing. */
function handBack(text) { const box = $('ask'); box.value = [box.value.trim(), text.trim()].filter(Boolean).join('\n'); grow(); drawSend(); toast('The part you were writing about is not there any more. Your words are in the request box.'); }
/** After a change: the part that was chosen meanwhile stays chosen; otherwise the changed one is. */
function chooseAgain(next, job) { viewer.chosen(next && !next.lost ? { s: next.s, nth: next.nth || 0 } : job.spot || null); viewer.edit(true, false); }
/**
 * A request about one chosen part. The model gets that part and gives back that part; only its code
 * is replaced, and its rules hold for it alone. What cannot be done so is not done: the rest of the
 * page is never touched unasked.
 */
async function changePart(job, me, target, wish) {
  const { it, project: p } = job, html = page(p), Babel = window.Babel, s = findScript(html), start = target.s, jsx = target.jsx, n = target.entry?.n || 1, one = n > 1 && !!target.one;
  const no = (why) => { it.kind = 'item'; it.error = why + ' The page is as it was.'; it.wider = n < 2 || !one; };
  if (target.lost || hand.snippet(s.code, Babel, start)?.jsx !== jsx) return no('This part has changed or gone since you asked. Choose it again.');
  if (one && !target.entry.src) return no(`These ${n} are drawn by the same line of the page, so they can only be changed together. Take the tick away from “Only this one”.`);
  const back = (code) => html.slice(0, s.from) + code + html.slice(s.to), put = (next, at = start) => { job.spot = { s: at, nth: target.nth || 0, component: target.name }; made(job, next, me.text, true); };
  it.alike = one ? 0 : n;
  // a chart's colour, size and kind are settings: set them, and the model is not needed
  if (target.chart && !me.web) { const plain = hand.chartWish(me.text, Object.values(p.data).flatMap((t) => t.columns.map((c) => c.key)).join(' ')), set = plain && hand.setChart(s.code, Babel, plain, me.text, start); if (set) { it.kind = 'chart'; return put(back(set.code)); } }
  // so are words: given exactly, or asked for as a text and not as code. In the page's data they change for this one
  const from = hand.wordsFrom(s.code, Babel, start), exact = me.web ? null : hand.wordsWish(me.text);
  const words = (now, kind) => {
    const out = n > 1 && from === 'data' || from === 'data' ? hand.setText(s.code, Babel, { start, was: target.text, now, nth: target.nth, of: n }) : hand.setWords(s.code, Babel, { what: 'chosen', words: now }, start);
    if (!out || out.error) return false;
    it.kind = kind; if (n > 1 && from === 'data') { it.alike = 0; it.note = 'Each of these has its own words, so only this one was changed.'; }
    if (/translat/i.test(me.text)) it.note = [it.note, 'The model knows little besides English: have the words checked.'].filter(Boolean).join(' ');
    // words in a list above the part move it along
    const at = hand.follow(s.code, out.code, start); put(back(out.code), at < 0 ? start : at); return true;
  };
  const same = one && from === 'own' && (exact || P.isWording(me.text));
  if (same) return no(`All ${n} show the same words, from one line of the page. Take the tick away from “Only this one” to change them together.`);
  if (exact && exact.what === 'chosen' || (exact && /^h[1-6]$/.test(target.tag))) { if (words(exact.words, 'words')) return; }
  else if (exact) { const set = hand.setWords(s.code, Babel, exact); if (set) { it.kind = 'words'; it.alike = 1; return put(back(set.code)); } }
  it.kind = 'item'; it.steps = [target.name]; live();
  if (from && from !== 'both' && target.words && P.isWording(me.text) && !me.web) {
    const old = target.text;
    for (const temperature of [0.4, 0.7, 0.2]) {
      const [text] = await steps(job, P.wording({ html, text: old, change: me.text }), `The text "${old.slice(0, 60)}" becomes one new text of about the same length. `, [{ open: 'New text: "', limit: 40 + Math.round(old.length / 1.5), stop: ['\n'] }], temperature) || [], now = text?.trim().replace(/["”]+$/, '').trim();
      if (!now || now === old || now.length > old.length * 2 + 40 || /^\d[.)]\s/.test(now) || (/\bshort/i.test(me.text) && now.length > old.length * 0.9)) continue;
      if (words(now, 'item')) return;
      break;
    }
  }
  const cls = P.freshClass(html), line = jsx.split('\n')[0], first = jsx.includes('\n') ? line + '\n' : /^<[\w.]+/.exec(jsx)[0], request = { html, name: target.name, change: wish, jsx, text: target.text, data: p.data };
  const alike = (t) => P.seen(t) === P.seen(jsx) && !/\balt\b|aria|label|title|accessib|screen reader/i.test(me.text), styles = hand.styled(s.code, Babel, start);
  for (const temperature of [0.2, 0.7]) {
    const got = one ? await steps(job, P.item({ ...request, jsx: hand.addClass(jsx, Babel, { start: 0, name: cls }).code || jsx, looks: true }), 'Which properties of this element change, and what are their new values? ', [{ open: '```css\n', first: `.${cls} {\n  `, limit: 700 }], temperature)
      : await steps(job, P.item(request), 'Only this element changes, and only what the request says: ', [{ open: '```jsx\n', first, limit: Math.max(500, Math.round(jsx.length / 1.5)) },
        ([t]) => ({ open: `\n\`\`\`\n\n${alike(t) ? 'The JSX stays the same. The change is made by these CSS rules, with their new values' : 'CSS rules that are new or have new values'} (rules that stay the same are left out):\n\`\`\`css\n`, limit: 700 })], temperature);
    if (!got) continue;
    const [mark, rules] = one ? [jsx, got[0]] : got; let fresh = P.within(P.newRules(html, rules), one ? `${jsx} ${cls}` : mark, html), code = s.code, at = start;
    if (!one && !alike(mark)) { const c = hand.setItem(code, Babel, { start, jsx: mark, free: P.frees(me.text) }); if (c.error) { console.info('Not used:', c.error, mark); continue; } code = c.code; }
    if (fresh) {
      // a style set on the element itself would win over any rule
      const old = P.clash(fresh, styles);
      if (old.length && one) fresh = P.firmly(fresh); else if (old.length && alike(mark)) code = hand.setStyle(code, Babel, { start, style: Object.fromEntries(old.map((k) => [k, null])) }).code || code;
      const c = one ? hand.markOne(code, Babel, { start, nth: target.nth, of: n, name: cls }) : hand.addClass(code, Babel, { start, name: cls }); if (c.error) continue; code = c.code; at = c.start;
    }
    const next = fresh ? P.addCss(back(code), P.onlyFor(one ? `.${cls}.${cls}-one` : `.${cls}`, fresh, html), me.text.replace(/\*\//g, '').slice(0, 80)) : back(code);
    if (next === html || compile(findScript(next).code, Babel).error) continue;
    return put(next, at);
  }
  no('The model could not do this with this part alone. Say exactly what should be different, or change it by hand.');
}

/** A change, made as small as it can be: one section, a new section, or the CSS. The whole page is written again only when that fails. */
async function change(job, me, target) {
  const part = target?.jsx ? target : null;
  const it = job.it, p = job.project, html = page(p), data = p.data, broken = !!compile(findScript(html)?.code || '', window.Babel).error;
  // a chart's colour, size and kind are settings: set them, and the model is not needed
  const plain = !part && !me.web && !me.plot && hand.chartWish(me.text, Object.values(data).flatMap((t) => t.columns.map((c) => c.key)).join(' ')), at = plain && findScript(html), set = at && hand.setChart(at.code, window.Babel, plain, me.text, target?.s);
  if (set) { it.kind = 'chart'; return made(job, html.slice(0, at.from) + set.code + html.slice(at.to), me.text); }
  // so are words that are given exactly: the model would only copy them, and not always right
  const exact = !part && !me.web && hand.wordsWish(me.text), code1 = exact && findScript(html), said = code1 && hand.setWords(code1.code, window.Babel, exact, target?.s);
  if (said) { it.kind = 'words'; return made(job, html.slice(0, code1.from) + said.code + html.slice(code1.to), me.text); }
  const extra = await research(job, me), own = /photo|picture|image|logo/i.test(me.text) ? withOwn(p, NOTHING).text : '';
  job.known = extra.text;
  const wish = [extra.text.replace('End the page with a small Sources list that links to the ones used.', 'Name the source under the text, with its link.'), own, full(me)].filter(Boolean).join('\n\n');
  if (part) return changePart(job, me, part, wish);
  let where = target?.name;
  if (!where) {
    it.steps = ['Finding the section']; live();
    const r = P.route(html, me.text);
    where = r.names.find((n) => new RegExp(`\\b${n}\\b`).test(me.text)) || (P.isNew(me.text) && 'NEW') || (P.isLook(me.text) && 'STYLE');
    if (!where && !r.names.length) where = 'STYLE';
    if (!where) {
      const start = `${turn(r.system, r.user)}<think>\nWhich section shows the thing the request talks about? `;
      const thought = await call(job, start, { stop: ['</think>', '\n\n'], limit: 90, temperature: 0.3 });
      where = (await call(job, `${start}${thought.text.trim()}\n</think>\n\nPart: `, { limit: 24, temperature: 0, grammar: r.grammar })).text.trim();
    }
  }
  let next = null, got = null;
  const all = where === 'NEW' && !P.canAdd(html, me.text);
  if (all) { /* the page has no single place for it */ } else if (where === 'NEW') {
    it.kind = 'add'; it.steps = ['Writing a new section']; live();
    got = await steps(job, P.add({ html, change: wish, data }), 'The new section, in short: its heading, what it shows and how it is laid out. ', [{ open: '```jsx\n', first: 'function', limit: 3500 }, CSS_PART]);
    const put = got && P.applyAdd(html, got[0], got[1], me.text);
    if (put) { next = put.html; it.steps = [put.name]; }
  } else if (where === 'STYLE') {
    it.kind = 'look'; it.steps = ['Changing the styles']; live();
    got = await steps(job, P.look({ html, change: wish }), 'Which variables or rules make this change, and what are their new values? ', [{ open: '```css\n', limit: 3000 }]);
    if (got) next = P.addCss(html, got[0], me.text.replace(/\*\//g, '').slice(0, 80));
  } else {
    it.kind = 'part'; it.steps = [where]; live();
    const old = component(html, where).code, first = old.slice(0, old.indexOf('\n') + 1);
    const same = (jsx) => (/\balt\b|aria|label|title|accessib|screen reader/i.test(me.text) ? jsx.replace(/\s/g, '') === old.replace(/\s/g, '') : P.seen(jsx) === P.seen(old));
    // the markup first; when it stays the same, the change has to be in the CSS. A small model likes to
    // copy everything unchanged: then once more, a little bolder
    for (const temperature of [0.2, 0.7]) {
      got = await steps(job, P.part({ html, name: where, change: wish, picked: null, data }), `Only ${where} changes, and only what the request says. In the current code this is about the element \`<`, [
        { open: '```jsx\n', first, limit: Math.max(1500, old.length) },
        ([jsx]) => ({ open: `\n\`\`\`\n\n${same(jsx) ? 'The JSX stays the same. The change is made by these CSS rules, with their new values' : 'CSS rules that are new or have new values'} (rules that stay the same are left out):\n\`\`\`css\n`, limit: 1200 }),
      ], temperature);
      if (got) {
        const rules = P.newRules(html, same(got[0]) ? got[1] : P.onlyNew(html, got[1], me.text)), bare = P.applyPart(html, where, same(got[0]) ? old : got[0], ''), s = bare && findScript(bare);
        // its rules hold for this section: an h2 or a button elsewhere is not what was asked about
        let code = s?.code; const cls = P.freshClass(html); let marked = 0;
        try { if (rules) for (const at of hand.rootsOf(code, window.Babel, where).reverse()) { const c = hand.addClass(code, window.Babel, { start: at, name: cls }); if (c.code) { code = c.code; marked++; } } } catch { /* it does not compile: seen to below */ }
        next = marked ? P.addCss(bare.slice(0, s.from) + code + bare.slice(s.to), P.onlyFor(`.${cls}`, rules, html), where) : P.applyPart(html, where, same(got[0]) ? old : got[0], P.newcomers(html, rules));
      }
      if (next && next !== html) break;
    }
  }
  if (next && next !== html && (!compile(findScript(next)?.code || '', window.Babel).error || repair(next, window.Babel)?.clean || (broken && where !== 'STYLE'))) return made(job, next, me.text);

  if (!all) console.info('Small change not used:', where, got ? (next === html ? 'nothing changed' : next ? compile(findScript(next)?.code || '', window.Babel).error : 'could not be put back') : 'too long', got);
  it.note = all ? 'A new part changes several places of this page, so the whole page was written again.' : 'A small change did not work out, so the whole page was written again.';
  it.kind = 'whole'; it.steps = ['Whole page']; live();
  const [system, user] = P.rewrite({ html, change: wish, data, style: opt.style }), lead = 'What exactly has to change in this page, and where?';
  const thought = await call(job, `${turn(system, user)}<think>\n${lead} `, { stop: ['</think>'], limit: 300, temperature: 0.3 });
  const before = '<!doctype html>\n<html lang="en">\n';
  const out = await call(job, `${turn(system, user)}<think>\n${lead} ${thought.text.trim()}\n</think>\n\n${before}`, { before, temperature: 0.3, limit: Math.round(html.length / 2), done: (raw) => /<\/html>/i.test(raw) || circles(raw), on: (t) => { const n = components(t); if (n.length) it.steps = n; } });
  const again = extractHtml(out.text);
  if (again.complete && P.seen(again.html) !== P.seen(html)) return made(job, again.html, me.text);
  it.note = ''; it.error = 'The model could not make this change. The page is as it was. Say exactly what should be different, or press Edit and change it yourself.';
}
async function answer(job, me) {
  const it = job.it, extra = await research(job, me);
  // whole questions with their answers: one that failed would swap who said what
  const past = job.project.messages.slice(0, -2).flatMap((m, i, all) => (m.role === 'it' && m.mode === 'ask' && m.text && !m.error ? [[all[i - 1].text, m.text]] : [])).slice(-3).flat();
  // now and then a word of another script slips in
  const FAR = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g, own = FAR.test(me.text + page(job.project)), clean = (t) => (own ? t : t.replace(FAR, ''));
  const out = await call(job, turn(P.askSystem(page(job.project), job.project.data, me.text), ...past, [extra.text, me.text].filter(Boolean).join('\n\n')) + P.ANSWER, { limit: 500, temperature: 0.3, on: (t) => { it.text = clean(t).trimStart().replace(/^\p{Ll}/u, (c) => c.toUpperCase()); } });
  // an answer that ran on ends at its last whole sentence
  if (out.finish === 'length') it.text = it.text.replace(/(?<=[.!?:)])[^.!?]*$/, '');
}
function busy(on) { code.lock(working()); drawSend(); drawVersions(); if (native) tell('busy', { on }); }

// ---------------------------------------------------------------- the conversation

const fmt = (n) => Math.round(n).toLocaleString('en-US');
function reply(m) {
  const el = h('div', { class: 'it' });
  if (m.mode === 'ask') {
    fill(el, m.text ? prose(m.text) : m.live && h('p', { class: 'soft' }, 'Thinking…'));
  } else {
    const v = m.version && S.project.versions.findIndex((x) => x.id === m.version);
    const stage = m.live ? m.looking || (m.reading !== undefined && m.reading < 1 ? `Reading the request, ${Math.round(m.reading * 100)}%` : m.kind === 'item' ? 'Changing this part' : m.kind === 'part' ? 'Changing one section' : m.kind === 'add' ? 'Adding a section' : m.kind === 'look' ? 'Changing the look' : m.kind === 'whole' ? 'Writing the whole page again' : m.steps.length ? 'Writing the page' : 'Planning the page') : '';
    fill(el,
      stage && h('div', null, stage),
      m.think && h('details', { open: m.live && !!m.open }, h('summary', null, 'Its plan'), h('pre', null, m.think)),
      m.live && m.steps.length > 0 && h('ul', { class: 'steps' }, m.steps.filter((s, i, all) => i === all.length - 1 || !/Icon$/.test(s)).map(say).map((s, i, all) => h('li', { class: i === all.length - 1 ? 'now' : '' }, s))),
      !m.live && v >= 0 && m.version && h('div', { class: 'made' },
        h('span', null, m.kind === 'part' ? `Changed “${say(m.steps[0])}”.` : m.kind === 'add' ? `Added “${say(m.steps[0])}”.` : m.kind === 'item' ? (m.alike > 1 ? `Changed all ${m.alike} alike, and nothing else.` : 'Changed this part, and nothing else.') : m.kind === 'words' ? 'Changed the words.' : m.kind === 'chart' ? 'Changed the chart.' : m.kind === 'look' ? 'Changed the styles.' : m.kind === 'whole' ? 'Changed the page.' : `Made a page with ${m.steps.filter((s) => !/Icon$/.test(s)).length} parts.`),
        v !== S.project.current ? h('button', { onclick: () => goVersion(v) }, `Show version ${v + 1}`) : [h('span', { class: 'soft' }, `Version ${v + 1}`), v > 0 && m.kind !== 'new' && h('button', { title: `Back to version ${v}. This one is kept`, onclick: () => goVersion(v - 1) }, 'Undo this')]));
  }
  if (m.web) {
    const all = [...m.web.sources, ...m.web.photos], n = (x, w) => (x ? `${x} ${w}${x === 1 ? '' : 's'}` : '');
    el.prepend(h('details', { class: 'web' }, h('summary', null, [n(m.web.sources.length, 'source'), n(m.web.photos.length, 'photo')].filter(Boolean).join(' and ') || 'Nothing', ' from the web'),
      h('ul', null, all.map((s) => h('li', null, h('a', { href: s.url, onclick: (e) => { e.preventDefault(); native ? tell('link', { text: s.url }) : window.open(s.url, '_blank', 'noopener'); } }, s.title))), m.web.failed.map((f) => h('li', { class: 'soft' }, 'Not reached, ' + f)))));
  } else if (m.looking && m.mode === 'ask') el.prepend(h('div', null, m.looking));
  if (m.note) el.append(h('p', { class: 'soft' }, m.note));
  if (m.error) el.append(h('p', { class: 'oops' }, m.error));
  if ((m.error || m.cut) && !m.live) el.append(h('div', { class: 'plain' }, h('button', { onclick: () => again(m) }, 'Try again'), m.wider && h('button', { title: 'The model writes the section around it again. The rest of the page stays', onclick: () => again(m, true) }, 'Let it change the whole section')));
  if (!m.live && !S.job && m === S.project.messages.at(-1) && m.version && !m.error) el.append(h('div', { class: 'ideas' }, ideas(page(), Object.keys(S.project.data).length > 0).map((x) => h('button', { type: 'button', onclick: () => { setMode('build'); $('ask').value = x.ask; grow(); drawSend(); $('ask').focus(); } }, x.title))));
  if (m.tokens) el.append(h('div', { class: 'meta num', title: `${fmt(m.tokens)} tokens${m.speed ? `, ${fmt(m.speed)} a second` : ''}` }, clock(m.seconds || 0)));
  return el;
}
function again(m, wider) {
  if (!ready()) return;
  const list = S.project.messages, me = list[list.indexOf(m) - 1];
  list.splice(list.indexOf(m) - 1, 2);
  drawMessages(false); submit(me.text, { mode: me.mode, plot: me.plot, fresh: m.kind === 'new', target: wider ? { name: me.target.name } : me.target || null });
}
/** Paragraphs, lists, bold and code: all an answer needs. */
function prose(text) {
  const span = (t) => t.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((s) => (s.startsWith('**') ? h('strong', null, s.slice(2, -2)) : s.startsWith('`') && s.length > 1 ? h('code', null, s.slice(1, -1)) : s));
  const out = []; let list = null;
  // "1) this, 2) that" on one line is a list too
  text = text.replace(/```\w*\n?/g, '').replace(/^1[).] .*\s2[).] .*$/gm, (l) => l.replace(/[,;]?\s+(?:and )?(?=[2-9][).]\s)/g, '\n'));
  for (const line of text.split('\n')) {
    const li = /^\s*(?:[-*]|(\d+)[.)])\s+(.*)/.exec(line);
    if (li) { if (!list) out.push(list = h(li[1] ? 'ol' : 'ul')); list.append(h('li', null, span(li[2]))); continue; }
    if (!line.trim()) { list = null; continue; }
    list = null; out.push(h('p', null, span(line.replace(/^#+\s*/, ''))));
  }
  return out;
}
function drawMessages(down = true) {
  const box = $('messages'), list = S.project.messages;
  if (!list.length) return fill(box, starter());
  fill(box, list.map((m) => (m.role === 'me' ? h('div', { class: 'me' }, m.about && h('span', { class: 'about' }, m.target ? m.about : say(m.about)), m.text, m.plot && h('span', { class: 'about' }, m.plot.words)) : reply(m))));
  if (down) box.scrollTop = box.scrollHeight;
}
let frame = 0;
function live() {
  if (frame) return;
  frame = setTimeout(() => {
    frame = 0;
    if (!working()) return;
    const box = $('messages'), low = box.scrollHeight - box.scrollTop - box.clientHeight < 60, old = box.lastElementChild;
    // open while there is nothing else to see, unless the person decided otherwise
    const it = S.job.it, plan = 'details:not(.web)', wide = old?.querySelector(plan);
    if (wide && wide.open !== S.job.shown) it.open = wide.open;
    const next = reply(it); old.replaceWith(next);
    S.job.shown = next.querySelector(plan)?.open;
    const pre = next.querySelector('details[open] pre'); if (pre) pre.scrollTop = pre.scrollHeight;
    if (low) box.scrollTop = box.scrollHeight;
    const c = $('cover-text'), time = $('cover-time');
    // a whole page with its plan was 10,500 to 21,000 tokens
    if (time && it.tokens > 200) { const left = (all) => Math.ceil((all - it.tokens) / it.speed / 60); time.textContent = it.tokens < 9500 ? `Usually ${left(10500)} to ${left(21000)} more minutes. You can go on working elsewhere` : it.tokens < 20000 ? `Up to ${left(21000)} more minutes` : ''; }
    if (c) c.textContent = !it.steps.length ? 'Planning the page' : S.job.drafts ? `Draft, ${it.steps.length - 1} parts so far` : it.steps.length === 1 ? 'Writing the styles' : 'Writing ' + say(it.steps.at(-1)).toLowerCase();
  }, 120);
}
function starter() {
  return h('div', { class: 'start' }, h('h1', null, 'Describe a page. The model on this computer writes it.'),
    h('p', null, 'Websites, slide decks and infographics work best. Say who it is for, what it must contain and what it should help them do. Write in English: the model was trained on English pages. A new page takes 5 to 12 minutes, a change to one part less than one.'),
    STARTERS.map((s) => h('button', { class: 'brief', onclick: () => { if (s.data) { S.project.data[s.data] ??= table(sampleData[s.data]()); drawChips(); drawData(); } $('ask').value = s.brief; grow(); $('ask').focus(); } }, h('b', null, s.title), h('span', null, s.brief))));
}

// ---------------------------------------------------------------- composer

const table = ({ name, file, rows }) => ({ name, file, rows, columns: describe(rows) });
/** A chart from the Data tab that goes with the next request: said in words, sent as code. */
const full = (me) => (me.plot ? `${me.text}\nInclude this chart: ${me.plot.jsx}` : me.text);
function setMode(m) {
  S.mode = m;
  document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-checked', b.dataset.mode === m));
  drawSend();
}
function drawSend() {
  const b = $('send'), typed = $('ask').value.trim(), stop = working() && !typed;
  b.textContent = stop ? 'Stop' : S.job ? 'Queue' : S.mode === 'ask' ? 'Ask' : page() ? 'Change' : 'Build';
  b.title = S.job && typed ? 'Do this after what the model is doing now' : '';
  b.classList.toggle('stop', stop); b.classList.toggle('go', !stop);
  $('ask').placeholder = S.mode === 'ask' ? 'Ask for ideas, wording or a second opinion' : S.target ? `What should change in “${nameOf(S.target)}”?` : S.job ? 'Type the next request: it waits for its turn' : page() ? 'Describe a change, or press Edit and click a part of the page' : 'Describe the page you want';
}
function drawChips() {
  fill($('chips'), S.target && h('span', { class: 'chip target' }, h('span', null, nameOf(S.target) + (S.target.text ? `: ${S.target.text.slice(0, 34)}` : '')), h('button', { type: 'button', 'aria-label': 'Change the whole page instead', onclick: () => { S.target = null; if (S.editing) editing(true); drawChips(); } }, '×')),
    S.plot && h('span', { class: 'chip' }, h('span', null, S.plot.words), h('button', { type: 'button', 'aria-label': 'Leave this chart out', onclick: () => { S.plot = null; drawChips(); } }, '×')),
    Object.values(S.project.data).map((t) => h('span', { class: 'chip' }, h('span', null, `${t.file}, ${t.rows.length} rows`), h('button', { type: 'button', 'aria-label': 'Remove ' + t.file, onclick: (e) => removeTable(t, e.currentTarget) }, '×'))),
    (S.project.photos || []).filter((x) => x.own && !x.off).map((x) => h('span', { class: 'chip' }, h('img', { src: S.project.images[x.url], alt: '' }), h('span', null, x.title), h('button', { type: 'button', 'aria-label': 'Do not use ' + x.title, onclick: () => { x.off = true; save(); drawChips(); } }, '×'))));
  drawSend();
}
/** A table goes with its rows. When a version shows them, that is said first. */
function removeTable(t, button) {
  const p = S.project, parts = P.partsOf(p.data);
  if (button.textContent === '×' && p.versions.some((v) => t.name in rowsFor(findScript(v.html)?.code || '', { [t.name]: [] }, parts))) { button.textContent = 'A page uses it. Remove?'; setTimeout(() => { button.textContent = '×'; }, 3500); return; }
  delete p.data[t.name]; save(); drawChips(); drawData();
}
function grow() { const t = $('ask'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, innerHeight * 0.4) + 'px'; }
async function attach(files) {
  for (const f of files) {
    if (/^image\//.test(f.type)) { await addPicture(f); continue; }
    if (f.size > 8e6) { toast(`${f.name} is larger than 8 MB. Attach a smaller extract.`, true); continue; }
    try {
      const t = parseTable(decode(await f.arrayBuffer()), f.name), all = S.project.data;
      // the same file again is its newer version; another file of that name is another table
      const same = Object.values(all).find((x) => x.file === t.file); let n = 1;
      if (same) Object.assign(t, { name: same.name, own: same.own }); else { const name = t.name; while (all[t.name]) t.name = `${name}_${++n}`; }
      all[t.name] = t; P.name(Object.values(all)); toast(`${f.name}: ${t.rows.length} rows, ${t.columns.length} columns${same ? ', in place of the earlier ones' : ''}${t.left ? '. ' + t.left : ''}`);
      if (!S.project.title) S.project.title = f.name.replace(/\.\w+$/, '');
    } catch (e) { toast(`${f.name} could not be read: ${e.message}`, true); }
  }
  save(); drawTitle(); drawChips(); drawData();
}

/** A picture of the person's own, made small enough to travel inside the page. Resolves to its short name. */
async function addPicture(file, listed = true) {
  try {
    const img = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = h('canvas', { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const p = S.project, kind = /png|svg|webp|gif/.test(file.type) && file.size < 600000 ? 'png' : 'jpeg';
    p.images ??= {}; const name = `my-picture-${Object.keys(p.images).length + 1}.${kind === 'png' ? 'png' : 'jpg'}`;
    p.images[name] = c.toDataURL('image/' + kind, 0.85);
    if (listed) { p.photos = [...(p.photos || []), { url: name, title: file.name.replace(/\.\w+$/, '').replace(/[_-]+/g, ' '), credit: '', page: '', own: true }]; toast(page() ? 'Picture added. Say where it should go' : 'Picture added. The page will use it'); }
    save(); drawChips(); return name;
  } catch { toast(`${file.name} could not be opened as a picture.`, true); }
}

// ---------------------------------------------------------------- data tab

let plot = {};
function drawData() {
  const box = $('tab-data'), all = Object.values(S.project.data);
  if (!all.length) return fill(box, h('div', { class: 'none' }, h('h2', null, 'No data attached'), h('p', null, 'Attach a CSV or JSON file to try charts on it here and use it in the page. It stays on this computer.'), h('button', { class: 'go', onclick: () => $('file').click() }, 'Attach data')));
  const t = S.project.data[plot.want ?? plot.table] || all[0];
  if (plot.table !== t.name) {
    const nums = t.columns.filter((c) => c.type === 'number'), cats = t.columns.filter((c) => c.type !== 'number');
    const x = cats.find((c) => c.type === 'date') || cats.find((c) => c.distinct <= 20) || cats[0] || t.columns[0];
    plot = { table: t.name, type: x.type === 'date' ? 'line' : 'bar', x: x.key, y: (nums.find((c) => c.key !== x.key) || nums[0] || x).key, agg: nums.length ? 'sum' : 'count', y2: '' };
  }
  const pick = (label, key, options) => h('label', null, label, h('select', { onchange: (e) => { plot[key] = e.target.value; drawData(); } }, options.map(([v, text]) => h('option', { value: v, ...(plot[key] === v ? { selected: true } : {}) }, text))));
  const nums = t.columns.filter((c) => c.type === 'number').map((c) => [c.key, c.key]), cols = t.columns.map((c) => [c.key, c.key]);
  const texts = t.columns.filter((c) => c.type !== 'number' && c.key !== plot.x && c.distinct > 1 && c.distinct <= 40).map((c) => [c.key, c.key]), can = texts.length > 0 && !['pie', 'donut', 'scatter'].includes(plot.type) && !(plot.y2 && plot.y2 !== plot.y);
  if (!can || !texts.some(([k]) => k === plot.split)) plot.split = '';
  // scatter needs a number across; the other kinds get their column back
  if (plot.type !== 'scatter' && plot.was) { plot.x = plot.was; plot.was = ''; }
  if (plot.type === 'scatter' && nums.length && !nums.some(([k]) => k === plot.x)) plot.was = plot.x, plot.x = (nums.find(([k]) => k !== plot.y) || nums[0])[0];
  const y = plot.y2 && plot.y2 !== plot.y && !['pie', 'donut'].includes(plot.type) ? [plot.y, plot.y2] : plot.y;
  const props = { type: plot.type, x: plot.x, y, ...(plot.type !== 'scatter' && plot.agg !== 'sum' ? { agg: plot.agg } : {}), ...(plot.split ? { split: plot.split } : {}), ...(plot.stacked && (plot.split || Array.isArray(y)) ? { stacked: true } : {}), ...(plot.horizontal && plot.type === 'bar' ? { horizontal: true } : {}) };
  const jsx = `<DataChart type="${plot.type}" data={DATA.${t.name}} x={${JSON.stringify(plot.x)}} y={${JSON.stringify(y)}}${props.agg ? ` agg="${props.agg}"` : ''}${props.split ? ` split={${JSON.stringify(props.split)}}` : ''}${props.stacked ? ' stacked' : ''}${props.horizontal ? ' horizontal' : ''} />`;
  const list = [y].flat().join(' and ');
  const chart = h('div', { style: 'min-height:320px;min-width:0' });
  const groups = t.columns.find((c) => c.key === plot.x)?.distinct;
  fill(box,
    h('div', { class: 'head' }, all.length > 1 ? h('select', { 'aria-label': 'Table', onchange: (e) => { plot = { want: e.target.value }; drawData(); } }, all.map((a) => h('option', { value: a.name, ...(a === t ? { selected: true } : {}) }, a.file))) : h('h2', null, t.file), h('span', { class: 'soft num' }, `${fmt(t.rows.length)} rows, ${t.columns.length} columns`), h('span', { class: 'space' }), h('button', { class: 'b', onclick: () => $('file').click() }, 'Attach more')),
    h('div', { class: 'plot' }, h('div', { class: 'form' },
      pick('Chart', 'type', [['bar', 'Bars'], ['line', 'Line'], ['area', 'Area'], ['donut', 'Donut'], ['pie', 'Pie'], ['scatter', 'Scatter'], ['radar', 'Radar']]),
      pick(plot.type === 'scatter' ? 'Across' : 'By', 'x', plot.type === 'scatter' && nums.length ? nums : cols), pick('Show', 'y', nums.length ? nums : cols), nums.length > 1 && pick('And', 'y2', [['', 'nothing else'], ...nums]),
      can && pick('Split by', 'split', [['', 'nothing'], ...texts]),
      plot.type !== 'scatter' && pick('As', 'agg', [['sum', 'total'], ['mean', 'average'], ['count', 'number of rows']]),
      (plot.split || Array.isArray(y)) && ['bar', 'area'].includes(plot.type) && h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!plot.stacked, onchange: (e) => { plot.stacked = e.target.checked; drawData(); } }), 'Stacked'),
      plot.type === 'bar' && h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!plot.horizontal, onchange: (e) => { plot.horizontal = e.target.checked; drawData(); } }), 'Horizontal'),
      h('button', { class: 'go', onclick: () => { S.target = null; setMode('build'); S.plot = { jsx, words: `Chart: ${plot.agg === 'count' ? 'rows' : list} by ${plot.x}${plot.split ? ` and ${plot.split}` : ''}` }; $('ask').value = page() ? 'Add this chart to the page, with a short heading that says what it shows' : `Make a one-page report on ${t.file}`; grow(); drawChips(); $('ask').focus(); } }, page() ? 'Add to the page' : 'Start a page with it'),
      h('button', { class: 'b', onclick: () => copy(jsx, 'Chart code copied') }, 'Copy chart code')), chart),
    groups > 40 && plot.type !== 'line' && plot.type !== 'area' && h('p', { class: 'soft', style: 'margin:0' }, `"${plot.x}" has ${groups} different values. A column with fewer reads better.`),
    h('div', { class: 'grid' }, h('table', null, h('thead', null, h('tr', null, t.columns.map((c) => h('th', { class: c.type === 'number' ? 'r' : '', scope: 'col' }, c.key, h('small', null, c.type === 'number' ? `${fmt(c.min)} to ${fmt(c.max)}` : `${c.distinct} different`))))),
      h('tbody', null, t.rows.slice(0, 200).map((r) => h('tr', null, t.columns.map((c) => h('td', { class: c.type === 'number' ? 'r' : '' }, String(r[c.key] ?? '')))))))),
    t.rows.length > 200 && h('p', { class: 'soft', style: 'margin:0' }, 'The first 200 rows are shown. The page gets all of them.'));
  if (S.tab === 'data') { root?.unmount(); root = ReactDOM.createRoot(chart); root.render(React.createElement(window.DataChart, { ...props, data: t.rows, height: 320, label: plot.agg === 'count' ? 'Rows' : undefined })); }
}
let root;

// ---------------------------------------------------------------- code tab

code.changed((d) => { if (d && S.editing) editing(false); $('code-run').hidden = $('code-revert').hidden = !d; $('code-note').textContent = d ? 'Not in the preview yet' : working() ? 'Being written now' : page() ? '' : 'The source appears here when there is a page.'; });
function runCode() {
  if (working()) return toast('Wait until the model has finished with this page.');
  const html = code.value(), was = page(); if (html === was) return;
  addVersion(html, 'Edited by hand'); goAlong(S.project, was, html, false); save(true); drawVersions(); showPage(); drawTitle(); drawMessages(false);
}

// ---------------------------------------------------------------- exports

const fileName = (ext) => (S.project.title || 'page').normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase().slice(0, 60) + '.' + ext;
function download(name, text) { const a = h('a', { download: name, href: URL.createObjectURL(new Blob([text], { type: 'text/html' })) }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
async function copy(text, said) { try { if (native) await tell('copy', { text }); else await navigator.clipboard.writeText(text); toast(said); } catch { toast('Copying was not allowed.', true); } }
async function doExport(kind) {
  closePops();
  settle();
  if (!page()) return toast('There is no page yet.');
  const src = viewer.plain(page(), S.project);
  if (kind === 'copy') return copy(src, 'Source copied');
  try {
    let text = src;
    if (kind !== 'source') { const s = viewer.standalone(page(), S.project, { here: kind === 'pdf' || kind === 'png' }); if (s.error) return toast('Fix the mistake in the code first.', true); text = s.html; }
    if (kind === 'browser') return native ? await tell('browser', { text }) : void window.open(URL.createObjectURL(new Blob([text], { type: 'text/html' })));
    if (kind === 'standalone' || kind === 'source') {
      const name = fileName(kind === 'source' ? 'source.html' : 'html');
      if (!native) return download(name, text);
      const saved = await tell('save', { name, text }); if (saved) toast('Saved ' + saved);
      return;
    }
    if (!native) return;
    const saved = await tell(kind, { name: fileName(kind), text, width: 1440 }); if (saved) toast('Saved ' + saved);
  } catch (e) { toast(String(e.message || e), true); }
}
fill($('export-list'), [['standalone', 'Standalone page', 'One HTML file that works offline, except photos from the web. It carries the rows its charts use'], ['source', 'Source HTML', 'As written, with React from a CDN'], native && ['pdf', 'PDF', 'Slides become one page each'], native && ['png', 'Picture', 'The whole page as a PNG, 1440 px wide'], ['browser', 'Open in browser', native ? 'In your default browser' : 'In a new tab; print there for a PDF'], ['copy', 'Copy the source', 'To paste into an editor']]
  .filter(Boolean).map(([k, t, s]) => h('button', { class: 'item', onclick: () => doExport(k) }, h('b', null, t), h('small', null, s))));

// ---------------------------------------------------------------- the engine

function drawEngine() {
  const e = engine, box = $('engine'), gb = (n) => (n / 1e9).toFixed(2);
  box.hidden = e.phase === 'ready';
  if (e.phase === 'ready') return;
  const about = { Q8_0: ['Full quality', '4.5 GB, the version its author demonstrates'], Q4_K_M: ['Smaller and faster', '2.7 GB, for Macs with 8 GB of memory'] };
  const view = {
    starting: () => [h('p', { style: 'margin:0' }, 'Loading the model…')],
    noEngine: () => [h('p', null, 'llama.cpp runs the model, and it is not installed yet. In a terminal:'), h('p', null, h('code', null, 'brew install llama.cpp')), h('div', { class: 'acts' }, h('button', { onclick: () => tell('start') }, 'Check again'))],
    noModel: () => [h('p', null, 'The model has to be downloaded once. After that everything runs on this Mac.'), h('div', { class: 'acts' }, e.models.map((m) => h('button', { onclick: () => tell('model', { name: m.id }) }, h('b', null, about[m.id][0]), h('br'), h('small', { class: 'soft' }, about[m.id][1]))))],
    downloading: () => [h('p', { class: 'num', style: 'margin:0' }, e.message || (e.total ? `Downloading the model: ${gb(e.done)} of ${gb(e.total)} GB${rate(e)}` : 'Starting the download')), h('div', { class: 'bar' }, h('i', { style: `width:${e.total ? (100 * e.done) / e.total : 0}%` })), h('div', { class: 'acts' }, h('button', { onclick: () => tell('cancel') }, 'Pause'))],
    failed: () => [h('p', { class: 'oops' }, e.message), h('div', { class: 'acts' }, h('button', { onclick: () => tell(e.models.some((m) => m.id === e.quant && m.present) ? 'start' : 'model', { name: e.quant }) }, 'Try again'))],
    offline: () => [h('p', { style: 'margin:0' }, 'The model server is not running. Start it with ', h('code', null, 'scripts/serve.sh'), '.')],
  }[e.phase];
  fill(box, view?.());
}
let seen = [];
function rate(e) {
  seen = [...seen.filter((s) => s[0] > Date.now() - 20000), [Date.now(), e.done]];
  const [t, n] = seen[0], v = (e.done - n) / ((Date.now() - t) / 1000 || 1);
  if (seen.length < 4 || v < 1000) return '';
  const left = (e.total - e.done) / v;
  return `, ${(v / 1e6).toFixed(1)} MB/s, ${left > 90 ? Math.round(left / 60) + ' min' : Math.round(left) + ' s'} left`;
}
function setEngine(state) { Object.assign(engine, state); drawEngine(); drawModel(); }

const dlg = $('settings');
function drawModel() {
  const box = $('model-choice'); if (!box || !engine.models) return;
  fill(box, engine.models.map((m) => h('label', { class: 'opt' }, h('input', { type: 'radio', name: 'quant', checked: m.id === engine.quant, disabled: !!S.job || S.queue.length > 0, onchange: () => { dlg.close(); tell('model', { name: m.id }); } }), h('span', null, m.id === 'Q8_0' ? 'Full quality (Q8_0, 4.5 GB)' : 'Smaller and faster (Q4_K_M, 2.7 GB)', h('small', null, m.present ? '' : '  downloads when chosen')))));
}
function settings() {
  const check = (key, def, title, text) => h('label', { class: 'opt', style: 'margin-bottom:10px' }, h('input', { type: 'checkbox', checked: setting.get(key, def), onchange: (e) => setting.set(key, e.target.checked) }), h('span', null, title, h('br'), h('small', { class: 'soft' }, text)));
  fill(dlg, h('h2', null, 'Settings'),
    native && h('div', { class: 'field' }, h('b', null, 'Model'), h('div', { id: 'model-choice' })),
    h('div', { class: 'field' }, h('b', null, 'Writing'),
      check('thinking', true, 'Plan before writing a new page', 'Slower to start, and the page is better for it. The author recommends it.'),
      check('thinkEdits', false, 'Plan changes at length', 'For changes that come out wrong. They take about half a minute longer.'),
      check('compact', false, 'Compact pages', 'Fewer sections and less CSS, done in about half the time.'),
      check('charts', true, 'Offer the chart component in every page', 'Off: the model draws charts by hand unless data is attached.'),
      h('label', { class: 'opt' }, 'Variety', h('input', { type: 'range', min: 0.4, max: 1, step: 0.05, value: opt.temperature, style: 'flex:1', oninput: (e) => { setting.set('temperature', +e.target.value); $('temp').textContent = (+e.target.value).toFixed(2); } }), h('span', { id: 'temp', class: 'num soft' }, opt.temperature.toFixed(2))),
      h('small', null, 'The author suggests 0.6 to 0.8.')),
    h('label', { class: 'field' }, h('b', null, 'Web search address'), h('input', { type: 'text', placeholder: 'http://localhost:8888', value: setting.get('searxng', ''), oninput: (e) => setting.set('searxng', /^https?:\/\/\S+$/.test(e.target.value.trim()) ? e.target.value.trim() : '') }),
      h('small', null, 'Optional. With Web on, facts come from Wikipedia. Your own SearXNG server searches the whole web instead, free and without a key: see the README.')),
    h('label', { class: 'field' }, h('b', null, 'House style'), h('textarea', { rows: 3, placeholder: 'Brand colours, fonts, tone. Added to every new page.', oninput: (e) => setting.set('style', e.target.value), value: opt.style })),
    h('div', { class: 'end' }, h('button', { class: 'go', onclick: () => dlg.close() }, 'Done')));
  drawModel(); if (!dlg.open) dlg.showModal();
}

// ---------------------------------------------------------------- wiring

function drawTitle() { $('project-name').textContent = S.project.title || 'New page'; if (native) tell('title', { name: S.project.title }); else document.title = (S.project.title ? S.project.title + ' – ' : '') + 'Web Coder Studio'; }
function drawAll() { code.lock(working()); drawTitle(); drawMessages(); drawChips(); drawVersions(); drawProblems(); drawData(); drawQueue(); }
function setTab(t) {
  S.tab = t;
  for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', b.dataset.tab === t);
  for (const n of ['preview', 'code', 'data']) $('tab-' + n).hidden = n !== t;
  $('preview-tools').hidden = t !== 'preview';
  if (t === 'data') drawData();
  if (t === 'preview') viewer.fit();
  drawHand(); drawNote();
}
const pops = { project: 'projects', colours: 'colour-list', version: 'version-list', export: 'export-list' };
function closePops() { for (const [b, p] of Object.entries(pops)) { $(p).hidden = true; $(b).setAttribute('aria-expanded', false); } }
for (const [b, p] of Object.entries(pops)) $(b).addEventListener('click', () => { const open = $(p).hidden; closePops(); if (open) { if (p === 'projects') drawProjects(); if (p === 'colour-list') { drawColours(); const r = $(b).getBoundingClientRect(); $(p).style.left = r.left - $(b).closest('main').offsetLeft + 'px'; } $(p).hidden = false; $(b).setAttribute('aria-expanded', true); } });
addEventListener('pointerdown', (e) => { if (!e.target.closest('.pop') && !Object.keys(pops).some((b) => $(b).contains(e.target))) closePops(); });
addEventListener('blur', () => { if (document.activeElement?.tagName === 'IFRAME') closePops(); });
addEventListener('keydown', (e) => { // with a part chosen, letters go to its panel, also after a button was pressed
  if (!$('note').hidden && e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.target.closest?.('input,textarea,select,dialog')) return $('note-text').focus();
  if (e.key === 'Escape') { closePops(); if (S.editing && !e.target.closest?.('#composer')) editing(false); }
  else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.target.closest?.('input,textarea')) { e.preventDefault(); e.shiftKey ? redo() : undo(); } });

$('composer').addEventListener('submit', (e) => { e.preventDefault(); working() && !$('ask').value.trim() ? S.job.stop.abort() : submit($('ask').value); });
$('ask').addEventListener('input', () => { grow(); drawSend(); });
$('ask').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit($('ask').value); } });
document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
document.querySelectorAll('[data-width]').forEach((b) => b.addEventListener('click', () => { document.querySelectorAll('[data-width]').forEach((x) => x.setAttribute('aria-checked', x === b)); viewer.setWidth(+b.dataset.width); }));
const drawWeb = () => $('web').setAttribute('aria-pressed', setting.get('web', false));
$('web').addEventListener('click', () => { setting.set('web', !setting.get('web', false)); drawWeb(); toast(setting.get('web') ? 'The next requests may look things up on the web' : 'Web is off: nothing is looked up'); });
drawWeb();
$('new').addEventListener('click', () => openProject(blank()));
$('attach').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', (e) => { attach([...e.target.files]); e.target.value = ''; });
$('older').addEventListener('click', () => goVersion(S.project.current - 1));
$('newer').addEventListener('click', () => goVersion(S.project.current + 1));
$('pick').addEventListener('click', () => editing(!S.editing));
$('picture').addEventListener('change', async (e) => { const f = e.target.files[0], c = S.chosen; e.target.value = ''; const name = f && await addPicture(f, false); if (name && c) applyEdit((code) => hand.setPicture(code, window.Babel, { start: c.s, was: Object.entries(S.project.images).find(([, u]) => u === c.src)?.[0] || c.src, now: name, nth: c.nth, of: c.of })); });
$('zoom-in').addEventListener('click', viewer.zoomIn); $('zoom-out').addEventListener('click', viewer.zoomOut); $('zoom-now').addEventListener('click', viewer.zoomFit);
$('reload').addEventListener('click', () => { if (!working()) { settle(); redraw(); } });
$('present').addEventListener('click', viewer.present);
$('code-run').addEventListener('click', () => { runCode(); if (!S.broken) toast('Running your changes'); });
$('code-revert').addEventListener('click', () => code.set(page()));
$('settings-open').addEventListener('click', settings);

let depth = 0;
const files = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragenter', (e) => { if (files(e)) { depth++; document.body.classList.add('drop', 'dragging'); } });
addEventListener('dragleave', (e) => { if (files(e) && --depth <= 0) { depth = 0; document.body.classList.remove('drop', 'dragging'); } });
addEventListener('dragover', (e) => { if (files(e)) e.preventDefault(); });
addEventListener('drop', (e) => { if (!files(e)) return; e.preventDefault(); depth = 0; document.body.classList.remove('drop', 'dragging'); attach([...e.dataTransfer.files]); });

const setChat = (w) => { w = Math.max(300, Math.min(w, innerWidth * 0.5)); document.body.style.setProperty('--chat', w + 'px'); setting.set('chat', w); };
$('split').addEventListener('pointerdown', (e) => {
  document.body.classList.add('dragging'); $('split').setPointerCapture(e.pointerId);
  const move = (m) => setChat(m.clientX), up = () => { document.body.classList.remove('dragging'); $('split').removeEventListener('pointermove', move); };
  $('split').addEventListener('pointermove', move); $('split').addEventListener('pointerup', up, { once: true });
});
$('split').addEventListener('keydown', (e) => { const d = { ArrowLeft: -20, ArrowRight: 20 }[e.key]; if (d) setChat($('chat').offsetWidth + d); });

/** Undo from the menu: of typing where something is typed, otherwise of the last change to the page. */
function back(what, f) {
  const el = document.activeElement;
  if (el?.matches('textarea, input[type=text]') && document.queryCommandEnabled(what)) document.execCommand(what); else if (el?.tagName === 'IFRAME' && (typed || !S.editing)) viewer.say(what); else f();
}
// what the app calls
window.studio = {
  engine: setEngine, flush,
  pinch: (p) => { if (S.tab === 'preview') viewer.pinch(p); },
  glide: viewer.glides,
  menu: (id) => ({ new: () => openProject(blank()), attach: () => $('file').click(), settings, preview: () => setTab('preview'), code: () => setTab('code'), data: () => setTab('data'), reload: () => $('reload').click(), pick: () => { setTab('preview'); $('pick').click(); }, present: () => { setTab('preview'); viewer.present(); }, zoomIn: viewer.zoomIn, zoomOut: viewer.zoomOut, zoomFit: viewer.zoomFit, undo: () => back('undo', undo), redo: () => back('redo', redo) })[id]?.() ?? (['standalone', 'source', 'pdf', 'png', 'browser'].includes(id) && doExport(id)),
};

setChat(setting.get('chat', 400));
S.project = blank();
try { S.projects = await store.list(); } catch (e) { toast('Saved pages could not be read: ' + (e.message || e), true); }
// a reply that was being written when the app closed is not coming any more
for (const p of S.projects) {
  P.name(Object.values(p.data), true);
  for (const m of p.messages) if (m.live) {
    Object.assign(m, { live: false, looking: '', cut: true, note: 'The studio was closed before this was done.' });
    if (p.unfinished) { addVersion(p.unfinished, 'Unfinished page', p); m.version = p.versions.at(-1).id; m.note += ' The finished sections were kept.'; }
    delete p.unfinished;
  }
}
S.project = S.projects.find((p) => p.id === setting.get('last')) || S.projects[0] || S.project;
if (native) { viewer.runsInApp(); setEngine(await tell('engine')); } else {
  const check = async () => { const s = await health(); if (s !== engine.phase) { engine.phase = s; drawEngine(); } setTimeout(check, s === 'ready' ? 15000 : 1500); };
  check();
}
S.held = setting.get('showing', '');
drawAll(); showPage(false); setMode('build'); drawEngine();
addEventListener('pagehide', flush); addEventListener('pageshow', () => { closing = false; });
if (!native) addEventListener('beforeunload', (e) => { if (S.job) e.preventDefault(); else if (typed || code.dirty() || saving.size) { flush(); closing = false; } });       // a browser needs the time between the two to write
$('ask').focus();
