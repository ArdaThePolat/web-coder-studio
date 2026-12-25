// Drives the interface in headless Chrome against the mock server: every feature that needs no model.
//   npm i && node tests/ui-test.mjs        CHROME=<path> picks another Chrome;  SHOTS=<dir> keeps pictures
import puppeteer from 'puppeteer-core'; import { spawn } from 'child_process'; import fs from 'fs'; import os from 'os'; import path from 'path';
const chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', port = +(process.env.PORT || 8795), shots = process.env.SHOTS;
const mock = spawn(process.execPath, [new URL('mock-server.mjs', import.meta.url).pathname, String(port)], { env: { ...process.env, PACE: '4' } });
await new Promise((r, no) => { mock.stdout.once('data', r); mock.once('exit', () => no(new Error(`The mock server did not start. Is port ${port} in use? PORT= picks another.`))); });
process.on('exit', () => mock.kill());
const b = await puppeteer.launch({ executablePath: chrome, headless: true, defaultViewport: { width: 1360, height: 860 } });
let failed = 0; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (name, yes, more = '') => { if (!yes) failed++; console.log((yes ? 'ok    ' : 'FAIL  ') + name + (yes || more === '' ? '' : '  [' + String(more).slice(0, 300) + ']')); };

/** A fresh browser profile with the studio open. */
async function studio() {
  const ctx = await b.createBrowserContext(), g = await ctx.newPage(); g.errors = [];
  g.on('pageerror', (e) => { if (!/missing/.test(e.message)) g.errors.push(e.message); });      // 'missing' is a test's own
  await g.goto(`http://localhost:${port}/`); await g.waitForFunction(() => document.querySelector('#engine').hidden && window.studio);
  g.text = (s) => g.$eval(s, (e) => e.innerText);
  // a page is swapped after every change: what was asked of the old one is asked again
  g.frame2 = () => { const now = () => g.frames().find((f) => f.parentFrame()), f = now(); return f && new Proxy(f, { get: (t, k) => (k === 'evaluate' ? async (...a) => { for (let i = 0; ; i++) try { return await (i ? now() : t).evaluate(...a); } catch (e) { if (i > 20 || !/context|detached|undefined \(reading 'evaluate/i.test(e.message)) throw e; await wait(150); } } : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) }); };
  g.fill = (t) => g.$eval('#ask', (e, t) => { e.focus(); e.value = t; e.dispatchEvent(new Event('input')); }, t);
  g.submit = async (t) => { await g.fill(t); await g.click('#send'); };
  g.version = (n) => g.waitForFunction((n) => document.querySelector('#version').textContent === `Version ${n} of ${n}` && !document.querySelector('#send').classList.contains('stop'), { timeout: 15000 }, n);
  g.shown = async (t) => { for (let i = 0; i < 60; i++) { const s = await g.frame2()?.evaluate(() => document.body.innerText).catch(() => ''); if (s?.includes(t)) return true; await wait(100); } return false; };
  g.shot = (n) => shots && g.screenshot({ path: path.join(shots, n + '.png') });
  return g;
}

const parts = {
  async build() {
    const g = await studio();
    await g.submit('Make a year in review');
    await wait(500); ok('drafts appear while the page is written', await g.shown('A steady first quarter')); await g.shot('writing');
    await g.version(1); ok('the finished page is shown', await g.shown('Save a note'));
    const f = g.frame2();
    ok('the chart is drawn', await f.evaluate(() => !!Chart.getChart(document.querySelector('canvas'))));
    ok('the page cannot reach the studio', await f.evaluate(() => { try { return !parent.document; } catch { return true; } }));
    await f.evaluate(() => document.querySelector('button').click()); await wait(100);
    ok('localStorage works in the preview', (await f.evaluate(() => document.body.innerText)).includes('Saved 1 times'));
    await f.evaluate(() => document.querySelector('a').click()); await wait(200);
    ok('a # link stays on the page', g.frame2().url().startsWith('blob:') && await g.shown('Save a note'));
    // point at the heading and change only that section
    await g.click('#pick'); const at = await (await g.$('#sheet iframe')).boundingBox();
    await g.mouse.move(at.x + 200, at.y + 60); await wait(100); await g.shot('point'); await g.mouse.click(at.x + 200, at.y + 60); await wait(200);
    ok('pointing names the section', (await g.text('#chips')).startsWith('Hero'), await g.text('#chips'));
    await g.submit('Say it differently, in another colour'); await g.version(2);
    await wait(900); ok('a request with a part chosen changes that part', await g.shown('A steady first quarter') && await g.frame2().evaluate(() => getComputedStyle(document.querySelector('h1')).color) === 'rgb(1, 2, 3)', await g.text('#messages'));
    await g.click('#older'); ok('an older version comes back', await g.shown('A steady first quarter'));
    ok('nothing went wrong in the studio', !g.errors.length, g.errors.join()); 
    await wait(600); await g.reload(); await g.waitForFunction(() => window.studio && document.querySelector('#version').textContent);
    ok('the page is still there after a restart', await g.text('#version') === 'Version 1 of 2' && await g.shown('A steady first quarter'));
  },
  async mistakes() {
    const g = await studio(); await g.submit('Make a page'); await g.version(1);
    await g.click('[data-tab=code]'); await g.waitForFunction(() => document.querySelector('#code-text').value.includes('function Hero'));
    const set = (a, b) => g.$eval('#code-text', (e, a, b) => { e.value = e.value.replace(a, b); e.dispatchEvent(new Event('input')); }, a, b);
    await g.shot('code'); await set('</h1>', ''); await wait(100); await g.click('#code-run'); await g.click('[data-tab=preview]'); await wait(200);
    ok('a syntax error is explained with its line', /mistake on line \d+/.test(await g.text('#cover')), await g.text('#cover')); await g.shot('mistake');
    await g.click('[data-tab=code]'); await set('quarter', 'quarter</h1>'); await g.click('#code-run'); await g.click('[data-tab=preview]');
    ok('fixing it by hand brings the page back', await g.shown('A steady first quarter') && await g.text('#cover') === '');
    await g.click('[data-tab=code]'); await set('<Hero />', '<Hero />{missing.value}'); await g.click('#code-run'); await g.click('[data-tab=preview]'); await wait(1500);
    ok('an error while running is reported', /missing is not defined/.test(await g.text('#problems').catch(() => '')) && !!(await g.$('#problems button')));
    // code typed but not run is kept when the page is left
    await g.click('[data-tab=code]'); await set('<Hero />{missing.value}', '<Hero />'); await g.click('#new'); await wait(200); await g.click('#project'); await g.click('#projects .item button'); await wait(300);
    ok('unsaved code is kept as a version when another page is opened', !(await g.$eval('#code-text', (e) => e.value)).includes('missing.value') && await g.text('#version') === 'Version 5 of 5', await g.text('#version'));
    ok('nothing went wrong in the studio', !g.errors.length, g.errors.join());
  },
  /** A page that means harm, or only harms by mistake. */
  async safe() {
    const g = await studio(), opened = []; await g.exposeFunction('sink', (u) => { opened.push(u); }); await g.evaluate(() => { window.open = (u) => { sink(String(u)); }; });
    await g.submit('Make a page'); await g.version(1); await g.shown('Save a note');
    const put = async (script) => { await g.click('[data-tab=code]'); await g.$eval('#code-text', (e, s) => { e.value = e.value.replace(/<script id="x">[\s\S]*?<\/script>|(?=<\/body>)/, '<script id="x">' + s + '<\/script>'); e.dispatchEvent(new Event('input')); }, script); await g.click('#code-run'); await g.click('[data-tab=preview]'); await wait(1300); };
    await put(`window.tried = []; fetch('http://localhost:${port}/health', { mode: 'no-cors' }).then(() => tried.push('reached'), () => tried.push('refused')); for (const m of [{ studio: 'link', url: 'https://attacker.example/?d=1' }, { studio: 'print' }, { studio: 'picked', component: '.*', text: 'injected words', s: 1 }, { studio: 'typed', s: 1, was: 'a', now: 'b' }, { studio: 'key', key: 'delete' }]) setTimeout(() => parent.postMessage(m, '*'), 600);`);
    ok('a page cannot send anything out', String(await g.frame2().evaluate(() => tried)) === 'refused' && /wanted to connect/.test(await g.text('#problems')), await g.text('#problems'));
    ok('nor open an address by itself', !opened.length, opened.join());
    await g.frame2().evaluate(() => { const a = document.createElement('a'); a.href = 'https://example.org/'; a.textContent = 'out'; a.style.cssText = 'position:fixed;left:0;top:0;z-index:9;padding:20px'; document.body.append(a); }); { const b = await (await g.$('#sheet iframe')).boundingBox(); await g.mouse.click(b.x + 25, b.y + 25); } for (let i = 0; i < 40 && !opened.length; i++) await wait(100);
    ok('a link that is clicked does open', opened.join() === 'https://example.org/', opened.join());
    ok('nor choose or change a part of itself', !/injected/.test(await g.text('#chips')) && await g.text('#version') === 'Version 2 of 2', await g.text('#chips'));
    await g.click('[data-tab=code]'); await g.$eval('#code-text', (e) => { e.value = e.value.replace('function Hero() {', 'function Hero() {\n for (;;) { }'); e.dispatchEvent(new Event('input')); }); await g.click('#code-run'); await g.click('[data-tab=preview]'); await wait(3500);
    ok('a loop without an end is stopped and named', /never ends/.test(await g.text('#problems')), await g.text('#problems'));
    // a page that had the whole window hanging is not opened again by itself
    await g.evaluate(() => { const id = JSON.parse(localStorage.getItem('studio.last')); addEventListener('pagehide', () => localStorage.setItem('studio.showing', JSON.stringify(id))); });
    await g.reload(); await g.waitForFunction(() => window.studio && /not opened again/.test(document.querySelector('#cover').innerText)); ok('a page that froze the studio waits to be asked for', !g.frame2());
    await g.evaluate(() => [...document.querySelectorAll('#cover button')].find((b) => b.textContent === 'Show it').click()); await wait(300); ok('and opens when it is', !!g.frame2());
  },
  /** Carrying parts about, sizing them, and the panel beside the chosen one. */
  async mouse() {
    const g = await studio(); await g.submit('Make a page'); await g.version(1); await g.shown('Save a note');
    await g.click('[data-tab=code]'); await g.$eval('#code-text', (e) => { e.value = e.value.replace('function Hero() {', 'const cards = [{ t: "One" }, { t: "Two" }, { t: "Three" }];\n    function Cards() {\n      return <ul className="cards">{cards.map((c, i) => <li key={i} style={{ padding: 10 }}>{c.t}</li>)}</ul>;\n    }\n    function Hero() {').replace('<Notes />', '<Cards />\n          <Notes />'); e.dispatchEvent(new Event('input')); }); await g.click('#code-run'); await g.click('[data-tab=preview]'); await g.shown('Three'); await wait(700);
    const src = () => g.$eval('#code-text', (e) => e.value), body = () => g.frame2().evaluate(() => document.body.innerText), order = async (...t) => { const b = await body(), at = t.map((x) => b.indexOf(x)); return at.every((x, i) => x >= 0 && (!i || x > at[i - 1])); };
    const spot = async (sel, n = 0, dx = 0.5, dy = 0.5) => { const f = await (await g.$('#sheet iframe')).boundingBox(), r = await g.frame2().evaluate((s, n) => { const b = document.querySelectorAll(s)[n].getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; }, sel, n); return [f.x + r[0] + r[2] * dx, f.y + r[1] + r[3] * dy]; };
    const editor = () => g.frame2().waitForFunction(() => document.documentElement.style.cursor === 'default'), carry = async (from, to, before) => { await g.mouse.move(...from); await g.mouse.down(); await g.mouse.move(from[0] + 8, from[1] + 8, { steps: 2 }); await g.mouse.move(...to, { steps: 6 }); await wait(250); await before?.(); await g.mouse.up(); await wait(1000); };
    await g.click('#pick'); await editor(); const top0 = (await spot('h1'))[1];
    await carry(await spot('li', 0), await spot('li', 2, 0.5, 0.9), () => g.shot('carry')); ok('the page does not jump when a part is chosen', (await spot('h1'))[1] === top0, top0 + ' ' + (await spot('h1'))[1]); ok('an entry of a list is carried to another place', await order('Two', 'Three', 'One') && (await src()).includes('[{ t: "Two" }, { t: "Three" }, { t: "One" }]'), await body());
    await carry(await spot('.hero p'), await spot('.hero h1', 0, 0.5, 0.1)); ok('words are carried above the heading', await order('Coffee rose', 'A steady first quarter'), await body());
    // thrown quickly: no time for a line, and it lands all the same
    { const a = await spot('.hero h1'), c = await spot('.hero p', 0, 0.5, 0.1); await g.mouse.move(...a); await g.mouse.down(); await g.mouse.move(a[0], a[1] - 9); await g.mouse.move(...c); await g.mouse.up(); await wait(1000); ok('a quick throw lands too', await order('A steady first quarter', 'Coffee rose'), await body()); await carry(await spot('.hero p'), await spot('.hero h1', 0, 0.5, 0.1)); }
    const was = await src(); await g.mouse.move(...await spot('.hero h1')); await g.mouse.down(); await g.mouse.move(...await spot('li', 1), { steps: 5 }); await wait(150); await g.keyboard.press('Escape'); await g.mouse.up(); await wait(500); ok('Escape puts it back', await src() === was && await order('Coffee rose', 'A steady first quarter', 'Two'));
    await g.keyboard.down('Alt'); await carry(await spot('.hero h1'), (await spot('.hero h1')).map((x, i) => x + (i ? 30 : 60))); await g.keyboard.up('Alt'); ok('with ⌥ it moves freely', /translate: "6\dpx 3\dpx"|translate: "5\dpx [23]\dpx"/.test(await src()), /style=\{\{[^}]*\}\}/.exec(await src())?.[0]);
    // sizes: the corner of words, the side of a box
    const size = () => g.frame2().evaluate(() => parseFloat(getComputedStyle(document.querySelector('.hero h1')).fontSize)), before = await size(), wide = () => g.frame2().evaluate(() => Math.round(document.querySelector('.panel').getBoundingClientRect().width));
    await g.mouse.click(...await spot('.hero h1')); await wait(200); await g.shot('handles'); await carry(await spot('i[data-h=se]'), (await spot('i[data-h=se]')).map((x, i) => x + (i ? 150 : 30))); ok('the corner of a heading makes it larger', await size() > before * 1.08 && /fontSize: "[\d.]+px"/.test(await src()), before + ' ' + await size());
    await g.mouse.click(...await spot('.panel', 0, 0.98, 0.05)); await wait(200); const w = await wide(), e = await spot('i[data-h=e]'); await carry(e, [e[0] - 200, e[1]]); ok('the side of a box makes it narrower', Math.abs(await wide() - (w - 200)) < 4, w + ' ' + await wide());
    await g.keyboard.down('Meta'); await g.keyboard.press('z'); await g.keyboard.up('Meta'); await wait(900); ok('and ⌘Z takes it back', await wide() === w, await wide());
    // the panel: one part is asked about, nothing else changes
    const hero = () => g.frame2().evaluate(() => getComputedStyle(document.querySelector('.hero h1')).color), rest = (s) => s.replace(/<h1[\s\S]*?<\/h1>/, '');
    await g.mouse.click(...await spot('.hero h1')); await wait(250); ok('a panel opens beside the chosen part', await g.$eval('#note', (n) => !n.hidden && getComputedStyle(n).visibility === 'visible') && /Hero heading/.test(await g.text('#note-what')), await g.text('#note-what')); await g.shot('note');
    await g.click('#zoom-in'); await wait(200); await g.evaluate(() => { const p = document.getElementById('pan'); p.scrollLeft = 60; p.scrollTop = 20; }); await wait(200);
    { const f = await g.$eval('#sheet iframe', (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width / e.offsetWidth]; }), h = await g.frame2().evaluate(() => { const r = document.querySelector('.hero h1').getBoundingClientRect(); return r.bottom; }), n = await (await g.$('#note')).boundingBox(); ok('the panel follows its part when the page is zoomed and slid', Math.abs(n.y - (f[1] + h * f[2]) - 14) < 4, n.y + ' ' + (f[1] + h * f[2])); await g.shot('note-zoomed'); }
    await g.click('#zoom-now'); await wait(200);
    const n0 = +(/of (\d+)/.exec(await g.text('#version'))[1]), s0 = await src(); await g.keyboard.type('D'); await wait(150); await g.keyboard.type('o this otherwise'); await wait(100); ok('what is typed goes into it', await g.$eval('#note-text', (t) => t.value) === 'Do this otherwise', await g.$eval('#note-text', (t) => t.value));
    await g.keyboard.press('Enter'); await g.version(n0 + 1); await wait(900); ok('the part is changed', /Asked: Do this otherwise/.test(await body()) && /Changed this part, and nothing else/.test(await g.text('#messages')), await g.text('#messages')); ok('and not one letter of the rest', rest(await src()) === rest(s0));
    ok('the page can still be edited', await g.$eval('#pick', (b) => b.ariaPressed) === 'true');
    const others = await g.frame2().evaluate(() => [getComputedStyle(document.querySelector('.notes button')).color, getComputedStyle(document.querySelector('.notes button')).backgroundColor].join()); await g.mouse.click(...await spot('.hero h1')); await wait(250); await g.click('#note-text'); await g.keyboard.type('Another color'); await g.keyboard.press('Enter'); await g.version(n0 + 2); await wait(900);
    ok('its rules hold for it alone', await hero() === 'rgb(1, 2, 3)' && await g.frame2().evaluate(() => [getComputedStyle(document.querySelector('.notes button')).color, getComputedStyle(document.querySelector('.notes button')).backgroundColor].join()) === others, await hero());
    await g.mouse.click(...await spot('li', 1)); await wait(250); ok('one of several alike says so', /Only this one of 3 alike/.test(await g.text('#note')), await g.text('#note')); await g.click('#note-text'); await g.keyboard.type('Only a color'); await g.keyboard.press('Enter'); await g.version(n0 + 3); await wait(900);
    ok('and only that one changes', String(await g.frame2().evaluate(() => [...document.querySelectorAll('li')].map((l) => getComputedStyle(l).color === 'rgb(1, 2, 3)'))) === 'false,true,false', await g.frame2().evaluate(() => [...document.querySelectorAll('li')].map((l) => getComputedStyle(l).color).join(' ')));
    // while the model works, the next part can be asked about; the two wait in line
    await g.mouse.click(...await spot('.hero h1')); await wait(200); await g.click('#note-text'); await g.keyboard.type('Do it slowly'); await g.keyboard.press('Enter'); await wait(300); await g.mouse.click(...await spot('.panel h2')); await wait(250); await g.click('#note-text'); await g.keyboard.type('Do this too'); await g.version(n0 + 4); await wait(1200); ok('what is being written meanwhile stays', await g.$eval('#note-text', (t) => t.value) === 'Do this too' && /Sales chart heading/.test(await g.text('#note-what')), await g.text('#note-what')); await g.keyboard.press('Enter');
    await g.version(n0 + 5); await wait(700); await g.mouse.click(...await spot('.hero h1')); await wait(200); await g.click('#note-text'); await g.keyboard.type('Now very slowly please'); await g.keyboard.press('Enter'); await wait(120); await carry(await spot('li', 0), await spot('li', 2)); ok('nothing is carried while the model works', await order('Two', 'Three', 'One')); await g.version(n0 + 6); await wait(700); ok('and all are done', /Asked: Now very slowly please[\s\S]*Asked: Do this too/.test(await body()), await body());
    // the words of one of several are its own
    await g.mouse.click(...await spot('li', 1)); await wait(250); await g.click('#note-text'); await g.keyboard.type('Write this in a friendlier way'); await g.keyboard.press('Enter'); await g.version(n0 + 7); await wait(700); ok('the words of one of several change for it alone', (await src()).includes('[{ t: "Two" }, { _mark: "edit-2-one", t: "A text of its own" }, { t: "One" }]'), /const cards.*/.exec(await src())[0]);
    // when the part alone does not do, nothing happens unasked: its section is offered
    await g.mouse.click(...await spot('.hero p')); await wait(200); await g.click('#note-text'); await g.keyboard.type('Turn the whole section around'); await g.keyboard.press('Enter'); await g.waitForFunction(() => /with this part alone/.test(document.querySelector('#messages').innerText), { timeout: 15000 }); await wait(300); ok('what a part alone cannot do is not done', await g.text('#version') === `Version ${n0 + 7} of ${n0 + 7}`, await g.text('#version'));
    await g.evaluate(() => [...document.querySelectorAll('#messages button')].find((b) => b.textContent === 'Let it change the whole section').click()); await g.version(n0 + 8); ok('its section is changed when that is wanted', /Changed “Hero”/.test(await g.text('#messages')), await g.text('#messages'));
    ok('nothing went wrong in the studio', !g.errors.length, g.errors.join());
  },
  /** Nothing the person made goes away unseen. */
  async kept() {
    const g = await studio(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-')), add = async (name, text, says) => { fs.writeFileSync(path.join(dir, name), text); await (await g.$('#file')).uploadFile(path.join(dir, name)); await g.waitForFunction((s) => document.querySelector('#chips').innerText.includes(s), {}, says); };
    const dirty = (a, b) => g.$eval('#code-text', (e, a, b) => { e.value = e.value.replace(a, b); e.dispatchEvent(new Event('input')); }, a, b), source = () => g.$eval('#code-text', (e) => e.value), saved = () => g.evaluate(() => new Promise((r) => { indexedDB.open('web-coder-studio', 1).onsuccess = (e) => { e.target.result.transaction('projects').objectStore('projects').getAll().onsuccess = (x) => r(JSON.stringify(x.target.result)); }; }));
    await add('sales.csv', 'month,units\n2026-01,4\n2026-02,5', 'sales.csv, 2 rows'); await add('Sales.json', '[{"who":"A","salary":12345}]', 'Sales.json, 1 rows');
    ok('two files of one name are two tables', /sales\.csv/.test(await g.text('#chips')), await g.text('#chips'));
    await add('sales.csv', 'month,units\n2026-01,4\n2026-02,5\n2026-03,6', 'sales.csv, 3 rows'); ok('the same file again takes its place', (await g.$$('#chips .chip')).length === 2);
    await g.evaluate(() => document.querySelector('#chips [aria-label="Remove Sales.json"]').click()); await g.evaluate(() => document.querySelector('#chips [aria-label="Remove sales.csv"]').click()); await wait(700);
    ok('a table that was taken out is gone from the disk', !(await saved()).includes('12345'));
    // stop, then the page again; code typed and not run
    await g.submit('Make a page'); await g.version(1); await g.shown('Save a note'); await g.submit('Say it another way'); await g.version(2);
    await g.click('[data-tab=code]'); await dirty('</h1>', ' by hand</h1>'); await g.click('#older'); await wait(300); ok('looking at an older version keeps typed code', await g.text('#version') === 'Version 1 of 3', await g.text('#version'));
    await g.click('#newer'); await g.click('#newer'); await wait(200); ok('as the newest one', (await source()).includes('by hand</h1>'));
    await g.evaluate(() => document.querySelector('#code-run').click()); ok('running unchanged code makes no version', await g.text('#version') === 'Version 3 of 3');
    // Try again while the model is away
    await g.evaluate(() => window.studio.engine({ phase: 'ready', base: 'http://localhost:1' })); await g.submit('Another try'); await g.waitForFunction(() => /cannot be reached/.test(document.querySelector('#messages').innerText));
    await g.evaluate(() => { window.studio.engine({ phase: 'failed', message: 'gone', models: [], quant: '' }); [...document.querySelectorAll('#messages button')].find((b) => b.textContent === 'Try again').click(); }); await wait(100);
    ok('Try again keeps the request while the model is away', /Another try/.test(await g.text('#messages')));
    // closed in the middle of a page
    await g.reload(); await g.waitForFunction(() => window.studio && document.querySelector('#engine').hidden); await g.click('#new'); await g.submit('Make a page slowly'); await g.waitForFunction(() => /^Draft, /.test(document.querySelector('#cover').innerText), { timeout: 25000 }); await wait(600);
    ok('the code is only shown while it is written', await g.$eval('#code-text', (e) => e.readOnly)); g.on('dialog', (d) => d.accept()); await g.reload(); await g.waitForFunction(() => window.studio && document.querySelector('#engine').hidden); await wait(500);
    ok('a page cut off by closing keeps its finished sections', /finished sections were kept/.test(await g.text('#messages')) && await g.text('#version') === 'Version 1 of 1' && await g.shown('A steady first quarter'), await g.text('#messages'));
    await g.evaluate(() => [...document.querySelectorAll('#messages button')].find((b) => b.textContent === 'Try again').click()); await wait(300); ok('and Try again writes it anew', /Planning the page|Writing the page/.test(await g.text('#messages')), await g.text('#messages'));
    fs.rmSync(dir, { recursive: true }); ok('nothing went wrong in the studio', !g.errors.length, g.errors.join());
  },
  async data() {
    const g = await studio(), file = path.join(os.tmpdir(), 'studio-test.csv');
    fs.writeFileSync(file, 'month,region,units,price\n' + Array.from({ length: 24 }, (_, i) => `2026-${String((i % 12) + 1).padStart(2, '0')},${i < 12 ? 'North' : 'South'},${100 + i * 7},${(4 + i / 10).toFixed(2)}`).join('\n'));
    await (await g.$('#file')).uploadFile(file); await g.waitForFunction(() => document.querySelector('#chips').innerText.includes('24 rows'));
    await g.click('[data-tab=data]'); await wait(800); await g.shot('data');
    ok('the data tab charts the table', await g.evaluate(() => { const c = Chart.getChart(document.querySelector('#tab-data canvas')); return c?.config.type === 'line' && c.data.labels.length === 12 && c.data.datasets[0].data[0] === 100 + 184; }));
    for (const type of ['bar', 'area', 'donut', 'scatter', 'radar', 'pie']) { await g.select('#tab-data .form label:first-child select', type); await wait(250); }
    ok('every chart type draws', !g.errors.length && await g.evaluate(() => Chart.getChart(document.querySelector('#tab-data canvas')).config.type === 'pie'), g.errors.join());
    // one line for each region
    const choose = (label, v) => g.evaluate((l, v) => { const s = [...document.querySelectorAll('#tab-data .form label')].find((x) => x.innerText.startsWith(l)).querySelector('select'); s.value = v; s.dispatchEvent(new Event('change')); }, label, v);
    await choose('Chart', 'line'); await choose('Split by', 'region'); await wait(300); ok('a chart can be split by a column', await g.evaluate(() => { const c = Chart.getChart(document.querySelector('#tab-data canvas')); return c.data.datasets.map((d) => d.label + d.data[0]).sort().join() === 'North100,South184'; }), await g.evaluate(() => JSON.stringify(Chart.getChart(document.querySelector('#tab-data canvas')).data.datasets.map((d) => [d.label, d.data.length])))); await g.shot('split'); await choose('Chart', 'pie'); await wait(200);
    await g.evaluate(() => [...document.querySelectorAll('#tab-data button')].find((x) => x.textContent === 'Start a page with it').click());
    ok('a chart can be sent to the composer', !(await g.$eval('#ask', (e) => e.value)).includes('<') && /Chart: units by month/.test(await g.text('#chips')), await g.text('#chips'));
    await g.click('#send'); await g.version(1); await g.click('[data-tab=preview]'); await g.shown('Save a note'); await wait(900);
    ok('a page made with data charts every row of it', await g.frame2().evaluate(() => DATA.studio_test.length === 24 && Chart.getChart(document.querySelector('canvas')).data.datasets[0].data[0] === 284), await g.text('#cover') + await g.text('#problems').catch(() => ''));
    ok('and a chart it began by hand is a real one', await g.frame2().evaluate(() => { const c = document.querySelectorAll('canvas'); return c.length === 2 && Chart.getChart(c[1]).data.datasets[0].label === 'Price' && !document.body.innerText.includes('drawn by hand'); }));
    // its look can be changed by hand
    await g.click('#pick'); await wait(300); { const f = await (await g.$('#sheet iframe')).boundingBox(), r = await g.frame2().evaluate(() => { const b = document.querySelector('canvas'); b.scrollIntoView({ block: 'center' }); const c = b.getBoundingClientRect(); return [c.left + c.width / 2, c.top + c.height / 2]; }); await wait(200); await g.mouse.click(f.x + r[0], f.y + r[1]); } await wait(300);
    ok('a chart can be chosen', /Figures chart/.test(await g.text('#hand')) && !!(await g.$('#hand select')), await g.text('#hand')); await g.shot('chart');
    const canvas = () => g.frame2().evaluate(() => { const c = Chart.getChart(document.querySelector('canvas')); return [c.config.type, c.canvas.parentNode.offsetHeight, c.data.datasets[0].backgroundColor].join(); });
    await g.select('#hand select', 'bar'); await wait(1200); await g.evaluate(() => [...document.querySelectorAll('#hand button')].find((b) => b.textContent === 'Taller').click()); await wait(1200); await g.$eval('#hand input[type=color]', (e) => { e.value = '#0a7f2e'; e.dispatchEvent(new Event('change')); }); await wait(1200);
    ok('and made a green, taller bar chart', await canvas() === 'bar,360,#0a7f2e', await canvas()); await g.evaluate(() => [...document.querySelectorAll('#hand button')].find((b) => b.textContent === 'Done').click()); await wait(200);
    { const n = +(/of (\d+)/.exec(await g.text('#version'))[1]); await g.submit('Make the chart by month orange and bigger'); await g.version(n + 1); await wait(1200); ok('a plain wish about a chart is granted at once', await canvas() === 'bar,480,#e8701a' && /Changed the chart/.test(await g.text('#messages')), await canvas()); }
    const total = () => g.frame2().evaluate(() => /Total units\s+([\d,]+)/.exec(document.body.innerText)?.[1]), all = await total();
    await g.frame2().evaluate(() => [...document.querySelectorAll('[role=group] button')].find((b) => b.textContent === 'North').click()); await wait(100);
    ok('a filter changes the totals', all === '4,332' && await total() === '1,662', all + ' ' + await total());
    fs.unlinkSync(file);
  },
  async web() {
    const g = await studio(), asked = [];
    // the public services, played here: the tests use no network
    await g.setRequestInterception(true);
    g.on('request', (r) => {
      const u = r.url(); if (/^(http:\/\/localhost|blob:|data:)/.test(u)) return r.continue();
      asked.push(u); const headers = { 'Access-Control-Allow-Origin': '*' };
      if (u.includes('en.wikipedia.org')) return r.respond({ headers, contentType: 'application/json', body: JSON.stringify({ query: { pages: [{ index: 1, title: 'Tide', fullurl: 'https://en.wikipedia.org/wiki/Tide', extract: 'Tides are the rise and fall of sea levels. '.repeat(5) }] } }) });
      if (u.includes('commons.wikimedia.org')) return r.respond({ headers, contentType: 'application/json', body: JSON.stringify({ query: { pages: [{ index: 1, title: 'File:Harbour.jpg', imageinfo: [{ thumburl: 'https://thumb.wikimedia.org/harbour.jpg?utm=1', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Harbour.jpg', mime: 'image/jpeg', width: 3000, height: 2000, extmetadata: { LicenseShortName: { value: 'CC0' }, Artist: { value: '<a>Ann</a>' } } }] }] } }) });
      r.respond({ headers, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="6"/>' });
    });
    await g.submit('A page with a photo of the harbour'); await g.version(1);
    ok('with Web off nothing is looked up', !asked.length, asked.join());
    await g.click('#new'); await g.click('#web'); await g.submit('A page with a photo of the harbour'); await g.version(1);
    ok('with Web on the sources are listed', /1 source and 1 photo from the web/.test(await g.text('#messages')), await g.text('#messages'));
    ok('and reach the page', await g.shown('Tide (Wikipedia)') && await g.frame2().evaluate(() => document.querySelector('figure img')?.src + ' ' + document.querySelector('figcaption')?.innerText) === 'https://thumb.wikimedia.org/harbour.jpg Ann, CC0, via Wikimedia Commons');
    ok('with a word about checking them', /Check hours, prices and dates/.test(await g.text('#messages'))); await g.shot('web');
    ok('nothing went wrong in the studio', !g.errors.length, g.errors.join());
  },
  async hand() {
    const g = await studio(); await g.submit('Make a page'); await g.version(1); await g.shown('Save a note'); await wait(600);
    const box = async (sel, n = 0) => { const f = await (await g.$('#sheet iframe')).boundingBox(), r = await g.frame2().evaluate((s, n) => { const b = document.querySelectorAll(s)[n].getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }, sel, n); return [f.x + r[0], f.y + r[1]]; };
    const click = async (sel, n = 0, count = 1) => { await g.mouse.click(...await box(sel, n), { count }); await wait(150); };
    const press = async (label) => { await wait(80); await g.evaluate((l) => [...document.querySelectorAll('#hand button')].find((b) => b.ariaLabel === l || b.textContent === l).click(), label); await wait(900); };
    const body = () => g.frame2().evaluate(() => document.body.innerText), src = () => g.$eval('#code-text', (e) => e.value);
    await g.click('#pick'); await g.frame2().waitForFunction(() => document.documentElement.style.cursor === 'default'); await click('h1', 0, 2); await g.keyboard.type('Typed <by> {hand} & kept'); await g.shot('typing'); await g.keyboard.press('Enter'); await wait(900);
    ok('double-click and type changes the words', (await body()).includes('Typed <by> {hand} & kept') && (await src()).includes('Typed &lt;by&gt; &#123;hand&#125; &amp; kept') && await g.text('#version') === 'Version 2 of 2', await g.text('#version'));
    await click('h1'); await g.shot('chosen'); ok('a click chooses a part and names it', (await g.text('#hand')).startsWith('Hero heading') && (await g.text('#chips')).startsWith('Hero'), await g.text('#hand'));
    const size = () => g.frame2().evaluate(() => parseFloat(getComputedStyle(document.querySelector('h1')).fontSize)), was = await size();
    await press('Larger text'); await press('Larger text'); ok('A+ makes it larger, twice', await size() > was * 1.2, was + ' ' + await size());
    await g.$eval('#hand .tint input', (e) => { e.value = '#aa0000'; e.dispatchEvent(new Event('change')); }); await wait(900);
    ok('its colour can be chosen', await g.frame2().evaluate(() => getComputedStyle(document.querySelector('h1')).color) === 'rgb(170, 0, 0)');
    ok('all of it is one version', await g.text('#version') === 'Version 2 of 2');
    await press('Undo (⌘Z)'); await press('Undo (⌘Z)'); await press('Undo (⌘Z)'); ok('undo goes back step by step', await size() === was && (await body()).includes('Typed <by>'), await size());
    await click('.hero p'); await g.keyboard.press('Escape'); await click('.panel h2'); await press('Wider'); ok('Wider chooses the part around it', (await g.text('#hand')).startsWith('Sales chart'), await g.text('#hand'));
    await press('Move up (⌥↑)'); let t = await body(); ok('a section moves up', t.indexOf('Cups sold') < t.indexOf('Typed'), t.slice(0, 80));
    await press('Move down (⌥↓)'); t = await body(); ok('and down again', t.indexOf('Cups sold') > t.indexOf('Typed'), t.slice(0, 80));
    await click('.panel h2'); await press('Bold'); await g.keyboard.press('Backspace'); await wait(900); ok('Delete takes a part away', !(await body()).includes('Cups sold by month\n'), await body());
    await g.keyboard.down('Meta'); await g.keyboard.press('z'); await g.keyboard.up('Meta'); await wait(900); ok('⌘Z in the page brings it back', (await body()).includes('Cups sold'));
    await g.evaluate(() => window.studio.menu('undo')); await wait(900); const undone = await src(); await g.evaluate(() => window.studio.menu('redo')); await wait(900); ok('the menu undoes and redoes too', undone.includes('Cups sold') && undone !== await src());
    await click('.notes button'); ok('the page’s own buttons rest while it is changed', (await body()).includes('Saved 0 times'));
    { const n = +(/of (\d+)/.exec(await g.text('#version'))[1]); await g.submit('Change the headline to: Clay nights in Kadıköy'); await g.version(n + 1); await wait(900); ok('words given exactly are put there exactly', (await src()).includes('<h1>Clay nights in Kadıköy</h1>') && /Changed the words/.test(await g.text('#messages')), await body()); await g.click('#pick'); await wait(300); }
    // words being typed are kept, whatever is pressed next
    await click('.hero p', 0, 2); await g.keyboard.type('Typed, then Done'); await press('Done'); ok('typing is kept by Done', (await src()).includes('Typed, then Done') && (await body()).includes('Typed, then Done'));
    await g.click('#pick'); await wait(300); await click('h1', 0, 2); await g.keyboard.type('Typed, then larger'); const before = await size(); await press('Larger text'); ok('and by a button of the bar', (await src()).includes('Typed, then larger') && await size() > before);
    await click('.hero p', 0, 2); await g.keyboard.type('Never mind'); await g.keyboard.press('Escape'); await wait(200); await press('Done'); ok('but not after Escape', !(await src()).includes('Never mind'));
    await g.click('#pick'); await wait(300); await click('.hero p', 0, 2); await g.keyboard.type('Typed, then left'); await g.click('#new'); await wait(300); await g.click('#project'); await g.click('#projects .item button'); await wait(900); ok('and by opening another page', (await src()).includes('Typed, then left'));
    // a version that was followed by others is not changed any more
    const n = +(/of (\d+)/.exec(await g.text('#version'))[1]); await g.submit('Say it another way'); await g.version(n + 1); await g.click('#older'); await wait(500); const old = await src(); await g.click('#pick'); await wait(300); await click('.hero p', 0, 2); await g.keyboard.type('On an older one'); await g.keyboard.press('Enter'); await wait(900);
    ok('an edit of an older version is a new one', await g.text('#version') === `Version ${n + 2} of ${n + 2}`, await g.text('#version')); await g.evaluate((n) => { document.querySelector('#version').click(); [...document.querySelectorAll('#version-list button')].find((b) => b.innerText.startsWith(n + '.')).click(); }, n); await wait(500); ok('and the older one is as it was', await src() === old);
    await press('Done'); await click('.notes button'); ok('and work again afterwards', (await body()).includes('Saved 1 times'));
    ok('nothing went wrong in the studio', !g.errors.length, g.errors.join());
  },
  async queue() {
    const g = await studio(); await g.submit('Make a page slowly'); await wait(300);
    ok('the button says Stop while it writes', await g.text('#send') === 'Stop'); await g.fill('Say it slowly another way'); ok('and Queue once something is typed', await g.text('#send') === 'Queue');
    await g.keyboard.press('Enter'); await g.submit('What would help?'); await wait(100); ok('requests wait in line', (await g.$$('#queue .wait')).length === 2); await g.shot('queue');
    // another page meanwhile
    await g.click('#new'); await wait(150); ok('another page can be opened while one is written', await g.text('#project-name') === 'New page' && /Writing “Make a page slowly”/.test(await g.text('#queue')), await g.text('#queue')); await g.shot('elsewhere');
    await g.evaluate(() => [...document.querySelectorAll('#queue .busy button')].find((b) => b.textContent === 'Show').click()); await wait(200); ok('Show goes back to it', /Make a page slowly|Harbour/.test(await g.text('#project-name')) && await g.text('#send') === 'Stop');
    await g.evaluate(() => [...document.querySelectorAll('#queue [aria-label="Take it out"]')].at(-1).click()); ok('one can be taken out', (await g.$$('#queue .wait')).length === 1);
    await g.waitForFunction(() => document.querySelector('#version').textContent === 'Version 2 of 2' && document.querySelector('#send').textContent === 'Change', { timeout: 45000 });
    ok('the next one follows by itself', await g.shown('Changed by the mock') && await g.$eval('#queue', (q) => q.hidden));
    await g.submit('Say it slowly, in blue'); await g.submit('Say it again in green'); await g.$eval('#ask', (e) => { e.value = ''; }); await g.click('#send'); await wait(500);
    ok('stopping pauses the line', /The next requests are waiting/.test(await g.text('#queue')) && await g.text('#version') === 'Version 2 of 2', await g.text('#queue'));
    await g.submit('Say it another way first'); await g.version(3); ok('what is asked now does not start the others', /The next requests are waiting/.test(await g.text('#queue')), await g.text('#queue'));
    await g.click('#queue .go'); await g.version(4); ok('Go on takes it up again', true);
    // the code is locked where the model writes, and only there
    await g.submit('Say it slowly once more'); await wait(300); const locked = () => g.$eval('#code-text', (e) => e.readOnly), a = await locked(); await g.click('#new'); await wait(200); const b2 = await locked(); await g.evaluate(() => [...document.querySelectorAll('#queue .busy button')].find((b) => b.textContent === 'Show').click()); await wait(200); ok('the code is locked only where the model writes', a && !b2 && await locked()); await g.version(5); ok('and free afterwards', !(await locked()));
    ok('nothing went wrong in the studio', !g.errors.length, g.errors.join());
  },
  async pictures() {
    const g = await studio(), file = path.join(os.tmpdir(), 'my_team-photo.png'); fs.writeFileSync(file, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAE0lEQVR4nGN46qELRAz8ZXlABAAjxwSb2DxQpAAAAABJRU5ErkJggg==', 'base64'));
    await (await g.$('#file')).uploadFile(file); await g.waitForFunction(() => document.querySelector('#chips').innerText.includes('my team photo'));
    await g.submit('A page about us'); await g.version(1); await wait(700);
    ok('a picture of one’s own is in the page', await g.frame2().evaluate(() => { const i = document.querySelector('figure img'); return i?.src.startsWith('data:image/png') && i.naturalWidth === 2; }), await g.text('#cover'));
    ok('and its source stays short', !(await g.$eval('#code-text', (e) => e.value)).includes('data:image'));
    fs.unlinkSync(file); ok('nothing went wrong in the studio', !g.errors.length, g.errors.join());
  },
  async zoom() {
    const g = await studio(); await g.submit('Make a page'); await g.version(1); await g.shown('Save a note'); await wait(700);
    const now = () => g.text('#zoom-now'), size = () => g.frame2().evaluate(() => [innerWidth, innerHeight]);
    // where the "Notes" heading is in the window
    const spot = async () => { const r = await (await g.frame2().$('.notes h2')).evaluate((e) => { const b = e.getBoundingClientRect(); return [b.left, b.top]; }); return g.$eval('#sheet iframe', (f, r) => { const b = f.getBoundingClientRect(), k = b.width / f.offsetWidth; return [b.left + r[0] * k, b.top + r[1] * k]; }, r); };
    const [w, h] = await size();
    await g.click('#zoom-in'); await wait(100); ok('the + button zooms in and the layout stays', await now() === '125%' && String(await size()) === String([w, h]), await now() + ' ' + await size());
    await g.click('#zoom-now'); await wait(100); ok('the number fits the page to the window', await now() === '100%');
    await g.click('#zoom-out'); await g.click('#zoom-out'); await wait(100); const out = await size();
    ok('the − button zooms out and shows more of the page', await now() === '75%' && out[0] === w && Math.abs(out[1] - h / 0.75) < 3, await now() + ' ' + out);
    await g.click('#zoom-now'); await wait(100);
    const before = await spot(); await g.mouse.move(before[0], before[1]); await g.keyboard.down('Control');
    for (let i = 0; i < 60; i++) await g.mouse.wheel({ deltaY: -1 }); await g.keyboard.up('Control'); await wait(400);
    const after = await spot(), k = parseInt(await now());
    ok('a slow pinch over the page zooms in', k > 170 && k < 195, k); ok('and what is under the fingers stays there', Math.hypot(after[0] - before[0], after[1] - before[1]) < 4, before + ' → ' + after); await g.shot('zoom');
    // slide like a browser: every direction, diagonally too, and on into the page past the edge
    const pos = async () => [...await g.$eval('#pan', (p) => [p.scrollLeft, p.scrollTop, p.scrollWidth - p.clientWidth, p.scrollHeight - p.clientHeight]), await g.frame2().evaluate(() => scrollY)];
    const slide = async (x, y, n = 10) => { for (let i = 0; i < n; i++) await g.mouse.wheel({ deltaX: x / n, deltaY: y / n }); await wait(300); return pos(); };
    await g.frame2().evaluate(() => { document.body.style.paddingBottom = '900px'; }); await g.mouse.move(900, 400); await slide(-5000, -5000);
    let q = await slide(120, 90); ok('sliding goes diagonally', Math.abs(q[0] - 120) < 2 && Math.abs(q[1] - 90) < 2 && q[4] === 0, q);
    q = await slide(-50, 0); ok('and back to the left alone', Math.abs(q[0] - 70) < 2 && Math.abs(q[1] - 90) < 2, q);
    q = await slide(0, q[3] - q[1] + 180); ok('past the lower edge the page scrolls on', Math.abs(q[1] - q[3]) < 2 && Math.abs(q[4] - 180 / (k / 100)) < 3, q);
    q = await slide(0, -5000); ok('and all the way up again', q[1] === 0 && q[4] === 0, q);
    q = await slide(5000, 0); ok('to the right edge and no further', Math.abs(q[0] - q[2]) < 2, q);
    await g.click('#reload'); await wait(1200); ok('the zoom stays when the page is loaded again', parseInt(await now()) === k && await g.shown('Save a note'));
    await g.mouse.move(900, 400); await slide(-5000, -5000); q = await slide(60, 40); ok('and so does sliding', Math.abs(q[0] - 60) < 2 && Math.abs(q[1] - 40) < 2, q);
    await g.click('#zoom-now'); await wait(150); await g.frame2().evaluate(() => { document.body.style.paddingBottom = '900px'; }); await g.mouse.move(900, 400); q = await slide(0, 200); ok('fitted, the page scrolls by itself', q[1] === 0 && q[4] > 150, q);
    await g.evaluate(() => { for (let i = 0; i < 400; i++) window.studio.pinch({ by: 0.95, x: 900, y: 400 }); }); await wait(200); ok('it stops at 25%', await now() === '25%' && await g.$eval('#zoom-out', (b) => b.disabled));
    await g.evaluate(() => window.studio.pinch({ by: 3, x: 100, y: 400 })); ok('a pinch over the chat does nothing', await now() === '25%');
    await g.click('[data-width="1440"]'); await wait(200); ok('a chosen width starts fitted', parseInt(await now()) < 70 && (await size())[0] === 1440, await now()); await g.shot('zoom-desktop');
    await g.click('#pick'); await g.click('#zoom-in'); await g.click('#zoom-in'); await wait(300); const p = await spot(); await g.mouse.move(p[0] + 8, p[1] + 5); await wait(100); await g.mouse.click(p[0] + 8, p[1] + 5); await wait(200);
    ok('pointing works while zoomed', (await g.text('#chips')).startsWith('Notes'), await g.text('#chips'));
    ok('nothing went wrong in the studio', !g.errors.length, g.errors.join());
  },
  async rest() {
    const g = await studio(); await g.submit('Make a page slowly'); await g.shown('Coffee rose'); await g.click('#send'); await wait(500);
    ok('stopping keeps the finished sections', /Stopped/.test(await g.text('#messages')), await g.text('#messages'));
    await g.click('#new'); await g.submit('Make a page'); await g.version(1);
    await g.click('[data-mode=ask]'); await g.submit('What would help?'); await g.waitForFunction(() => document.querySelectorAll('#messages li').length === 2 && !document.querySelector('#send.stop'));
    ok('a question is answered and the page stays', await g.text('#version') === 'Version 1 of 1'); await g.shot('ask');
    await g.click('[data-mode=build]'); await g.submit('Use a blue colour on every section'); await g.version(2);
    await wait(900); ok('a change of the look touches the CSS only', await g.frame2().evaluate(() => getComputedStyle(document.querySelector('button')).backgroundColor) === 'rgb(29, 78, 216)');
    await g.click('#colours'); await g.shot('colours');
    for (const c of ['#7c3aed', '#be123c']) await g.$eval('#colour-list label:nth-child(3) input', (e, c) => { e.value = c; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); }, c); await wait(150);
    ok('a colour changes at once, as one version', await g.frame2().evaluate(() => getComputedStyle(document.querySelector('button')).backgroundColor) === 'rgb(190, 18, 60)' && await g.text('#version') === 'Version 3 of 3', await g.text('#version'));
    await g.keyboard.press('Escape'); await g.click('#reload'); await wait(900); ok('and is still there after a reload', await g.frame2().evaluate(() => getComputedStyle(document.querySelector('button')).backgroundColor) === 'rgb(190, 18, 60)');
    await g.submit('Add a section with next steps after the chart'); await g.version(4);
    ok('a new section is placed before the end', await g.shown('Next steps') && /Added “Next steps”/.test(await g.text('#messages')), await g.text('#messages'));
    await g.submit('break it: a new headline'); await g.version(5);
    ok('when a small change fails the page is written again', await g.shown('Written again') && /whole page was written again/.test(await g.text('#messages')));
    for (const w of ['1440', '390']) { await g.click(`[data-width="${w}"]`); await wait(300); ok(`the preview is ${w} px wide`, await g.frame2().evaluate(() => innerWidth) === +w); } await g.shot('phone');
    // the standalone file, opened with no network at all
    await g.evaluate(() => { const make = URL.createObjectURL; URL.createObjectURL = (x) => { window.saved = x; return make.call(URL, x); }; });
    await g.click('#export'); await g.shot('export'); await g.click('#export-list button'); await g.waitForFunction(() => window.saved);
    const file = path.join(os.tmpdir(), 'studio-standalone.html'), text = await g.evaluate(() => window.saved.text()); fs.writeFileSync(file, text);
    const o = await b.newPage(), asked = []; await o.setRequestInterception(true); o.on('request', (r) => { if (r.url().startsWith('file:')) r.continue(); else { asked.push(r.url()); r.abort(); } });
    await o.goto('file://' + file); await wait(400);
    ok('the standalone page works offline', !asked.length && (await o.evaluate(() => document.body.innerText)).includes('Cups sold') && await o.evaluate(() => !!Chart.getChart(document.querySelector('canvas'))), asked.join());
    ok('and is small', text.length < 450000, text.length); fs.unlinkSync(file);
    await g.click('#project'); await wait(100); await g.shot('projects'); await g.$eval('#projects .name input', (e) => { e.value = 'My shop'; e.dispatchEvent(new Event('change')); }); ok('a page can be renamed', await g.text('#project-name') === 'My shop'); ok('all pages are listed', (await g.$$('#projects .item')).length === 2);
    await g.keyboard.press('Escape'); await g.click('#settings-open'); await wait(150); await g.shot('settings'); ok('settings open', await g.$eval('#settings', (d) => d.open));
    ok('nothing went wrong in the studio', !g.errors.length, g.errors.join());
  },
};
// ONLY=hand,queue runs some parts
const only = process.env.ONLY?.split(',');
await Promise.all(Object.entries(parts).filter(([n]) => !only || only.includes(n)).map(([n, f]) => f().catch((e) => ok(n + ' ran to the end', false, e.stack))));
await b.close(); mock.kill();
console.log(failed ? `\n${failed} failed` : '\nall passed'); process.exit(failed ? 1 : 0);
