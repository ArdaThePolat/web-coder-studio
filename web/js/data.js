// Tables the person attaches: read a CSV, TSV or JSON file, work out its columns, and describe it to
// the model. The page gets every row as DATA.<name>; the prompt gets the shape, some rows and sums,
// because a small model copies figures well but adds them up badly.

export function parseTable(text, file = 'data.csv') {
  text = text.replace(/^\uFEFF/, '');
  const name = slug(file.replace(/\.[^.]+$/, ''));
  let rows;
  if (/^\s*[[{]/.test(text) && !/\.(csv|tsv)$/i.test(file)) rows = fromJson(text);
  else rows = fromDelimited(text);
  if (!rows.length) throw new Error('No rows found in ' + file);
  return { name, file, rows, columns: describe(rows) };
}

const slug = (s) => { const w = s.normalize('NFKD').replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase().slice(0, 32); return /^[a-z]/.test(w) ? w : 'data' + (w ? '_' + w : ''); };

function fromJson(text) {
  let v = JSON.parse(text);
  if (!Array.isArray(v)) v = Object.values(v).find((x) => Array.isArray(x) && x.length && typeof x[0] === 'object') ?? Object.entries(v).map(([key, value]) => (value && typeof value === 'object' ? { key, ...value } : { key, value }));
  if (Array.isArray(v[0])) { const [head, ...rest] = v; v = rest.map((r) => Object.fromEntries(head.map((k, i) => [k, r[i]]))); }
  return v.map((r) => (r && typeof r === 'object' ? Object.fromEntries(Object.entries(r).map(([k, x]) => [k, x && typeof x === 'object' ? JSON.stringify(x) : x])) : { value: r }));
}

function fromDelimited(text) {
  const first = text.slice(0, text.search(/\r?\n|$/));
  const sep = ['\t', ';', ',', '|'].map((c) => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const cells = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"' && cell.trim() === '') { quoted = true; cell = ''; }
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cells.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); cells.push(row); }
  const full = cells.filter((r) => r.some((x) => x.trim() !== ''));
  if (full.length < 2) return [];
  const seen = {};
  const head = full[0].map((k, i) => { k = k.trim() || 'column ' + (i + 1); seen[k] = (seen[k] || 0) + 1; return seen[k] > 1 ? `${k} ${seen[k]}` : k; });
  const body = full.slice(1);
  const read = head.map((_, i) => reader(body.map((r) => (r[i] ?? '').trim()), sep));
  return body.map((r) => Object.fromEntries(head.map((k, i) => [k, read[i]((r[i] ?? '').trim())])));
}

/** How one column's text becomes values: numbers only when every filled cell is one. */
function reader(cells, sep) {
  const filled = cells.filter((c) => c && !/^(n\/?a|null|-|–)$/i.test(c));
  const bare = filled.map((c) => c.replace(/^[($€£₺¥\s-]+|[)%€£₺¥\s]+$/g, ''));
  const plain = bare.every((c) => /^(0|[1-9]\d*)?(\.\d+)?(e[+-]?\d+)?$/i.test(c) && c);
  const commaGroups = bare.every((c) => /^\d{1,3}(,\d{3})*(\.\d+)?$/.test(c) || /^\d+(\.\d+)?$/.test(c)) && !bare.some((c) => /^0\d/.test(c));
  const commaDecimal = bare.every((c) => /^\d{1,3}(\.\d{3})*(,\d+)?$/.test(c) || /^\d+(,\d+)?$/.test(c)) && !bare.some((c) => /^0\d/.test(c));
  if (!filled.length || !(plain || commaGroups || commaDecimal)) return (c) => c;
  const swap = !plain && commaDecimal && (sep === ';' || !commaGroups);
  return (c) => {
    if (!c || !/\d/.test(c)) return null;
    let t = c.replace(/[^\d.,eE+-]/g, '');
    t = swap ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
    const n = parseFloat(t);
    return Number.isFinite(n) ? (/^\(.*\)$/.test(c) ? -n : n) : null;
  };
}

export function describe(rows) {
  const keys = [...new Set(rows.slice(0, 200).flatMap(Object.keys))];
  return keys.map((key) => {
    const v = rows.map((r) => r[key]).filter((x) => x !== null && x !== undefined && x !== '');
    const missing = rows.length - v.length;
    if (v.length && v.every((x) => typeof x === 'number')) {
      let min = Infinity, max = -Infinity, sum = 0;
      for (const n of v) { if (n < min) min = n; if (n > max) max = n; sum += n; }
      return { key, type: 'number', min, max, sum, mean: sum / v.length, missing };
    }
    const count = new Map(); for (const x of v) count.set(String(x), (count.get(String(x)) || 0) + 1);
    const date = v.length > 0 && v.every((x) => /^\d{4}-\d{2}(-\d{2})?([T ].*)?$/.test(String(x)));
    return { key, type: date ? 'date' : 'text', distinct: count.size, values: [...count].slice(0, 12).map(([k]) => k), first: String(v[0] ?? ''), last: String(v.at(-1) ?? ''), missing };
  });
}

const fmt = (n) => String(Math.round(n * 100) / 100);

/** The part of the prompt that introduces one table. */
export function tablePrompt(t) {
  const ref = `DATA.${t.name}`;
  const small = t.rows.length <= 40 && JSON.stringify(t.rows).length < 5000;
  const cols = t.columns.map((c) => c.type === 'number' ? `- ${JSON.stringify(c.key)} (number, ${fmt(c.min)} to ${fmt(c.max)}, total ${fmt(c.sum)}, average ${fmt(c.mean)})`
    : c.type === 'date' ? `- ${JSON.stringify(c.key)} (date, ${c.first} to ${c.last})`
      : `- ${JSON.stringify(c.key)} (text, ${c.distinct} different: ${c.values.slice(0, 8).join(', ')}${c.distinct > 8 ? ', …' : ''})`);
  const out = [`The array ${ref} holds ${t.rows.length} rows from ${t.file}. It is already loaded in the page. Columns:`, ...cols];
  if (small) out.push('All rows:', JSON.stringify(t.rows));
  else {
    out.push('First rows:', JSON.stringify(t.rows.slice(0, 4)));
    const nums = t.columns.filter((c) => c.type === 'number').slice(0, 3);
    const cats = t.columns.filter((c) => c.type === 'text' && c.distinct > 1 && c.distinct <= 12).slice(0, 3);
    for (const c of cats) for (const n of nums) {
      const sum = new Map(); for (const r of t.rows) sum.set(String(r[c.key]), (sum.get(String(r[c.key])) || 0) + (r[n.key] || 0));
      out.push(`Total ${n.key} by ${c.key}: ` + [...sum].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${fmt(v)}`).join(', '));
    }
  }
  return out.join('\n');
}

const said = (n) => (Math.abs(n) >= 100 ? Math.round(n).toLocaleString('en-US') : fmt(n));
const change = (now, before) => (before ? `${now >= before ? 'up' : 'down'} ${fmt(Math.abs(((now - before) / before) * 100))}%` : 'no earlier value');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** 2025-12 → December 2025: the model misreads month numbers. */
const sayDate = (d) => { const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(d); return m && MONTHS[m[2] - 1] ? `${m[3] ? +m[3] + ' ' : ''}${MONTHS[m[2] - 1]} ${m[1]}` : d; };

/** What a table is mostly about: the column to add up, others like it, columns to average, the time and the groups. */
export function shape(t) {
  // prices, rates, scores and codes are not things to add up
  const single = /price|rate|percent|pct|%|ratio|share|score|rating|average|avg|mean|median|age|year|\bid\b|_id$|code|zip|lat|lon|temp|index|rank/i;
  const nums = t.columns.filter((c) => c.type === 'number'), sums = nums.filter((c) => !single.test(c.key));
  return {
    measure: (sums.find((c) => /revenue|sales|amount|total|turnover|profit|cost|spend/i.test(c.key)) || sums[0])?.key, measures: sums.map((c) => c.key), averages: nums.filter((c) => !sums.includes(c) && !/\bid\b|_id$|code|zip|year|lat|lon/i.test(c.key)),
    time: t.columns.find((c) => c.type === 'date' && c.distinct > 1)?.key, groups: t.columns.filter((c) => c.type === 'text' && c.distinct > 1 && c.distinct <= 12).slice(0, 3).map((c) => c.key),
  };
}

/** The findings of a table in sentences. The model is good at writing around figures and bad at working them out. */
export function facts(t) {
  const { measure, measures, averages, time, groups } = shape(t), out = [], rows = t.rows;
  const add = (list, k) => list.reduce((a, r) => a + (k ? r[k] || 0 : 1), 0), M = measure || 'rows';
  const by = (list, key) => { const m = new Map(); for (const r of list) { const k = String(r[key]); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };
  out.push(measures.length ? measures.map((k) => `Total ${k}: ${said(add(rows, k))}.`).join(' ') : `Rows: ${rows.length}.`);
  if (averages.length) out.push(averages.slice(0, 4).map((c) => `Average ${c.key}: ${fmt(c.mean)} (${fmt(c.min)} to ${fmt(c.max)}).`).join(' '));
  let years = [];
  if (time) {
    const steps = by(rows, time), when = [...steps.keys()].sort(), at = when.map((w) => [w, add(steps.get(w), measure)]), top = [...at].sort((a, b) => b[1] - a[1]);
    out.push(`${time} runs from ${sayDate(when[0])} to ${sayDate(when.at(-1))} (${when.length} different).`);
    out.push(`Latest: ${M} in ${sayDate(when.at(-1))} was ${said(at.at(-1)[1])}, ${change(at.at(-1)[1], at.at(-2)[1])} from ${sayDate(when.at(-2))} (${said(at.at(-2)[1])}).`);
    out.push(`Highest ${M}: ${sayDate(top[0][0])} with ${said(top[0][1])}. Lowest: ${sayDate(top.at(-1)[0])} with ${said(top.at(-1)[1])}.`);
    const y = by(rows, time); const perYear = new Map(); for (const [w, l] of y) { const k = w.slice(0, 4); perYear.set(k, [...(perYear.get(k) || []), ...l]); }
    years = [...perYear.keys()].sort();
    if (years.length > 1) out.push('By year: ' + years.map((k, i) => `${k} ${said(add(perYear.get(k), measure))}${i ? ` (${change(add(perYear.get(k), measure), add(perYear.get(years[i - 1]), measure))})` : ''}`).join(', ') + '.');
  }
  const all = add(rows, measure);
  for (const g of groups) {
    const parts = [...by(rows, g)].map(([k, l]) => ({ k, v: add(l, measure), l })).sort((a, b) => b.v - a.v);
    out.push(`${M} by ${g}: ` + parts.map(({ k, v, l }) => {
      let moved = '';
      if (years.length > 1) { const [a, b] = years.slice(-2).map((yr) => add(l.filter((r) => String(r[time]).startsWith(yr)), measure)); moved = `, ${change(b, a)} from ${years.at(-2)} to ${years.at(-1)}`; }
      return `${k} ${said(v)} (${all ? Math.round((v / all) * 100) : 0}% of the total${moved})`;
    }).join('; ') + '.');
  }
  return out;
}
