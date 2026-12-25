// Changing a page by hand: text, look and order, straight in its source and without the model.
//
// For the preview every element is marked with the place of its tag in the source (data-s). What is
// clicked in the page is found again by that number, and changed there, so the source stays the one
// truth and every change is an ordinary version.

const HOST = (n) => n?.type === 'JSXElement' && n.openingElement.name.type === 'JSXIdentifier' && /^[a-z]/.test(n.openingElement.name.name);

/** The studio's own charts pass the mark on to the figure they draw. */
const CHART = /^(?:DataChart|(?!Data)\w+By[A-Z]\w*)$/;

/** Babel plugin: each element carries where it starts in the source. */
export const marks = ({ types: t }) => ({ visitor: { Program(path) {
  path.traverse({ JSXOpeningElement(p) {
    if ((HOST(p.parent) || CHART.test(p.node.name.name)) && p.node.start != null) p.node.attributes.push(t.jsxAttribute(t.jsxIdentifier('data-s'), t.stringLiteral(String(p.node.start))));
  } });
} } });

/** Every JSX element and string of the code, with the way up to its parents. */
function read(code, Babel) {
  const found = { elements: [], strings: [] };
  // parse only: a preset would rewrite the tree while it is being read
  Babel.transform(code, { parserOpts: { plugins: ['jsx'] }, filename: 'page.jsx', code: false, plugins: [() => ({ visitor: { Program(path) {
    path.traverse({
      JSXElement(p) { found.elements.push({ node: p.node, parent: p.parent, up: p.getAncestry().slice(1).map((a) => a.node) }); },
      StringLiteral(p) { found.strings.push({ node: p.node, parent: p.parent }); },
    });
  } } })] });
  return found;
}
const NO = (why) => ({ error: why });
const put = (code, from, to, text) => ({ code: code.slice(0, from) + text + code.slice(to) });
/** Text the way JSX shows it: line breaks in the source are single spaces, or nothing at the ends. */
const shown = (raw) => raw.split(/\r?\n/).map((l, i, a) => (i ? l.trimStart() : l)).map((l, i, a) => (i < a.length - 1 ? l.trimEnd() : l)).filter((l, i, a) => l || a.length === 1).join(' ');
const flat = (s) => s.replace(/&(amp|lt|gt|quot|apos|nbsp|mdash|ndash|rsquo|lsquo|ldquo|rdquo|hellip|middot|copy|times|rarr|larr|#\d+|#x[\da-f]+);/gi, (all, n) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', middot: '·', copy: '©', times: '×', rarr: '→', larr: '←' }[n.toLowerCase()] ?? (/^#x/i.test(n) ? String.fromCodePoint(parseInt(n.slice(2), 16)) : /^#/.test(n) ? String.fromCodePoint(+n.slice(1)) : all))).replace(/\s+/g, ' ').trim();
const asJsx = (s) => (/[{}<>&]/.test(s) || /^\s|\s$/.test(s) ? s.replace(/[{}<>&]/g, (c) => ({ '{': '&#123;', '}': '&#125;', '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c])) : s);
const asString = (s, like) => { const q = like[0] === "'" || like[0] === '"' ? like[0] : '"'; return q + s.replace(/\\/g, '\\\\').replaceAll(q, '\\' + q).replace(/\n/g, '\\n') + q; };
const at = (all, start) => all.elements.find((e) => e.node.openingElement.start === start);

/**
 * Put other words in place of `was`, a piece of text directly inside the element at `start`. When the
 * text comes from the page's data, `nth` of `of` says which of the equal ones on the page it is.
 */
export function setText(code, Babel, { start, was, now, nth = 0, of = 1 }) {
  const all = read(code, Babel), el = at(all, start); was = flat(was);
  if (!el) return NO('This text is not in the page’s own code.');
  const own = el.node.children.filter((c) => c.type === 'JSXText' && flat(shown(c.value)) === was || c.type === 'JSXText' && flat(code.slice(c.start, c.end)) === was);
  if (own.length) {
    const c = own[Math.min(nth, own.length - 1)], raw = code.slice(c.start, c.end), a = /^\s*/.exec(raw)[0], b = /\s*$/.exec(raw)[0];
    return put(code, c.start, c.end, a + asJsx(now) + (raw.trim() ? b : ''));
  }
  // written in the code around it, or in a list the page draws from
  const said = el.node.children.filter((c) => c.type === 'JSXExpressionContainer').map((c) => c.expression);
  const inside = all.strings.filter(({ node }) => node.value.replace(/\s+/g, ' ').trim() === was && said.some((e) => node.start >= e.start && node.end <= e.end));
  if (inside.length === 1) return put(code, inside[0].node.start, inside[0].node.end, asString(now, code.slice(inside[0].node.start)));
  const keys = new Set(said.map((e) => (e.type === 'MemberExpression' || e.type === 'OptionalMemberExpression') && !e.computed ? e.property.name : '').filter(Boolean));
  const same = all.strings.filter(({ node, parent }) => node.value.replace(/\s+/g, ' ').trim() === was && parent.type !== 'JSXAttribute' && !(parent.type === 'ObjectProperty' && parent.key === node));
  const named = same.filter(({ parent }) => parent.type === 'ObjectProperty' && keys.has(parent.key.name ?? parent.key.value));
  const from = named.length ? named : same;
  if (!from.length) return NO('This text is worked out by the page, so it cannot be typed over.');
  if (from.length > 1 && from.length !== of) return NO('The same words are in several places of the code. Change them in the Code tab.');
  const { node } = from[Math.min(nth, from.length - 1)];
  return put(code, node.start, node.end, asString(now, code.slice(node.start)));
}

/** Set styles on the element at `start`: { fontSize: '20px', color: null }. null takes one away. */
export function setStyle(code, Babel, { start, style }) {
  const el = at(read(code, Babel), start);
  if (!el) return NO('This part is not in the page’s own code.');
  const open = el.node.openingElement, attr = open.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === 'style'), q = (v) => (typeof v === 'number' ? v : JSON.stringify(v));
  const list = Object.entries(style), fresh = list.filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${q(v)}`);
  if (!attr) return fresh.length ? put(code, open.name.end, open.name.end, ` style={{ ${fresh.join(', ')} }}`) : { code };
  const value = attr.value?.expression;
  if (value?.type !== 'ObjectExpression') return value ? put(code, value.start, value.end, `{ ...(${code.slice(value.start, value.end)}), ${fresh.join(', ')} }`) : NO('This part has a style that cannot be changed here.');
  const kept = value.properties.filter((p) => !(p.type === 'ObjectProperty' && (p.key.name ?? p.key.value) in style)).map((p) => code.slice(p.start, p.end));
  const next = [...kept, ...fresh];
  return next.length ? put(code, value.start, value.end, `{ ${next.join(', ')} }`) : put(code, attr.start - (code[attr.start - 1] === ' ' ? 1 : 0), attr.end, '');
}

/** Set a plain attribute, such as an image's src. */
export function setAttribute(code, Babel, { start, name, value }) {
  const el = at(read(code, Babel), start);
  if (!el) return NO('This part is not in the page’s own code.');
  const open = el.node.openingElement, attr = open.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === name), text = `${name}=${JSON.stringify(value)}`;
  return attr ? put(code, attr.start, attr.end, text) : put(code, open.name.end, open.name.end, ' ' + text);
}

/** The element to move or remove: the one clicked, or the place its section is used when it is that section's outermost one. */
function piece(all, start, section) {
  const el = at(all, start);
  if (!el) return NO('This part is not in the page’s own code.');
  if (['JSXElement', 'JSXFragment'].includes(el.parent.type)) return { el };
  const list = el.up.find((n) => ['CallExpression', 'FunctionDeclaration', 'VariableDeclarator'].includes(n.type));
  if (list?.type === 'CallExpression') return NO('This is one of a list the page draws from its data. Change the list in the Code tab, or ask for it.');
  if (el.parent.type === 'LogicalExpression' || el.parent.type === 'ConditionalExpression') return { el, stands: 'null' };
  const uses = all.elements.filter(({ node }) => node.openingElement.name.name === section);
  if (uses.length !== 1) return NO(uses.length ? 'This section is used in several places. Change it in the Code tab.' : 'The page cannot be without this part.');
  const [use] = uses;
  return ['JSXElement', 'JSXFragment'].includes(use.parent.type) ? { el: use } : NO('The page cannot be without this part.');
}
const real = (c) => !(c.type === 'JSXText' && !c.value.trim()) && !(c.type === 'JSXExpressionContainer' && c.expression.type === 'JSXEmptyExpression');
/** From the line break before an element to its end: what goes when it goes. */
const span = (code, n) => { const m = /\n[ \t]*$/.exec(code.slice(0, n.start)); return [m ? m.index : n.start, n.end]; };

export function remove(code, Babel, { start, section }) {
  const p = piece(read(code, Babel), start, section); if (p.error) return p;
  if (p.stands) return put(code, p.el.node.start, p.el.node.end, p.stands);
  const [a, b] = span(code, p.el.node); return put(code, a, b, '');
}
export function duplicate(code, Babel, { start, section }) {
  const p = piece(read(code, Babel), start, section); if (p.error) return p;
  if (p.stands) return NO('This part is shown on a condition and cannot be doubled here.');
  const [a, b] = span(code, p.el.node); return put(code, b, b, code.slice(a, b));
}
/** Swap with the neighbour before (-1) or after (1). */
export function move(code, Babel, { start, section, by }) {
  const p = piece(read(code, Babel), start, section); if (p.error) return p;
  if (p.stands) return NO('This part is shown on a condition and cannot be moved here.');
  const list = p.el.parent.children.filter(real), i = list.indexOf(p.el.node), other = list[i + by];
  if (!other) return NO(by < 0 ? 'It is the first one already.' : 'It is the last one already.');
  if (other.type === 'JSXText') return NO('There is only text next to it.');
  const [x, y] = by < 0 ? [other, p.el.node] : [p.el.node, other], s = (n) => code.slice(n.start, n.end), next = code.slice(0, x.start) + s(y) + code.slice(x.end, y.start) + s(x) + code.slice(y.end);
  // where the moved element starts now, so that it can stay selected
  return { code: next, start: p.el.node.start === start ? (by < 0 ? x.start : x.start + (y.end - y.start) + (y.start - x.end)) : undefined };
}

/** What can be done with the element at `start`. */
export function about(code, Babel, start, section) {
  const all = read(code, Babel), el = at(all, start), p = piece(all, start, section);
  if (!el) return { move: false };
  const list = p.el?.parent.children?.filter(real) || [], i = list.indexOf(p.el?.node);
  return { move: !p.error && !p.stands && i >= 0, up: i > 0 && list[i - 1].type !== 'JSXText', down: i >= 0 && i < list.length - 1 && list[i + 1].type !== 'JSXText', remove: !p.error, why: p.error, whole: p.el && p.el !== el ? section : '' };
}

const COLOURS = { green: '#0f8a4b', blue: '#257de0', red: '#d6392f', orange: '#e8701a', purple: '#6a4ce2', violet: '#6a4ce2', teal: '#0f8b8d', turquoise: '#12a3a3', pink: '#d9488f', yellow: '#d9a300', gold: '#b8860b', brown: '#8a5a33', navy: '#1f3a68', black: '#222222', 'gr[ae]y': '#6b7280' };
/** A request about nothing but a chart's colour, size or kind: { colors, by, type }. Null for any other. */
export function chartWish(text) {
  if (!/\b(?:chart|graph|bars?|line|donut|pie)\b/i.test(text) || text.length > 140 || /\b(?:add|insert|remove|delete|heading|title|text|words?|section|table|background|label|axis|legend|every|all|page|filter|total|move)\b|["“']/i.test(text)) return null;
  const wish = {}, hex = /#[\da-f]{6}\b/i.exec(text)?.[0];
  for (const m of text.matchAll(new RegExp(`\\b(${Object.keys(COLOURS).join('|')})\\b`, 'gi'))) {
    if (/(?:\bnot?|n't|\blike|\bof|\bfrom|\bthan|\bhate)\s+(?:\w+\s+)?$/i.test(text.slice(0, m.index))) continue;       // "no blue", "instead of blue"
    wish.colors ??= Object.entries(COLOURS).find(([k]) => new RegExp(`^${k}$`, 'i').test(m[1]))[1];
  }
  if (hex) wish.colors = hex;
  if (/\b(?:big(?:ger)?|larger?|taller|higher)\b/i.test(text)) wish.by = 120; else if (/\b(?:small(?:er)?|shorter|lower)\b/i.test(text)) wish.by = -80;
  const kind = /\b(?:to|into|as|a|an)\s+(?:a\s+|an\s+)?(bar|line|area|donut|pie)\b/i.exec(text); if (kind) wish.type = kind[1].toLowerCase();
  return Object.keys(wish).length ? wish : null;
}
/** Grant it: on the chart at `start`, the one the words name, or the only one. Null when it is not clear which. */
export function setChart(code, Babel, wish, text, start) {
  const all = read(code, Babel).elements.filter(({ node }) => CHART.test(node.openingElement.name.name)).map(({ node }) => ({ start: node.openingElement.start, name: node.openingElement.name.name, open: node.openingElement }));
  const by = (n) => n.replace(/^.*By/, '').toLowerCase(), named = all.filter((c) => c.name !== 'DataChart' && new RegExp(`\\b${by(c.name)}`, 'i').test(text));
  const one = all.find((c) => c.start === start) || (named.length === 1 ? named[0] : all.length === 1 ? all[0] : null);
  if (!one) return null;
  const now = one.open.attributes.find((a) => a.name?.name === 'height')?.value, tall = parseInt(now?.value ?? now?.expression?.value, 10) || 300;
  const set = { ...(wish.colors ? { colors: wish.colors } : {}), ...(wish.by ? { height: String(Math.max(160, Math.min(900, tall + wish.by))) } : {}), ...(wish.type ? { type: wish.type } : {}) };
  // the element stays where it is: attributes go in after its name
  for (const [name, value] of Object.entries(set)) code = setAttribute(code, Babel, { start: one.start, name, value }).code;
  return { code };
}
