// Everything the model is told. SYSTEM is the author's own prompt, word for word: the model was
// trained with it, so additions go after it, and only when they are needed.
//
// The model was trained on one thing: a brief in, a whole page out. Changes are done in steps it can
// follow: say in a few words what to change (a plan of limited length), then continue code whose
// first line is already written. The functions here give each step's words; app.js runs them.
import { findScript, component, components, titleOf, colourName, topIndent as top } from './page.js';
import { tablePrompt, facts, shape, plainLetters } from './data.js';
import { colourOf } from './edit.js';
import { photoPart } from './web.js';

export const SYSTEM = `You design and build polished HTML experiences in React. Turn each brief into the format that best serves its audience and goal: a website or interface, a slide presentation, or an informational page. Follow the requested format when the brief specifies one.

Return only one complete HTML document, from <!doctype html> through </html>. Write all visible text in natural English and set the document language to en. The page must render when opened directly in a browser, without a build step.

Load these scripts in this order:
https://cdn.jsdelivr.net/npm/react@18.3.1/umd/react.production.min.js
https://cdn.jsdelivr.net/npm/react-dom@18.3.1/umd/react-dom.production.min.js
https://cdn.jsdelivr.net/npm/@babel/standalone@7.26.10/babel.min.js

Put all CSS in one <style> block. Put all JSX in one <script type="text/babel" data-presets="react"> block after <div id="root"></div>. Mount with ReactDOM.createRoot(document.getElementById("root")).render(<App />). Use named function components for major sections or slides and descriptive class names so the work can later be moved into Vite.

For websites and interfaces, organize the page around the main visitor task. Make navigation and the interactions requested in the brief work.

For presentations, give each slide one main point and arrange the slides around the takeaway or decision. Provide on-screen navigation and a Save as PDF button that opens the browser print dialog. In print, show all slides in order, with one complete slide per A4 landscape page. Hide on-screen controls and avoid clipped content or blank pages.

For informational pages, make the main takeaway easy to find. Use headings, diagrams, tables, or examples when they help explain the subject. Preserve figures and claims supplied in the brief. Label fictional data as illustrative when needed.

Use semantic markup, visible keyboard focus, and responsive layouts that work at 390px and 1440px. You may choose publicly accessible images that fit the brief. Use direct image URLs, descriptive alt text, and a styled fallback that preserves the layout if an image fails to load.`;

export const CHARTS = `A React component for charts, DataChart, is already loaded in the page. Use it for every chart; do not define it, import it or draw charts by hand.
<DataChart type="bar" data={rows} x="month" y="sales" />
type: bar, line, area, pie, donut, scatter or radar. data: an array of objects. x: the label key. y: a number key, or several as {["sales", "returns"]}. Optional: stacked, horizontal, height={320}, prefix="$", suffix="%", colors={["#0f766e", "#d97706"]}, agg="sum" or "mean" or "count" to combine rows that share the same x.`;

// old: how names were made before letters lost only their marks. Pages saved then still use them
const pascal = (k, old) => { const w = (old ? String(k).normalize('NFKD') : plainLetters(String(k))).replace(/[^\w ]|_/g, ' ').trim().split(/\s+/).map((x) => (x[0] || '').toUpperCase() + x.slice(1)).join(''); return /^[A-Z]/.test(w) ? w : 'Value' + w; };
/** The working parts for a table: charts, totals and filters as components without props, ready to place. */
export function parts(t) {
  // t.own: what tells this table's parts from another's, settled once when it is attached: name() below
  const { measure, measures, time, groups } = shape(t), own = t.own ?? '', rows = `${t.name}Rows`, q = (v) => `{${JSON.stringify(v)}}`;
  const M = measure ? pascal(measure, t.old) : 'Rows', count = measure ? '' : ' agg="count"';
  const chart = (key, type, what) => ({ columns: [key, measure].filter(Boolean), name: `${own}${M}By${pascal(key, t.old)}`, what, jsx: `<DataChart type="${type}" data={useRows(${rows})} x=${q(key)} y=${q(measure || key)}${count} height={300} />` });
  return [
    ...(measures.length ? measures : [null]).slice(0, 3).map((k) => ({ columns: [k, time].filter(Boolean), name: `${own}Total${k ? pascal(k, t.old) : 'Rows'}`, what: `a figure with its label${time ? ' and how the latest ' + time + ' compares' : ''}`, jsx: `<DataTotal rows={${rows}}${k ? ` y=${q(k)}` : ''}${time ? ` time=${q(time)}` : ''} />` })),
    time && chart(time, 'line', `a line chart of ${measure || 'rows'} over time`), ...groups.map((g) => chart(g, 'bar', `a bar chart of ${measure || 'rows'} by ${g}`)),
    ...groups.map((g) => ({ columns: [g], name: `${own}${pascal(g, t.old)}Filter`, what: `buttons that filter the charts and totals below by ${g}; place it above them`, jsx: `<DataFilter by=${q(g)} rows={${rows}} />` })),
  ].filter(Boolean).map((p, i, all) => {      // headings in other scripts can come down to the same name
    const same = all.slice(0, i).filter((o) => o.name === p.name).length; return same ? { ...p, name: p.name + (same + 1) } : p;
  });
}
/** Give every table its prefix: none for the first, its name for the others. A prefix never changes, so pages keep working. saved: from before prefixes were kept, when two tables both had one. */
export function name(tables, saved) {
  const old = saved && tables.every((t) => t.own === undefined);
  for (const t of tables) if (t.own === undefined) { if (old) t.old = true; t.own = (old && tables.length > 1) || tables.some((o) => o !== t && o.own === '') ? pascal(t.name, t.old) : ''; }
  return tables;
}
/** The same parts as a script for the page: { names, code }. */
export function partsOf(data, photos) {
  const tables = name(Object.values(data)), all = tables.flatMap((t) => parts(t).map((p) => ({ ...p, table: t.name })));
  const table = all.length ? `(() => {\n${tables.map((t) => `const ${t.name}Rows = DATA.${t.name} || [];`).join('\n')}\n${all.map((p) => `window.${p.name} = function ${p.name}(own) { return ${p.jsx.replace(/ \/>$/, ' {...own} />')}; };`).join('\n')}\n})();\n` : '';
  const names = all.map((p) => p.name), pics = photoPart(photos);
  return { names, photo: pics, tables: tables.map((t) => ({ name: t.name, needs: Object.fromEntries(all.filter((p) => p.table === t.name).map((p) => [p.name, p.columns])) })), code: `${table}window.__parts = ${JSON.stringify([...names, 'Photo'])};` };
}
const given = (t) => `Findings from ${t.file}. Use these figures exactly as they are, and no others, and call something the highest or lowest only where this list does. Write for the reader of the page: not about this list, or about how figures were supplied. No currency is known, so write none unless the request names it:\n${facts(t).map((f) => '- ' + f).join('\n')}\n\nA script of the page has loaded these finished components. Place each one you need inside your own cards and sections, without props and without defining it:\n${parts(t).map((p) => `<${p.name} /> ${p.what}`).join('\n')}`;

