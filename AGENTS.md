# Working on Web Coder Studio

A Mac app around a local model that writes web pages. `README.md` says what it does; this file says
how to change it.

## The pieces

| where | what |
| --- | --- |
| `web/` | the whole interface: plain HTML, CSS and ES modules, no bundler, no packages at run time |
| `web/js/app.js` | state, the conversation, versions, wiring |
| `web/js/page.js` | reads the model's HTML; compiles JSX; builds the preview, drafts and exports |
| `web/js/prompt.js` | everything the model is told, and how a changed section goes back into the page |
| `web/js/frame.js`, `web/js/charts.js` | run inside the generated page: the error reporter and `<DataChart>` |
| `web/js/edit.js` | changing a page by hand: words, look and order, in its source and without the model |
| `web/js/data.js` | CSV and JSON files: columns, types, and the findings the model writes around |
| `web/js/web.js` | the Web switch: what to look up, Wikipedia, Commons, SearXNG, reading a link |
| `web/js/model.js` | talks to `llama-server`: raw completions, so that an answer can be begun for the model |
| `app/` | the Mac shell in Swift: `Engine.swift` runs `llama-server`, `Export.swift` makes PDFs and pictures, `Zoom.swift` hands trackpad pinches to the page |
| `app/server-flags.txt` | the `llama-server` flags, shared by the app and `scripts/serve.sh` |

## Try a change in the dev app, never in the installed one

```bash
scripts/build-app.sh --dev
open ~/Applications/"Web Coder Studio Dev.app"
```

It has its own bundle id, settings and saved pages, and an orange stripe on its icon. It reads
`web/` from this checkout: edit a file, press ⌥⌘R in the app, and the change is there. Only the
Swift files need another build. Right-click → Inspect Element works in it. The downloaded model is
shared with the installed app.

`scripts/build-app.sh` without `--dev` replaces the app the person is using. Run it to install or
update, not to test.

## Test

```bash
npm install      # once: puppeteer-core, for the tests only
npm test         # page handling in Node, then the interface in headless Chrome against a mock model
tests/webkit/run.sh   # macOS: pinching and sliding in WebKit; run it after a change to zooming, Zoom.swift or frame.js
npm run mock     # the interface at http://localhost:8790 with canned replies, no model needed
```

What the tests cannot tell: whether a prompt works. After changing `prompt.js` or the flags, generate
real pages, and write the date, the setup and the numbers in `docs/benchmarks.md`, failures included.

## Rules

- `SYSTEM` in `prompt.js` is the model author's prompt, word for word. Add after it; do not reword it.
- The model plans before it answers, also when told not to. Whenever a reply must be code, begin it
  (`app.js`, `steps` and `write`). `docs/benchmarks.md` says what else was tried and failed: read it
  before changing how pages are made or changed.
- The generated page is untrusted. It runs in a sandboxed frame with no origin, and the Swift side
  answers only the studio's own page. Keep `allow-same-origin` out of the frame, and `connect-src` out
  of `POLICY` in `page.js`. What it posts is a claim, not a command: `app.js` checks it.
- In WebKit that frame shares a thread with the studio, so a loop in it stops everything: `guard` in
  `page.js` cuts loops off, and a page that hung the window is not reopened by itself.
- A request about a chosen part may change that part only. The model's reply never replaces more than
  the element's own source (`setItem` in `edit.js`), and its CSS gets a class of its own (`onlyFor` in
  `prompt.js`). Keep it so: people stop trusting a tool that changes what they did not ask about.
- The model does not calculate. Whatever it writes about data gets the figures finished (`facts` in
  `data.js`), also for one changed section; `strange` in `prompt.js` names figures it made up.
- The model server listens on 127.0.0.1 and needs a key made at each start. Keep both.
- Nothing leaves the computer except the model download and what a generated page itself loads
  (photos, fonts). No analytics.
- This repository is public. Run `scripts/check-public.sh --staged` before a commit, look at any
  picture you add, and commit with a GitHub noreply address.
