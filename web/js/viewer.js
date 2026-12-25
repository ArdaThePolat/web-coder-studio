// The page on the right: a sandboxed frame, swapped only when the next one has loaded.
import { $, h } from './dom.js';
import { build, source, guard, POLICY } from './page.js';
import { partsOf } from './prompt.js';
import { marks } from './edit.js';
import { ask } from './store.js';

const text = (f) => fetch(f).then((r) => r.text());
const [charts, reporter, react, dom, chart] = await Promise.all(['js/charts.js', 'js/frame.js', 'vendor/react.production.min.js', 'vendor/react-dom.production.min.js', 'vendor/chart.umd.min.js'].map(text));
// inside the page, not linked: a script from elsewhere has its errors reduced to "Script error."
const libs = { react, dom, chart };
const lib = (n) => `<script>${libs[n].replace(/<\/script/gi, '<\\/script')}</script>`;

let seq = 0, shown = null, loading = null, scroll = 0, on = () => {}, inApp = false;
export const listen = (f) => { on = f; };
export const runsInApp = () => { inApp = true; };

/** What a page of this project needs: its tables and its photos. */
const supplies = ({ data: tables, photos }) => ({ Babel: window.Babel, charts, data: Object.fromEntries(Object.values(tables).map((t) => [t.name, t.rows])), parts: partsOf(tables, photos) });

/** The person's own pictures go in last, in place of their short names: the source stays readable. */
const embed = (html, { images = {} }) => Object.entries(images).reduce((t, [name, url]) => t.replaceAll(name, url), html);

/** Show a page. Returns { error } when it does not compile. quiet: a draft, whose errors are not news. */
export function show(html, project, { quiet = false, keep = true } = {}) {
  const head = `${POLICY}<script>${inApp ? 'window.__studioApp=1;' : ''}${reporter.replace(/<\/script/gi, '<\\/script')}</script>`;
  const out = build(html, { ...supplies(project), lib, head, plugins: quiet ? [guard] : [marks, guard] });
  if (out.error) return out;
  out.html = embed(out.html, project);
  if (loading) drop(loading);
  const name = 'page' + ++seq;
  const url = URL.createObjectURL(new Blob([out.html], { type: 'text/html;charset=utf-8' }));
  const el = h('iframe', { name, title: 'Page preview', sandbox: 'allow-scripts allow-forms allow-modals allow-popups allow-downloads allow-pointer-lock', allow: 'fullscreen', class: 'next' });
  loading = { el, url, name, quiet, y: keep ? scroll : 0 };
  const mine = loading;
  el.src = url;
  $('sheet').append(el);
  setTimeout(() => { if (loading === mine) swap(); }, 5000);      // a slow image must not hold the page back
  return {};
}
function drop(f) { f.el.remove(); URL.revokeObjectURL(f.url); }
function swap() {
  const old = shown, had = old && document.activeElement === old.el; shown = loading; loading = null;
  shown.el.classList.remove('next');
  shown.el.contentWindow?.postMessage({ studio: 'scroll', y: shown.y }, '*');
  if (old) drop(old);
  fit();
  if (hands.on) { edit(true); if (had) shown.el.focus(); }       // the keys keep working on the chosen part
  if (hands.flash) { tell({ studio: 'flash', name: hands.flash }); hands.flash = ''; }
}
// changing by hand: whether it is on, and which part is chosen, for the next page too
const hands = { on: false, asking: false, s: null, nth: 0, flash: '' };
export function edit(yes, asking = hands.asking) { hands.on = yes; hands.asking = asking; if (!yes) hands.s = null; tell({ studio: 'pick', on: yes, asking }); if (yes && hands.s !== null) tell({ studio: 'choose', s: hands.s, nth: hands.nth }); }
export function chosen(c) { hands.s = c ? c.s : null; hands.nth = c?.nth || 0; }
/** Light up the section that changed, once the page is there. */
export function flash(name) { if (loading) hands.flash = name; else tell({ studio: 'flash', name }); }
/** The model has finished: the page may be changed by hand again. */
export const asking = (yes) => { hands.asking = yes; };
/** Whether a part may be dropped where it is now. */
export const can = (m) => tell({ studio: 'can', ...m });
/** A place in the page, as a place in the stage. */
export function spot({ x, y, w, h }) { const f = shown?.el.getBoundingClientRect(), s = $('stage').getBoundingClientRect(); return f && { x: f.left - s.left + x * scale, y: f.top - s.top + y * scale, w: w * scale, h: h * scale, W: s.width, H: s.height }; }
export const say = (what) => { shown?.el.focus(); if (what !== 'focus') tell({ studio: what }); };
export function clear() { if (loading) drop(loading); if (shown) drop(shown); shown = loading = null; scroll = 0; }
export const vars = (v) => shown?.el.contentWindow?.postMessage({ studio: 'vars', vars: v }, '*');
export const present = () => { const f = shown?.el; if (f) { f.requestFullscreen().catch(() => {}); f.focus(); } };

