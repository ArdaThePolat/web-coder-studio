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
    const names = [...(e.error?.stack || '').matchAll(/^\s*(?:at (?:new )?)?([A-Z]\w+)(?: \(|@)/gm)].map((m) => m[1]);
    problem(e.message, names.find((n) => !/^(Array|Object|Map|Set|Function|Promise|String|Number|DataChart|Error|TypeError|ReferenceError|DraftPart)$/.test(n)));
  }, true);
  addEventListener('unhandledrejection', (e) => problem('Unhandled promise rejection: ' + str(e.reason)));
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
    if (!a || picking || e.defaultPrevented) return;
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

  // point at something: outline it, and say which React component drew it
  let picking = false, box;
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
  const move = (e) => {
    const r = e.target.getBoundingClientRect();
    Object.assign(box.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    box.dataset.name = owner(e.target);
    box.firstChild.textContent = owner(e.target) || e.target.tagName.toLowerCase();
  };
  const pick = (e) => {
    e.preventDefault(); e.stopImmediatePropagation();
    const el = e.target, cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean) : [];
    send('picked', { component: owner(el), tag: el.tagName.toLowerCase(), classes: cls.slice(0, 4), text: (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 140) });
    stop();
  };
  const esc = (e) => { if (e.key === 'Escape') { stop(); send('unpick'); } };
  const block = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  function stop() {
    if (!picking) return;
    picking = false; box.remove(); document.documentElement.style.cursor = '';
    removeEventListener('mousemove', move, true); removeEventListener('click', pick, true); removeEventListener('keydown', esc, true);
    removeEventListener('mousedown', block, true); removeEventListener('pointerdown', block, true);
  }
  function start() {
    if (picking) return;
    picking = true;
    box = document.createElement('div');
    box.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;outline:2px solid #e5482d;background:rgba(229,72,45,.08);border-radius:2px';
    const tag = document.createElement('span');
    tag.style.cssText = 'position:absolute;left:-2px;top:-22px;background:#e5482d;color:#fff;font:600 11px/20px -apple-system,system-ui,sans-serif;padding:0 7px;border-radius:3px;white-space:nowrap';
    box.append(tag); document.documentElement.append(box); document.documentElement.style.cursor = 'crosshair';
    addEventListener('mousemove', move, true); addEventListener('click', pick, true); addEventListener('keydown', esc, true);
    addEventListener('mousedown', block, true); addEventListener('pointerdown', block, true);
  }

  addEventListener('message', (e) => {
    if (e.source !== parent) return;
    if (e.data?.studio === 'pick') e.data.on ? start() : stop();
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
