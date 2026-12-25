// Turns the model's HTML into something to show, keep or share.
//
// The model writes one HTML file that loads React and Babel from a CDN and carries its JSX in a
// <script type="text/babel">. Here that JSX is compiled once, in this window, so that
//   - the preview needs no network and no Babel, and starts at once,
//   - a syntax error is caught here, with its line, before anything is shown,
//   - an exported page is one small file that works offline.

export const CDN = {
  react: 'https://cdn.jsdelivr.net/npm/react@18.3.1/umd/react.production.min.js',
  dom: 'https://cdn.jsdelivr.net/npm/react-dom@18.3.1/umd/react-dom.production.min.js',
  babel: 'https://cdn.jsdelivr.net/npm/@babel/standalone@7.26.10/babel.min.js',
  chart: 'https://cdn.jsdelivr.net/npm/chart.js@4.5.1/dist/chart.umd.min.js',
};

const BABEL_TAG = /<script\b[^>]*type=["']text\/(?:babel|jsx)["'][^>]*>/i;
const LIB_TAG = /[ \t]*<script\b[^>]*\bsrc=["'][^"']*(?:\/react@|\/react-dom@|\/react\/|\/react-dom\/|babel[^"']*standalone|babel-standalone|\/chart\.js)[^"']*["'][^>]*>\s*<\/script>\n?/gi;

/** The HTML document inside a reply: without code fences or a sentence around it. */
export function extractHtml(text) {
  const start = text.search(/<!doctype html|<html[\s>]/i);
  if (start < 0) return { html: '', complete: false, before: text.trim() };
  const end = text.toLowerCase().lastIndexOf('</html>');
  const complete = end > start;
  return {
    html: text.slice(start, complete ? end + 7 : undefined).trimEnd(),
    complete,
    before: text.slice(0, start).replace(/```\w*\s*$/, '').trim(),
  };
}

/** Where the JSX is: { open, from, to, code }, or null for a page without any. */
export function findScript(html) {
  const m = BABEL_TAG.exec(html);
  if (!m) return null;
  const from = m.index + m[0].length;
  const close = html.toLowerCase().indexOf('</script>', from);
  const to = close < 0 ? html.length : close;
  return { open: m.index, from, to, end: close < 0 ? html.length : close + 9, code: html.slice(from, to), closed: close >= 0 };
}

export function titleOf(html) {
  const t = /<title>([\s\S]*?)<\/title>/i.exec(html)?.[1].trim();
  return t ? t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&rsquo;/g, '’').replace(/&mdash;/g, '—').replace(/&middot;/g, '·') : '';
}

/** Compile JSX. Returns { js } or { error: { message, line, column } }, the line counted in `code`. */
export function compile(code, Babel, plugins = []) {
  try {
    return { js: Babel.transform(code, { presets: ['react'], plugins, filename: 'page.jsx', compact: false }).code };
  } catch (e) {
    const message = String(e.message).replace(/^\/?page\.jsx: /, '').split('\n')[0].replace(/ \(\d+:\d+\)$/, '');
    return { error: { message, line: e.loc?.line || 0, column: e.loc?.column || 0 } };
  }
}

/**
 * Typing slips a small model makes, and copies when asked to fix them: a bracket too many or too few,
 * a tag left open. At the place the compiler names, try each one-character correction and keep one
 * that compiles, or that gets the compiler furthest past it. Returns { html, clean }: clean says that
 * the page compiles now; without it only some slips were found. Null when nothing helped.
 */
export function repair(html, Babel) {
  const s = findScript(html);
  if (!s) return null;
  let code = s.code;
  const done = (clean) => (clean || code !== s.code ? { html: html.slice(0, s.from) + code + html.slice(s.to), clean } : null);
  const offset = (c, e) => { let at = 0; for (let i = 1; i < e.line; i++) at = c.indexOf('\n', at) + 1; return at + e.column; };
  for (let round = 0; round < 6; round++) {
    const { error } = compile(code, Babel);
    if (!error) return done(true);
    if (!error.line) return done(false);
    const at = offset(code, error), tries = [], line = code.lastIndexOf('\n', at - 1) + 1;
    const cut = (i) => { if (/[)\]}>,;(]/.test(code[i] || '')) tries.push(code.slice(0, i) + code.slice(i + 1)); };
    const put = (i, t) => tries.push(code.slice(0, i) + t + code.slice(i));
    cut(at); for (let i = at - 1; i >= Math.max(line, at - 3); i--) cut(i);
    const open = /closing tag for <([\w.]+)>/.exec(error.message)?.[1];
    if (open) { put(at, `</${open}>`); put(line, `</${open}>\n`); }
    for (const t of [')', '}', ']', ',', ';', '>', '"', '`']) { put(at, t); if (code[at - 1] === ' ' || code[at - 1] === '\n') put(code.slice(0, at).trimEnd().length, t); }
    let best = null, far = at + 40;
    for (const t of tries) {
      const e = compile(t, Babel).error;
      if (!e) { best = t; break; }
      const reached = offset(t, e);
      if (reached > far) { far = reached; best = t; }
    }
    if (!best) return done(false);
    code = best;
  }
  return done(false);
}

const inScript = (js) => js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const usesCharts = (code) => /<Data(?:Chart|Total|Filter)\b|\bDataChart\s*[,)]/.test(code);

function dataScript(data) {
  return `<script>window.DATA = ${inScript(JSON.stringify(data)).replace(/\u2028|\u2029/g, ' ')};</script>`;
}

/** Put markup right after <head> (before anything the page loads), or at the very start. */
function intoHead(html, markup) {
  const m = /<head[^>]*>/i.exec(html);
  if (!m) return markup + html;
  const at = m.index + m[0].length;
  return html.slice(0, at) + '\n' + markup + html.slice(at);
}
function beforeBodyEnd(html, markup) {
  const at = html.toLowerCase().lastIndexOf('</body>');
  return at < 0 ? html + markup : html.slice(0, at) + markup + '\n' + html.slice(at);
}

const NONE = { names: [], code: '', photo: '', tables: [] };
/**
 * The rows a page is given: only of the tables it uses, and only the columns its charts and parts
 * name. A page is made to be shared. Code that reads a table by itself gets all of it.
 */
export function rowsFor(code, data, parts = NONE) {
  const out = {}, tags = (n) => [...code.matchAll(new RegExp(`<${n}\\b(?:[^>"'{]|"[^"]*"|'[^']*'|\\{(?:[^{}]|\\{[^{}]*\\})*\\})*>`, 'g'))].map((m) => m[0]);
  for (const [name, rows] of Object.entries(data)) {
    const use = `DATA\\s*(?:\\.\\s*${name}\\b|\\[\\s*["']${name}["']\\s*\\])`, count = (t) => t.match(new RegExp(use, 'g'))?.length || 0;
    const charts = tags('DataChart').filter((t) => new RegExp(`\\sdata=\\{\\s*${use}\\s*\\}`).test(t) && ['x', 'y'].every((k) => { const v = new RegExp(`\\s${k}=("[^"]*"|\\{[^{}]*\\})`).exec(t)?.[1].match(/"[^"]*"|'[^']*'/g); return v?.every((s) => s.slice(1, -1) in (rows[0] || {})); }));       // one that names no column of the table finds its own
    if (count(code) > charts.length || (/\bDATA\b/.test(code) && !/\bDATA\s*(?:\.\s*\w|\[\s*["'])/.test(code))) { out[name] = rows; continue; }
    const t = parts.tables?.find((x) => x.name === name), placed = Object.entries(t?.needs || {}).map(([n, c]) => [tags(n), c]).filter(([l]) => l.length);
    if (!charts.length && !placed.length) continue;
    const said = [...charts, ...placed.flatMap(([l]) => l)].join(' '), needs = new Set(placed.flatMap(([, c]) => c));
    const columns = Object.keys(rows[0] || {}).filter((c) => needs.has(c) || said.includes(JSON.stringify(c)) || said.includes(`'${c}'`));
    out[name] = rows.map((r) => Object.fromEntries(columns.map((c) => [c, r[c]])));
  }
  return out;
}
/** The scripts a page's code asks for besides React: its data, the charts, the ready parts. */
function needs(code, { Babel, charts, data, parts, chartLib }) {
  const placed = parts.names.some((n) => new RegExp(`<${n}\\b`).test(code)), out = [], rows = rowsFor(code, data, parts);
  const script = (jsx) => { const c = compile(jsx, Babel); return c.js ? [`<script>${inScript(c.js)}</script>`] : []; };
  if (placed || Object.keys(rows).length) out.push(dataScript(rows));
  if (placed || usesCharts(code) || /\bnew Chart\b|\bChart\.\w/.test(code)) out.push(chartLib);
  if (placed || usesCharts(code)) out.push(`<script>${inScript(charts)}</script>`);
  if (placed) out.push(...script(parts.code));
  if (parts.photo && /<Photo\b/.test(code)) out.push(...script(parts.photo));
  return out;
}

/**
 * What a page may load while it is shown here: pictures, fonts, styles and the usual script libraries.
 * No connections, frames or forms. A picture's address can still carry a little text out: pages use
 * pictures from anywhere, so that is left open, and the README says so.
 */
export const POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com https://cdn.tailwindcss.com https://esm.sh https://code.jquery.com https://d3js.org; worker-src blob:; style-src 'unsafe-inline' https:; img-src https: data: blob:; font-src https: data:; media-src https: data: blob:; form-action 'none'; base-uri 'none'">`;

/** The same for a page's plain scripts. Its line count stays: errors are told by line. */
const guardPlain = (html, Babel) => html.replace(/(<script(?![^>]*\b(?:src|type=["']?(?:text\/babel|application\/|importmap)))[^>]*>)([\s\S]*?)(<\/script>)/gi, (all, open, code, end) => {
  if (!/\b(?:for|while|do)\b/.test(code)) return all;
  try { return open + inScript(Babel.transform(code, { plugins: [guard], retainLines: true, sourceType: /type=["']?module/i.test(open) ? 'module' : 'script' }).code) + end; } catch { return all; }
});
/** Babel plugin: a loop that runs for two seconds without a pause is ended with an error. In WebKit the page shares its thread with the studio. */
export const guard = ({ types: t, template }) => {
  const start = template.statement('let ID = [0, 0];'), check = template.statement("if ((++ID[0] & 1023) === 0 && Date.now() - (ID[1] = ID[1] || Date.now()) > 2000) throw new Error(globalThis.__loop = 'A loop in this page never ends, so it was stopped.');");
  return { visitor: { Loop(p) {
    let waits = false; p.traverse({ Function(f) { f.skip(); }, AwaitExpression() { waits = true; }, YieldExpression() { waits = true; } });
    if (waits || p.node.guarded) return;
    p.node.guarded = true; const ID = p.scope.generateUidIdentifier('loop');
    p.ensureBlock(); p.get('body').unshiftContainer('body', check({ ID }));
    // a label belongs to the loop: the counter goes before it
    (p.parentPath.isLabeledStatement() ? p.parentPath : p).insertBefore(start({ ID }));
  } } };
};

/**
 * A page that runs without Babel: { html } or { error }.
 *   lib(name)  the <script> tag for 'react' | 'dom' | 'chart' (a local URL or the code itself)
 *   head       markup to put first (the preview's reporter);  plugins  for Babel (the preview's marks)
 *   charts     source of charts.js;  data  the attached tables' rows
 *   parts      { names, code }: ready components for the data, loaded when the page places one
 */
export function build(html, { Babel, lib, charts = '', data = {}, parts = NONE, head = '', plugins = [] }) {
  if (plugins.includes(guard)) html = guardPlain(html, Babel);
  const s = findScript(html);
  if (!s) return { html: intoHead(html, head) };
  const out = compile(s.code, Babel, plugins);
  if (out.error) {
    const before = html.slice(0, s.from).split('\n').length - 1;
    return { error: { ...out.error, line: out.error.line + before } };
  }
  const first = [head, lib('react'), lib('dom'), ...needs(s.code, { Babel, charts, data, parts, chartLib: lib('chart') })];
  let page = html.slice(0, s.open) + html.slice(s.end);
  page = page.replace(LIB_TAG, '');
  page = beforeBodyEnd(page, `<script>\n${inScript(out.js)}\n</script>`);
  return { html: intoHead(page, first.filter(Boolean).join('\n')) };
}

/** The page as the model wrote it, for editing elsewhere. Charts and data come along if it uses them. */
export function source(html, { Babel, charts = '', data = {}, parts = NONE } = {}) {
  const s = findScript(html);
  if (!s) return html;
  const extra = needs(s.code, { Babel, charts, data, parts, chartLib: `<script src="${CDN.chart}"></script>` });
  if (!extra.length) return html;
  return html.slice(0, s.open) + extra.join('\n') + '\n' + html.slice(s.open);
}

/**
 * What can already be shown of a page that is still being written: its CSS, and every finished
 * section that needs no props, in the order they were written. Null when there is nothing yet.
 */
export function draft(html) {
  const s = findScript(html);
  if (!s) return null;
  if (s.closed) return { html, sections: [], done: true };
  const pad = topIndent(s.code);
  // a statement is finished when the next one at the same depth has begun
  const starts = [...s.code.matchAll(new RegExp(`^${pad}(?:const|let|var|function|class|ReactDOM)\\b`, 'gm'))].map((m) => m.index);
  if (starts.length < 2) return null;
  const code = s.code.slice(0, starts.at(-1));
  const names = [...code.matchAll(new RegExp(`^${pad}(?:function ([A-Z]\\w*)\\(\\s*\\)|const ([A-Z]\\w*) = \\(\\s*\\) =>)`, 'gm'))].map((m) => m[1] || m[2]);
  // leave out the ones another section already contains, and icons and the like
  const sections = names.filter((n) => !new RegExp(`<${n}\\b`).test(code) && !/Icon|Logo|Mark$|Provider$/.test(n));
  if (!sections.length) return null;
  const app = `
class DraftPart extends React.Component {
  constructor(p) { super(p); this.state = { bad: false }; }
  static getDerivedStateFromError() { return { bad: true }; }
  render() { return this.state.bad ? null : this.props.children; }
}
ReactDOM.createRoot(document.getElementById("root")).render(<>${sections.map((n) => `<DraftPart key="${n}"><${n} /></DraftPart>`).join('')}</>);`;
  return { html: html.slice(0, s.from) + code + app + '\n</script>\n</body>\n</html>', sections, done: false };
}

/** How far the page's top-level statements are indented. */
export const topIndent = (code) => /^([ \t]*)(?:const|let|var|function|class)\b/m.exec(code)?.[1] ?? '';

/** The source of one top-level component: { from, to, code }, offsets in the document. */
export function component(html, name) {
  const s = findScript(html);
  if (!s) return null;
  if (!/^[\w$]+$/.test(name || '')) return null;
  const re = new RegExp(`^([ \\t]*)(?:function ${name}\\b|(?:const|let|var) ${name}\\b|class ${name}\\b)`, 'm');
  const m = re.exec(s.code);
  if (!m) return null;
  const next = new RegExp(`^${m[1]}(?:const|let|var|function|class|ReactDOM|//|/\\*)`, 'gm');
  next.lastIndex = m.index + m[0].length;
  const to = next.exec(s.code)?.index ?? s.code.length;
  const code = s.code.slice(m.index, to).trimEnd();
  return { from: s.from + m.index, to: s.from + m.index + code.length, code };
}

/** The top-level function an error message is about, by the words it quotes; '' when that is not clear. */
export function culprit(html, message) {
  const word = /([\w$]+) is not (?:a function|defined|iterable)|\(reading ['"](\w+)['"]\)|property ['"](\w+)['"]/.exec(message)?.slice(1).find(Boolean), s = findScript(html);
  if (!word || !s) return '';
  const found = [...s.code.matchAll(new RegExp(`^${topIndent(s.code)}(?:function (\\w+)|const (\\w+) = (?:\\([^()\\n]*\\)|\\w+) =>)`, 'gm'))].map((m) => m[1] || m[2]).filter((n) => new RegExp(`\\b${word.replace(/\$/g, '\\$')}\\b`).test(component(html, n)?.code || ''));
  return found.length === 1 || (found.length === 2 && found.includes('App')) ? found.find((n) => n !== 'App') || found[0] : '';
}

/** The page without its own versions of what is loaded for it: DataChart and its kin, and the ready parts. */
export function dropOwnParts(html, names = [], before = '') {
  // what the page had already is its own business
  for (const name of ['useRows', 'DataChart', 'DataTotal', 'DataFilter', ...(names.length ? ['DATA'] : []), ...names])
    if (!before || !component(before, name)) for (let c; (c = component(html, name));) html = html.slice(0, c.from) + html.slice(c.to).replace(/^\s*\n/, '');
  return html;
}

/** An icon drawn without a size fills the button it is in. This gives it the size of the words, and any rule of the page wins over it. */
const ICONS = ':where(button, [role=button], a[class*="btn"], a[class*="button"], a[class*="cta"]) :where(svg:not([width])) { width: 1.15em; height: 1.15em; flex: none; }';
export const sizeIcons = (html) => (/<svg(?![^>]*\swidth=)/.test(html) && !html.includes(ICONS) ? html.replace(/<style[^>]*>\n?/i, (s) => `${s}    ${ICONS}\n`) : html);

/** Names of the page's top-level components. */
export function components(html) {
  const s = findScript(html);
  if (!s) return [];
  return [...s.code.matchAll(new RegExp(`^${topIndent(s.code)}(?:function|const) ([A-Z]\\w*[a-z]\\w*)\\s*(?:\\(|= (?:\\(|React\\.memo))`, 'gm'))].map((m) => m[1]);
}

/** The page's palette: the colours among its :root variables, [{ name, hex }]. */
export function palette(html) {
  const now = new Map();       // a later :root rule wins, as in the browser; those inside @media do not count
  const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n').replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  for (const [, root] of css.matchAll(/:root\s*\{([^}]*)\}/g)) for (const [, name, c] of root.matchAll(/(--[\w-]+)\s*:\s*(#(?:[0-9a-f]{6}|[0-9a-f]{3}))\s*(?=;|$)/gi)) now.set(name, (c.length === 4 ? '#' + [...c.slice(1)].map((x) => x + x).join('') : c).toLowerCase());
  return [...now].map(([name, hex]) => ({ name, hex }));
}
/** The page with some of those colours changed: { '--name': '#rrggbb' }. Later :root rules win, so all are changed. */
export const recolour = (html, colours) => html.replace(/:root\s*\{[^}]*\}/g, (rule) => rule.replace(/(--[\w-]+)(\s*:\s*)(#[0-9a-f]{3,6})\b/gi, (all, name, sep) => (colours[name] ? name + sep + colours[name] : all)));

/** A word for a colour, as a person would say it. */
export function colourName(hex) {
  const n = parseInt((hex.length === 4 ? hex.replace(/[0-9a-f]/gi, '$&$&') : hex).slice(1, 7), 16), [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((x) => x / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min, sat = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  if (l > 0.96) return 'white'; if (l < 0.07) return 'black';
  if (sat < 0.12) return l > 0.75 ? 'light grey' : l < 0.3 ? 'dark grey' : 'grey';
  const hue = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  const word = hue < 12 || hue >= 345 ? 'red' : hue < 42 ? (l < 0.35 ? 'brown' : 'orange') : hue < 68 ? 'yellow' : hue < 160 ? 'green' : hue < 192 ? 'teal' : hue < 255 ? 'blue' : hue < 290 ? 'purple' : 'pink';
  return (l > 0.82 ? 'pale ' : l < 0.25 ? 'dark ' : '') + word;
}