const COMPACT = 'Keep the page compact: at most five sections that fit about two screens, and short CSS (under 90 rules) with shared classes instead of a class for every element.';

/** A new page from a brief: [system, user]. */
export function brief({ text, data = {}, style = '', charts = true, compact = false }) {
  const tables = Object.values(data);
  return [[SYSTEM, (charts && !tables.length) || text.includes('<DataChart') ? CHARTS : '', style && 'House style for every page:\n' + style].filter(Boolean).join('\n\n'),
    [text, compact ? COMPACT : '', ...name(tables).map(given)].filter(Boolean).join('\n\n')];
}

/** How the plan of a new page begins and ends when data is attached: left alone, the model makes up rows, adds them up in its head and draws its own charts. */
export const lead = ({ data = {} }) => (Object.keys(data).length ? 'The figures are worked out already and the charts, totals and filters exist as components, so this page needs no calculations and no chart code. My work is the layout, the headline, the short texts around the figures, and the look. ' : '');
export function decided({ data = {} }) {
  const tables = Object.values(data), all = name(tables).flatMap(parts);
  return `\n\nDecided: I place ${all.map((p) => `<${p.name} />`).join(', ')} in my sections, define no chart, total or filter myself, and write figures only as they are given. Each section is its own component; App only puts them in order.`;
}

export const SCRIPT = '<script type="text/babel"';
/**
 * A chart component the model has just begun to write by hand: { at, body }, where `body` finishes it
 * with DataChart. It will not be talked out of writing these, and draws them badly.
 */
