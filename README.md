# Web Coder Studio

Describe a page, and a small model on your own Mac builds it: websites, slide decks, infographics
and dashboards, next to a live viewer. No account, no key, no cloud.

![The studio: on the left a request for a ceramics studio's site and a new headline; on the right the finished page, its headline chosen, with the bar to change it by hand](docs/screenshot.png)

*A real page, made and changed by the model on an M4 Pro. The figures in it are invented.*

The model is [CCORE Web Coder 4B](https://huggingface.co/ccore/CCORE-Web-Coder-4B) by ccore, run by
[llama.cpp](https://github.com/ggml-org/llama.cpp).

- **Watch it being built:** read the plan, then see each section appear as it is finished.
- **Change it by hand:** double-click words to type over them, drag a part to another place, pull its
  corner to size it. Instantly, without the model.
- **Or say what to change, right there:** click a part and a small panel opens beside it. "Make this
  blue", "write this in a friendlier way": that part changes, and nothing else on the page.
- **Requests queue** while the model is busy.
- **Make pages from data:** drop in a CSV or JSON file; the studio does the sums and draws the charts.
- **Look things up, if you allow it:** facts from Wikipedia, photos from Wikimedia Commons, free.
- **Take it with you:** a single HTML file that works offline, a PDF, or a picture.

It is a 4B model: quick to try things with, good at layout, and in need of an editor. [What to
expect](#making-a-page) says where it is strong and where it is not.

## Quick start

Needs a Mac with Apple silicon, about 6 GB of free memory, the Xcode command-line tools
(`xcode-select --install`) and llama.cpp:

```bash
brew install llama.cpp
git clone https://github.com/ArdaThePolat/web-coder-studio.git
cd web-coder-studio
scripts/build-app.sh                      # builds ~/Applications/Web Coder Studio.app
open ~/Applications/"Web Coder Studio.app"
```

The first start offers the model: *Full quality* (4.5 GB) or *Smaller and faster* (2.7 GB). The
download can be paused, and is checked against its published checksum.

It asks for macOS 13 or later, with Safari up to date; it was made and tested on macOS 27.

**Without the Mac app:** `scripts/serve.sh` serves the same interface to your browser at
`http://localhost:8788`. Reading links and exporting PDFs and pictures need the app. It should run on
Linux too, which nobody has tried yet.

## Making a page

Say who the page is for, what it must contain and what it should help them do. Write in English: the
model was trained on English pages.

A new page is up to 20,000 tokens, so it takes **minutes, not seconds**: 5 to 12 on an M4 Pro, see
[the measurements](docs/benchmarks.md). You can read its plan while it thinks, and each section
appears in the viewer as soon as it is finished. *Compact pages* in
Settings asks for a smaller page, which the model does not always give.

You need not wait for it. Type the next request and it **queues**; open or start another page and the
first one goes on being written. Stopping, or an error, pauses the queue until you say *Go on*;
what you ask meanwhile comes first.

### Changing it yourself

Press **Edit** (⇧⌘P). This part does not use the model, so it is immediate:

- **double-click words** and type over them, also in lists and tables;
- **drag a part** to another place: a line shows where it goes. Cards and other entries of a list change
  places with each other. Hold ⌥ to move something freely, or nudge it with the arrow keys (⇧ for ten
  pixels at a time); Esc puts it back;
- **pull a handle** to make a box or picture larger or smaller. The corner of words changes their size;
- **click a part** to make its text bold or another colour, to fill or align it, to copy or delete it;
  *Wider* chooses the part around it;
- **replace a picture** with one of your own;
- **click a chart** to make it bars, a line, an area or a donut, taller or lower, in your colour.

⌘Z undoes step by step. **Colours** changes the page's whole palette. The Code tab has the source,
⌘↩ runs it.

### Asking for changes, one at a time

- **Click a part in Edit and write into the panel beside it** (or just start typing): "change the colour
  of this to dark green", "do this like the big heading at the top". 5 to 20 seconds. The model gets
  that part and gives back that part, and the studio replaces nothing else, so the rest of the page
  stays as it is. When a part is one of several alike, such as a card, the panel lets you choose
  between this one and all of them; where the page draws them in a way that does not allow it, it says
  that they change together. When the part alone is not enough, nothing is changed, and you can let the
  model change the whole section instead.
- **Go on while it works:** choose the next part and ask about that too; it waits for its turn, and
  finds its part again when the page has changed meanwhile.
- **Describe a change** without choosing a part. The studio works out which section it is about, or
  adds a new one, and lights up what changed. Only when nothing smaller will do is the whole page
  written again (one to two minutes).
- **"Change the headline to: …"** puts exactly those words there, at once and without the model.
- **"Make the chart green and bigger"** needs no model either: a chart's colour, size and kind are set at once.
- **Question** instead of Page answers in words and leaves the page alone.

It is a small model. Exact requests work well ("make the headline say …", "remove the button", "add a
section with three next steps"); broad ones ("make it dark", "make it more modern") often do not.
Look at the result, and go back a version when it is not what you meant.

Every change is a version: *Undo this* under a reply goes back, ‹ and › go back and forth (the last
60 are kept). When a page has an error, it is shown, and
**Fix it** hands it to the model.

## The viewer

Pinch with two fingers to zoom, and slide them to move over the page in any direction. The − and +
buttons (⌘−, ⌘+) do the same, and the number between them fits the page to the window again (⌘0).

Phone, tablet and desktop widths, full screen for slides, and a list of what went wrong: errors,
photos that did not load, a page wider than its screen.

**Export**: a standalone HTML file (React included, no build, works offline), the source as the model
wrote it, a PDF (one page per slide), a PNG of the whole page.

**Putting a page online:** export the standalone page, name the file `index.html` and drop it on a host
for plain files, such as Netlify Drop, Cloudflare Pages or GitHub Pages. A form on it sends nothing
until you connect a form service.

## Data and charts

Drop a CSV or JSON file on the window. (Pictures work too: the next page uses them.) Exports from
spreadsheets are read as they come: semicolons, 1.234,50, dates like 31.12.2026, older Windows
encodings, a title above the headings, a last line of totals. An Excel file has to be saved as CSV.

The **Data** tab shows the columns and lets you try charts on them, one line or bar per region if you
like (*Split by*), then puts the one you like into the page.

![The Data tab: units by month with a line for each region, the choices that made it, and the table below](docs/data.png)

For a page made from data the work is divided, because a small model designs well and calculates
badly:

- the studio works the figures out (totals, shares, highest and lowest, the latest period against the
  one before) and gives them to the model as sentences to write around;
- the studio supplies working parts, named after your columns: `<RevenueByMonth />`,
  `<TotalRevenue />`, `<RegionFilter />`. A filter changes every chart and total on the page;
- the model designs the page around them. It is not given the rows, only the findings.

Still read the text: the figures are given, the sentences around them are the model's. Figures in it
that are neither in your data nor worked out from it are named under the reply.

An exported page carries the columns its charts and totals use, for every row, and all of a table that
its own code reads: whoever gets the file can read them.

Charts are drawn by one component, [`<DataChart>`](web/js/charts.js): bars, lines, areas, pies,
donuts, scatter and radar, with tooltips, colours chosen to stay apart for colour-blind readers, and
a table for screen readers.

## The web, if you want it

The **Web** switch is off until you turn it on. With it on, the model first says what it needs, the
studio looks it up, and the chat lists every source. No account and no key:

| for | from |
| --- | --- |
| a link in your request | the page itself |
| facts | Wikipedia |
| photos | Wikimedia Commons, with the credit each photo asks for |

To search the whole web instead of Wikipedia, run your own [SearXNG](https://docs.searxng.org), which
is free too: `scripts/search.sh` starts one in Docker, for this computer only. Then put
`http://localhost:8888` in Settings → Web search address.

The model does not browse by itself: a model of this size is not reliable enough for that. It also
adds details now and then that its sources do not have, such as opening hours. **Check the facts
before you share a page.**

## Private by design

- The model runs here. Your requests, data and pages stay on this computer, in
  `~/Library/Application Support/Web Coder Studio/projects`, one JSON file per page.
- What does use the network: the model download; the Web switch; and a generated page itself, when it
  shows photos or fonts from the web.
- A generated page runs in a sandboxed frame. It cannot reach the studio, your files or the model,
  cannot fetch or send anything, and opens a link only when you click it. (In a plain browser, without
  the Mac app, it could still move itself to another address.) It does load pictures, styles and
  the usual script libraries from the web, and the address of a picture could carry a little of what the
  page shows. A page you *export* has none of these limits.
- The app's model server listens on this computer only and takes a key that changes at every start.
  With `scripts/serve.sh` there is no key: other web pages cannot read its answers, though one that
  knows the address could keep the model busy.

## Development

[AGENTS.md](AGENTS.md) has the layout, the tests and the rules. In short:

```bash
scripts/build-app.sh --dev       # "Web Coder Studio Dev.app": its own settings and pages
npm install && npm test          # interface tests in headless Chrome (CHROME=<path>), with a mock model
npm run mock                     # the interface with canned replies, no model
```

The dev app reads `web/` from your checkout: edit, press ⌥⌘R, see it.

## Removing it

```bash
rm -rf ~/Applications/"Web Coder Studio.app"
rm -rf ~/.cache/web-coder-studio                                   # the model
rm -rf ~/Library/"Application Support"/"Web Coder Studio"          # your pages
rm -rf ~/Library/{Caches,HTTPStorages,WebKit}/local.web-coder-studio
defaults delete local.web-coder-studio                             # the settings
```

## How it works

A 4B model that was trained to write one page from one brief does not take instructions well: asked
for a small change it plans aloud, copies the page, or never stops. So the studio does the parts it
is bad at. It finds the section a request is about, begins the answer in code so that the model can
only continue it, puts the result back, repairs a missing bracket, and works out figures itself.
[docs/benchmarks.md](docs/benchmarks.md) has the measurements and every approach that failed.

## License

MIT, see [LICENSE](LICENSE). The model is Apache 2.0, by [ccore](https://huggingface.co/ccore); its
system prompt is used here unchanged. The libraries in [web/vendor](web/vendor) are MIT.
