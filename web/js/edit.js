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

/** Every JSX element and string of the code, with the way up to its parents. The last reading is kept: a drag asks many times. */
let last = {};
function read(code, Babel) {
  if (last.code === code) return last.found;
  const found = { elements: [], strings: [], globals: [] };
  // parse only: a preset would rewrite the tree while it is being read
  Babel.transform(code, { parserOpts: { plugins: ['jsx'] }, filename: 'page.jsx', code: false, plugins: [() => ({ visitor: { Program(path) {
    path.traverse({
      JSXElement(p) { found.elements.push({ node: p.node, path: p, parent: p.parent, up: p.getAncestry().slice(1).map((a) => a.node) }); },
      StringLiteral(p) { found.strings.push({ node: p.node, parent: p.parent }); },
    });
    found.globals = Object.keys(path.scope.globals);
  } } })] });
  last = { code, found };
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
  // a value that is shown in other places too keeps its words there: here they are written out
  for (const c of of > 1 ? [] : el.node.children) {
    const e = c.type === 'JSXExpressionContainer' ? c.expression : null, name = e?.type === 'Identifier' ? e.name : e?.type === 'MemberExpression' && !e.computed && e.object.type === 'Identifier' ? e.object.name : '';
    const b = name ? el.path.scope.getBinding(name) : null, init = b?.path?.node.init;
    if (!init || (e.type === 'Identifier' ? init.type !== 'StringLiteral' : init.type !== 'ObjectExpression')) continue;
    const value = e.type === 'Identifier' ? init : init.properties.find((p) => (p.key?.name ?? p.key?.value) === e.property.name)?.value;
    const uses = b.referencePaths.filter((p) => e.type === 'Identifier' || (p.parent.type === 'MemberExpression' && (p.parent.computed || p.parent.property.name === e.property.name)) || p.parent.type !== 'MemberExpression').length;
    if (value?.type === 'StringLiteral' && value.value.replace(/\s+/g, ' ').trim() === was && uses > 1) return put(code, c.start, c.end, asJsx(now));
  }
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

/** Another picture. One of several drawn by the same line is changed in the list they come from. */
export function setPicture(code, Babel, { start, was, now, nth = 0, of = 1 }) {
  if (of < 2) return setAttribute(code, Babel, { start, name: 'src', value: now });
  const from = read(code, Babel).strings.filter(({ node, parent }) => node.value === was && parent.type !== 'JSXAttribute');
  if (from.length !== 1 && from.length !== of) return NO('These pictures come from one line of the code. Change them in the Code tab.');
  const { node } = from[Math.min(nth, from.length - 1)];
  return put(code, node.start, node.end, asString(now, code.slice(node.start)));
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

/** Whether a list in the code is only ever read as a whole: sorted in place, or read by number, its entries have other places than they seem to. */
const steady = (b) => b.constant && b.referencePaths.every(({ parent, node, parentPath }) => (parent.type === 'MemberExpression' && parent.object === node
  ? !parent.computed && /^(?:map|filter|slice|concat|length|find|some|every|reduce|forEach|flatMap|includes|join)$/.test(parent.property.name)
  : !(parent.type === 'VariableDeclarator' && parent.id.type !== 'Identifier') && !parentPath.isAssignmentExpression()));
/** How an element gets at its entry: by a name ({ ref: "item" }), or by what is taken out of it ({ object } or { pair }, the pattern). */
const reach = (param) => (param?.type === 'Identifier' ? { ref: param.name } : param?.type === 'ObjectPattern' ? { object: param } : param?.type === 'ArrayPattern' ? { pair: param } : null);
/**
 * The list an element belongs to, when the page draws it from an array written in the code:
 * list.map((x) => <li>…</li>), or list.map((x) => <Card item={x} />) with the element inside of Card.
 * `of` is how many the page shows: with another number something was filtered, and which entry is
 * which cannot be told. { list, how, own }: own when the element is the whole of what an entry draws.
 */
function around(all, el, of) {
  if (!el || of < 2) return null;
  const up = el.up, at = up.findIndex((n) => /Function/.test(n.type)), f = up[at], call = up[at + 1], own = up[0] === f || (up[0].type === 'ReturnStatement' && up[2] === f);
  if (f?.type === 'ArrowFunctionExpression' && call?.type === 'CallExpression' && call.arguments[0] === f && call.callee.property?.name === 'map') {
    let list = call.callee.object;
    if (list.type === 'Identifier') { const b = el.path.scope.getBinding(list.name); list = b && steady(b) && b.path.node.id?.type === 'Identifier' ? b.path.node.init : null; }
    if (list?.type !== 'ArrayExpression' || list.elements.length !== of || !list.elements.every((e) => e && e.type !== 'SpreadElement')) return null;
    return { list: list.elements, how: reach(f.params[0]), own, whole: [f] };
  }
  // a component that is used once, for the entries of a list
  const name = f?.id?.name ?? (call?.type === 'VariableDeclarator' ? call.id.name : ''), uses = /^[A-Z]/.test(name || '') ? all.elements.filter(({ node }) => node.openingElement.name.name === name) : [];
  const from = uses.length === 1 ? around(all, uses[0], of) : null; if (!from?.own) return null;
  const given = uses[0].node.openingElement.attributes, param = f.params[0], ref = from.how?.ref;
  const passes = (e) => ref && e?.type === 'Identifier' && e.name === ref;
  let how = null;
  if (given.some((a) => a.type === 'JSXSpreadAttribute' && passes(a.argument))) how = param?.type === 'Identifier' ? { ref: param.name } : param?.type === 'ObjectPattern' ? { object: param } : null;
  else {
    const prop = given.find((a) => a.type === 'JSXAttribute' && passes(a.value?.expression))?.name.name;
    if (prop && param?.type === 'Identifier') how = { ref: `${param.name}.${prop}` };
    else if (prop && param?.type === 'ObjectPattern') { const p = param.properties.find((x) => x.key?.name === prop); if (p) how = p.value.type === 'Identifier' ? { ref: p.value.name } : p.value.type === 'ObjectPattern' ? { object: p.value } : null; }
  }
  return { list: from.list, how, own, whole: [...from.whole, f] };
}
const entries = (all, el, of) => { const a = around(all, el, of); return a?.own ? a.list : null; };
const MARK = '_mark';
/** Whether one entry can carry a mark that its element can read. */
const marks1 = (a, e, code) => !!a?.how && !a.whole.some((f) => /\bObject\.(?:values|entries|keys)\(|JSON\.stringify\(|\bin\s+\w+\)/.test(code.slice(f.start, f.end))) && (e.type === 'ObjectExpression' ? !!a.how.ref || (!!a.how.object && !a.how.object.properties.some((p) => p.type === 'RestElement'))
  : e.type === 'ArrayExpression' ? !!a.how.pair && a.how.pair.elements.every((p) => p?.type === 'Identifier') && a.list.every((x) => x.type === 'ArrayExpression' && [0, 1].includes(a.how.pair.elements.length - x.elements.length))
    : /^(?:String|Numeric)Literal$/.test(e.type) && !!a.how.ref && a.list.filter((x) => x.value === e.value).length === 1);
/** What an entry says, to find it again when the list has changed; '' when one entry cannot be told from the others. */
export function entryOf(code, Babel, { start, nth, of }) {
  const all = read(code, Babel), a = around(all, at(all, start), of), e = a?.list[nth];
  return e && marks1(a, e, code) ? code.slice(e.start, e.end) : '';
}
export function placeOf(code, Babel, { start, of, entry, nth }) {
  const all = read(code, Babel), list = around(all, at(all, start), of)?.list.map((e) => code.slice(e.start, e.end) === entry) || [];
  return list[nth] ? nth : list.filter(Boolean).length === 1 ? list.indexOf(true) : -1;
}
/**
 * Marks one of several alike, for rules that begin with .name.name-one. The element gets the class
 * `name`, as all of its kind; that one's own entry notes `name-one` (_mark: "edit-1-one"), so the mark
 * goes where the entry goes. Both are needed: other elements of the entry read the same note.
 */
export function markOne(code, Babel, { start, nth, of, name }) {
  const all = read(code, Babel), el = at(all, start), a = around(all, el, of), e = a?.list[nth], how = a?.how;
  if (!e || !marks1(a, e, code)) return NO('These are drawn by the same line of the page, so they can only be changed together.');
  const mark = name + '-one', edits = [], open = el.node.openingElement, cls = open.attributes.find((x) => x.type === 'JSXAttribute' && x.name.name === 'className');
  let from;
  if (e.type === 'ObjectExpression') {
    const has = e.properties.find((p) => p.key?.name === MARK || p.key?.value === MARK);
    if (has && has.value?.type !== 'StringLiteral') return NO('This entry cannot be marked.');
    if (has) edits.push([has.value.end - 1, has.value.end - 1, ' ' + mark]); else edits.push([e.start + 1, e.start + 1, ` ${MARK}: "${mark}"${e.properties.length ? ',' : ''}`]);
    if (how.ref) from = `(${how.ref}.${MARK} || "")`;
    else { from = `(${MARK} || "")`; if (!how.object.properties.some((p) => p.key?.name === MARK)) edits.push([how.object.start + 1, how.object.start + 1, ` ${MARK},`]); }
  } else if (e.type === 'ArrayExpression') {
    const names = how.pair.elements, seen = names.at(-1).name === MARK, has = seen && e.elements.length === names.length ? e.elements.at(-1) : null;
    if (!seen && names.length !== e.elements.length) return NO('This entry cannot be marked.');
    if (has && has.type !== 'StringLiteral') return NO('This entry cannot be marked.');
    if (has) edits.push([has.end - 1, has.end - 1, ' ' + mark]); else edits.push([e.elements.at(-1).end, e.elements.at(-1).end, `, "${mark}"`]);
    if (!seen) edits.push([names.at(-1).end, names.at(-1).end, `, ${MARK}`]);
    from = `(${MARK} || "")`;
  } else from = `(${how.ref} === ${code.slice(e.start, e.end)} ? "${mark}" : "")`;
  const v = cls?.value, text = v?.type === 'StringLiteral', now = v && !text ? code.slice(v.expression.start, v.expression.end) : '', mine = JSON.stringify((text ? v.value + ' ' : '') + name + ' ');
  const value = `{${mine} + ${now ? `(${now})${now.includes(from.slice(1, -1)) ? '' : ` + " " + ${from}`}` : from}}`;
  edits.push(cls ? [v.start, v.end, value] : [open.name.end, open.name.end, ` className=${value}`]);
  let moved = 0; for (const [x, , t] of edits) if (x < start) moved += t.length;
  for (const [x, y, t] of edits.sort((p, q) => q[0] - p[0])) code = code.slice(0, x) + t + code.slice(y);
  return { code, start: start + moved };
}
/** Where a place in the code is after an edit that left what is before and after it alone. -1 inside of what was changed. */
export function follow(before, after, start) {
  let i = 0, j = 0; const most = Math.min(before.length, after.length);
  while (i < most && before[i] === after[i]) i++;
  while (j < most - i && before.at(-1 - j) === after.at(-1 - j)) j++;
  return start < i ? start : start >= before.length - j ? start + after.length - before.length : -1;
}
/** The outermost elements a component draws itself: one mostly, more from a fragment or several returns. */
export function rootsOf(code, Babel, name) {
  return read(code, Babel).elements.filter((e) => {
    const f = e.up.findIndex((n) => /Function/.test(n.type) && /^[A-Z]/.test(n.id?.name ?? e.up[e.up.indexOf(n) + 1]?.id?.name ?? '')), n = e.up[f];
    return HOST(e.node) && (n?.id?.name ?? e.up[f + 1]?.id?.name) === name && !e.up.slice(0, f).some((x) => x.type === 'JSXElement');
  }).map((e) => e.node.openingElement.start);
}
/** Where the words of an element come from: 'own' in its code, 'data' from a list or a value, 'both'. */
export function wordsFrom(code, Babel, start) {
  const el = at(read(code, Babel), start); if (!el) return '';
  const own = el.node.children.some((c) => c.type === 'JSXText' && c.value.trim()), data = el.node.children.some((c) => c.type === 'JSXExpressionContainer' && !/^(?:JSXEmptyExpression|StringLiteral)$/.test(c.expression.type));
  return own && data ? 'both' : own ? 'own' : data ? 'data' : el.node.children.some((c) => c.type === 'JSXExpressionContainer') ? 'own' : '';
}
/** The styles set on the element itself: ['color', …]. */
export const styled = (code, Babel, start) => at(read(code, Babel), start)?.node.openingElement.attributes.find((a) => a.name?.name === 'style')?.value?.expression?.properties?.map((p) => p.key?.name ?? p.key?.value).filter(Boolean) || [];

/** The entries in another order, each with its own text; what stands between them stays. */
const reorder = (code, list, order) => { let out = code.slice(0, list[0].start); list.forEach((e, i) => { const n = list[order[i]]; out += code.slice(n.start, n.end) + (i < list.length - 1 ? code.slice(e.end, list[i + 1].start) : ''); }); return out + code.slice(list.at(-1).end); };

export function remove(code, Babel, { start, section, nth = 0, of = 1 }) {
  const all = read(code, Babel), list = entries(all, at(all, start), of);
  if (list) { const i = nth, [a, b] = i < list.length - 1 ? [list[i].start, list[i + 1].start] : [list[i - 1].end, list[i].end]; return put(code, a, b, ''); }
  const p = piece(all, start, section); if (p.error) return p;
  if (p.stands) return put(code, p.el.node.start, p.el.node.end, p.stands);
  const [a, b] = span(code, p.el.node); return put(code, a, b, '');
}
export function duplicate(code, Babel, { start, section, nth = 0, of = 1 }) {
  const all = read(code, Babel), list = entries(all, at(all, start), of);
  if (list) { const e = list[nth], gap = nth ? code.slice(list[nth - 1].end, e.start) : list[1] ? code.slice(e.end, list[1].start) : ', '; return put(code, e.end, e.end, gap + code.slice(e.start, e.end)); }
  const p = piece(all, start, section); if (p.error) return p;
  if (p.stands) return NO('This part is shown on a condition and cannot be doubled here.');
  const [a, b] = span(code, p.el.node); return put(code, b, b, code.slice(a, b));
}
/** Swap with the neighbour before (-1) or after (1). */
export function move(code, Babel, { start, section, by, nth = 0, of = 1 }) {
  const all = read(code, Babel), items = entries(all, at(all, start), of);
  if (items) { const to = nth + by; if (!items[to]) return NO(by < 0 ? 'It is the first one already.' : 'It is the last one already.'); const order = items.map((_, i) => (i === nth ? to : i === to ? nth : i)); return { code: reorder(code, items, order), start, nth: to }; }
  const p = piece(all, start, section); if (p.error) return p;
  if (p.stands) return NO('This part is shown on a condition and cannot be moved here.');
  const list = p.el.parent.children.filter(real), i = list.indexOf(p.el.node), other = list[i + by];
  if (!other) return NO(by < 0 ? 'It is the first one already.' : 'It is the last one already.');
  if (other.type === 'JSXText') return NO('There is only text next to it.');
  const [x, y] = by < 0 ? [other, p.el.node] : [p.el.node, other], s = (n) => code.slice(n.start, n.end), next = code.slice(0, x.start) + s(y) + code.slice(x.end, y.start) + s(x) + code.slice(y.end);
  // where the moved element starts now, so that it can stay selected
  return { code: next, start: p.el.node.start === start ? (by < 0 ? x.start : x.start + (y.end - y.start) + (y.start - x.end)) : undefined };
}

/** Names an element uses that only exist around it: the props of its component, the entry of a list. */
function local(el) {
  const { start, end } = el.node, names = new Map();
  const see = (p) => { const b = p.scope.getBinding(p.node.name); if (b && b.scope.block.type !== 'Program' && !(b.scope.block.start >= start && b.scope.block.end <= end)) names.set(p.node.name, b); };
  el.path.traverse({ Identifier(p) { if (p.isReferencedIdentifier()) see(p); }, JSXIdentifier(p) { if (p.parent.type !== 'JSXAttribute') see(p); } });
  return names;
}
/**
 * Put an element before or after another one: { start, section, nth, of }, to: the same of the other,
 * side: 'before' | 'after'. Entries of one list change places in the list.
 */
export function moveTo(code, Babel, { start, section, nth = 0, of = 1, to, side }) {
  const all = read(code, Babel), a = at(all, start), b = at(all, to.start);
  if (!a || !b) return NO('This part is not in the page’s own code.');
  if (a === b) {
    const list = entries(all, a, of); if (!list) return NO('This is one of a list the page draws from its data. Change the list in the Code tab, or ask for it.');
    const order = list.map((_, i) => i).filter((i) => i !== nth), put = order.indexOf(to.nth) + (side === 'after' ? 1 : 0);
    if (nth === to.nth) return { code, start, nth };
    order.splice(put, 0, nth); return { code: reorder(code, list, order), start, nth: put };
  }
  if (entries(all, a, of)) return NO('It is one of a list: it can change places with the others, but not leave them.');
  const p = piece(all, start, section); if (p.error) return p;
  if (p.stands) return NO('This part is shown on a condition and cannot be moved here.');
  // a whole section goes beside a whole section, a part of one beside another part
  const root = p.el !== a, uses = all.elements.filter(({ node }) => node.openingElement.name.name === to.section);
  const q = root ? (uses.length === 1 && ['JSXElement', 'JSXFragment'].includes(uses[0].parent.type) ? { el: uses[0] } : NO('It cannot go there.')) : piece(all, to.start, to.section);
  if (q.error || q.stands || (!root && q.el !== b)) return NO('It cannot go there.');
  const x = p.el.node, y = q.el.node, home = (e) => e.up.find((n) => /Function/.test(n.type));
  if ((of > 1 || to.of > 1) && home(p.el) !== home(q.el)) return NO(of > 1 ? `This is drawn ${of} times by the same line: it can move among its own, not leave them.` : `There it would show up ${to.of} times: those are drawn by the same line.`);
  if (y.start >= x.start && y.end <= x.end) return NO('It cannot go into itself.');
  for (const [name, b1] of local(p.el)) if (q.el.path.scope.getBinding(name) !== b1) return NO('It uses something that only exists where it is now.');
  const near = q.el.parent.children, i = near.indexOf(y), next = near[i + (side === 'after' ? 1 : -1)], pad = /(?:^|\n)([ \t]*)[^\n]*$/.exec(code.slice(0, y.start))[1];
  const inline = next?.type === 'JSXText' && next.value.trim() && !/\n/.test(side === 'after' ? /^\s*/.exec(next.value)[0] : /\s*$/.exec(next.value)[0]), gap = inline ? ' ' : '\n' + pad, text = code.slice(x.start, x.end);
  const where = side === 'after' ? y.end : y.start, add = side === 'after' ? gap + text : text + gap, [from, end] = span(code, x), offset = side === 'after' ? gap.length : 0;
  if (where <= from) return { code: code.slice(0, where) + add + code.slice(where, from) + code.slice(end), start: root ? undefined : where + offset };
  if (where >= end) return { code: code.slice(0, from) + code.slice(end, where) + add + code.slice(where), start: root ? undefined : where - (end - from) + offset };
  return { code, start };       // beside itself: nothing to do
}

/** The element at `start` as it is written: what is asked about it is asked with this. */
export function snippet(code, Babel, start) {
  const el = at(read(code, Babel), start); if (!el) return null;
  return { jsx: code.slice(el.node.start, el.node.end), tag: el.node.openingElement.name.name, open: code.slice(el.node.start, el.node.openingElement.end) };
}
/** Where an element is now that was at `start` when it was chosen: the page may have changed since. -1 when it cannot be told. */
export function find(code, Babel, { start, jsx }) {
  if (code.startsWith(jsx, start) && at(read(code, Babel), start)) return start;
  const same = read(code, Babel).elements.filter(({ node }) => code.slice(node.start, node.end) === jsx);
  return same.length === 1 ? same[0].node.start : -1;
}
/** Another version of one element, in its place. Everything around it stays as it is, letter by letter. */
export function setItem(code, Babel, { start, jsx, free = {} }) {
  const all = read(code, Babel), el = at(all, start); if (!el) return NO('This part is not in the page’s own code.');
  jsx = jsx.trim().replace(/;$/, '').replace(/^\(\s*([\s\S]*?)\s*\)$/, '$1').trim();
  let one; try { one = read(`(${jsx})`, Babel); } catch { return NO('The new version is not whole.'); }
  const root = one.elements.find((e) => e.node.start === 1);
  if (!root || root.node.end !== jsx.length + 1) return NO('The new version is not one element.');
  const old = code.slice(el.node.start, el.node.end);
  // free: the request itself takes something away, or changes what a click does
  const flatly = (t) => t.replace(/\s/g, '').replace(/['`]/g, '"').replace(/;\}/g, '}'), said = flatly(jsx), count = (list, tag) => list.filter((e) => e.node.openingElement.name.name === tag).length;
  const inside = all.elements.filter((e) => e.node.start >= el.node.start && e.node.end <= el.node.end);
  for (const e of inside) for (const a of e.node.openingElement.attributes) {
    if (a.type !== 'JSXAttribute' || !/^on[A-Z]|^ref$/.test(a.name.name) || said.includes(flatly(code.slice(a.start, a.end)))) continue;
    const tag = e.node.openingElement.name.name, gone = e !== el && count(one.elements, tag) < count(inside, tag);
    const other = one.elements.some((n) => n.node.openingElement.name.name === tag && n.node.openingElement.attributes.some((b) => b.name?.name === a.name.name && !/^(?:\{?\(?\w*\)?=>\{\}\}?)$/.test(flatly(`(${jsx})`.slice(b.value?.start ?? 0, b.value?.end ?? 0)))));
    if (!(gone && free.less) && !(free.does && other)) return NO('The new version lost what happens on a click.');
  }
  if (one.elements.some((e) => /^(?:input|img|br|hr|source|wbr)$/.test(e.node.openingElement.name.name) && e.node.children.some(real))) return NO('The new version is not whole.');
  if (/\buse[A-Z]\w*\(/.test(jsx) && !/\buse[A-Z]\w*\(/.test(old)) return NO('The new version is not whole.');
  // {item.name} in it would become one fixed text for all. What only exists inside the element may have other names
  const values = new Set(), simple = (e) => e?.type === 'Identifier' ? e : /^(?:Optional)?MemberExpression$/.test(e?.type) && !e.computed ? simple(e.object) : null;
  el.path.traverse({ JSXExpressionContainer(p) { const e = p.node.expression, root = simple(e), b = root && root.name !== 'undefined' && p.scope.getBinding(root.name); if (b && !(b.scope.block.start >= el.node.start && b.scope.block.end <= el.node.end)) values.add(flatly(code.slice(e.start, e.end))); } });
  if (!free.less) for (const v of values) if (!said.includes(`{${v}}`)) return NO('The new version lost what comes from the data.');
  for (const [value] of jsx.matchAll(/\{\s*[a-z_$][\w$]*(?:\??\.[\w$]+)+\s*\}/gi)) for (const [, name] of value.matchAll(/\.([\w$]+)/g)) if (name !== 'length' && !new RegExp(`\\.${name}\\b|\\b${name}\\s*:|[{,]\\s*${name}\\s*[,}]`).test(code)) return NO('The new version shows a value the page does not have.');
  const next = put(code, el.node.start, el.node.end, jsx), known = new Set(all.globals), odd = read(next.code, Babel).globals.filter((g) => !known.has(g) && !/^(?:React|ReactDOM|window|document|console|Math|Date|Number|String|Array|Object|JSON|Intl|undefined|navigator|location|setTimeout|clearTimeout|alert|DataChart|Photo|DATA)$/.test(g));
  return odd.length ? NO(`The new version uses ${odd[0]}, which the page does not have.`) : { ...next, start };
}
/** Give an element one more class. */
export function addClass(code, Babel, { start, name }) {
  const el = at(read(code, Babel), start); if (!el) return NO('This part is not in the page’s own code.');
  const attr = el.node.openingElement.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === 'className'), v = attr?.value;
  if (!attr) return { ...put(code, el.node.openingElement.name.end, el.node.openingElement.name.end, ` className="${name}"`), start };
  if (v.type === 'StringLiteral') return { ...(v.value.split(/\s+/).includes(name) ? { code } : put(code, v.end - 1, v.end - 1, ' ' + name)), start };
  return { ...put(code, v.expression.start, v.expression.end, `"${name} " + (${code.slice(v.expression.start, v.expression.end)})`), start };
}

/** What can be done with the element at `start`. */
export function about(code, Babel, start, section, nth = 0, of = 1) {
  const all = read(code, Babel), el = at(all, start), p = piece(all, start, section);
  if (!el) return { move: false };
  const items = entries(all, el, of); if (items) return { move: true, up: nth > 0, down: nth < items.length - 1, remove: true, entry: true, whole: '' };
  const list = p.el?.parent.children?.filter(real) || [], i = list.indexOf(p.el?.node);
  return { move: !p.error && !p.stands && i >= 0, up: i > 0 && list[i - 1].type !== 'JSXText', down: i >= 0 && i < list.length - 1 && list[i + 1].type !== 'JSXText', remove: !p.error, why: p.error, whole: p.el && p.el !== el ? section : '' };
}

const COLOURS = { green: '#0f8a4b', blue: '#257de0', red: '#d6392f', orange: '#e8701a', purple: '#6a4ce2', violet: '#6a4ce2', teal: '#0f8b8d', turquoise: '#12a3a3', pink: '#d9488f', yellow: '#d9a300', gold: '#b8860b', brown: '#8a5a33', navy: '#1f3a68', black: '#222222', 'gr[ae]y': '#6b7280' };
const PLAIN = /^(?:please|pls|plz|can|could|you|make|change|turn|set|switch|give|the|this|that|it|its|i|we|want|would|like|need|charts?|graphs?|by|of|for|a|an|and|but|to|into|as|in|is|looks?|so|too|more|much|bit|little|very|even|colou?r(?:ed)?|kind|type|size|big(?:ger)?|larger?|tall(?:er)?|high(?:er)?|small(?:er)?|short(?:er)?|low(?:er)?|not?|don|dont|t|do|instead|from|than|hate|bars?|lines?|area|donut|doughnut|pie)$/i;
/** The colour a name stands for: --brand-green → a green. '' for none. */
export const colourOf = (name) => { const w = name.toLowerCase().split(/[^a-z]+/); return Object.entries(COLOURS).find(([k]) => w.some((x) => new RegExp(`^${k}$`).test(x)))?.[1] || ''; };
/**
 * A request about nothing but a chart's colour, size or kind: { colors, by, type }. Null for any
 * other: every word has to be a plain one, a colour, or from `names`, the headings of the data.
 */
export function chartWish(text, names = '') {
  const words = (t) => t.toLowerCase().match(/[\p{L}\d]+/gu) || [], own = new Set(words(names)), hex = /#[\da-f]{6}\b/i.exec(text)?.[0];
  const colour = (w) => Object.entries(COLOURS).find(([k]) => new RegExp(`^${k}$`, 'i').test(w))?.[1];
  if (!/\b(?:charts?|graphs?|bars|donut|doughnut|pie)\b/i.test(text) || !words(text.replace(hex || '\u0000', '')).every((w) => PLAIN.test(w) || colour(w) || own.has(w))) return null;
  const wish = {}, no = "(?:\\bno|\\bnot|n't|\\bdont|\\bhate|\\blike|\\bof|\\bfrom|\\bthan)\\s+(?:\\w+\\s+)?$";
  for (const m of text.matchAll(/\p{L}+/gu)) if (colour(m[0]) && !new RegExp(no, 'i').test(text.slice(0, m.index))) wish.colors ??= colour(m[0]);
  if (hex) wish.colors = hex;
  // "too big" asks for smaller
  const t = text.replace(/\b(?:too|not (?:so |too |that )?)\s*(?:big|large|tall|high)\b/gi, 'smaller').replace(/\b(?:too|not (?:so |too |that )?)\s*(?:small|short|low)\b/gi, 'bigger');
  const up = /\b(?:big(?:ger)?|larger?|tall(?:er)?|high(?:er)?)\b/i.test(t), down = /\b(?:small(?:er)?|short(?:er)?|low(?:er)?)\b/i.test(t);
  if (up && down) return null;
  if (up) wish.by = 120; else if (down) wish.by = -80;
  const kind = /\b(?:to|into|as|a|an)\s+(?:a\s+|an\s+)?(bar|line|area|donut|doughnut|pie)s?\b/i.exec(text); if (kind) wish.type = kind[1].toLowerCase().replace('doughnut', 'donut');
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

/** The words of a request that says exactly what a heading, or the chosen part, should read: { what, words }. Null for any other. */
export function wordsWish(text) {
  const m = /^\s*(?:please\s+)?(?:change|make|set|rewrite|replace|let)\s+(?:the\s+)?(?:(this|it|that|text|words|button|link)|(?:main\s+)?(headline|heading|title)(?:\s+(?:of|on|at)\s+the\s+(?:page|top|top of the page|hero))?)\s*(?:text\s*)?(?:to\s+(?:say|read)|to|say|read|with)\s*(?::\s*(["“'‘]?)([^\n]+?)|(["“'‘])([^\n]+?))["”'’]?\s*$/i.exec(text);
  const words = (m?.[4] || m?.[6] || '').trim();
  return words && words.length < 200 && !/["“”]/.test(words) ? { what: m[1] ? 'chosen' : 'heading', words } : null;
}
/** Put them there: in the chosen element, or the page's only h1. Null when that is not simply words. */
export function setWords(code, Babel, { what, words }, start) {
  const all = read(code, Babel), tag = (e) => e.node.openingElement.name.name, h1 = all.elements.filter((e) => tag(e) === 'h1');
  const picked = start === undefined ? null : at(all, start), el = what === 'chosen' ? picked : picked && /^h[1-6]$/.test(tag(picked)) ? picked : h1.length === 1 ? h1[0] : null;
  if (!el?.node.closingElement) return null;
  const only = (n) => n.type === 'JSXText' || (n.type === 'JSXElement' && /^(?:em|strong|span|b|i|br|mark|u)$/.test(n.openingElement.name.name) && n.children.every(only)) || (n.type === 'JSXExpressionContainer' && n.expression.type === 'StringLiteral');
  return el.node.children.length && el.node.children.every(only) ? put(code, el.node.openingElement.end, el.node.closingElement.start, asJsx(words)) : null;
}