addEventListener('message', (e) => {
  const m = e.data, f = [loading, shown].find((x) => x && e.source === x.el.contentWindow);
  if (!f || !m?.studio) return;
  if (m.studio === 'ready' && f === loading) swap();
  else if (m.studio === 'scroll') { if (f === shown) scroll = m.y; }
  else if (m.studio === 'pinch') { if (f === shown) { const r = f.el.getBoundingClientRect(); pinch({ by: wheel(m), x: r.left + m.x * scale, y: r.top + m.y * scale }); } }
  else if (m.studio === 'focus') { if (f === shown && document.activeElement !== f.el) f.el.focus(); }
  else if (m.studio === 'pan') { if (f === shown) { glide.at = performance.now(); slide(m.x, m.y); } }
  else if (!f.quiet) on(m);
});

/** One file that works offline: React and the compiled page, no Babel. */
export const standalone = (html, project, { here = false } = {}) => { const out = build(html, { ...supplies(project), lib, ...(here ? { head: POLICY, plugins: [guard] } : {}) }); return out.error ? out : { html: embed(out.html, project) }; };
/** The page as written, with what it needs written into it. */
export const plain = (html, project) => embed(source(html, supplies(project)), project);

// The frame keeps the chosen width and is scaled to the pane. Zooming scales it further: the page
// keeps its layout, so nothing reflows under the fingers. Zoomed out, the frame gets taller and
// shows more of the page; zoomed in, #pan scrolls over #room, which has the size of the zoomed page.
const LEAST = 0.25, MOST = 4;
let width = 0, zoom = 1, scale = 1;
// Browsers round scroll positions to whole pixels; a slow pinch is many steps of less than one. The
// exact position is kept here, as long as nobody scrolled in between.
const exact = { x: 0, y: 0, owed: 0 };
const kept = (now, was) => (Math.abs(now - was) < 1 ? was : now);
const base = () => (width ? Math.min(1, ($('stage').clientWidth - 40) / width) : 1);
export function setWidth(w) { width = w; zoom = 1; fit(); }
export function fit() {
  const stage = $('stage'), sheet = $('sheet'), W = stage.clientWidth, H = stage.clientHeight;
  if (!W) return;
  const pad = width ? 20 : 0, wide = width || W;
  scale = base() * zoom;
  Object.assign(sheet.style, { width: wide + 'px', height: (H - pad * 2) / Math.min(scale, base()) + 'px', transform: scale === 1 ? 'none' : `scale(${scale})`, left: Math.max(pad, (W - wide * scale) / 2) + 'px', top: pad + 'px' });
  // the way to slide is laid out, not left to the transform
  const high = (H - pad * 2) / Math.min(scale, base()) * scale, side = Math.max(pad, (W - wide * scale) / 2);
  const room = [Math.max(W, wide * scale + side * 2), Math.max(H, high + pad * 2)];
  Object.assign($('room').style, { width: room[0] + 'px', height: room[1] + 'px' });
  // scroll bars that take up space would keep each other alive when everything fits again
  $('pan').style.overflowX = room[0] > W + 1 ? 'auto' : 'hidden'; $('pan').style.overflowY = room[1] > H + 1 ? 'auto' : 'hidden';
  sheet.classList.toggle('sized', !!width || scale < 1);
  const now = Math.round(scale * 100);
  $('zoom-now').textContent = now + '%';
  $('zoom-now').title = `The page is ${Math.round(wide)} px wide. Click to fit it to the window (⌘0)`;
  // zoomed in, the frame hands over its scrolling: left to itself it keeps up and down and loses the rest
  const closer = scale > base() * 1.001; tell({ studio: 'zoomed', on: closer });
  if (inApp && closer !== glide.told) ask('zoomed', { on: glide.told = closer });
  $('zoom-out').disabled = now <= LEAST * 100; $('zoom-in').disabled = now >= MOST * 100;
}
/** Zoom to a scale (1 = actual size). The point x, y of the stage stays where it is; its middle when none is given. */
export function zoomTo(to, x = $('stage').clientWidth / 2, y = $('stage').clientHeight / 2) {
  const pan = $('pan'), sheet = $('sheet'), from = scale, before = Math.min(scale, base());
  to = Math.min(MOST, Math.max(LEAST, to));
  // the point of the sheet under x, y, in the page's own pixels
  const left = (kept(pan.scrollLeft, exact.x) + x - sheet.offsetLeft) / from, top = (kept(pan.scrollTop, exact.y) + y - sheet.offsetTop) / from;
  zoom = to / base();
  fit();
  pan.scrollLeft = exact.x = Math.max(0, left * scale + sheet.offsetLeft - x);
  pan.scrollTop = exact.y = Math.max(0, top * scale + sheet.offsetTop - y);
  // below the fitted size there is nothing to pan: the page itself scrolls to keep the point
  const after = Math.min(scale, base());
  if (after === before) return;
  scrollPage((y - sheet.offsetTop) * (1 / before - 1 / after));
}
const tell = (m) => shown?.el.contentWindow?.postMessage(m, '*');
function scrollPage(by) {
  exact.owed += by;
  const whole = Math.trunc(exact.owed); exact.owed -= whole;
  if (whole) tell({ studio: 'scrollBy', y: whole });
}
/** Two fingers sliding over a page that is zoomed in: any direction, and past the edge the page itself scrolls on. */
function slide(dx, dy) {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
  const pan = $('pan'), within = (v, most) => Math.min(Math.max(0, v), Math.max(0, most));
  pan.scrollLeft = exact.x = within(kept(pan.scrollLeft, exact.x) + dx, pan.scrollWidth - pan.clientWidth);
  const y = kept(pan.scrollTop, exact.y) + dy;
  pan.scrollTop = exact.y = within(y, pan.scrollHeight - pan.clientHeight);
  if (y !== exact.y) scrollPage((y - exact.y) / scale);
}
// after the fingers have left: only where they moved the page, not a list of its own inside it
const glide = { at: 0, on: false, told: false };
export function glides({ x, y, first }) { if (first) glide.on = performance.now() - glide.at < 250; if (glide.on) slide(x, y); }
const STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2, 3, 4];
export const zoomIn = () => zoomTo(STEPS.find((s) => s > scale * 1.01) ?? MOST);
export const zoomOut = () => zoomTo(STEPS.findLast((s) => s < scale * 0.99) ?? LEAST);
export const zoomFit = () => zoomTo(base());
/** Two fingers on the trackpad, at a point of the window. */
export function pinch({ by, x, y }) {
  const r = $('stage').getBoundingClientRect();
  if (!(by > 0) || !shown || x < r.left || x > r.right || y < r.top || y > r.bottom) return;
  zoomTo(scale * by, x - r.left, y - r.top);
}
// a browser reports a pinch as a wheel with ctrl held; the frame passes on those made over the page
const wheel = (e) => Math.exp(-Math.max(-50, Math.min(50, e.deltaY)) * 0.01);
$('stage').addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); pinch({ by: wheel(e), x: e.clientX, y: e.clientY }); } }, { passive: false });
new ResizeObserver(fit).observe($('stage'));
