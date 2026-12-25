# Benchmarks

What the choices in `app/server-flags.txt` and the default model rest on. Add new runs at the top of
their section, failed ones included.

Setup for all runs below unless noted: MacBook with M4 Pro, 24 GB, macOS 27.2, llama.cpp 1.1.0
(build 12774, Metal), `-c 65536 -np 1`, temperature 0.7, seed 7. The Mac was busy: about 31 GB of
swap in use, other apps open. A free machine will be faster; compare rows, not absolute numbers.

*new*: a fresh page, 510 tokens read, first 450 written. *edit*: a 14,928-token page with one heading
to change, first 700 tokens of the rewritten page.

| date | model | drafting | new, tokens/s | edit, tokens/s |
| --- | --- | --- | ---: | ---: |
| 2026-12-24 | Q8_0 | none | 28.2 | 21.7 |
| 2026-12-24 | Q8_0 | ngram-mod 16/8/48 | 29.1 | 56.3 |
| 2026-12-24 | Q4_K_M | ngram-mod 16/8/48 | 36.0 | 38.6 |
| 2026-12-24 | Q4_K_M, [MTP build](https://huggingface.co/prithivMLmods/CCORE-Web-Coder-4B-MTP-GGUF) | draft-mtp, 2 tokens | 29.0 | 28.7 |

The two edit runs with drafting are not alike: how much can be drafted depends on what the model
happens to change (Q8_0: 441 of 463 drafted tokens accepted; Q4_K_M: 178 of 198).

**What follows from it**

- n-gram drafting stays on: rewriting a page is 2.6 times as fast, a new page is no slower.
- MTP is not used: 171 of 553 drafted tokens were accepted (31%), too few to pay for the drafting.
  Not checked: whether another draft length, or the Q8_0 build, does better.
- Q8_0 is the default. Q4_K_M is 24% faster on a new page, which does not outweigh being further from
  the weights the author shows; it is there for Macs with little memory.

# Changing a page

The model was trained on one brief, one page: it has never seen a change request. What was tried on
2026-12-24 with Q8_0, on one real infographic (27,000 characters):

| approach | result |
| --- | --- |
| "Return the updated page", planning switched off | rambled its plan into the answer; one run went on past 32,000 tokens |
| "Return the changed component", planning switched off | the same: a plan instead of code |
| the answer begun for it (its first line of code given) | exact code, but it did not stop |
| short plan, then the component begun for it, then CSS, each ended at its closing fence | works: 9 to 20 s |
| the same, asking first whether JSX or CSS changes | worse: it nearly always says CSS |

The recipe in use, on eight changes to single sections: 6 right, 2 not (shorten a text; swap two
columns). In the app, judged by looking at the page:

| change | time | right? |
| --- | ---: | --- |
| reword the headline | 13 s | yes |
| add space inside the bar | 22 s | yes, at the second attempt at the recipe |
| orange to blue everywhere | 24 s | yes, once each colour was named for the model (`#e76f51 /* orange */`) |
| add a section with three next steps | 37 s | yes |
| remove a button | 10 s | yes |
| "a dark theme" for the whole page | 14 s | no: it changed two variables |

Finding the section from the request alone: 5 of 6 right. When the whole page is written again,
n-gram drafting reaches 130 to 170 tokens/s, so that takes one to two minutes.

# Real pages

| date | model | request | result |
| --- | --- | --- | --- |
| 2026-12-24 | Q8_0 | the infographic starter | **lost**: 6:22, 10,723 tokens; the server returned the page as "reasoning". The page itself was good. Since then the app splits thinking from page itself |
| 2026-12-24 | Q8_0 | the dashboard starter (216 rows attached) | **stopped** at 5:30, still planning: it was making up monthly figures in its head. Since then the plan starts with where the rows are, and ends at 3,500 tokens |
| 2026-12-24 | Q8_0 | the same, with that plan | **broken**: 12:09, 18,460 tokens; it typed 132 of the 216 rows out again, with a mistake, and used no chart. Since then the script's first lines are written for it |
| 2026-12-24 | Q8_0 | the same, script begun with the rows and two helpers | 7:00, 13,116 tokens; used the rows, drew the line chart by hand; one bracket too many and one variable declared twice. Since then one-character slips are repaired without the model, and charts for the attached columns are written into the start |
| 2026-12-24 | Q8_0 | the same, with ready charts | 5:21, 10,732 tokens; one slip repaired by itself; failed when run: it took the month column for a Date. Since then the start says that such columns are text |
| 2026-12-24 | Q8_0 | the same, Compact pages | 7:36, 13,558 tokens; layout and totals right, but charts drawn by hand again beside the ready ones, and "rose -33%". Since then the word svg cannot be written on a page with data, a helper compares the latest month with the one before, and every plan ends with those decisions |
| 2026-12-24 | Q8_0 | the same, svg banned | 6:29, 12,650 tokens; **broken**: one ready chart used, two more built from div elements, one with a syntax error. Since then a chart component it begins by hand is finished with `DataChart` by the app |
| 2026-12-24 | Q8_0 | the same, own charts finished for it | 8:15, 14,369 tokens; **broken**: it defined `DataChart` itself, twice, and wrote plotting arithmetic with a mistake in it. Since then the studio works the figures out and supplies charts, totals and filters as parts, and the model only designs around them |
| 2026-12-24 | Q8_0 | the same, figures and parts given, rows still in the page | 9:31 (another run was going), 11,801 tokens; **broken**: the text used the figures well, but it wrote one big `App` with its own filter and its own `DATA`. Since then the rows are out of its sight and its first section is begun |
| 2026-12-24 | Q8_0 | the same, rows out of sight, first section begun, Compact pages | 9:25, 15,370 tokens, no errors. Figures, chart, totals and filters right; headline "Revenue rose 13.5% over the year, then slipped in the latest month". Not right: gaps in the layout, one false remark ("the only month to fall"), December called November (months are now given as words) |
| 2026-12-24 | Q8_0 | Web on: a visitor guide to the Galata Tower, with photographs | **stopped**: it said nothing had to be looked up, then tried to remember Unsplash addresses. Since then a new page has to name something, photos have short names (`photo-1.jpg`) and invented addresses are replaced |
| 2026-12-24 | Q8_0 | the same, Compact pages | 8:03, 12,663 tokens; every photo loaded, but of other towers, and the sources were about St Mark's Campanile: its searches left the name out. Since then the name in the request goes into every search and results without it are dropped |
| 2026-12-24 | Q8_0 | the same, searches anchored to the name | 11:00, 17,085 tokens, no errors; the right sources and a sound history, but it built its own photo component that showed nothing, and invented opening hours and free admission. Since then photos come as a ready `<Photo n={1} />`, the prompt says to leave out what the sources do not, and the chat says to check |
| 2026-12-24 | Q8_0 | the same, photos as a component, Compact pages | 6:50, no errors; the right photos with their credits, a sourced history, and practical notes that say hours and prices are not given and should be checked. Not right: a long column of large photos, one shown twice |

# Checks of the interface

| date | what | how | result |
| --- | --- | --- | --- |
| 2026-12-24 | zoom and sliding | `npm test` (Chrome) | first run: a slow pinch drifted 33 px sideways, because browsers round scroll positions; the exact position is kept since. Then all passed |
| 2026-12-24 | the same in WebKit, macOS 27.2.1 | a small window with `Zoom.swift` and the interface, given synthesized pinch and scroll events | 40 pinches of 1.5%: 181%, the point under the fingers stays. Slides of 160,120 / -200,0 / 0,-540 px land to the pixel. Not tried by a script: a hand on a real trackpad |
| 2026-12-25 | editing by hand, on 72 pages the model wrote | each edit tried on six parts of every page, compiled, content compared | text 177 of 177, style 432 of 432, remove 417, copy 410, move 224 of 432; the rest is refused with its reason. All pages still compile. First try: moving a section doubled it, because Babel rewrote the tree while it was read |
| 2026-12-25 | the same in WebKit | the app's window class with a page that clicks, types and presses Enter in itself | the words change, in the page and in its source |
| 2026-12-25 | a page with an endless loop, WebKit | the same window | before: the window stopped answering, again at every start. Now: cut off after 2 s with a message |
| 2026-12-25 | a page that posts, fetches and prints by itself, WebKit | the same window and a local server that listens | before: it opened an address, asked to save and sent its text out. Now: nothing opened, nothing arrived |
| 2026-12-25 | pausing the download | a slow local server in place of Hugging Face | before: 3 transfers went on. Now 0; the resumed file passes its checksum |

# Two people try the studio, 2026-12-25

One went through the published version as a developer (code, builds, probes with a mock model), one as
a first-time user with the real model, for 35 minutes each and without knowing of the other. The first
reproduced 30 defects, the second found 12 larger ones and a dozen small. What the user asked for,
before and after, with the same model (Q8_0) and the same pages:

| request | before | after |
| --- | --- | --- |
| "how do I put this website online?" | 1,200 tokens of planning, no answer | four right steps, 8 s |
| "suggest three shorter headlines" | the same | three headlines, 39 s |
| "make it nicer" | "Changed Hero"; one invisible attribute | a map added to one section, 60 s. Not what everyone would call nicer |
| "Find us in Kadıköy" | Kadıkōy | the model still writes Kadıkōy; the studio puts it right |
| "chart more big and color green" | "Changed Hero", nothing seen | first try: a new section, 85 s; second: over 5 minutes for the whole page. Now set without the model, at once |
| "a section about the history of yoga, with a photo", Web on | sources about the word *data* | sources about yoga; the photo's address was made up, so a photo that is asked for is looked up since |
| "a section that compares the three classes" | 216, 143 and 102 students for 303, 200 and 143 | the right totals; three other figures made up, and named in the reply |

The last one was not in either report: it came up while their findings were being checked.

A third reader then reviewed the changes themselves, with probes of its own: 17 defects, among them
words lost when *Done* was pressed while typing, parts of saved pages with Turkish headings that were
not found any more, and a spelling repair that changed file names. All were fixed, and its probes run
again: right in every one, except that a plain browser can still lose the words being typed when it
is reloaded that moment (1 of 2 runs). The Mac app waits for the last save.

One run through all of it in the Mac app (dev build, Q8_0): "a one-page site for a small ceramics
studio in Kadıköy", with a headline change queued behind it and another page opened meanwhile. The page
took 8 min 42 s (19,300 tokens), the change followed by itself in 19 s. Quitting in between asked first.
The model wrote "Kadık Demir" for Kadıköy, also in the headline it was given: since then such words are
put in without it, and a name that is nowhere on the page is mentioned.

| 2026-12-25 | result |
| --- | --- |
| `node tests/page-test.mjs` | 34 of 34 |
| `node tests/ui-test.mjs` | all passed. On the way: failures while the real model was using the machine, from fixed waits in the tests; they wait for what they need now |
| `swiftc -typecheck`, macOS 13 target | clean |
| PDF and PNG of two real pages, WebKit, with the page's new limits | right: 2 and 5 pages, charts drawn |

# Editing on the page, 2026-12-25

What other products do was read first: [Superdesign](https://superdesign.dev/docs/features/canvas/manual-edits)
and [Frappe Builder](https://www.greptile.com/grepository/frappe/builder/docs/editor-canvas-interaction)
(drag with a line where it lands, free moves only for what is placed freely, handles, words sized by
their corner, double-click to type, Esc to cancel), [Lovable](https://docs.lovable.dev/features/preview-toolbar)
and [Cursor](https://cursor.com/blog/browser-visual-editor) (point at an element and say what to change),
[Claude](https://claude.com/changelog/edit-drafts-in-place) (a one-line bar at the marked passage that
changes that spot only).

**Dragging, on 120 pages the model wrote:** 713 random moves tried, 492 possible, none broke a page or
lost a letter. The others are refused with a reason, mostly because the part uses something that only
exists where it is, or was dropped into itself. Of 208 lists drawn straight from an array,
188 can be reordered; the others are also read by number or sorted in place, so an entry's place does not
say which one it is. Of 85 lists drawn by a component of their own, 75 hand the whole entry over, and
those can be reordered too.

**One part, one request,** Q8_0, on a real page of 1,400 lines; the source outside the part compared:

| request | time | result |
| --- | ---: | --- |
| heading: "change the color of this to dark green" | 8 s | right |
| button: "make this blue and the text shorter: Book now" | 10 s | first without a colour (`var(--blue)`, which the page does not have), right since such names are resolved |
| one card of three: "give this one a light yellow background" | 7 s | first it coloured the picture inside the card; right since the rule is begun for the card itself |
| button: "make the corners square and the background black" | 19 s | right |
| heading: "do this like the big heading at the top: larger and with one word in the accent color" | 8 s | right |
| footer: "make this darker and smaller" | 17 s | right |
| card text: "write this in a friendlier way" | 6 s | first one fixed text for all three cards, then a numbered list; right since it is asked for as a text |
| heading: "make this shorter" | 8 s | not shorter; checked since |
| one card's title of three: "make this one red and bigger" | 6 s | right, for that card only |
| link: "remove the border and make it slowly pulse" | 10 s | it pulses since rules hold without the place the model names; the border stayed |
| heading: "translate this to Turkish" | 5 s | wrong words: the model does not know Turkish. The reply says to have it checked |

Nothing outside the chosen part changed in any of these. That was luck in places: an independent review
of the first version then broke the promise in a dozen ordinary ways, with a mock model whose replies it
wrote. A second request about the same part rewrote its section; "only this one" on a card's title
coloured the whole card, and went by position, so it passed to another card when one was deleted; a rule
like `h1 + p` reached the neighbour. All were fixed and its probes run again.

A second pass found most of that gone and seven more, in the fixes themselves: the mark for "only this
one" showed up in a table that prints whole rows, five equal stars could not be told apart, "make this text
stand out" rewrote the words, a rule for dark mode held always, and removing a button was refused because
it can be clicked. Fixed too. Known and left: within five seconds of a real click in Edit mode, a page's own
script could still choose or move a part; it can never send a request.

| 2026-12-25 | result |
| --- | --- |
| `node tests/page-test.mjs` | 40 of 40 |
| `node tests/ui-test.mjs` | all passed |
| `tests/webkit/run.sh` | all passed, 4 runs in a row. Before that it failed now and then: its window lay under the real mouse, and is off the screen now |
| "change this to: Clay nights in Kadıköy", Q8_0 | exactly those words, 2 s, without the model |
| "underline this one", one card's title of three | right, 3 s |
| "make this text stand out", heading | larger, its second half in the accent colour, 9 s |
| "remove the button from the cards", asked about the picture of a card | nothing changed, and the reply claimed it did. A rule for what is not in the part is no change since |

**Sliding while zoomed in:** at 181% the view could move 31 px of 780, because WebKit does not enlarge a
scroll area when only a transform grows. The earlier check of this used a page and a scroll bar style
that hid it. `tests/webkit/run.sh` now runs with both styles.
