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
  let picking = false, hover, chosen, tag, it = null, typing = null;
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
  const follow = () => { if (!picking) return; if (it && !it.isConnected) it = null; if (it && !typing) place(chosen, it); else chosen.style.display = 'none'; requestAnimationFrame(follow); };
  const choose = (el, quiet) => {
    it = el; hover.style.display = 'none';
    if (!el) { if (!quiet) send('picked', { none: true }); return; }
    const s = getComputedStyle(el), cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean) : [];
    tag.textContent = owner(el) || el.tagName.toLowerCase();
    send('picked', { quiet, component: owner(el), tag: el.tagName.toLowerCase(), classes: cls.slice(0, 4), text: (el.dataset.chart ? 'chart' : el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 140),
      s: +el.dataset.s, nth: twins(el).indexOf(el), of: twins(el).length, words: words(el).length > 0 || typing?.on === el, chart: el.dataset.chart, src: el.tagName === 'IMG' ? el.getAttribute('src') : undefined, up: !!part(el.parentElement),
      style: { fontSize: parseFloat(s.fontSize), bold: +s.fontWeight >= 600, color: s.color, background: s.backgroundColor, textAlign: s.textAlign } });
  };
  const move = (e) => { const el = part(e.target); if (typing) return; if (el && el !== it) { place(hover, el); hover.firstChild.textContent = owner(el) || el.tagName.toLowerCase(); } else hover.style.display = 'none'; };
  // the keys are for the chosen part now. A frame cannot always take the focus itself: then the studio gives it
  const focus = () => { window.focus(); if (!document.hasFocus()) send('focus'); };
  const pick = (e) => { if (typing?.el.contains(e.target)) return; e.preventDefault(); e.stopImmediatePropagation(); finish(true); focus(); choose(part(e.target)); };
  const again = (e) => { if (typing?.el.contains(e.target)) return; e.preventDefault(); e.stopImmediatePropagation(); const el = part(e.target); if (el) type(el, e.clientX, e.clientY); };
  const block = (e) => { if (typing?.el.contains(e.target)) return; e.preventDefault(); e.stopImmediatePropagation(); };

  /** Type over one piece of text. Enter or a click elsewhere keeps it, Escape does not. */
  function type(el, x, y) {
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
    const meta = e.metaKey || e.ctrlKey;
    if (e.key === 'Escape') { e.preventDefault(); if (it) choose(null); else { stop(); send('unpick'); } }
    else if (it && e.key === 'Enter') { e.preventDefault(); type(it); }
    else if (it && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); send('key', { key: 'delete' }); }
    else if (it && meta && e.key.toLowerCase() === 'd') { e.preventDefault(); send('key', { key: 'duplicate' }); }
    else if (it && e.altKey && /^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); send('key', { key: e.key === 'ArrowUp' ? 'up' : 'down' }); }
    else if (meta && e.key.toLowerCase() === 'z') { e.preventDefault(); send('key', { key: e.shiftKey ? 'redo' : 'undo' }); }
  };
  const HEAR = [['mousemove', move], ['click', pick], ['dblclick', again], ['keydown', keys], ['mousedown', block], ['pointerdown', block], ['pointerup', block], ['mouseup', block], ['submit', block]];
  function stop() {
    if (!picking) return;
    finish(true); picking = false; it = null; hover.remove(); chosen.remove(); document.documentElement.style.cursor = '';
    for (const [n, f] of HEAR) removeEventListener(n, f, true);
  }
  function start() {
    if (picking) return;
    picking = true;
    const box = (css) => { const d = document.createElement('div'), l = document.createElement('span'); d.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border-radius:2px;display:none;box-sizing:border-box;' + css; l.style.cssText = 'position:absolute;left:-2px;top:-22px;background:#e5482d;color:#fff;font:600 11px/20px -apple-system,system-ui,sans-serif;padding:0 7px;border-radius:3px;white-space:nowrap;letter-spacing:0;text-transform:none'; d.append(l); document.documentElement.append(d); return d; };
    hover = box('outline:1px solid #e5482d;background:rgba(229,72,45,.06)'); chosen = box('outline:2px solid #e5482d'); tag = chosen.firstChild;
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
    if (e.data?.studio === 'pick') e.data.on ? start() : stop();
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