export function handChart(text, from = 0) {
  const re = /^([ \t]*)function (\w*(?:Chart|Graph|Plot|Sparkline|Donut|Pie|Bars|Trend)\w*)\(\{([^{}]*)\}\) \{/gm; re.lastIndex = from;
  for (let m; (m = re.exec(text));) {
    if (m[2] === 'DataChart') return { at: m.index, body: `${m[1]}// DataChart is loaded by the scripts above.\n\n` };
    const props = m[3].split(',').map((p) => /^\s*(\w+)/.exec(p)?.[1]).filter(Boolean);
    if (!props.some((p) => /^(data|rows|list|items|points|series|values|dataset)$/.test(p)) || props.includes('children')) continue;
    const type = /line|trend|area|spark|time/i.test(m[2]) ? 'line' : /donut|pie/i.test(m[2]) ? 'donut' : 'bar';
    return { at: m.index + m[0].length, body: `\n${m[1]}  return <DataChart type="${type}" {...{ ${props.join(', ')} }} />;\n${m[1]}}\n\n` };
  }
  return null;
}

/** Everything before the script, made whole when it ended early: the last full CSS rule, then the parts that must follow. */
export function closeTop(text) {
  if (/<div id="root">\s*<\/div>/.test(text)) return text.trimEnd() + '\n  ';
  if (!/<\/style>/i.test(text)) {
    let depth = 0, safe = 0; const from = text.search(/<style[^>]*>/i);
    if (from < 0) return text + '\n</head>\n<body>\n  <div id="root"></div>\n  ';
    for (let i = from; i < text.length; i++) { if (text[i] === '{') depth++; else if (text[i] === '}' && --depth === 0) safe = i + 1; }
    text = text.slice(0, safe || text.length) + '\n  </style>';
  }
  const libs = ['react@18.3.1/umd/react', 'react-dom@18.3.1/umd/react-dom'].map((f) => `  <script src="https://cdn.jsdelivr.net/npm/${f}.production.min.js"></script>`).concat('  <script src="https://cdn.jsdelivr.net/npm/@babel/standalone@7.26.10/babel.min.js"></script>').join('\n');
  return `${text.trimEnd()}${/react-dom@/.test(text) ? '' : '\n' + libs}${/<\/head>/i.test(text) ? '' : '\n</head>'}${/<body/i.test(text) ? '' : '\n<body>'}\n  <div id="root"></div>\n  `;
}
/**
 * The first lines of a page's script when data is attached. The model gets no rows to see: given
 * any, it computes and plots by itself, badly. Its first section is begun, or it writes one big App.
 */
export const scriptStart = (data, photos = []) => `${SCRIPT} data-presets="react">
    const { useState, useEffect, useRef } = React;

    // Loaded by the scripts above, to be placed without props in the sections below:
${[...partsOf(data).names.map((n) => `<${n} />`), ...photos.map((p, i) => `<Photo n={${p.n}} /> ${p.title.slice(0, 60)}`)].map((l) => `    // ${l}`).join('\n')}

    function Header() {
      return (
`;

// ---------------------------------------------------------------- what to change

const visible = (c) => [...c.matchAll(/>\s*([A-Za-z0-9][^<>{}]{2,60}?)\s*</g)].map((m) => m[1].replace(/\s+/g, ' ')).slice(0, 5).join(' / ');
/** Requests for something the page does not have yet. */
export const isNew = (t) => /^\W*(?:please\s+|can you\s+)?(?:add|insert|include|append|create)\b/i.test(t) && /\b(section|slide|chart|graph|table|timeline|faq|testimonials?|gallery|block|panel|at the (?:end|bottom|top)|to the page|<DataChart)\b/i.test(t);

/** Requests about the look of the whole page. */
export const isLook = (t) => /\b(everywhere|throughout|whole page|entire page|all over|overall|site-?wide|page-?wide|every section|all sections|dark mode|light mode|colou?r scheme|palette|theme)\b/i.test(t);

/** Which part a request is about: { names, system, user, grammar }. The grammar allows only names that exist. */
export function route(html, change) {
  const names = components(html).filter((n) => n !== 'App');
  const line = (n) => {
    const c = component(html, n)?.code || '';
    const tags = ['h1', 'nav', 'table', 'DataChart', 'svg', 'button', 'form', 'img'].filter((t) => c.includes('<' + t)).join(' ');
    const classes = [...new Set([...c.matchAll(/className="([\w -]+)"/g)].map((m) => m[1]))].slice(0, 7).join(', ');
    return `${n} | has: ${tags || '-'} | classes: ${classes || '-'} | text: ${visible(c) || '-'}`;
  };
  return {
    names, system: 'You decide which part of a page a change request is about. Answer with one name.',
    user: `Sections of the page "${titleOf(html)}":\n${names.map(line).join('\n')}\n\nSTYLE | colours, fonts or spacing of the whole page\nNEW | a section that does not exist yet\n\nRequest: ${change}`,
    grammar: 'root ::= ' + [...names, 'STYLE', 'NEW'].map((n) => JSON.stringify(n)).join(' | '),
  };
}

const css = (html) => [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
const flat = (t) => t.replace(/\s+/g, ' ').trim();
/** The rules of a stylesheet in order: { at: '@media (…)' or '', sel, body }. A rule that is cut off is left out. */
export function rulesOf(text) {
  const out = [], t = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@import[^;]*;/g, '');
  const read = (from, to, at) => {
    for (let i = from; i < to;) {
      const open = t.indexOf('{', i); if (open < 0 || open >= to) return;
      let depth = 1, end = open + 1; while (end < to && depth) { if (t[end] === '{') depth++; else if (t[end] === '}') depth--; end++; }
      if (depth) return;
      const sel = flat(t.slice(i, open));
      if (/^@(media|supports|container|layer)\b/.test(sel) && !at) read(open + 1, end - 1, sel); else out.push({ at, sel, body: flat(t.slice(open + 1, end - 1)) });
      i = end;
    }
  };
  read(0, t.length, '');
  return out;
}
/** Rules as text, one per line, neighbours with the same condition in one block. */
export function print(rules) {
  const out = [];
  for (let i = 0; i < rules.length;) {
    const { at } = rules[i]; let n = i; while (n < rules.length && rules[n].at === at) n++;
    const lines = rules.slice(i, n).map((r) => `${r.sel} { ${r.body} }`);
    out.push(at ? `${at} {\n${lines.map((l) => '  ' + l).join('\n')}\n}` : lines.join('\n')); i = n;
  }
  return out.join('\n');
}
// the model does not know by sight that #e76f51 is the orange
const named = (r) => (r.sel === ':root' ? { ...r, body: r.body.replace(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi, (c) => `${c} /* ${colourName(c)} */`) } : r);
const fit = (rules, max) => { let n = 0; rules = rules.map(named); return print(rules.filter((r) => (n += r.sel.length + r.body.length + 8) < max)); };
/** The CSS a piece of JSX uses: the page's variables, and the rules for the classes in it. */
export function cssFor(html, code, max = 9000) {
  const words = new Set([...code.matchAll(/["'`\s]([a-z][\w-]*)(?=["'`\s])/g)].map((m) => m[1]));
  const tags = new Set([...code.matchAll(/<([a-z]\w*)/g)].map((m) => m[1]));
  return fit(rulesOf(css(html)).filter(({ sel }) => sel === ':root' || [...sel.matchAll(/\.([\w-]+)/g)].some((c) => words.has(c[1])) || tags.has(sel)), max);
}
/** What a component uses from the rest of the page, so that it is not written a second time. */
function around(html, name, code) {
  const s = findScript(html);
  const heads = [...s.code.matchAll(/^[ \t]*(const|let|var|function) (\{[^}]*\}|\w+)([^\n]*)/gm)].filter((m) => m[0].search(/\S/) <= (/^[ \t]*/.exec(s.code.slice(s.code.search(/^[ \t]*(?:const|function)/m)))[0].length));
  const used = heads.filter((m) => !m[2].startsWith('{') && m[2] !== name && m[2] !== 'App' && new RegExp(`\\b${m[2]}\\b`).test(code)).map((m) => {
    if (m[1] === 'function') return `function ${m[2]}${m[3].replace(/\{\s*$/, '').trimEnd()}`;
    const at = m.index, body = s.code.slice(at, at + 260).trim().replace(/\s+/g, ' ');
    return body.length > 220 ? body.slice(0, 220) + ' …' : body;
  });
  return used.length ? `Already defined elsewhere in the page, in reach of this component. Use them; do not define them again:\n${used.join('\n')}` : '';
}
// the figures come worked out here too: given only the rows, the model adds them up by itself, and wrong
const extras = (text, data) => { const tables = name(Object.values(data)); return [/DataChart|chart|graph|plot/i.test(text) && (!tables.length || text.includes('<DataChart')) ? CHARTS : '', ...tables.map(given), ...tables.filter((t) => text.includes('DATA.' + t.name)).map(tablePrompt)]; };

/** Figures in the page's words that are neither in the data, nor worked out from it here, nor asked for, nor there before. */
export function strange(html, before, data, request) {
  const tables = Object.values(data); if (!tables.length) return [];
  const code = (h) => (findScript(h)?.code || '').replace(/\s[\w-]+=(?:"[^"]*"|'[^']*'|\{\{[^{}]*\}\}|\{[^{}]*\})/g, ' ').replace(/\/\/[^\n]*|https?:[^\s"'<]+/g, ' ');
  const figures = (t) => [...t.matchAll(/(?<![\w#.,-]|[*/] )(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?![\w-]|[.,]\d)/g)].map((m) => m[0]), value = (s) => parseFloat(s.replace(/,/g, ''));
  const known = new Set(figures([tables.flatMap(facts).join(' '), request].join(' ')).map(value));
  for (const t of tables) { known.add(t.rows.length); for (const r of t.rows) for (const v of Object.values(r)) if (typeof v === 'number') known.add(v); }
  const list = [...known], had = new Set(before ? figures(code(before)) : []);
  // small numbers count things on the page, and years are dates
  return [...new Set(figures(code(html)))].filter((s) => { const v = value(s), digits = (s.split('.')[1] || '').length; return s.replace(/\D/g, '').length > 2 && !(digits === 0 && v >= 1900 && v <= 2100) && !had.has(s) && !list.some((k) => Math.abs(k - v) <= 0.5 / 10 ** digits); });
}

const PART = 'You edit React pages. You get one component of a page, the CSS rules it uses, and a change to make. Return the complete new version of that component in one ```jsx block, then in one ```css block only the rules that are new or different. Keep the component\'s name, its props and everything the change does not mention.';
/** Change one component: [system, user]. */
export function part({ html, name, change, picked, data = {} }) {
  const code = component(html, name).code;
  return [PART, [`Component ${name} of the page "${titleOf(html)}":\n\`\`\`jsx\n${code}\n\`\`\``, around(html, name, code), `CSS it uses:\n\`\`\`css\n${cssFor(html, code)}\n\`\`\``, ...extras(change + code, data),
    picked ? `The change is about this element: <${picked.tag}${picked.classes.length ? ` className="${picked.classes.join(' ')}"` : ''}>${picked.text ? ` with the text "${picked.text}"` : ''}.` : '', `Change: ${change}`].filter(Boolean).join('\n\n')];
}

const ITEM = 'You edit one element of a React page. You get the element, the section it stands in, the CSS rules for it, and a change to make. Return the complete new version of that element in one ```jsx block, then in one ```css block only the rules that are new or different. Only this element changes. Keep its handlers, its values in braces and everything the change does not mention.';
/** Change one element: [system, user]. looks: its JSX stays, only rules are asked for. */
export function item({ html, name, change, jsx, text = '', data = {}, looks = false }) {
  const code = component(html, name)?.code || '';
  return [looks ? 'You restyle one element of a web page. You get the element, the CSS rules for it, and a change to make. Return in one ```css block only the rules that are new or different for this element. Do not repeat rules that stay the same.' : ITEM,
    [!looks && code.length < 7000 && code.trim() !== jsx && `The section it stands in, component ${name}, which stays as it is:\n\`\`\`jsx\n${code}\n\`\`\``, `CSS it uses:\n\`\`\`css\n${cssFor(html, jsx, 6000)}\n\`\`\``, ...extras(change + jsx, data),
      `The element:\n\`\`\`jsx\n${jsx}\n\`\`\``, text && `On the page it reads: "${text}"`, `Change: ${change}`].filter(Boolean).join('\n\n')];
}
/** New words for one text of the page: [system, user]. */
export const wording = ({ html, text, change }) => ['You write the texts of web pages. You get one text of a page and what should be different about it. Answer with the new text only, about as long as the old one unless the request says otherwise: no quotation marks, no explanation. Keep its facts.', `The page: "${titleOf(html)}".\n\nThe text: ${text}\n\nChange: ${change}`];
/** Requests about what a text says, not about how it looks. */
export const isWording = (t) => /\b(?:re-?writ\w*|write|re-?word\w*|(?:re-?)?phras\w*|say (?:this|it|that)|sentences?|wording|friendl\w*|formal\w*|translat\w*|simpl(?:er|ify|y put)|short(?:er|en)|longer|catch(?:y|ier)|punch(?:y|ier)|spelling|typos?|grammar)\b/i.test(t) && !/colou?r|background|font|size|big|large|small|bold|italic|underlin|align|cent(?:er|re)|spac|border|corner|dark|light|upper-?case|lower-?case|capital|shadow|hid(?:e|den)|show|animat|wrap|glow|stand out|move|position|column|row\b/i.test(t) && !colourOf(t);
/** What a request sets free: something is to go, or something else is to happen on a click. */
export const frees = (t) => ({ less: /\b(?:remove|delete|drop|without|take (?:away|out|off)|get rid of|no more|leave out|hide)\b/i.test(t), does: /\b(?:click\w*|press\w*|open\w*|link\w*|scroll\w*|submit\w*|go(?:es)? to|jump\w*|when)\b/i.test(t) });
/**
 * Rules for one element only: `own` is a selector that no other element has. Each rule holds for the
 * element itself and for what is inside it, wherever in the rule's selector they stand. Variables set
 * for the whole page are set for the element.
 */
export function onlyFor(own, rules, html = '') {
  const fixed = new Set([...html.matchAll(/className="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/)));
  const outside = (s) => { const out = ['']; let depth = 0; for (const c of s) { if (/[([]/.test(c)) depth++; else if (/[)\]]/.test(c)) depth--; if (c === ',' && !depth) out.push(''); else out[out.length - 1] += c; } return out.map((x) => x.trim()).filter(Boolean); };
  const scope = (sel) => {
    if (/^(?::root|html|body|#root|\*)$/.test(sel)) return [own];
    const parts = sel.match(/(?:\[[^\]]*\]|\([^)]*\)|[^\s>+~[(])+|\s*[>+~]\s*|\s+/g) || [sel];
    // .hero .title → the title itself inside a hero, the hero itself, or either inside the element
    // h1 + p with the h1 chosen would be the paragraph after it: from the marked place on, only downwards
    const at = parts.map((p, i) => (/^\s*[>+~]?\s*$/.test(p) || parts.slice(i).some((x) => /^\s*[+~]\s*$/.test(x)) ? -1 : i)).filter((i) => i >= 0);
    const mark = (p) => p.replace(/^((?:[\w-]+|\*)?(?:[.#][\w-]+|\[[^\]]*\])*)/, `$1${own}`), last = parts.at(-1);
    // the model may name a place around it that it is not in: the element is known without. A class the
    // page only has at times (dark, open) is a condition, and stays
    const bare = parts.length > 1 && !/[+~:]/.test(parts.slice(0, -1).join('')) && [...parts.slice(0, -1).join('').matchAll(/\.([\w-]+)/g)].every((m) => fixed.has(m[1])) ? [mark(last)] : [];
    return [...bare, ...at.map((i) => parts.map((p, j) => (j === i ? mark(p) : p)).join('')), `${own} ${sel}`];
  };
  // an animation gets a name of its own, or it would be another one for the rest of the page
  const list = rulesOf(rules).filter((r) => !r.sel.startsWith('@') || /^@(?:-webkit-)?keyframes\b/.test(r.sel)), names = list.map((r) => /^@\S+\s+([\w-]+)/.exec(r.sel)?.[1]).filter(Boolean), tail = own.replace(/\W+/g, '-');
  const called = (t) => names.reduce((x, n) => x.replace(new RegExp(`(?<![\\w-])${n}(?![\\w-])`, 'g'), n + tail), t);
  return print(list.map((r) => (r.sel.startsWith('@') ? { ...r, sel: called(r.sel) } : { ...r, body: r.body.replace(/(animation(?:-name)?\s*:)([^;]*)/g, (_, a, b) => a + called(b)), sel: [...new Set(outside(r.sel).flatMap(scope))].join(', ') })));
}
/** Which of the styles set on the element itself these rules would like to change: 'color' for a rule with color. */
export const clash = (rules, styles) => { const set = new Set([...rules.matchAll(/([\w-]+)\s*:/g)].map((m) => m[1].replace(/-(\w)/g, (_, c) => c.toUpperCase()))); return styles.filter((k) => set.has(k) || (/^background/.test(k) && set.has('background')) || (/^font/.test(k) && set.has('font')) || (/^border/.test(k) && set.has('border')) || (/^(padding|margin)/.test(k) && set.has(/^[a-z]+/.exec(k)[0]))); };
/** The same rules, said so that they hold against a style on the element itself. */
export const firmly = (rules) => rules.replace(/([^;{}]+:[^;{}]+?)(\s*!important)?\s*;/g, '$1 !important;');
/** Of these rules, those that can touch something in the element: one about a class that only stands elsewhere on the page changes nothing here. */
export function within(rules, jsx, html) {
  if (/<[A-Z]/.test(jsx)) return rules;       // what a component draws is not seen here
  const fixed = new Set([...html.matchAll(/className="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/)));
  const here = (sel) => [...(sel.trim().split(/[\s>+~]+/).at(-1).matchAll(/\.([\w-]+)/g))].every(([, c]) => !fixed.has(c) || new RegExp(`(?<![\\w-])${c}(?![\\w-])`).test(jsx));
  return print(rulesOf(rules).map((r) => (r.sel.startsWith('@') ? r : { ...r, sel: r.sel.split(/,(?![^(]*\))/).filter(here).join(',') })).filter((r) => r.sel));
}
/** Rules with a class the page does not have yet: they cannot reach anything that is there. */
export const newcomers = (html, rules) => { const known = new Set([...css(html).matchAll(/\.([\w-]+)/g)].map((m) => m[1])); return print(rulesOf(rules).filter((r) => /keyframes/.test(r.sel) || r.sel.split(',').every((s) => [...s.matchAll(/\.([\w-]+)/g)].some((m) => !known.has(m[1]))))); };
/** A class for an element that no other has yet. */
export const freshClass = (html) => { let n = 1; while (html.includes(`edit-${n}`)) n++; return `edit-${n}`; };

const LOOK = 'You restyle web pages. You get the CSS of a page and a change to make. Return in one ```css block only the rules that are new or different: change the variables in :root when that is enough. Do not repeat rules that stay the same.';
/** Change the look of the whole page: [system, user]. */
export const look = ({ html, change }) => [LOOK, `CSS of the page "${titleOf(html)}":\n\`\`\`css\n${fit(rulesOf(css(html)), 24000)}\n\`\`\`\n\nChange: ${change}`];

const ADD = 'You add one section to a finished React page. Write it as one function component without props, in one ```jsx block, then its CSS in one ```css block. Match the look of the page: use its CSS variables, its kind of headings and cards. Use class names the page does not have yet. Do not write the rest of the page.';
/** A new section: [system, user]. One existing section shows the style. */
export function add({ html, change, data = {} }) {
  const names = components(html).filter((n) => n !== 'App');
  const model = names.map((n) => component(html, n).code).filter((c) => /<section|<h2/.test(c) && c.length < 3500).sort((a, b) => b.length - a.length)[0] || '';
  return [ADD, [`The page "${titleOf(html)}" has these components: ${names.join(', ')}.`, model && `One of them, as an example of the style:\n\`\`\`jsx\n${model}\n\`\`\``, `CSS:\n\`\`\`css\n${cssFor(html, model, 6000)}\n\`\`\``, ...extras(change, data), `Section to add: ${change}`].filter(Boolean).join('\n\n')];
}

/** The whole page again: [system, user]. The last resort, for a change nothing smaller could make. */
export const rewrite = ({ html, change, data = {}, style = '' }) => [brief({ text: '', data, style })[0], [`Here is a finished page:\n\n${html}`, ...Object.values(data).map(tablePrompt), `Change this page: ${change}\n\nKeep everything else as it is. Return the complete updated HTML document.`].join('\n\n')];

// ---------------------------------------------------------------- putting it back

const inPage = (code) => `<script type="text/babel">\n${code}\n</script>`;
const topIndent = (html) => top(findScript(html).code);
const indent = (code, pad) => { const own = /^[ \t]*/.exec(code)[0]; return code.split('\n').map((l) => (l.trim() ? pad + (l.startsWith(own) ? l.slice(own.length) : l.trimStart()) : '')).join('\n'); };

/** Add rules at the end of the page's CSS, where they win over earlier ones. Rules it already has are left out. */
export function addCss(html, rules, note) {
  const key = (r) => (r.at + r.sel + r.body).replace(/[\s;]/g, ''), have = new Set(rulesOf(css(html)).map(key));
  // of a :root that came back whole, only the variables with a new value
  const now = Object.fromEntries(rulesOf(css(html)).filter((r) => r.sel === ':root' && !r.at).flatMap((r) => r.body.split(';').map((d) => d.split(':').map((x) => x.trim()))).filter((d) => d.length === 2));
  const changed = (r) => (r.sel !== ':root' || r.at ? r : { ...r, body: r.body.split(';').map((d) => d.trim()).filter((d) => { const [k, v] = d.split(':').map((x) => x.trim()); return k && v && now[k] !== v; }).map((d) => d + ';').join(' ') });
  const fresh = rulesOf(rules).map(changed).filter((r) => r.body && !have.has(key(r))), at = html.toLowerCase().lastIndexOf('</style>');
  if (!fresh.length || at < 0) return html;
  return `${html.slice(0, at).trimEnd()}\n\n    /* ${note} */\n${indent(print(fresh), '    ')}\n  ${html.slice(at)}`;
}

/** A component that declares again what the page already has at the top: without that. */
function withoutCopies(code, old, have) {
  return code.replace(/^([ \t]+)const (\w+) = (?:[[{(][\s\S]*?\n\1[\]})]+;|[^\n]*;)[ \t]*\n/gm, (all, _, name) => (have.has(name) && !new RegExp(`const ${name}\\b`).test(old) ? '' : all));
}

const LOOKS = /colou?r|size|big|small|large|tall|wide|narrow|thin|thick|bold|font|space|spac|padd|margin|gap|background|dark|light|bright|left|right|cent|align|layout|border|round|corner|shadow|grid|column|row|hide|position|move|style|design|look|highlight|under|over|beside|next to/i;
export const isLooks = (t) => LOOKS.test(t);
/** Rules for a change of words only: those for classes the page does not have yet. The rest was not asked for. */
export function onlyNew(html, rules, change) {
  if (LOOKS.test(change)) return rules;
  const known = new Set([...css(html).matchAll(/\.([\w-]+)/g)].map((m) => m[1]));
  return print(rulesOf(rules).filter((r) => [...r.sel.matchAll(/\.([\w-]+)/g)].some((m) => !known.has(m[1]))));
}

/** A section as it is seen: without what only shows in the code. A change of nothing else is no change. */
export const seen = (jsx) => jsx.replace(/\{\/\*[\s\S]*?\*\/\}|\/\*[\s\S]*?\*\/|(?<![:"'])\/\/[^\n]*/g, '').replace(/\s(?:aria-[\w-]+|role|title|alt|id|key|data-[\w-]+)=(?:"[^"]*"|'[^']*'|\{[^{}]*\})/g, '').replace(/[\s;]/g, '');

/** Words of the request with letters English does not have, put right where the model misspelled them: Kadıkōy → Kadıköy. */
export function spell(html, request, before = '') {
  const WORD = /\p{L}[\p{L}\p{M}]{3,}/gu, words = (t) => new Set(t.match(WORD) || []), plain = (w) => plainLetters(w).toLowerCase(), foreign = (w) => /[^\x00-\x7f]/.test(w);
  const asked = words(request), had = words(before), next = (t, w) => [...t.matchAll(new RegExp(`(?:([\\p{L}\\p{M}]{3,})\\s+)?(?<![\\p{L}\\p{M}])${w}(?![\\p{L}\\p{M}])(?:\\s+([\\p{L}\\p{M}]{3,}))?`, 'gu'))].flatMap((m) => [m[1], m[2]]).filter(Boolean).map(plain);
  const oneOff = (a, b) => a.length === b.length && [...a].filter((c, i) => c !== b[i]).length === 1;
  for (const w of asked) {
    if (!foreign(w)) continue;
    const missing = !words(html).has(w), beside = next(request, w);
    for (const x of words(html)) {
      if (asked.has(x) || x[0] !== w[0]) continue;
      // the same letters with other marks; or one other letter, beside the same word as in the request
      const wrong = plain(x) === plain(w) ? foreign(x) || (missing && !had.has(x)) : missing && !had.has(x) && oneOff(plain(x), plain(w)) && next(html, x).some((n) => beside.includes(n));
      // addresses and file names stay as they are
      if (wrong) html = html.replace(new RegExp(`(?<![\\p{L}\\p{M}\\d/@._%=-])${x}(?![\\p{L}\\p{M}\\d/@_%-]|\\.\\w)`, 'gu'), w);
    }
  }
  return html;
}

/** Names of the request, by their letters, that are nowhere on the page: a small model does not know how to spell them. */
export const lost = (html, request) => [...new Set(request.match(/\p{Lu}[\p{L}\p{M}]{3,}/gu) || [])].filter((w) => /[^\x00-\x7f]/.test(w) && !html.toLowerCase().includes(w.toLowerCase())).slice(0, 3);

/**
 * Of the rules a reply holds, those the page does not have word for word. What was only hinted at
 * ("...") goes, and so does a value with a variable nobody has set, unless its name is a colour.
 */
export function newRules(html, rules) {
  const key = (r) => (r.at + r.sel + r.body).replace(/[\s;]/g, ''), have = new Set(rulesOf(css(html)).map(key)), set = new Set([...(css(html) + rules).matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const value = (d) => d.replace(/var\((--[\w-]+)\)/g, (all, n) => (set.has(n) ? all : colourOf(n) || '...'));
  const real = (r) => (r.sel.startsWith('@') ? r : { ...r, body: r.body.split(';').map(value).filter((d) => /:/.test(d) && !/\.\.\.|…/.test(d)).map((d) => d.trim() + ';').join(' ') });
  return print(rulesOf(rules).map(real).filter((r) => r.body && !have.has(key(r))));
}

/** Put a changed component back. Null when the reply does not hold it. */
export function applyPart(html, name, jsx, rules = '') {
  const reply = inPage(jsx.replace(/^\s*(?:import|export default)\b[^\n]*\n/gm, '')), fresh = component(reply, name), old = component(html, name);
  if (!fresh || !old) return null;
  // small helpers that came with it are kept, unless the page has them
  const have = new Set([...findScript(html).code.matchAll(/^[ \t]*(?:function|const|let|var|class) (\w+)/gm)].map((m) => m[1]));
  const helpers = components(reply).filter((n) => n !== name && !have.has(n)).map((n) => component(reply, n).code);
  const pad = topIndent(html), code = [...helpers, withoutCopies(fresh.code, old.code, have)].map((c) => indent(c, pad)).join('\n\n');
  // one section's change must not reach the rest of the page
  const own = print(rulesOf(rules).filter((r) => !/^(?::root|html|body|\*|main|#root)(?:\b|$|,)/.test(r.sel)));
  return addCss(html.slice(0, old.from) + code + html.slice(old.to), own, name);
}

/** Whether a section can simply be put in. Not in a deck: its slides, titles and counts are separate lists that must agree. */
export const canAdd = (html, change) => !/@page[^{]*\{[^}]*landscape/i.test(html) && !!applyAdd(html, 'function ZzNew() {\n  return null;\n}', '', change);

/** Put a new section in the page: its code before App, its tag after the last section. Null when there is no place for it. */
export function applyAdd(html, jsx, rules, change) {
  const reply = inPage(jsx), first = components(reply)[0], app = component(html, 'App');
  if (!first || !app) return null;
  let name = first; const have = new Set(components(html));
  while (have.has(name)) name += 'Extra';
  const code = components(reply).filter((n) => n === first || !have.has(n)).map((n) => component(reply, n).code).join('\n\n').replace(new RegExp(`\\b${first}\\b`, 'g'), name);
  // the lines of App that show one component each, without the page's frame
  const lines = app.code.split('\n'), shown = lines.map((l, i) => [i, /^\s*<([A-Z]\w*)\b[^<>]*\/>,?\s*$/.exec(l)?.[1]]).filter(([, n]) => n && have.has(n));
  const body = shown.filter(([, n]) => !/foot|nav|header|control|toast|modal|print|progress|topbar/i.test(n));
  if (!shown.length) return null;
  const named = shown.find(([, n]) => new RegExp(`\\b(?:after|below|under|before|above)\\s+(?:the\\s+)?${n}\\b`, 'i').test(change));
  const before = named ? /\b(?:before|above)\b/i.test(change) : /\bat the (?:top|start|beginning)\b/i.test(change);
  const [at] = named || (before ? body[0] : body.at(-1)) || shown.at(-1);
  const like = lines[at], tag = `${/^\s*/.exec(like)[0]}<${name} />${/,\s*$/.test(like) ? ',' : ''}`;
  lines.splice(before ? at : at + 1, 0, tag);
  const start = html.lastIndexOf('\n', app.from) + 1;
  return { name, html: addCss(html.slice(0, start) + indent(code, topIndent(html)) + '\n\n' + html.slice(start, app.from) + lines.join('\n') + html.slice(app.to), rules, name) };
}

/** How an answer is begun: left to itself the model plans a page, in the answer. */
export const ANSWER = '<think>\nThis is a question, not a request to build anything. I answer it directly in a few short sentences, without code.\n</think>\n\nShort answer: ';
/** A question, answered in words. */
export const askSystem = (html, data, question = '') => `You are a helpful assistant for planning and improving web pages, slide decks and charts. Answer in plain language, short and concrete, without code unless asked. At most 100 words. ${html ? `The person is working on the page "${titleOf(html)}". Its sections: ${components(html).filter((n) => n !== 'App').map((n) => `${n} (${visible(component(html, n).code) || 'no text'})`).join('; ')}.` : 'There is no page yet.'}${Object.values(data).map((t) => `

What ${t.file} says, worked out already. Answer questions about it only from these lines, and say so when they do not tell. No currency is known:
${facts(t).map((f) => '- ' + f).join('\n')}`).join('')}${/online|publish|shar|host|upload|deploy|export|send|domain|\bsee it\b|\blive\b/i.test(question) ? `

The app, Web Coder Studio, runs on the person’s own computer. To put the page online or share it: 1. Press Export and choose Standalone page: it saves one HTML file. 2. Rename the file to index.html. 3. Drop it on a host for plain files, such as Netlify Drop, Cloudflare Pages or GitHub Pages. 4. Share the address the host gives. A form on the page sends nothing until a form service is connected.` : ''}`;
