// mock-server.mjs [port]: serves web/ and stands in for llama-server, so the interface can be tried
// and tested without a model. The replies are canned: a page, a changed section, an answer.
import http from 'http'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url)), web = path.join(here, '../web');
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };
const PAGE = process.env.PAGE ? fs.readFileSync(process.env.PAGE, 'utf8') : fs.readFileSync(path.join(here, 'fixture.html'), 'utf8');
const pace = Number(process.env.PACE || 6);          // ms between pieces
// a page around the parts supplied for attached data, and a chart of its own
const NOTES = `    function Figures() {
      return (
        <section>
          <RegionFilter />
          <TotalUnits />
          <UnitsByMonth />
          <HandChart data={[{ a: "x", price: 3 }, { a: "y", price: 5 }]} yKey="price" />
        </section>
      );
    }

    function App() {
      return (
        <main>
          <Header />
          <Figures />
          <p>Save a note</p>
        </main>
      );
    }

    ReactDOM.createRoot(document.getElementById("root")).render(<App />);
  </script>
</body>
</html>`;
/** What the model would write next, judged by how the prompt ends. */
function answer(prompt, grammar) {
  const sys = /system\n([\s\S]*?)<\|im_end\|>/.exec(prompt)[1], said = prompt.slice(prompt.lastIndexOf('<|im_start|>user')), ends = (t) => prompt.endsWith(t);
  if (ends('New text: "')) return 'A text of its own"';
  // one chosen part: the same with other words, or another colour
  const part = /The element:\n```jsx\n([\s\S]*?)\n```/.exec(said)?.[1], ask = /\nChange: (.*?)(?:<\||\n|$)/.exec(said)?.[1] || '';
  if (part && /```jsx\n<[^`]*$/.test(prompt)) { const given = prompt.slice(prompt.lastIndexOf('```jsx\n') + 7), all = /whole section/.test(ask) ? 'nonsense <<' : /colou?r/.test(ask) ? part : part.replace(/>[^<{]+</, `>Asked: ${ask}<`); return all.startsWith(given) ? all.slice(given.length) : all; }
  if (part && /```css\n\.edit-\d+ \{\n  $/.test(prompt)) return 'color: rgb(1, 2, 3); }';
  if (part && ends('```css\n')) return /colou?r/.test(ask) ? 'h1, li, .notes button { color: rgb(1, 2, 3); }\n:root { --accent: #123456; }' : '';
  if (/(?:for it|left out\)):\n```css\n$/.test(prompt)) return /Section to add/.test(said) ? '.steps-new { color: teal; }' : '.hero h1 { color: #c2410c; }';
  if (ends('Part: ')) return /colou?r|every/i.test(said.split('Request:')[1]) ? 'STYLE' : 'Hero';
  if (grammar?.includes('FACT')) return /photo/.test(said) ? 'FACT: tides\nPHOTO: harbour at dawn\n' : 'NONE';
  if (ends('```css\n')) return ':root { --accent: #1d4ed8; }\nbody { margin: 0; }';
  if (ends('```jsx\nfunction')) return ' NextSteps() {\n  return (\n    <section className="steps-new">\n      <h2>Next steps</h2>\n    </section>\n  );\n}';
  const begun = /```jsx\n([ \t]*function (\w+)[^\n]*\n)$/.exec(prompt);
  if (begun) {
    const code = /```jsx\n([\s\S]*?)\n```/.exec(said)[1], text = code.slice(code.indexOf('\n') + 1).replace(/<h1>[^<]*<\/h1>/, '<h1>Changed by the mock</h1>');
    return /break it/.test(said) ? text.replace('return (', 'retrun (( <<{') : text;
  }
  const html = PAGE;
  if (ends('<html lang="en">\n')) return html.slice(html.indexOf('<head>')).replace('A steady first quarter', /Change this page:/.test(said) ? 'Written again' : 'A steady first quarter');
  // with data the page is made in two halves, the second begun by the studio
  if (/<DataChart type="bar" \{\.\.\.\{ data, yKey \}\} \/>;\n    \}\n\n$/.test(prompt)) return NOTES;
  // with photos too: this page places one
  if (/<Photo n=\{1\} \/>[^\n]*\n\n    function Header\(\) \{\n      return \(\n$/.test(prompt)) return `        <header><Photo n={1} /><small>${/\[1\] (.+)/.exec(said)?.[1] || ''}</small></header>\n      );\n    }\n\n` + PAGE.slice(PAGE.indexOf('    const months')).replace('<Hero />', '<Header />').replace(/    function Hero[\s\S]*?\n    }\n/, '');
  if (/function Header\(\) \{\n      return \(\n$/.test(prompt)) return '        <h1>Sales</h1>\n      );\n    }\n\n    function HandChart({ data, yKey }) {\n      return <p>drawn by hand</p>;\n    }\n\n' + NOTES;
  if (ends('<think>\n')) return 'The brief asks for a page. '.repeat(30);
  if (sys.startsWith('You are a helpful')) return 'Two things would help:\n\n- Lead with the **total**.\n- Name the period in the heading.';
  return 'A short plan.\n';
}
http.createServer((q, s) => {
  const p = decodeURIComponent(q.url.split('?')[0]);
  if (p === '/health') return s.end('{"status":"ok"}');
  if (p === '/completion') {
    let b = ''; q.on('data', (d) => b += d); q.on('end', async () => {
      const { prompt, grammar, stop = [] } = JSON.parse(b), whole = answer(prompt, grammar), cut = Math.min(...stop.map((x) => whole.indexOf(x)).filter((i) => i >= 0), whole.length), t = whole.slice(0, cut), wait = /slowly/.test(prompt.slice(-3000)) ? 220 : pace;
      s.writeHead(200, { 'Content-Type': 'text/event-stream' });
      let n = 0, gone = false; s.on('close', () => { gone = true; });
      const send = (more) => s.write('data: ' + JSON.stringify({ stop: false, timings: { predicted_n: n, predicted_per_second: 50 }, ...more }) + '\n\n');
      for (let i = 0; i < t.length && !gone; i += 60) { n += 15; send({ content: t.slice(i, i + 60) }); await new Promise((r) => setTimeout(r, wait)); }
      if (!gone) { send({ content: '', stop: true, stop_type: 'eos' }); s.end(); }
    });
    return;
  }
  const f = path.join(web, p === '/' ? 'index.html' : p);
  if (!f.startsWith(web) || !fs.existsSync(f)) { s.statusCode = 404; return s.end(); }
  s.writeHead(200, { 'Content-Type': types[f.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }); fs.createReadStream(f).pipe(s);
}).listen(Number(process.argv[2] || 8790), '127.0.0.1', () => console.log('http://localhost:' + (process.argv[2] || 8790)));
