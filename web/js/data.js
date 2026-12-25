// Tables the person attaches: read a CSV, TSV or JSON file, work out its columns, and describe it to
// the model. The page gets every row as DATA.<name>; the prompt gets the shape, some rows and sums,
// because a small model copies figures well but adds them up badly.

/** Cells a table may have: a page carries its table with it. */
const MOST = 300000;
/** The text of a file: UTF-8, what Excel calls Unicode, or the older Windows code page of Turkish and western files. */
export function decode(bytes) {
  const b = new Uint8Array(bytes);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1254').decode(b); }
}

export function parseTable(text, file = 'data.csv') {
  if (/^PK[\x03\x05]/.test(text) || /\.(xlsx?|numbers|ods)$/i.test(file)) throw new Error('it is a spreadsheet file. In Excel or Numbers save or export it as CSV, and attach that');
  text = text.replace(/^\uFEFF/, '');
  const name = slug(file.replace(/\.[^.]+$/, ''));
  let rows, left = '';
  if (/^\s*[[{]/.test(text) && !/\.(csv|tsv)$/i.test(file)) rows = fromJson(text);
  else [rows, left] = fromDelimited(text);
  if (!rows.length) throw new Error('No rows found in ' + file);
  if (rows.length * Object.keys(rows[0]).length > MOST) throw new Error(`it has ${rows.length.toLocaleString('en-US')} rows of ${Object.keys(rows[0]).length} columns, more than a page can carry. Attach a smaller extract`);
  return { name, file, rows, columns: describe(rows), ...(left ? { left: `Its last line, “${left}”, was left out` } : {}) };
}
const TOTAL = /^(?:(?:grand |sub ?)?totals?|(?:genel )?toplam|gesamt|summe|total g[eé]n[eé]ral|totale|итого)\s*:?$/i;

/** Letters without their marks: Satış → Satis. */
export const plainLetters = (s) => s.replace(/ı/g, 'i').replace(/ß/g, 'ss').replace(/[øØ]/g, 'o').replace(/[łŁ]/g, 'l').normalize('NFKD').replace(/\p{M}/gu, '');
const slug = (s) => { const w = plainLetters(s).replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase().slice(0, 32); return /^[a-z]/.test(w) ? w : 'data' + (w ? '_' + w : ''); };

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
  let full = cells.filter((r) => r.some((x) => x.trim() !== ''));
  if (full.length < 2) return [[], ''];
  // lines above the headings, such as the name of a report, are not the headings
  const filled = (r) => r.filter((x) => x.trim() !== '').length, wide = Math.max(...full.slice(0, 20).map(filled)), top = full.findIndex((r) => filled(r) > 1);
  if (wide > 2 && top > 0) full = full.slice(top);
  // columns that are empty all the way down come from separators at the ends of the lines
  const used = full[0].map((_, i) => full.some((r) => (r[i] ?? '').trim() !== ''));
  full = full.map((r) => r.filter((_, i) => used[i] ?? true));
  const seen = {};
  const head = full[0].map((k, i) => { k = k.trim() || 'column ' + (i + 1); seen[k] = (seen[k] || 0) + 1; return seen[k] > 1 ? `${k} ${seen[k]}` : k; });
  const body = full.slice(1), last = body.length > 2 ? body.at(-1).map((x) => x.trim()).find(Boolean) : '', left = TOTAL.test(last) ? last : '';
  // a last line of totals would count everything twice
  if (left) body.pop();
  // one figure like 12.5 or 0.875, and none like 12,5, says that the dot is for decimals in this file
  const all = body.flat().map((x) => x.trim()), dot = all.some((x) => /^-?(?:0\.\d+|\d+\.(?:\d{1,2}|\d{4,}))$/.test(x)) && !all.some((x) => /^-?[\d.]+,\d+$/.test(x));
  const read = head.map((_, i) => reader(body.map((r) => (r[i] ?? '').trim()), sep, dot));
  return [body.map((r) => Object.fromEntries(head.map((k, i) => [k, read[i]((r[i] ?? '').trim())]))), left];
}

/** How one column's text becomes values: numbers only when every filled cell is one. */
function reader(cells, sep, dot) {
  const filled = cells.filter((c) => c && !/^(n\/?a|null|-|–)$/i.test(c));
  const bare = filled.map((c) => c.replace(/^[($€£₺¥\s-]+|[)%€£₺¥\s]+$/g, ''));
  const day = asDate(filled); if (day) return (c) => (c ? day(c) : c);
  const plain = bare.every((c) => /^(?=\.?\d)(0|[1-9]\d*)?(\.\d+)?(e[+-]?\d+)?$/i.test(c));
  // 1.234 in a file with semicolons is one thousand two hundred and thirty-four
  const dots = sep === ';' && !dot && bare.some((c) => c.includes('.')) && bare.every((c) => /^\d{1,3}(\.\d{3})+$/.test(c) || /^\d{1,3}$/.test(c));
  const commaGroups = bare.every((c) => /^\d{1,3}(,\d{3})*(\.\d+)?$/.test(c) || /^\d+(\.\d+)?$/.test(c)) && !bare.some((c) => /^0\d/.test(c));
  const commaDecimal = bare.every((c) => /^\d{1,3}(\.\d{3})*(,\d+)?$/.test(c) || /^\d+(,\d+)?$/.test(c)) && !bare.some((c) => /^0\d/.test(c));
  if (!filled.length || !(plain || commaGroups || commaDecimal)) return (c) => c;
  const swap = dots || !plain && commaDecimal && (sep === ';' || !commaGroups);
  return (c) => {
    if (!c || !/\d/.test(c)) return null;
    let t = c.replace(/[^\d.,eE+-]/g, '');
    t = swap ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
    const n = parseFloat(t);
    return Number.isFinite(n) ? (/^\(.*\)$/.test(c) ? -n : n) : null;
  };
}

/** 31.12.2025 and 12/31/2025 as 2025-12-31, when the column leaves no doubt which number is the month. */
function asDate(cells) {
  const m = cells.map((c) => /^(\d{1,2})([./-])(\d{1,2})\2(\d{4})$/.exec(c));
  if (!m.length || m.some((x) => !x)) return null;
  const first = Math.max(...m.map((x) => +x[1])), second = Math.max(...m.map((x) => +x[3]));
  const dayFirst = first > 12 ? second <= 12 : second > 12 ? false : m[0][2] === '.' ? true : null;
  if (dayFirst === null || Math.min(first, second) > 12) return null;
  return (c) => { const x = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(c); if (!x) return c; const [d, mo] = dayFirst ? [x[1], x[2]] : [x[2], x[1]]; return `${x[3]}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`; };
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

const YEAR = '\u0000year';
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
  // a row without a date counts in the totals, not in what happened when
  const dated = time ? rows.filter((r) => /^\d{4}-\d{2}/.test(String(r[time] ?? ''))) : [], undated = rows.length - dated.length;
  if (time && by(dated, time).size > 1) {
    if (undated) out.push(`${undated} of ${rows.length} rows have no ${time}: they are in the totals only.`);
    const steps = by(dated, time), when = [...steps.keys()].sort(), at = when.map((w) => [w, add(steps.get(w), measure)]), top = [...at].sort((a, b) => b[1] - a[1]);
    out.push(`${time} runs from ${sayDate(when[0])} to ${sayDate(when.at(-1))} (${when.length} different).`);
    out.push(`Latest: ${M} in ${sayDate(when.at(-1))} was ${said(at.at(-1)[1])}, ${change(at.at(-1)[1], at.at(-2)[1])} from ${sayDate(when.at(-2))} (${said(at.at(-2)[1])}).`);
    out.push(`Highest ${M}: ${sayDate(top[0][0])} with ${said(top[0][1])}. Lowest: ${sayDate(top.at(-1)[0])} with ${said(top.at(-1)[1])}.`);
    const perYear = by(dated.map((r) => ({ ...r, [YEAR]: String(r[time]).slice(0, 4) })), YEAR);
    years = [...perYear.keys()].sort();
    if (years.length > 1) out.push('By year: ' + years.map((k, i) => `${k} ${said(add(perYear.get(k), measure))}${i ? ` (${change(add(perYear.get(k), measure), add(perYear.get(years[i - 1]), measure))})` : ''}`).join(', ') + '.');
  }
  const all = add(rows, measure);
  for (const g of groups) {
    const parts = [...by(rows, g)].map(([k, l]) => ({ k, v: add(l, measure), l })).sort((a, b) => b.v - a.v);
    out.push(`${M} by ${g}: ` + parts.map(({ k, v, l }) => {
      let moved = '';
      if (years.length > 1) { const [a, b] = years.slice(-2).map((yr) => add(l.filter((r) => String(r[time] ?? '').startsWith(yr)), measure)); moved = `, ${change(b, a)} from ${years.at(-2)} to ${years.at(-1)}`; }
      return `${k} ${said(v)} (${all ? Math.round((v / all) * 100) : 0}% of the total${moved})`;
    }).join('; ') + '.');
    for (const k of measures.filter((k) => k !== measure).slice(0, 2)) out.push(`${k} by ${g}: ` + [...by(rows, g)].map(([v, l]) => [v, add(l, k)]).sort((a, b) => b[1] - a[1]).map(([v, n]) => `${v} ${said(n)}`).join('; ') + '.');
  }
  return out;
}
