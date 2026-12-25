// Runs first inside the preview (a sandboxed frame with an origin of its own). It tells the studio
// about errors and what was clicked, and stands in for the few things the sandbox takes away.
(function () {
  const send = (type, more) => parent.postMessage({ studio: type, frame: window.name, ...more }, '*');
  const str = (v) => { try { return v instanceof Error ? v.message : typeof v === 'string' ? v : JSON.stringify(v); } catch { return String(v); } };

  // storage throws in a sandboxed frame; pages that keep a small preference still work, until a reload
  for (const name of ['localStorage', 'sessionStorage']) {
    try { window[name].length; } catch {
      const m = new Map();
      Object.defineProperty(window, name, { configurable: true, value: {
        getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null), setItem: (k, v) => { m.set(String(k), String(v)); },
        removeItem: (k) => { m.delete(String(k)); }, clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } } });
    }
  }

  let errors = 0;
  const problem = (message, at) => { if (errors++ < 20) send('error', { message: String(message).slice(0, 600), at }); };
  addEventListener('error', (e) => {
    if (e.target && e.target !== window && e.target.tagName) {
      const url = e.target.currentSrc || e.target.src || e.target.href || '';
      return send('missing', { what: e.target.tagName.toLowerCase(), url: String(url).slice(0, 300) });
    }
    if (/^ResizeObserver loop/.test(e.message)) return;       // a notice of the browser, not a mistake
    const names = [...(e.error?.stack || '').matchAll(/^\s*(?:at (?:new )?)?([A-Z]\w+)(?: \(|@)/gm)].map((m) => m[1]);
    // WebKit tells no more than "Script error." about some scripts
    problem((e.message === 'Script error.' && window.__loop) || e.message, names.find((n) => !/^(Array|Object|Map|Set|Function|Promise|String|Number|DataChart|Error|TypeError|ReferenceError|DraftPart)$/.test(n)));
  }, true);
  let refused = 0;
  addEventListener('securitypolicyviolation', (e) => { const to = String(e.blockedURI || ''); if (/^connect/.test(e.effectiveDirective)) refused = performance.now(); if (/^(connect|frame|child|worker|form)/.test(e.effectiveDirective) || (/^https?:/.test(to) && /^script/.test(e.effectiveDirective))) send('blocked', { url: to.slice(0, 200) }); });
  addEventListener('unhandledrejection', (e) => (/load failed|failed to fetch|networkerror/i.test(str(e.reason)) && performance.now() - refused < 2000 && refused) || problem('Unhandled promise rejection: ' + str(e.reason)));
  for (const level of ['log', 'info', 'warn', 'error']) {
    const real = console[level].bind(console);
    console[level] = (...a) => { real(...a); send('console', { level, text: a.map(str).join(' ').slice(0, 1000) }); };
  }

  addEventListener('load', () => {
    send('ready');
    setTimeout(() => {
      const root = document.getElementById('root');
      if (root && !root.childElementCount && !root.textContent.trim() && !errors) problem('The page rendered nothing.');
      const over = document.documentElement.scrollWidth - innerWidth;
      send('size', { over: over > 2 ? over : 0, height: document.documentElement.scrollHeight });
    }, 900);
  });

  // links out open in the browser, not inside the preview
  addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href]');
    if (!a || e.defaultPrevented) return;
    const raw = a.getAttribute('href');
    if (raw.startsWith('#')) return;
    if (/^(https?:|mailto:|tel:)/i.test(a.href) && !a.href.startsWith('blob:')) { e.preventDefault(); if (/^https?:/i.test(raw)) send('link', { url: a.href }); }
    else e.preventDefault();
  });

  if (window.__studioApp) window.print = () => send('print');

  // Zoomed in, two fingers move the whole page about: the studio does the moving. A list or table with
  // a scroll of its own keeps it. In a browser a pinch arrives here too, as a wheel with ctrl held; the
  // Mac app sees pinches itself.
  const inner = (e) => {
    const across = Math.abs(e.deltaX) > Math.abs(e.deltaY), d = across ? e.deltaX : e.deltaY;
    for (let n = e.target; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      const [at, size, all] = across ? [n.scrollLeft, n.clientWidth, n.scrollWidth] : [n.scrollTop, n.clientHeight, n.scrollHeight];
      if (all > size + 1 && /auto|scroll/.test(getComputedStyle(n)[across ? 'overflowX' : 'overflowY']) && (d < 0 ? at > 0 : at + size < all - 1)) return true;
    }
    return false;
  };
  let zoomed = false;
  const wheel = (e) => {
    if (e.ctrlKey) { if (!window.__studioApp) { e.preventDefault(); send('pinch', { deltaY: e.deltaY, x: e.clientX, y: e.clientY }); } }
    else if (zoomed && !inner(e)) { e.preventDefault(); const line = e.deltaMode ? 16 : 1; send('pan', { x: e.deltaX * line, y: e.deltaY * line }); }
  };
  if (!window.__studioApp) addEventListener('wheel', wheel, { passive: false });

  // Changing the page by hand: point to outline, click to choose, double-click text to type over it.
  // The studio does the changing, in the source; this only says what was meant (data-s: see edit.js).
  // Dragging moves a part to the place the line shows; with ⌥ held it moves it freely. The handles
  // change its size. asking: the model is at work, so parts can be chosen and asked about, no more.
  let picking = false, asking = false, hover, chosen, tag, line, it = null, typing = null, drag = null, spot = '';
  const owner = (el) => {
    for (let n = el; n; n = n.parentElement) {
      const key = Object.keys(n).find((k) => k.startsWith('__reactFiber$'));
      for (let f = key && n[key]; f; f = f.return) {
        const name = typeof f.type === 'function' && f.type.name;
        if (name && !/^(DataChart|DataTotal|DataFilter|DraftPart|Photo)$/.test(name) && !window.__parts?.includes(name)) return name;
      }
    }
    return '';
  };
  const part = (el) => el?.closest?.('[data-s]');
  const twins = (el) => [...document.querySelectorAll(`[data-s="${el.dataset.s}"]`)];
  const words = (el) => [...el.childNodes].filter((n) => n.nodeType === 3 && n.data.trim());
  const place = (box, el) => { const r = el.getBoundingClientRect(); Object.assign(box.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' }); };
  const follow = () => { if (!picking) return; if (it && !it.isConnected) it = null; if (it && !typing) place(chosen, it); else chosen.style.display = 'none';
    const r = it?.getBoundingClientRect();
    // a part that reaches past the view keeps its handles in reach
    if (r) for (const h of chosen.querySelectorAll('[data-h]')) { if (h.dataset.h !== 's') h.style.right = Math.max(-7, r.right - innerWidth + 2) + 'px'; if (h.dataset.h !== 'e') h.style.bottom = Math.max(-7, r.bottom - innerHeight + 2) + 'px'; }
    // the studio keeps its panel beside the chosen part
    const now = r && !drag?.on ? [r.left, r.top, r.width, r.height].map(Math.round).join(' ') : '';
    if (now !== spot) { spot = now; send('spot', now ? { x: r.left, y: r.top, w: r.width, h: r.height } : { none: true }); }
    requestAnimationFrame(follow); };
  /** The entry of a drawn list that a part belongs to: its element, and which child of its parent it is. */
  const entry = (el) => { const n = twins(el).length; if (n < 2) return null; let top = el; for (let p = el.parentElement; p?.dataset?.s && twins(p).length === n; p = p.parentElement) top = p; return { s: +top.dataset.s, k: [...top.parentElement.children].indexOf(top) + 1, n }; };
  const choose = (el, quiet) => {
    it = el; hover.style.display = 'none';
    if (!el) { if (!quiet) send('picked', { none: true }); return; }
    const s = getComputedStyle(el), cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean) : [];
    tag.textContent = owner(el) || el.tagName.toLowerCase(); handles(el);
    send('picked', { quiet, component: owner(el), tag: el.tagName.toLowerCase(), classes: cls.slice(0, 4), text: (el.dataset.chart ? 'chart' : el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 140),
      s: +el.dataset.s, nth: twins(el).indexOf(el), of: twins(el).length, words: words(el).length > 0 || typing?.on === el, chart: el.dataset.chart, src: el.tagName === 'IMG' ? el.getAttribute('src') : undefined, up: !!part(el.parentElement), entry: entry(el),
      style: { fontSize: parseFloat(s.fontSize), bold: +s.fontWeight >= 600, color: s.color, background: s.backgroundColor, textAlign: s.textAlign } });
  };
  const move = (e) => { const el = part(e.target); if (typing) return; if (el && el !== it) { place(hover, el); hover.firstChild.textContent = owner(el) || el.tagName.toLowerCase(); } else hover.style.display = 'none'; };
  // the keys are for the chosen part now. A frame cannot always take the focus itself: then the studio gives it
  const focus = () => { window.focus(); if (!document.hasFocus()) send('focus'); };
  const pick = (e) => { if (typing?.el.contains(e.target)) return; e.preventDefault(); e.stopImmediatePropagation(); if (chosen.contains(e.target) || performance.now() - dropped < 300) return; finish(true); focus(); choose(part(e.target)); };
  const again = (e) => { if (typing?.el.contains(e.target)) return; e.preventDefault(); e.stopImmediatePropagation(); if (asking) return; const el = part(e.target); if (el) type(el, e.clientX, e.clientY); };
  const block = (e) => { if (typing?.el.contains(e.target)) return; e.preventDefault(); e.stopImmediatePropagation(); };

  /** Type over one piece of text. Enter or a click elsewhere keeps it, Escape does not. */
  function type(el, x, y) {
    if (asking) return;
    const list = words(el); if (!list.length) return send('notext');
    const at = x === undefined ? null : document.caretRangeFromPoint?.(x, y)?.startContainer, node = list.includes(at) ? at : list[0];
    const was = node.data.replace(/\s+/g, ' ').trim(), same = twins(el).flatMap(words).filter((n) => n.data.replace(/\s+/g, ' ').trim() === was);
    const field = document.createElement('span'); field.contentEditable = 'plaintext-only';
    field.style.cssText = 'outline:2px solid #e5482d;outline-offset:3px;border-radius:1px;cursor:text;min-width:1ch;display:inline-block;white-space:pre-wrap;user-select:text;-webkit-user-select:text';
    node.replaceWith(field); field.textContent = was; typing = { id: Math.random(), on: el, el: field, node, was, s: +el.dataset.s, nth: same.indexOf(node), of: same.length };
    // every letter is told at once: the studio may close or change this page before the typing is finished
    field.addEventListener('input', () => { const { id, s, was, nth, of } = typing || {}; if (id) send('typing', { id, s, was, now: field.textContent.replace(/\s+/g, ' ').trim(), nth, of }); });
    choose(el, true); hover.style.display = 'none';
    focus(); field.focus(); getSelection().selectAllChildren(field);
  }
  function finish(keep) {
    if (!typing) return;
    const { id, el, node, was, s, nth, of } = typing, now = el.textContent.replace(/\s+/g, ' ').trim(); typing = null;
    el.replaceWith(node);
    if (!keep || now === was || !now) send('typing', { none: true });
    if (!keep || now === was) return;
    if (!now) return send('empty');
    node.data = node.data.replace(node.data.trim(), () => now);      // seen at once; the page is drawn again from its source
    send('typed', { id, s, was, now, nth, of });
  }
  const keys = (e) => {
    if (typing) { e.stopImmediatePropagation(); if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } return; }
    if (e.isComposing || e.keyCode === 229 || e.key === 'Dead') return;       // a letter in the making
    const meta = e.metaKey || e.ctrlKey;
    if (e.key === 'Escape' && drag) { e.preventDefault(); return drop(false); }
    if (e.key === 'Escape') { e.preventDefault(); if (it) choose(null); else { stop(); send('unpick'); } }
    // letters go to the panel beside the part: what is typed there is asked of the model
    else if (it && !meta && !e.altKey && e.key.length === 1) { e.preventDefault(); send('key', { key: 'write', letter: e.key }); }
    else if (asking) { if (it && e.key === 'Enter') { e.preventDefault(); send('key', { key: 'write', letter: '' }); } }
    else if (it && !e.altKey && !meta && /^Arrow/.test(e.key)) { e.preventDefault(); nudge(it, e); }
    else if (it && e.key === 'Enter') { e.preventDefault(); type(it); }
    else if (it && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); send('key', { key: 'delete' }); }
    else if (it && meta && e.key.toLowerCase() === 'd') { e.preventDefault(); send('key', { key: 'duplicate' }); }
    else if (it && e.altKey && /^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); send('key', { key: e.key === 'ArrowUp' ? 'up' : 'down' }); }
    else if (meta && e.key.toLowerCase() === 'z') { e.preventDefault(); send('key', { key: e.shiftKey ? 'redo' : 'undo' }); }
  };

  // ---- moving and sizing with the mouse
  let dropped = -1e4;
  const alike = (el) => { const l = twins(el); return l.length ? l : [el]; };
  const shift = (el) => { const v = getComputedStyle(el).translate; return !v || v === 'none' ? [0, 0] : [parseFloat(v) || 0, parseFloat(v.split(' ')[1]) || 0]; };
  const placed = (el) => /absolute|fixed/.test(getComputedStyle(el).position);
  /** Which handles a part has: right, below and the corner. The left and top edges are held by the page's own layout. */
  function handles(el) {
    const cs = getComputedStyle(el), flat = cs.display === 'inline', chart = !!el.dataset.chart;
    for (const h of chosen.querySelectorAll('[data-h]')) h.style.display = asking || (flat && h.dataset.h !== 'se') || (chart && h.dataset.h !== 's') ? 'none' : 'block';
  }
  /** Keep a look that was tried out on the page: the studio writes it into the source. */
  const sized = (el, style, more) => send('sized', { s: +el.dataset.s, style, ...more });
  function nudge(el, e) {
    const [x, y] = shift(el), n = e.shiftKey ? 10 : 1, d = { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] }[e.key];
    const to = `${x + d[0]}px ${y + d[1]}px`; for (const t of alike(el)) t.style.translate = to;
    send('nudge', { s: +el.dataset.s, translate: to });       // the studio gathers them
  }
  function down(e) {
    if (typing?.el.contains(e.target)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    drop(false); if (e.button || asking) return;       // one that never heard of its end is over
    const h = e.target.dataset?.h; if (typing && !h) finish(true);
    const el = h ? it : it?.contains(e.target) ? it : part(e.target); if (!el) return;
    drag = { h, el, x: e.clientX, y: e.clientY, css: alike(el).map((t) => [t, t.getAttribute('style')]) };
  }
  function begin(e) {
    const { el, h } = drag; drag.on = true; send('hold'); if (el !== it) choose(el); hover.style.display = 'none'; focus();
    const cs = getComputedStyle(el), r = el.getBoundingClientRect(); document.documentElement.style.cursor = h ? { e: 'ew-resize', s: 'ns-resize', se: 'nwse-resize' }[h] : 'grabbing';
    Object.assign(drag, { r, from: shift(el), free: !h && (e.altKey || placed(el)), size: parseFloat(cs.fontSize), text: words(el).length > 0, pic: /^(?:img|svg|video|canvas)$/i.test(el.tagName), row: /flex/.test(getComputedStyle(el.parentElement).display) && !/column/.test(getComputedStyle(el.parentElement).flexDirection), pad: cs.boxSizing === 'content-box' ? [parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth), parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth)] : [0, 0], w: r.width, style: {} });
  }
  const put = (style) => { Object.assign(drag.style, style); for (const t of alike(drag.el)) Object.assign(t.style, style); };
  function resize(e) {
    const { el, h, r, text, pic, pad } = drag, dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (el.dataset.chart) { drag.height = Math.round(Math.max(120, Math.min(900, +el.dataset.chart.split(' ')[1] + dy))); for (const d of el.children) if (d.querySelector?.('canvas')) { if (!drag.css.some(([t]) => t === d)) drag.css.push([d, d.getAttribute('style')]); d.style.height = drag.height + 'px'; } return; }
    // the corner of words makes them larger, as in every drawing program; their box follows
    if (text && h === 'se') return put({ fontSize: Math.round(Math.max(8, Math.min(260, drag.size * Math.max(0.2, 1 + (dx + dy) / (r.width + r.height)))) * 10) / 10 + 'px' });
    if (h !== 's') {
      // a centred part grows to both sides: go by where its edge really is
      drag.w = Math.max(24, drag.w + (e.clientX - (drag.x - r.right) - el.getBoundingClientRect().right)); const w = Math.round(drag.w - pad[0]);
      put({ width: w + 'px', maxWidth: '100%', ...(drag.row ? { flex: '0 0 auto' } : {}) });
    }
    if (h !== 'e') { const free = !pic || h === 's' || e.shiftKey; put(free ? { [pic ? 'height' : 'minHeight']: Math.round(Math.max(12, r.height + dy - pad[1])) + 'px' } : { height: 'auto', aspectRatio: `${Math.round(r.width)} / ${Math.round(r.height)}` }); }
  }
  /** Where the part would go: beside its neighbours, or beside what is under the mouse elsewhere. */
  function over(e) {
    const { el } = drag, home = el.parentElement; el.style.pointerEvents = 'none'; let t = part(document.elementFromPoint(e.clientX, e.clientY));
    const own = entry(el), kin = own && own.s === +el.dataset.s;       // an entry of a list stays in its list
    if (!t || t === home || t.contains(el) || (kin && !home.contains(t))) t = [...home.children].filter((c) => c !== el && c.dataset.s && c.getClientRects().length).sort((a, b) => far(a, e) - far(b, e))[0];
    else if (home.contains(t)) while (t.parentElement !== home) t = t.parentElement;
    if (!t?.dataset?.s || t === el) return aim(null);
    const a = t.getBoundingClientRect(), near = [t.previousElementSibling, t.nextElementSibling].filter((x) => x && x !== el && x.getClientRects().length).map((x) => x.getBoundingClientRect());
    // side by side or one below the other: as the neighbours stand
    const across = near.length ? near.some((n) => Math.min(n.bottom, a.bottom) - Math.max(n.top, a.top) > Math.min(n.height, a.height) / 2) : t.parentElement === home && Math.min(drag.r.bottom, a.bottom) - Math.max(drag.r.top, a.top) > Math.min(drag.r.height, a.height) / 2;
    aim(t, across, (across ? e.clientX > a.left + a.width / 2 : e.clientY > a.top + a.height / 2) ? 'after' : 'before');
  }
  const far = (el, e) => { const r = el.getBoundingClientRect(); return Math.hypot(Math.max(r.left - e.clientX, 0, e.clientX - r.right), Math.max(r.top - e.clientY, 0, e.clientY - r.bottom)); };
  const say = (el) => ({ s: +el.dataset.s, section: owner(el), nth: twins(el).indexOf(el), of: twins(el).length });
  function aim(t, across, side) {
    if (!t) { drag.to = null; line.style.display = 'none'; return; }
    if (drag.to?.el === t && drag.to.side === side) return;
    drag.to = { el: t, side, id: Math.random(), can: null };
    const a = t.getBoundingClientRect(), at = side === 'after';
    Object.assign(line.style, { display: 'block', background: 'transparent', ...(across ? { left: (at ? a.right + 3 : a.left - 6) + 'px', top: a.top + 'px', width: '3px', height: a.height + 'px' } : { left: a.left + 'px', top: (at ? a.bottom + 3 : a.top - 6) + 'px', width: a.width + 'px', height: '3px' }) });
    // the studio looks in the source whether it can go there; until then no line is shown
    send('over', { ...say(drag.el), to: say(t), side, id: drag.to.id });
  }
  function dragging(e) {
    if (!drag) return move(e);
    e.preventDefault();
    if (!drag.on) { if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return; begin(e); }
    if (drag.h) return resize(e);
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y, to = `${Math.round(drag.from[0] + dx)}px ${Math.round(drag.from[1] + dy)}px`;
    if (drag.free) return put({ translate: to });
    Object.assign(drag.el.style, { translate: to, opacity: 0.65, zIndex: 2147483000, transition: 'none' }); if (getComputedStyle(drag.el).position === 'static') drag.el.style.position = 'relative';
    if (e.clientY < 30) scrollBy({ top: -12, behavior: 'instant' }); else if (e.clientY > innerHeight - 30) scrollBy({ top: 12, behavior: 'instant' });
    over(e);
  }
  /** Let go: what the page shows now is written into its source, or put back. */
  function drop(keep) {
    const d = drag; drag = null; if (!d) return; line.style.display = 'none'; document.documentElement.style.cursor = 'default';
    if (!d.on) return;
    dropped = performance.now(); const back = () => { for (const [t, css] of d.css) css === null ? t.removeAttribute('style') : t.setAttribute('style', css); };
    if (d.h || d.free) { if (!keep) back(); else if (d.height) sized(d.el, {}, { height: String(d.height) }); else if (Object.keys(d.style).length) sized(d.el, d.style); return; }
    // not answered yet, after a quick throw: the studio decides when it arrives
    back(); if (keep && d.to && d.to.can !== false) send('dropped', { ...say(d.el), to: say(d.to.el), side: d.to.side }); else if (keep) send('nowhere', { why: d.to?.why });
  }
  const up = (e) => { if (typing?.el.contains(e.target)) return; e.preventDefault(); e.stopImmediatePropagation(); drop(true); };
  const HEAR = [['pointermove', dragging], ['click', pick], ['dblclick', again], ['keydown', keys], ['mousedown', block], ['pointerdown', down], ['pointerup', up], ['pointercancel', () => drop(false)], ['dragstart', block], ['mouseup', block], ['submit', block]];
  function stop() {
    if (!picking) return;
    drop(false); finish(true); picking = false; it = null; spot = ''; hover.remove(); chosen.remove(); line.remove(); document.documentElement.style.cursor = '';
    for (const [n, f] of HEAR) removeEventListener(n, f, true);
  }
  function start() {
    if (picking) return;
    picking = true;
    const box = (css) => { const d = document.createElement('div'), l = document.createElement('span'); d.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border-radius:2px;display:none;box-sizing:border-box;' + css; l.style.cssText = 'position:absolute;left:-2px;top:-22px;background:#e5482d;color:#fff;font:600 11px/20px -apple-system,system-ui,sans-serif;padding:0 7px;border-radius:3px;white-space:nowrap;letter-spacing:0;text-transform:none'; d.append(l); document.documentElement.append(d); return d; };
    hover = box('outline:1px solid #e5482d;background:rgba(229,72,45,.06)'); chosen = box('outline:2px solid #e5482d'); tag = chosen.firstChild; line = box('background:#e5482d;border-radius:2px'); line.firstChild.remove();
    for (const [h, css] of [['e', 'right:-6px;top:50%;margin-top:-9px;width:9px;height:18px;cursor:ew-resize'], ['s', 'bottom:-6px;left:50%;margin-left:-9px;width:18px;height:9px;cursor:ns-resize'], ['se', 'right:-7px;bottom:-7px;width:12px;height:12px;cursor:nwse-resize']]) { const n = document.createElement('i'); n.dataset.h = h; n.style.cssText = 'position:absolute;pointer-events:auto;background:#fff;border:2px solid #e5482d;border-radius:3px;box-sizing:border-box;' + css; chosen.append(n); }
    document.documentElement.style.cursor = 'default';
    for (const [n, f] of HEAR) addEventListener(n, f, true);
    follow();
  }
  /** Show where something changed: scroll there and light it up for a moment. */
  function flash(name) {
    const el = [...document.querySelectorAll('[data-s]')].find((x) => owner(x) === name && x.getClientRects().length);
    if (!el) return;
    const r = el.getBoundingClientRect(), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (r.top < 0 || r.top > innerHeight * 0.7) scrollBy({ top: r.top - innerHeight * 0.15, behavior: still ? 'instant' : 'smooth' });
    const lit = document.createElement('div'); lit.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;border-radius:4px;box-shadow:0 0 0 3px #e5482d;transition:opacity .5s';
    document.documentElement.append(lit);
    const end = performance.now() + 1500, go = () => { place(lit, el); if (performance.now() > end) lit.style.opacity = 0; performance.now() < end + 500 && el.isConnected ? requestAnimationFrame(go) : lit.remove(); }; go();
  }

  addEventListener('message', (e) => {
    if (e.source !== parent) return;
    if (e.data?.studio === 'pick') { if (e.data.on && !!e.data.asking !== asking) { drop(false); finish(true); } asking = !!e.data.asking; e.data.on ? start() : stop(); if (it) handles(it); }
    if (e.data?.studio === 'can' && drag?.to?.id === e.data.id) { drag.to.can = e.data.ok; drag.to.why = e.data.why; line.style.background = e.data.ok ? '#e5482d' : 'repeating-linear-gradient(135deg,#9aa3ad 0 4px,transparent 4px 8px)'; }
    if (e.data?.studio === 'choose' && picking) { const all = document.querySelectorAll(`[data-s="${+e.data.s}"]`); choose(all[e.data.nth] || all[0] || null, true); }
    if (e.data?.studio === 'wider' && it) { const up = part(it.parentElement); if (up) choose(up); }
    if (e.data?.studio === 'type' && it) type(it);
    if (/^(undo|redo)$/.test(e.data?.studio)) picking && !typing ? send('key', { key: e.data.studio }) : document.execCommand(e.data.studio);
    if (e.data?.studio === 'flash') flash(e.data.name);
    if (e.data?.studio === 'scroll') scrollTo(0, e.data.y);
    if (e.data?.studio === 'zoomed' && e.data.on !== zoomed) {
      zoomed = e.data.on;
      // listening costs the page its smooth scrolling, so in the app only while it is needed
      if (window.__studioApp) (zoomed ? addEventListener : removeEventListener)('wheel', wheel, { passive: false });
    }
    if (e.data?.studio === 'scrollBy') scrollBy({ top: e.data.y, behavior: 'instant' });
    if (e.data?.studio === 'vars') for (const [k, v] of Object.entries(e.data.vars)) document.documentElement.style.setProperty(k, v);
  });
  addEventListener('scroll', () => send('scroll', { y: scrollY }), { passive: true });
})();
