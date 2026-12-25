# Web Coder Studio

Describe a page, and a small model on your own Mac builds it: websites, slide decks, infographics
and dashboards, next to a live viewer. No account, no key, no cloud.

![The studio: on the left the conversation, a request for an infographic followed by two small changes; on the right the finished page](docs/screenshot.png)

*A real page, made and changed by the model on an M4 Pro. The figures in it are invented.*

The model is [CCORE Web Coder 4B](https://huggingface.co/ccore/CCORE-Web-Coder-4B) by ccore, run by
[llama.cpp](https://github.com/ggml-org/llama.cpp).

- **Watch it being built:** read the plan, then see each section appear as it is finished.
- **Change it by hand:** double-click words to type over them; click a part to restyle, move, copy or
  delete it. Instantly, without the model.
- **Or say what to change:** click a part, ask, and only that part is written again. Requests queue
  while the model is busy.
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
appears in the viewer as soon as it is finished. *Compact pages* in Settings asks for a smaller page.

You need not wait for it. Type the next request and it **queues**; open or start another page and the
first one goes on being written. Stopping, or an error, pauses the queue until you say *Go on*.

### Changing it yourself

Press **Edit** (⇧⌘P). This part does not use the model, so it is immediate:

- **double-click words** and type over them, also in lists and tables;
- **click a part** to make its text larger, smaller, bold or another colour, to fill or align it;
- **move, copy or delete** a part or a whole section; *Wider* chooses the part around it;
- **replace a picture** with one of your own.

⌘Z undoes step by step. **Colours** changes the page's whole palette. The Code tab has the source,
⌘↩ runs it.

### Asking for changes, one at a time

- **Click a part in Edit, then say what should be different.** Only that section is written again:
  10 to 40 seconds.
- **Describe a change** without choosing a part. The studio works out which section it is about, or
  adds a new one, and lights up what changed. Only when nothing smaller will do is the whole page
  written again (one to two minutes).
- **Ask** instead of Build answers in words and leaves the page alone.

It is a small model. Exact requests work well ("make the headline say …", "remove the button", "add a
section with three next steps"); broad ones ("make it dark", "make it more modern") often do not.
Look at the result, and go back a version when it is not what you meant.

Every change is a version; ‹ and › go back and forth. When a page has an error, it is shown, and
**Fix it** hands it to the model.

## The viewer

Pinch with two fingers to zoom, and slide them to move over the page in any direction. The − and +
buttons (⌘−, ⌘+) do the same, and the number between them fits the page to the window again (⌘0).

Phone, tablet and desktop widths, full screen for slides, and a list of what went wrong: errors,
photos that did not load, a page wider than its screen.

**Export**: a standalone HTML file (React included, no build, works offline), the source as the model
wrote it, a PDF (one page per slide), a PNG of the whole page.

## Data and charts

Drop a CSV or JSON file on the window. (Pictures work too: the next page uses them.) The **Data** tab shows its columns and lets you try charts on
it, then puts the one you like into the page.

![The Data tab: a line chart of revenue by month, the choices that made it, and the table below](docs/data.png)

For a page made from data the work is divided, because a small model designs well and calculates
badly:

- the studio works the figures out (totals, shares, highest and lowest, the latest period against the
  one before) and gives them to the model as sentences to write around;
- the studio supplies working parts, named after your columns: `<RevenueByMonth />`,
  `<TotalRevenue />`, `<RegionFilter />`. A filter changes every chart and total on the page;
- the model designs the page around them. It is not given the rows, only the findings.

Still read the text: the figures are given, the sentences around them are the model's.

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
- A generated page runs in a sandboxed frame. It cannot reach the studio, your files or the model.
- The app's model server listens on this computer only and takes a key that changes at every start.
  With `scripts/serve.sh` there is no key: other web pages cannot read its answers.

## Development

[AGENTS.md](AGENTS.md) has the layout, the tests and the rules. In short:

```bash
scripts/build-app.sh --dev       # "Web Coder Studio Dev.app": its own settings and pages
npm install && npm test          # interface tests in headless Chrome, with a mock model
npm run mock                     # the interface with canned replies, no model
```

The dev app reads `web/` from your checkout: edit, press ⌥⌘R, see it.

## Removing it

```bash
rm -rf ~/Applications/"Web Coder Studio.app"
rm -rf ~/.cache/web-coder-studio                                   # the model
rm -rf ~/Library/"Application Support"/"Web Coder Studio"          # your pages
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
