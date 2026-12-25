// Tests of the parts that need no browser: reading replies, compiling, drafts, edits, tables.
import fs from 'fs'; import assert from 'assert/strict'; import { test } from 'node:test';
import * as page from '../web/js/page.js'; import * as prompt from '../web/js/prompt.js'; import * as web from '../web/js/web.js'; import * as hand from '../web/js/edit.js'; import { decode, parseTable, tablePrompt, facts } from '../web/js/data.js';
const Babel = {}; new Function('exports', 'module', fs.readFileSync(new URL('../web/vendor/babel.min.js', import.meta.url), 'utf8'))(Babel, {});
const html = fs.readFileSync(new URL('fixture.html', import.meta.url), 'utf8').trim();
const lib = (n) => `<!--lib ${n}-->`;

test('a reply with fences and chatter gives only the document', () => {
  const r = page.extractHtml('Here it is:\n```html\n' + html + '\n```\nEnjoy.');
  assert.equal(r.html, html); assert.equal(r.complete, true); assert.equal(r.before, 'Here it is:');
  assert.equal(page.extractHtml(html.slice(0, 900)).complete, false);
  assert.equal(page.extractHtml('No page here').html, '');
});
test('a built page has no Babel, no CDN, and the chart code it needs', () => {
  const b = page.build(html, { Babel, lib, charts: 'CHARTS', data: { t: [{ a: 1 }] } }).html;
  assert.ok(!/text\/babel|jsdelivr/.test(b)); assert.ok(b.includes('CHARTS') && b.includes('<!--lib chart-->'));
  assert.ok(!b.includes('window.DATA'), 'data the page does not use stays out');
  assert.ok(page.build(html.replace('data={months}', 'data={DATA.t}'), { Babel, lib, data: { t: [{ a: '</script>' }] } }).html.includes('window.DATA = {"t":[{"a":"<\\/script>"}]}'));
});
test('a syntax error is reported with its line in the document', () => {
  const bad = html.replace('A steady first quarter</h1>', 'A steady first quarter');
  const { error } = page.build(bad, { Babel, lib });
  const line = bad.split('\n').findIndex((l) => l.includes('</header>')) + 1;
  assert.ok(Math.abs(error.line - line) <= 1, `${error.line} is not near ${line}`); assert.ok(error.message);
});
test('a bracket too many or too few is put right, and nothing else', () => {
  const same = (h) => h.replace(/\s/g, '');
  for (const [a, b] of [['y={["coffee", "tea"]}', 'y={["coffee", "tea"])}'], ['setCount(count + 1); }}>', 'setCount(count + 1)); }}>'], ['Number(localStorage.getItem("n") || 0));', 'Number(localStorage.getItem("n") || 0);'], ['</p>\n          <button', '\n          <button']]) {
    const bad = html.replace(a, b); assert.notEqual(bad, html);
    const good = page.repair(bad, Babel); assert.ok(good?.clean && !page.build(good.html, { Babel, lib }).error, b);
  }
  assert.equal(same(page.repair(html.replace('y={["coffee", "tea"]}', 'y={["coffee", "tea"])}'), Babel).html), same(html));
  assert.equal(page.repair(html.replace('function Hero() {', 'functoin Hero( {{ ((('), Babel)?.clean ?? false, false);
});
test('an error is traced to the function it is about', () => {
  assert.equal(page.culprit(html, 'Uncaught TypeError: setCount is not a function'), 'Notes');
  assert.equal(page.culprit(html, "Cannot read properties of undefined (reading 'getItem')"), 'Notes');
  const inner = html.replace('const [count', 'const mo = (d) => d.getMonth();\n      const [count');
  assert.equal(page.culprit(inner, 'd.getMonth is not a function'), 'Notes', 'not the helper inside it');
  assert.equal(page.culprit(html, 'nowhere is not defined'), ''); assert.equal(page.culprit(html, 'Script error.'), '');
});
test('drafts of a page cut anywhere compile, and show finished sections only', () => {
  const at = html.indexOf('function Notes'), d = page.draft(html.slice(0, at + 60));
  assert.deepEqual(d.sections, ['Hero', 'SalesChart']);
  for (let n = 200; n < html.length; n += 37) { const x = page.draft(html.slice(0, n)); if (x) assert.ok(!page.build(x.html, { Babel, lib }).error, 'cut at ' + n); }
});
test('one section can be taken out and put back changed', () => {
  assert.deepEqual(page.components(html), ['Hero', 'SalesChart', 'Notes', 'App']);
  const next = prompt.applyPart(html, 'Hero', 'function Hero() {\n  return <h1>New</h1>;\n}', '.hero h1 { color: red; }\n.panel { background: #fff; border-radius: 12px; padding: 20px; margin: 20px 0; }');
  assert.ok(next.includes('<h1>New</h1>') && next.includes('.hero h1 { color: red; }') && next.includes('function SalesChart()'));
  assert.equal(next.split('.panel {').length, 2, 'a rule the page has is not added again');
  assert.ok(!page.build(next, { Babel, lib }).error);
  assert.equal(prompt.applyPart(html, 'Hero', 'I cannot do that.'), null);
  const [, user] = prompt.part({ html, name: 'SalesChart', change: 'x' });
  assert.ok(user.includes('do not define them again:\nconst months = ['), 'the model is told what is in reach');
  assert.ok(prompt.cssFor(html, page.component(html, 'Hero').code).includes('.hero h1'));
  assert.ok(!prompt.cssFor(html, page.component(html, 'Hero').code).includes('.panel'));
});
test('a change of one section cannot touch the page', () => {
  const next = prompt.applyPart(html, 'Hero', page.component(html, 'Hero').code, ':root { --ink: #000; }\nbody { margin: 9px; }\n.hero { padding: 9px; }');
  assert.ok(next.includes('.hero { padding: 9px; }') && !next.includes('margin: 9px') && !next.includes('--ink: #000'));
  assert.ok(prompt.isLook('Change the orange to blue everywhere') && !prompt.isLook('Make the button blue'));
});
test('a new section goes where it was asked, and compiles', () => {
  const jsx = 'function Steps() {\n  return <section>Next</section>;\n}', order = (r) => [...page.component(r.html, 'App').code.matchAll(/<([A-Z]\w+) \/>/g)].map((m) => m[1]).join();
  const at = (change) => { const r = prompt.applyAdd(html, jsx, '.steps { color: red; }', change); assert.ok(!page.build(r.html, { Babel, lib }).error); return order(r); };
  assert.equal(at('Add next steps'), 'Hero,SalesChart,Notes,Steps');
  assert.equal(at('Add next steps after the Hero'), 'Hero,Steps,SalesChart,Notes');
  assert.equal(at('Add next steps at the top'), 'Steps,Hero,SalesChart,Notes');
  assert.equal(prompt.applyAdd(html, jsx.replace('Steps', 'Notes'), '', 'Add notes').name, 'NotesExtra');
  assert.ok(prompt.isNew('Add a section about prices') && prompt.isNew('Add this chart to the page') && !prompt.isNew('Add a phone number to the footer') && !prompt.isNew('Make the table wider'));
});
test('phone rules stay phone rules, and copies of page data are dropped', () => {
  const phone = html.replace('  </style>', '    @media (max-width: 600px) { .hero h1 { font-size: 28px; } .panel { padding: 8px; } }\n  </style>');
  assert.match(prompt.cssFor(phone, page.component(phone, 'Hero').code), /@media \(max-width: 600px\) \{\n  \.hero h1 \{ font-size: 28px; \}\n\}/);
  assert.equal(prompt.addCss(phone, '@media (max-width: 600px) { .hero h1 { font-size: 28px } }', 'x'), phone);
  const old = page.component(html, 'SalesChart').code, copy = old.replace('return (', 'const months = [\n        { month: "Jan" }\n      ];\n      const local = 1;\n      return (');
  const next = page.component(prompt.applyPart(html, 'SalesChart', copy), 'SalesChart').code;
  assert.ok(!next.includes('const months') && next.includes('const local = 1;'));
});
test('CSS rules are added whole, media queries included', () => {
  const r = prompt.addCss(html, '@media (max-width: 600px) { .hero { padding: 0; } }\n.cut { color: ', 'x');
  assert.ok(/@media \(max-width: 600px\) \{\s+\.hero \{ padding: 0; \}\s+\}/.test(r) && !r.includes('.cut'));
});
test('tables: quotes, separators, number formats, codes and gaps', () => {
  const a = parseTable('\uFEFFName,Units,Price,Code\n"Smith, J",1200,$4.50,007\n"He said ""hi""",,"$1,300.25",010\n', 'My Sales 2026.csv');
  assert.equal(a.name, 'my_sales_2026');
  assert.deepEqual(a.rows, [{ Name: 'Smith, J', Units: 1200, Price: 4.5, Code: '007' }, { Name: 'He said "hi"', Units: null, Price: 1300.25, Code: '010' }]);
  assert.deepEqual(parseTable('Ay;Ciro\nOcak;1.234,50\nŞubat;980,00\n', 'ciro.csv').rows, [{ Ay: 'Ocak', Ciro: 1234.5 }, { Ay: 'Şubat', Ciro: 980 }]);
  assert.deepEqual(parseTable('d,v\n2026-01-01,-5\n2026-01-02,(3)\n', 'x.csv').rows.map((r) => r.v), [-5, -3]);
  assert.deepEqual(parseTable('{"items":[{"a":1},{"a":2}]}', 'x.json').rows, [{ a: 1 }, { a: 2 }]);
  assert.throws(() => parseTable('only a header', 'x.csv'));
});
test('a large table is summarised for the model, a small one is given whole', () => {
  const big = parseTable('region,units\n' + Array.from({ length: 300 }, (_, i) => `${i % 2 ? 'North' : 'South'},${i}`).join('\n'), 'big.csv');
  const p = tablePrompt(big);
  assert.ok(p.includes('Total units by region: North 22500, South 22350') && p.length < 1500);
  assert.ok(tablePrompt(parseTable('a,b\nx,1\ny,2', 's.csv')).includes('All rows:'));
});
test('with data, the figures are worked out and the parts supplied', () => {
  const t = parseTable('month,region,units\n2025-11,North,4\n2025-12,North,5\n2025-12,South,10\n2026-01,South,6\n2026-01,North,12', 'sales.csv'), data = { sales: t }, f = facts(t).join('\n');
  for (const said of ['Total units: 37.', 'units in January 2026 was 18, up 20% from December 2025 (15)', 'Highest units: January 2026 with 18. Lowest: November 2025 with 4.', '2025 19, 2026 18 (down 5.26%)', 'North 21 (57% of the total, up 33.33% from 2025 to 2026); South 16 (43% of the total, down 40% from 2025 to 2026)']) assert.ok(f.includes(said), said + '\n' + f);
  const user = prompt.brief({ text: 'x', data })[1], start = prompt.scriptStart(data), parts = prompt.partsOf(data);
  for (const name of ['TotalUnits', 'UnitsByMonth', 'UnitsByRegion', 'RegionFilter']) assert.ok([user, start, prompt.decided({ data })].every((x) => x.includes(`<${name} />`)) && parts.names.includes(name), name);
  assert.ok(!/\bDATA\b|\brows\b/.test(start), 'the model sees no rows'); assert.ok(!page.compile(parts.code, Babel).error); assert.equal(prompt.lead({ data: {} }), '');
  // a second table does not rename the parts of the first: pages already use them
  const bare = ({ own, ...x }) => x, two = prompt.partsOf({ sales: t, stock: { ...bare(t), name: 'stock' } });
  assert.ok(two.names.includes('TotalUnits') && two.names.includes('StockTotalUnits') && !page.compile(two.code, Babel).error);
  assert.deepEqual(prompt.name([bare(t), { ...bare(t), name: 'stock' }], true).map((x) => x.own), ['Sales', 'Stock'], 'pages saved with two tables keep both names');
  // the parts come along only when the page places one, in the preview and in the source
  const rows = { sales: t.rows }, uses = html.replace('<Hero />', '<Hero />\n          <UnitsByRegion />');
  for (const make of [(h) => page.build(h, { Babel, lib, charts: 'CHARTS', data: rows, parts }).html, (h) => page.source(h, { Babel, charts: 'CHARTS', data: rows, parts })]) {
    assert.ok(/window\.DATA = [\s\S]*CHARTS[\s\S]*window\.UnitsByRegion = /.test(make(uses))); assert.ok(!make(html).includes('window.UnitsByRegion'));
  }
  const own = html.replace('    function Hero()', '    function RegionFilter() {\n      return null;\n    }\n\n    const DATA = {\n      sales: []\n    };\n\n    function Hero()');
  assert.equal(page.dropOwnParts(own, parts.names), html);
});
test('pages saved by the first version keep the names of their parts', () => {
  const t = parseTable('Tarih,Bölge,Satış\n2026-01,Kuzey,5\n2026-02,Güney,6', 's.csv'); assert.deepEqual(prompt.partsOf({ s: { ...t } }).names, ['TotalSatis', 'SatisByTarih', 'SatisByBolge', 'BolgeFilter']);
  const [saved] = prompt.name([{ ...t }], true); assert.deepEqual(prompt.partsOf({ s: saved }).names, ['TotalSatS', 'SatSByTarih', 'SatSByBoLge', 'BoLgeFilter']);
});
test('figures are read as they are meant', () => {
  const col = (text, file = 'x.csv') => parseTable(text, file).rows.map((r) => Object.values(r)[0]);
  assert.deepEqual(col('code,n\nE5,1\nE10,2'), ['E5', 'E10'], 'codes are not exponents');
  assert.deepEqual(col('ciro;ay\n1.234;Ocak\n2.500;Mart'), [1234, 2500]); assert.deepEqual(col('ciro;ay\n1,5;Ocak\n2;Mart'), [1.5, 2]); assert.deepEqual(col('v,n\n1.234,a\n2.5,b'), [1.234, 2.5]);
  assert.deepEqual(col('v;n\n1.250;a\n0.875;b\n2.500;c'), [1.25, 0.875, 2.5], 'decimals, as 0.875 says'); assert.deepEqual(col('v;n\n1.250;2.5\n2.500;3.5'), [1.25, 2.5], 'as another column says');
  assert.deepEqual(col('day,n\n31.12.2025,1\n01.02.2026,2'), ['2025-12-31', '2026-02-01']); assert.deepEqual(col('day,n\n12/31/2025,1\n01/02/2026,2'), ['2025-12-31', '2026-01-02']);
  assert.deepEqual(col('day,n\n03/04/2025,1\n01/02/2026,2'), ['03/04/2025', '01/02/2026'], 'day or month: nobody can tell, so it stays');
  const f = facts(parseTable('month,units\n2026-01,5\n,100\n2026-02,7', 'x.csv')).join(' ');
  assert.ok(f.includes('1 of 3 rows have no month') && f.includes('Highest units: February 2026 with 7') && f.includes('Total units: 112.'), f);
  const turkish = new Uint8Array([...'ay,sat'].map((c) => c.charCodeAt(0)).concat([0xfd, 0xfe, 10, 0x4f, 44, 49]));
  assert.equal(decode(turkish), 'ay,satış\nO,1'); assert.equal(decode(new TextEncoder().encode('ay,satış')), 'ay,satış'); assert.equal(decode(new Uint8Array([0xff, 0xfe, 97, 0, 98, 0])), 'ab');
  assert.deepEqual(prompt.partsOf({ a: parseTable('Ay,Satış,Ürün\n2026-01,5,Çay\n2026-02,6,Kahve', 'a.csv') }).names, ['TotalSatis', 'SatisByAy', 'SatisByUrun', 'UrunFilter']);
  const same = prompt.partsOf({ a: parseTable('月,売上,地域\n2026-01,5,東\n2026-02,6,西', 'a.csv') }); assert.equal(new Set(same.names).size, same.names.length); assert.ok(!page.compile(same.code, Babel).error);
  const quoted = prompt.partsOf({ a: parseTable('month,"12"" pipes"\n2026-01,5\n2026-02,6', 'a.csv') }); assert.ok(!page.compile(quoted.code, Babel).error, 'a heading with a quotation mark');
  const start = performance.now(); facts(parseTable('time,units\n' + Array.from({ length: 100000 }, (_, i) => `${new Date(1.7e12 + i * 6e4).toISOString()},${i % 9}`).join('\n'), 'x.csv')); assert.ok(performance.now() - start < 5000, 'a long table is read in time');
  assert.throws(() => parseTable('a,b,c,d\n' + '1,2,3,4\n'.repeat(80000), 'x.csv'), /more than a page can carry/);
});
test('a page carries only the data it shows, and keeps what is its own', () => {
  const t = parseTable('month,units,note\n2026-01,4,private\n2026-02,5,also private', 'sales.csv'), pay = parseTable('who,salary\nA,12345\nB,2', 'pay.csv');
  const parts = prompt.partsOf({ sales: t, pay }), data = { sales: t.rows, pay: pay.rows }, uses = html.replace('<Hero />', '<Hero /><TotalUnits />');
  for (const out of [page.build(uses, { Babel, lib, charts: '', data, parts }).html, page.source(uses, { Babel, charts: '', data, parts })]) assert.ok(/window\.DATA = /.test(out) && !out.includes('12345') && !out.includes('private'));
  assert.deepEqual(page.rowsFor('<DataChart type="bar" data={DATA.pay} x="who" y={["who"]} />', data, parts).pay, [{ who: 'A' }, { who: 'B' }], 'a chart takes the columns it names');
  assert.deepEqual(Object.keys(page.rowsFor('<TotalUnits y="note" />', data, parts).sales[0]), ['month', 'units', 'note'], 'and one named by hand');
  assert.deepEqual(Object.keys(page.rowsFor('<DataChart data={DATA.pay} />', data, parts)), ['pay']); assert.equal(page.rowsFor('Object.keys(DATA)', data, parts).pay.length, 2);
  // a page's own list called DATA is not the studio's
  const own = html.replace('    function Hero()', '    const DATA = [1, 2];\n\n    function Hero()'); assert.equal(page.dropOwnParts(own, parts.names, own), own);
  // Chart.js used directly gets the library back that replaces its script tag
  const direct = html.replace('</head>', '<script src="https://cdn.jsdelivr.net/npm/chart.js"></script></head>').replace('function Hero() {', 'function Hero() { React.useEffect(() => { new Chart(null, {}); }, []);');
  assert.ok(page.build(direct, { Babel, lib: (n) => `<script>LIB ${n}</script>` }).html.includes('LIB chart'));
});
test('a loop without an end is stopped', () => {
  const run = (code) => { const c = page.compile(code, Babel, [page.guard]); assert.ok(!c.error); return new Function(c.js + '; return typeof out === "undefined" ? null : out')(); };
  for (const bad of ['for (;;);', 'while (true) { }', 'do { var a = 1; } while (a);']) assert.throws(() => run(bad), /never ends/);
  assert.equal(run('var out = 0; a: for (let i = 0; i < 5; i++) for (const x of [1, 2, 3]) { if (x === 2) continue a; out += x; }'), 5);
  assert.deepEqual(run('var f = []; for (let i = 0; i < 3; i++) f.push(() => i); var out = f.map((g) => g());'), [0, 1, 2]);
});
test('and in a plain script too', () => {
  const loop = html.replace('</body>', '<script>setTimeout(() => { for (;;) { } }, 9);</script></body>'), shown = page.build(loop, { Babel, lib, plugins: [page.guard] }).html;
  assert.ok(/setTimeout[\s\S]*never ends/.test(shown) && !page.build(loop, { Babel, lib }).html.includes('never ends'), 'the viewer guards it, an export stays as written');
});
test('spreadsheets as people export them', () => {
  const t = parseTable('\uFEFFTarih;Şube;Adet;Tutar (TL);;\n01.01.2026;Kadıköy;12;1.250,50;;\n21.03.2026;Üsküdar;9;945,25;;\n;;;;;\nToplam;;21;2.195,75;;', 'satis.csv');
  assert.deepEqual(t.columns.map((c) => c.key), ['Tarih', 'Şube', 'Adet', 'Tutar (TL)']); assert.deepEqual(t.rows.map((r) => r.Tarih), ['2026-01-01', '2026-03-21']); assert.ok(/Toplam/.test(t.left));
  const titled = parseTable('Spring term report,,,\n,,,\nClass,Teacher,Attendance %,Fee\nMaths,Ms A,92%,"$1,200"\nArt,Ms B,N/A,$900', 'r.csv'); assert.deepEqual(Object.keys(titled.rows[0]), ['Class', 'Teacher', 'Attendance %', 'Fee']); assert.equal(titled.rows[0].Fee, 1200);
  assert.deepEqual(Object.keys(parseTable('date,amount,,,\n2025-01-01,5,a,b,c\n2025-01-02,6,d,e,f', 'x.csv').rows[0]).slice(0, 2), ['date', 'amount'], 'headings may be few'); assert.equal(parseTable('товар,шт\nчай,3\nкофе,4\nИтого,7', 'x.csv').rows.length, 2);
  assert.equal(parseTable('team,n\nTotally Fit,3\nOthers,4\nTotally Fit,5', 'x.csv').rows.length, 3); assert.throws(() => parseTable('PK\x03\x04...', 'x.xlsx'), /export it as CSV/);
});
test('a plain wish about a chart is granted without the model', () => {
  assert.deepEqual(hand.chartWish('pls chart of class more big and color green, i no like blue', 'month class revenue'), { colors: '#0f8a4b', by: 120 }); assert.deepEqual(hand.chartWish('make the chart a donut'), { type: 'donut' }); assert.deepEqual(hand.chartWish('Make the line chart orange instead of blue'), { colors: '#e8701a' });
  assert.deepEqual(hand.chartWish('The chart is too big, make it smaller'), { by: -80 }); assert.deepEqual(hand.chartWish('make the chart not so big'), { by: -80 });
  for (const other of ['Make the top bar green', 'Make the progress bar red', 'Make the navigation bar bigger', 'make the chart labels bigger', 'headings blue above the chart', 'make the chart green and show profit instead of revenue', 'Add a green chart of sales', 'make the heading green', 'Give the chart a larger title', 'explain the chart', 'Make the chart section green']) assert.equal(hand.chartWish(other), null, other);
  const code = 'function A() { return <div><RevenueByMonth /><RevenueByClass height="400" /><TotalRevenue /></div>; }', wish = { colors: '#0f8a4b', by: 120, type: 'pie' };
  assert.equal(hand.setChart(code, Babel, wish, 'chart of class').code, code.replace('<RevenueByClass height="400"', '<RevenueByClass type="pie" colors="#0f8a4b" height="520"'));
  assert.equal(hand.setChart(code, Babel, wish, 'the chart'), null, 'two charts and no name'); assert.ok(hand.setChart(code, Babel, wish, 'this chart', code.indexOf('<RevenueByMonth')).code.includes('<RevenueByMonth type="pie"'));
});
test('words given exactly are put in without the model', () => {
  const w = (t) => hand.wordsWish(t)?.words; assert.equal(w('Change the headline to: Clay nights in Kadıköy'), 'Clay nights in Kadıköy'); assert.equal(w('make the headline say "Open late"'), 'Open late'); assert.equal(w("Change this to 'Book now'"), 'Book now');
  for (const other of ['Change the headline to something shorter', 'make the headline shorter and more direct', 'Change the heading of the visit section to: Find us', 'make this blue', 'Change the title and the button to: Go']) assert.equal(hand.wordsWish(other), null, other);
  const code = 'function A() { return <h1 className="x">Clay nights in <em>Kadık Demir.</em></h1>; }', wish = { what: 'heading', words: 'Clay & more' };
  assert.equal(hand.setWords(code, Babel, wish).code, 'function A() { return <h1 className="x">Clay &amp; more</h1>; }'); assert.equal(hand.setWords(code.replace('<em>', '<em>{name}'), Babel, wish), null); assert.equal(hand.setWords(code + code.replace('A()', 'B()'), Babel, wish), null);
  assert.deepEqual(prompt.lost('<h1>Kadık Demir</h1>', 'A studio in Kadıköy by Ayşe, Istanbul'), ['Kadıköy', 'Ayşe']); assert.deepEqual(prompt.lost('<h1>KADIKÖY</h1> Kadıköy', 'in Kadıköy'), []);
});
test('a part is put beside another', () => {
  const code = 'const list = [{ a: 1 }, { a: 2 }, { a: 3 }];\nfunction Row({ x }) {\n  return (\n    <div>\n      <h2>{x}</h2>\n      <p>one</p>\n    </div>\n  );\n}\nfunction Box() {\n  return (\n    <section>\n      <b>two</b>\n      <ul>{list.map((i) => <li>{i.a}</li>)}</ul>\n    </section>\n  );\n}\nfunction App() { return <main><Row x="1" /><Box /></main>; }', at = (t) => code.indexOf(t), go = (from, to, side, more = {}) => hand.moveTo(code, Babel, { start: at(from[0]), section: from[1], to: { start: at(to[0]), section: to[1], ...to[2] }, side, ...more });
  const r = go(['<p>', 'Row'], ['<b>', 'Box'], 'after'); assert.ok(/<b>two<\/b>\n      <p>one<\/p>\n/.test(r.code) && r.code.slice(r.start).startsWith('<p>one') && !page.compile(r.code, Babel).error); assert.equal(r.code.split('<p>').length, 2);
  assert.ok(/only exists where it is now/.test(go(['<h2>', 'Row'], ['<b>', 'Box'], 'after').error)); assert.ok(go(['<section>', 'Box'], ['<b>', 'Box'], 'after').error, 'not into itself'); assert.ok(/not leave them/.test(go(['<li>', 'Box'], ['<b>', 'Box'], 'after', { of: 3 }).error)); assert.ok(go(['<p>', 'Row'], ['<li>', 'Box', { nth: 0, of: 3 }], 'after').error, 'one line into a card would be in all of them');
  assert.ok(go(['<section>', 'Box'], ['<div>', 'Row'], 'before').code.includes('<main><Box />'), 'a section goes beside a section');
  assert.ok(go(['<li>', 'Box'], ['<li>', 'Box', { nth: 0 }], 'before', { nth: 2, of: 3 }).code.startsWith('const list = [{ a: 3 }, { a: 1 }, { a: 2 }];')); assert.ok(go(['<li>', 'Box'], ['<li>', 'Box', { nth: 0 }], 'before', { nth: 1, of: 2 }).error, 'a filtered list');
  assert.ok(hand.remove(code, Babel, { start: at('<li>'), section: 'Box', nth: 2, of: 3 }).code.startsWith('const list = [{ a: 1 }, { a: 2 }];')); assert.ok(hand.duplicate(code, Babel, { start: at('<li>'), section: 'Box', nth: 0, of: 3 }).code.startsWith('const list = [{ a: 1 }, { a: 1 }, { a: 2 }'));
});
test('one part is replaced, and its rules hold for it alone', () => {
  const code = 'function A() { const [n, set] = React.useState(0); return <div className="a"><button className={n ? "x" : "y"} onClick={() => set(1)}>Go</button><i>no</i></div>; }', start = code.indexOf('<button'), put = (jsx) => hand.setItem(code, Babel, { start, jsx });
  assert.equal(put('<button className="z" onClick={() => set(1)}>Come</button>').code, code.replace(/<button.*<\/button>/, '<button className="z" onClick={() => set(1)}>Come</button>'));
  assert.match(put('<button>Come</button>').error, /on a click/); assert.match(put('<button onClick={() => set(1)}><Rocket /></button>').error, /Rocket/); assert.match(put('<button onClick={() => set(1)}>').error, /not whole/); assert.match(hand.setItem('const x = l.map((c) => <p>{c.t}</p>);', Babel, { start: 23, jsx: '<p>One text</p>' }).error, /from the data/); for (const [t, yes] of [['write this in a friendlier way', 1], ['make it shorter', 1], ['make the text blue', 0], ['bigger letters', 0], ['Make this text stand out', 0], ['wrap the text', 0], ['Say it better', 1]]) assert.equal(prompt.isWording(t), !!yes, t); assert.match(put('<button onClick={() => set(1)} /><b />').error, /not (?:whole|one)/);
  assert.ok(hand.addClass(code, Babel, { start, name: 'edit-1' }).code.includes('className={"edit-1 " + (n ? "x" : "y")}')); assert.ok(hand.addClass(code, Babel, { start: code.indexOf('<i>'), name: 'e' }).code.includes('<i className="e">')); assert.equal(hand.find('  ' + code, Babel, { start, jsx: '<i>no</i>' }), code.indexOf('<i>') + 2);
  assert.equal(prompt.newRules(html, '.zz { ... }\n.yy { color: red; box-shadow: 0 0 rgba(...); }').replace(/\s+/g, ' ').trim(), '.yy { color: red; }', 'placeholders are no rules');
  assert.equal(prompt.newRules(html, '.b { background: var(--blue); color: var(--nothing); margin: var(--gap); --gap: 2px; border-color: var(--ink); }').replace(/\s+/g, ' ').trim(), '.b { background: #257de0; margin: var(--gap); --gap: 2px; border-color: var(--ink); }', 'nor are variables nobody has set');
  for (const [sel, out] of [['.hero h1 + p', '.e .hero h1 + p'], ['li + li', 'li + li.e, .e li + li'], ['h1 ~ p > b', 'h1 ~ p.e > b, h1 ~ p > b.e, .e h1 ~ p > b']]) assert.ok(prompt.onlyFor('.e', `${sel} { color: red }`).includes(out + ' {'), prompt.onlyFor('.e', `${sel} { color: red }`));
  const moving = prompt.onlyFor('.e', '@keyframes pulse { from { opacity: 0 } to { opacity: 1 } }\n.b { animation: pulse 2s infinite; }\n@font-face { font-family: X }'); assert.ok(/@keyframes pulse-e \{[^}]*from/.test(moving) && moving.includes('animation: pulse-e 2s infinite') && !moving.includes('font-face'), moving);
  assert.ok(prompt.onlyFor('.e', '.elsewhere a.btn { color: red }', '<p className="x elsewhere">').startsWith('a.btn.e, ') && !prompt.onlyFor('.e', '.dark a.btn { color: red }', html).startsWith('a.btn.e, ') && !prompt.onlyFor('.e', '.menu:hover .btn { color: red }').startsWith('.btn.e'));
  const css = prompt.onlyFor('.e', '.hero .btn:hover, h1 { color: red }\n:root { --a: 1px }\n@media (max-width: 9px) { .btn > svg { width: 1px } }');
  for (const sel of ['.hero .btn.e:hover', '.e .hero .btn:hover', 'h1.e', '.e h1', '.btn.e > svg', '.e {']) assert.ok(css.includes(sel), sel + '\n' + css); assert.ok(!/(?:^|,\s*|\n\s*)(?:h1|:root|\.hero \.btn:hover)\s*[,{]/.test(css), css); assert.ok(css.includes('@media'));
});
test('one of several alike is marked in its own entry', () => {
  const code = 'const list = [{ a: 1 }, { a: 2 }];\nfunction Box() { return <ul>{list.map((i) => <li className="x"><b>{i.a}</b></li>)}</ul>; }', b = code.indexOf('<b>'), m = hand.markOne(code, Babel, { start: b, nth: 1, of: 2, name: 'edit-1' });
  assert.equal(m.code, 'const list = [{ a: 1 }, { _mark: "edit-1-one", a: 2 }];\nfunction Box() { return <ul>{list.map((i) => <li className="x"><b className={"edit-1 " + (i._mark || "")}>{i.a}</b></li>)}</ul>; }'); assert.ok(m.code.startsWith('<b', m.start));
  const li = hand.markOne(code, Babel, { start: code.indexOf('<li'), nth: 0, of: 2, name: 'e' }).code; assert.ok(li.includes('className={"x e " + (i._mark || "")}') && li.includes('[{ _mark: "e-one", a: 1 }'));
  const both = hand.markOne(m.code, Babel, { start: m.code.indexOf('<li'), nth: 1, of: 2, name: 'edit-2' }).code; assert.ok(both.includes('{ _mark: "edit-1-one edit-2-one", a: 2 }') && both.includes('<li className={"x edit-2 " + (i._mark || "")}><b className={"edit-1 " +'), both);
  assert.ok(hand.markOne('const l = ["A", "B"]; const B = () => l.map((t) => <i>{t}</i>);', Babel, { start: 'const l = ["A", "B"]; const B = () => l.map((t) => '.length, nth: 1, of: 2, name: 'e' }).code.includes('className={"e " + (t === "B" ? "e-one" : "")}')); assert.ok(hand.markOne(code.replace('(i) =>', '({ a }) =>').replace('i.a', 'a'), Babel, { start: code.indexOf('<li') + 4, nth: 0, of: 2, name: 'e' }).code.includes('({ _mark, a })'));
  // drawn by a component of its own, and from pairs
  const cards = 'const list = [{ a: 1 }, { a: 2 }];\nfunction Card({ item, go }) { return <article><h3>{item.a}</h3></article>; }\nfunction Box() { return <div>{list.map((x) => <Card item={x} go={1} key={x.a} />)}</div>; }', h3 = cards.indexOf('<h3>'), art = cards.indexOf('<article>');
  assert.ok(/a: 1 \}, \{ _mark: "e-one", a: 2/.test(hand.markOne(cards, Babel, { start: h3, nth: 1, of: 2, name: 'e' }).code) && hand.markOne(cards, Babel, { start: h3, nth: 1, of: 2, name: 'e' }).code.includes('<h3 className={"e " + (item._mark || "")}>'));
  assert.ok(hand.moveTo(cards, Babel, { start: art, section: 'Card', nth: 0, of: 2, to: { start: art, section: 'Card', nth: 1, of: 2 }, side: 'after' }).code.startsWith('const list = [{ a: 2 }, { a: 1 }];')); assert.ok(hand.remove(cards, Babel, { start: art, section: 'Card', nth: 0, of: 2 }).code.startsWith('const list = [{ a: 2 }];'));
  assert.equal(hand.entryOf(cards.replace('</div>', '<Card item={list[1]} /></div>'), Babel, { start: h3, nth: 0, of: 2 }), '', 'a component used elsewhere too');
  const pairs = 'const l = [["A", 1], ["B", 2]]; const T = () => <ul>{l.map(([n, p]) => <li>{n}{p}</li>)}</ul>;', once = hand.markOne(pairs, Babel, { start: pairs.indexOf('<li'), nth: 0, of: 2, name: 'e' }), twice = hand.markOne(once.code, Babel, { start: once.start, nth: 1, of: 2, name: 'f' });
  assert.ok(once.code.includes('[["A", 1, "e-one"], ["B", 2]]') && once.code.includes('([n, p, _mark]) => <li className={"e " + (_mark || "")}>'), once.code); assert.ok(twice.code.includes('[["A", 1, "e-one"], ["B", 2, "f-one"]]') && twice.code.split('_mark').length === 3, twice.code); assert.ok(!page.compile(twice.code, Babel).error);
  // equal entries cannot be told apart, and what the page reads as a whole gets no note
  const stars = 'const l = ["★", "★", "☆"]; const T = () => <p>{l.map((s) => <i>{s}</i>)}</p>;'; assert.equal(hand.entryOf(stars, Babel, { start: stars.indexOf('<i>'), nth: 0, of: 3 }), ''); assert.equal(hand.entryOf(stars, Babel, { start: stars.indexOf('<i>'), nth: 2, of: 3 }), '"☆"');
  assert.equal(hand.entryOf(code.replace('{i.a}', '{Object.values(i)}'), Babel, { start: b, nth: 0, of: 2 }), '');
  assert.equal(hand.placeOf(code.replace('a: 1', 'a: 2'), Babel, { start: b, of: 2, entry: '{ a: 2 }', nth: 1 }), 1);
  // a list that is sorted in place, or read by number, does not say which entry is which
  for (const more of ['list.sort();', 'const first = list[0];', 'list.push(1);']) assert.equal(hand.entryOf(code + more, Babel, { start: b, nth: 0, of: 2 }), '', more);
  assert.equal(hand.follow('abcXdef', 'abcYYdef', 5), 6); assert.equal(hand.follow('abcXdef', 'abcYYdef', 1), 1);
});
test('a new version of a part may do what was asked, and lose nothing else', () => {
  const code = 'function Card({ item, buy }) { return <article><h3>{item.name}</h3><b>{item.price}</b>{item.tags.map((t) => <i>{t}</i>)}<button onClick={() => buy(item.id)}>Buy</button></article>; }', start = code.indexOf('<article>'), body = code.slice(start, code.indexOf('; }'));
  const put = (jsx, ask = 'make it nicer') => hand.setItem(code, Babel, { start, jsx, free: prompt.frees(ask) }).error || '';
  const bare = body.replace(/<button.*<\/button>/, ''), fixed = body.replace('{item.name}', 'Tea');
  assert.match(put(bare), /on a click/); assert.equal(put(bare, 'remove the button'), ''); assert.match(put(fixed), /from the data/); assert.equal(put(body.replace('<b>{item.price}</b>', ''), 'take away the price'), '');
  assert.match(put(body.replace('() => buy(item.id)', '() => {}'), 'open the shop when it is clicked'), /on a click/); assert.equal(put(body.replace('() => buy(item.id)', '() => window.open("/shop")'), 'open the shop when it is clicked'), ''); assert.match(put(body.replace('() => buy(item.id)', '() => window.open("/shop")')), /on a click/);
  assert.equal(put(body.replace('(t) => <i>{t}</i>', '(tag) => <i>{tag}</i>')), ''); assert.equal(put(body.replace('</article>', '<u>{item.tags.length}</u></article>')), ''); assert.match(put(body.replace('</article>', '<u>{item.foo.bar}</u></article>')), /does not have/); assert.match(put(body.replace('<h3>', '<h3 id={useId()}>')), /not whole/);
});
test('a value shown in several places is reworded only here', () => {
  const code = 'const NAME = "Harbour"; const b = { n: "Pier" };\nfunction A() { return <div><h1>{NAME}</h1><p>{NAME}</p><i>{b.n}</i><u>{b.n}</u></div>; }', at = (t) => code.indexOf(t);
  assert.ok(hand.setText(code, Babel, { start: at('<h1>'), was: 'Harbour', now: 'Quay' }).code.includes('<h1>Quay</h1><p>{NAME}</p>')); assert.ok(hand.setText(code, Babel, { start: at('<i>'), was: 'Pier', now: 'Quay' }).code.includes('<i>Quay</i><u>{b.n}</u>'));
  assert.ok(hand.setText(code.replace('<p>{NAME}</p>', ''), Babel, { start: at('<h1>'), was: 'Harbour', now: 'Quay' }).code.includes('const NAME = "Quay"'), 'one place: the value itself');
});
test('one picture of a list is replaced, not all', () => {
  const code = 'const who = [{ p: "a.jpg" }, { p: "b.jpg" }];\nfunction A() { return <div>{who.map((x) => <img src={x.p} />)}</div>; }', start = code.indexOf('<img');
  assert.equal(hand.setPicture(code, Babel, { start, was: 'b.jpg', now: 'me.png', nth: 1, of: 2 }).code, code.replace('b.jpg', 'me.png')); assert.ok(hand.setPicture(code, Babel, { start, was: 'c.jpg', now: 'me.png', nth: 1, of: 2 }).error);
  assert.ok(hand.setPicture('<img src="a.jpg" />', Babel, { start: 0, was: 'a.jpg', now: 'me.png' }).code.includes('src="me.png"'));
});
test('a rule for something that is not in the part is no change of it', () => {
  const at = '<p className="a b">x</p><i className="far">y</i>', w = (rules, jsx) => prompt.within(rules, jsx, at).replace(/\s+/g, ' ').trim();
  assert.equal(w('.far { color: red; } .a, .far { margin: 0; } .new { top: 1px; } p { left: 0; }', '<p className="a b">x</p>'), '.a { margin: 0; } .new { top: 1px; } p { left: 0; }'); assert.ok(w('.far { color: red; }', '<p><Far /></p>').includes('.far'));
});
test('figures that are not in the data are named', () => {
  const t = parseTable('month,class,students,revenue\n2026-01,Vinyasa,142,630\n2026-01,Yin,130,450\n2026-02,Vinyasa,148,720\n2026-02,Yin,128,420', 'c.csv'), data = { c: t };
  assert.ok(facts(t).some((f) => f === 'students by class: Vinyasa 290; Yin 258.'));
  const add = (text) => html.replace('<p>Coffee rose', `<p className="w-900" style={{ width: 777 }}>${text}</p><p>Coffee rose`), odd = (text, ask = '') => prompt.strange(add(text), html, data, ask);
  assert.deepEqual(odd('Vinyasa had 290 students and £1,350 in 2026, 142 in January'), []); assert.deepEqual(odd('Vinyasa had 216 students, £712.50 a month'), ['216', '712.50']);
  assert.deepEqual(prompt.strange(html.replace('function Hero() {', 'const list = [{ revenue: 5220, share: 47 }, { revenue: 1350 }]; const part = (n) => n / 9 * 100;\n    function Hero() {'), html, data, ''), ['5220']);
  assert.deepEqual(odd('Call 555 to book', 'say call 555'), []); assert.deepEqual(prompt.strange(add('216'), html, {}, ''), []);
  const [, user] = prompt.add({ html, change: 'Add a class comparison', data }); assert.ok(user.includes('Vinyasa 290') && !user.includes('[{'), 'a new section gets the totals, not the rows');
});
test('what a change did is told truly', () => {
  assert.equal(prompt.seen('<button aria-label="Close it" onClick={a}>x</button>'), prompt.seen('<button  onClick={a}>x</button>')); assert.notEqual(prompt.seen('<p className="a">x</p>'), prompt.seen('<p className="b">x</p>'));
  assert.equal(prompt.spell('<h2>Find us in Kadıkōy</h2>', 'Find us in Kadıköy'), '<h2>Find us in Kadıköy</h2>'); assert.equal(prompt.spell('<b>Ders Ayert</b>', "yazısı 'Ders Ayırt' olsun"), '<b>Ders Ayırt</b>');
  assert.equal(prompt.spell('<a href="https://kadikoy.example/">Kadıköy</a>', 'Kadıköy'), '<a href="https://kadikoy.example/">Kadıköy</a>', 'an address keeps its plain letters'); assert.equal(prompt.spell('<p>Ayert</p>', 'Ayırt', '<p>Ayert</p>'), '<p>Ayert</p>', 'what the page had stays');
  assert.equal(prompt.spell('<h2>in Kadıkōy</h2><h3>Kadıkōy</h3>', 'Kadıköy', '<h3>Kadıkōy</h3>'), '<h2>in Kadıköy</h2><h3>Kadıköy</h3>', 'a mark that was wrong before is put right too');
  for (const [text, ask] of [['<img src="photos/Zurich-old-town.jpg"> <a href="https://Zurich.example/Zurich">hello@Zurich.example</a>', 'Zürich'], ['Our Cake is fresh', 'a site for my Café'], ['Senior classes', 'Señor Pablo teaches'], ['Drei Küchen', 'Meine Küche zeigen']]) assert.equal(prompt.spell(text, ask), text, ask);
  assert.ok(prompt.askSystem(html, {}, 'how do I put this online?').includes('Standalone page') && !prompt.askSystem(html, {}, 'is anything missing?').includes('Standalone page'));
  assert.equal(web.subject('Make a one-page report on classes.csv. Include this chart: <DataChart type="line" data={DATA.classes} x="month" />'), '');
  const icon = '<style>\n    .a { color: red; }\n  </style><button><svg viewBox="0 0 9 9"></svg></button>', sized = page.sizeIcons(icon); assert.ok(sized.includes(':where(svg') && page.sizeIcons(sized) === sized); assert.equal(page.sizeIcons('<style></style><svg width="9"></svg>'), '<style></style><svg width="9"></svg>');
});
test('a photo described too closely is looked for in fewer words', () => {
  const ask = 'add a short section about the history of yoga, with a photo';
  assert.equal(web.simpler('A seated practice known as lotus yoga.', ask), 'yoga'); assert.equal(web.simpler('Hands resting on a mat', ask), 'yoga'); assert.equal(web.simpler('yoga', ask), ''); assert.equal(web.simpler('Loaves on a shelf', 'make a site for my bakery'), '');
});
test('links are read whole, and only from the internet', () => {
  assert.deepEqual(web.links('see https://en.wikipedia.org/wiki/Python_(programming_language), or (https://a.org/b).'), ['https://en.wikipedia.org/wiki/Python_(programming_language)', 'https://a.org/b']);
  for (const u of ['http://localhost/', 'http://localhost./', 'http://100.64.0.1/', 'http://printer.lan/', 'http://192.168.1.1/', 'file:///etc/hosts']) assert.ok(!web.isPublic(u), u);
  assert.equal(web.placePhotos('<img src="images/photo-1.jpg">', [{ url: 'https://thumb.wikimedia.org/a.jpg' }]), '<img src="https://thumb.wikimedia.org/a.jpg">');
});
test('prices are averaged, not added up', () => {
  const t = parseTable('day,units,price\n2026-01-01,2,10\n2026-01-02,4,20', 'x.csv'), f = facts(t).join(' ');
  assert.ok(f.includes('Total units: 6.') && f.includes('Average price: 15 (10 to 20).') && !f.includes('Total price')); assert.deepEqual(prompt.partsOf({ x: t }).names, ['TotalUnits', 'UnitsByDay']);
});
test('photos: short names become addresses, invented ones become real', () => {
  const pics = ['a', 'b', 'c'].map((n) => ({ url: `https://thumb.wikimedia.org/${n}.jpg`, title: n, credit: 'x', about: n }));
  const out = web.placePhotos('<img src="photo-2.jpg"><img src="https://images.unsplash.com/photo-15?w=9"><i style="background:url(https://images.unsplash.com/photo-15?w=9)"><img src="./photo-9.jpg"><img src="https://thumb.wikimedia.org/c.jpg">', pics);
  assert.equal(out, '<img src="https://thumb.wikimedia.org/b.jpg"><img src="https://thumb.wikimedia.org/a.jpg"><i style="background:url(https://thumb.wikimedia.org/a.jpg)"><img src="https://thumb.wikimedia.org/c.jpg"><img src="https://thumb.wikimedia.org/c.jpg">');
  assert.equal(web.placePhotos('<img src="photo-2.jpg">', []), '<img src="photo-2.jpg">');
  const parts = prompt.partsOf({}, pics), photo = page.build(html.replace('<Hero />', '<Hero /><Photo n={2} />'), { Babel, lib, parts }).html;
  assert.ok(photo.includes('window.Photo = ') && photo.includes('b.jpg') && !page.build(html, { Babel, lib, parts }).html.includes('window.Photo'));
  assert.ok(prompt.scriptStart({}, [{ n: 1, title: 'A' }]).includes('// <Photo n={1} /> A'));
  const own = web.photoSection([1, 2, 3]), added = prompt.applyAdd(html, own.jsx, own.css, 'Add photographs').html;
  assert.ok(added.includes('<Photo n={3} />') && added.includes('<Photographs />') && !page.build(added, { Babel, lib, parts }).error);
  for (const [t, n] of [['Make a one-page visitor guide to the Galata Tower in Istanbul: its history. Use real photographs.', 'Galata Tower'], ['Build a site for a small bakery. Warm, not cute.', ''], ['A deck on the history of the Suez Canal', 'Suez Canal'], ['Make a page about İstanbul', 'İstanbul']]) assert.equal(web.subject(t), n);
  assert.deepEqual(web.parsePlan('FACT: Galata Tower\nPHOTO: Galata Tower\nPHOTO: Bosphorus view\n'), { facts: ['Galata Tower'], photos: ['Galata Tower', 'Bosphorus view'] });
});
test('a chart written by hand is finished with DataChart', () => {
  const t = 'const a = 1;\n    function BarChart({ data, xKey, height = 260 }) {\n      const max', c = prompt.handChart(t);
  assert.equal(t.slice(0, c.at) + c.body, 'const a = 1;\n    function BarChart({ data, xKey, height = 260 }) {\n      return <DataChart type="bar" {...{ data, xKey, height }} />;\n    }\n\n');
  assert.equal(prompt.handChart(t, 40), null); assert.equal(prompt.handChart('function ChartCard({ title, children }) {'), null); assert.equal(prompt.handChart('function RevenueTrend() {'), null);
  const own = '    function DataChart({ data }) {\n      return null;\n    }\n\n', two = html.replace('    function Hero()', own + own + '    function Hero()');
  assert.equal(page.dropOwnParts(two), html);
  assert.equal(prompt.handChart('x\n  function DataChart({ data }) {').at, 2);
  assert.ok(prompt.handChart('function RevenueTrend({ list, region }) {').body.includes('type="line"'));
});
test('a stylesheet that was cut off is closed so that the page still works', () => {
  const script = html.slice(html.indexOf(prompt.SCRIPT));
  for (const cut of ['.panel { background', '.notes button {', '</style>', '<div id="root">', '<body>']) {
    const page1 = prompt.closeTop(html.slice(0, html.indexOf(cut) + 12)) + script, b = page.build(page1, { Babel, lib });
    assert.ok(!b.error && /<\/style>[\s\S]*<body>[\s\S]*<div id="root">/.test(b.html) && page1.split('id="root"').length === 2, cut + '\n' + page1.slice(0, 1800));
  }
});
test('the palette can be read, named and changed', () => {
  assert.deepEqual(page.palette(html).map((c) => c.name), ['--ink', '--paper', '--accent']);
  assert.ok(page.recolour(html, { '--accent': '#112233' }).includes('--accent: #112233;'));
  assert.deepEqual(['#e76f51', '#0f766e', '#2563eb', '#fff', '#111'].map(page.colourName).filter((_, i) => i !== 1), ['orange', 'blue', 'white', 'black']);
  assert.match(page.colourName('#0f766e'), /teal/);
  assert.match(prompt.look({ html, change: 'x' })[1], /--accent: #0f766e \/\* (dark )?teal \*\//);
  assert.equal(page.palette(prompt.addCss(html, ':root { --accent: #1d4ed8; }', 'x')).find((c) => c.name === '--accent').hex, '#1d4ed8');
  const r = prompt.addCss(html, ':root { --ink: #20302c; --accent: #1d4ed8; }', 'x');
  assert.match(r, /\/\* x \*\/\s+:root \{ --accent: #1d4ed8; \}/);
  assert.equal(prompt.onlyNew(html, '.hero { color: red; }\n.fresh { color: blue; }', 'Say hello'), '.fresh { color: blue; }');
});
test('hand edits: words, wherever they are written', () => {
  const code = page.findScript(html).code, at = (tag) => code.indexOf(tag), go = (r) => { assert.ok(!r.error, r.error); assert.ok(!page.compile(r.code, Babel).error); return r.code; };
  assert.ok(go(hand.setText(code, Babel, { start: at('<h1>'), was: 'A steady first quarter', now: 'Up & {away}' })).includes('<h1>Up &amp; &#123;away&#125;</h1>'));
  assert.ok(go(hand.setText(code, Babel, { start: at('<p>Saved'), was: 'Saved', now: 'Kept' })).includes('<p>Kept {count}'), 'beside an expression, the space stays');
  const list = 'const items = [{ title: "One", n: "Same" }, { title: "Two", n: "Same" }];\nfunction A() { return <ul>{items.map((i) => <li key={i.title}><b>{i.title}</b> <i>{i.n}</i></li>)}</ul>; }', b = list.indexOf('<b>'), i = list.indexOf('<i>');
  assert.ok(go(hand.setText(list, Babel, { start: b, was: 'Two', now: 'Say "hi"' })).includes('title: "Say \\"hi\\""'));
  assert.ok(go(hand.setText(list, Babel, { start: i, was: 'Same', now: 'New', nth: 1, of: 2 })).includes('{ title: "Two", n: "New" }'));
  assert.match(hand.setText(list, Babel, { start: i, was: 'Same', now: 'New', nth: 0, of: 1 }).error, /several places/);
  assert.match(hand.setText(code, Babel, { start: at('<p>Saved'), was: '0', now: '9' }).error, /worked out/);
});
test('hand edits: look and order', () => {
  const code = page.findScript(html).code, h1 = code.indexOf('<h1>'), hero = code.indexOf('<header'), ok = (r) => { assert.ok(!r.error, r.error); assert.ok(!page.compile(r.code, Babel).error, r.code); return r.code; };
  const one = ok(hand.setStyle(code, Babel, { start: h1, style: { fontSize: '20px' } })), two = ok(hand.setStyle(one, Babel, { start: h1, style: { fontSize: '30px', color: '#fff' } }));
  assert.ok(two.includes('<h1 style={{ fontSize: "30px", color: "#fff" }}>'));
  assert.equal(ok(hand.setStyle(two, Babel, { start: h1, style: { fontSize: null, color: null } })), code);
  const order = (c) => [...c.slice(c.indexOf('function App')).matchAll(/<([A-Z]\w+) \/>/g)].map((m) => m[1]).filter((n) => n !== 'App').join();
  assert.equal(order(ok(hand.move(code, Babel, { start: hero, section: 'Hero', by: 1 }))), 'SalesChart,Hero,Notes'); assert.match(hand.move(code, Babel, { start: hero, section: 'Hero', by: -1 }).error, /first/);
  assert.equal(order(ok(hand.remove(code, Babel, { start: hero, section: 'Hero' }))), 'SalesChart,Notes'); assert.equal(order(ok(hand.duplicate(code, Babel, { start: hero, section: 'Hero' }))), 'Hero,Hero,SalesChart,Notes');
  assert.ok(page.compile(code, Babel, [hand.marks]).js.includes(`"data-s": "${h1}"`));
});
