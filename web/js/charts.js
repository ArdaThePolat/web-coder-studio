// <DataChart>: one React component for the charts a page needs, drawn by Chart.js.
// It runs inside the generated page (after React and Chart.js) and is copied into exports.
// <DataFilter> and <DataTotal>, further down, go with it on pages made from data.
//
//   <DataChart type="bar" data={rows} x="month" y="sales" />
//   type      bar | line | area | pie | donut | scatter | radar
//   data      an array of objects;  x  the label column;  y  a number column, or several
//   stacked, horizontal, height (px), title, prefix ("$"), suffix ("%"), colors (array)
//   split     a text column: one line or bar for each of its values
//   agg       how rows with the same x are combined: sum (default) | mean | count | none
(function () {
  const h = React.createElement;
  // the order keeps neighbours apart for colour-blind readers; the dark steps are for dark surfaces
  const LIGHT = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
  const DARK = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];

  const num = (v) => {
    if (typeof v === 'number') return v;
    if (v == null || v === '') return null;
    const n = parseFloat(String(v).replace(/[^0-9.eE+-]/g, ''));
    return Number.isFinite(n) ? n : null;
  };
  const list = (v) => (v == null ? [] : Array.isArray(v) ? v : String(v).split(',').map((s) => s.trim()));
  const nice = (k) => String(k).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

  function rgb(css) {
    const m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+))?/.exec(css || '');
    return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null;
  }
  function surface(el) {        // the first solid background behind the chart
    for (let n = el; n; n = n.parentElement) {
      const c = rgb(getComputedStyle(n).backgroundColor);
      if (c && c[3] > 0.5) return c;
    }
    return [255, 255, 255, 1];
  }

  function combine(rows, x, ys, agg) {
    const seen = new Map();
    for (const r of rows) {
      const k = String(r[x] ?? '');
      if (!seen.has(k)) seen.set(k, []);
      seen.get(k).push(r);
    }
    if (agg === 'none' || (seen.size === rows.length && agg !== 'count')) return { rows, changed: false };
    const out = [];
    for (const [k, group] of seen) {
      const row = { [x]: k };
      for (const y of ys) {
        const v = group.map((r) => num(r[y])).filter((n) => n !== null);
        const sum = v.reduce((a, b) => a + b, 0);
        row[y] = agg === 'count' ? group.length : agg === 'mean' ? (v.length ? sum / v.length : null) : sum;
      }
      out.push(row);
    }
    return { rows: out, changed: true };
  }

  // generated pages call the same thing by many names
  const NAMES = { data: ['rows', 'list', 'items', 'points', 'series', 'values', 'dataset'], x: ['xKey', 'labelKey', 'nameKey', 'categoryKey', 'category', 'xField', 'keyName', 'groupBy'], y: ['yKey', 'valueKey', 'dataKey', 'metric', 'measure', 'yField', 'value', 'yKeys'] };
  function DataChart(given) {
    const props = { ...given };
    for (const [name, others] of Object.entries(NAMES)) if (props[name] == null) props[name] = others.map((o) => given[o]).find((v) => (name === 'data' ? Array.isArray(v) : typeof v === 'string' || Array.isArray(v)));
    if (Array.isArray(props.data) && typeof props.data[0] === 'number') props.data = props.data.map((value, i) => ({ label: given.labels?.[i] ?? i + 1, value }));
    if (props.colors && !Array.isArray(props.colors) && typeof props.colors === 'object') props.colors = Object.values(props.colors);
    if (props.colors && !list(props.colors).every((c) => CSS.supports('color', c))) props.colors = undefined;
    const { data, title, stacked, horizontal, height = 300, prefix = '', suffix = '', agg = 'sum' } = props;
    const label = Array.isArray(props.label) || typeof props.label === 'string' ? props.label : undefined;
    const type = { column: 'bar', doughnut: 'donut' }[props.type] || props.type || 'bar';
    const box = React.useRef(null);
    const canvas = React.useRef(null);
    const input = Array.isArray(data) ? data.filter((r) => r && typeof r === 'object') : [];
    const keys = Object.keys(input[0] || {});
    const x = keys.includes(props.x) ? props.x : keys.find((k) => num(input[0][k]) === null) || keys[0];
    let ys = list(props.y).filter((k) => keys.includes(k));
    if (!ys.length) ys = keys.filter((k) => k !== x && num(input[0][k]) !== null).slice(0, 1);
    let source = input, how = agg, names = list(label).length === ys.length ? list(label) : [];
    if (keys.includes(props.split) && props.split !== x && ys.length === 1 && !['pie', 'donut', 'scatter'].includes(type)) {
      const y = ys[0], size = new Map(); for (const r of input) { const k = String(r[props.split] ?? ''); size.set(k, (size.get(k) || 0) + (agg === 'count' ? 1 : num(r[y]) || 0)); }
      // eight colours can be told apart: the smallest groups share the last one
      const top = [...size].sort((a, b) => b[1] - a[1]).map(([k]) => k), own = top.length > 8 ? top.slice(0, 7) : top, group = (k) => (own.includes(k) ? k : 'Other');
      source = input.map((r) => ({ [x]: r[x], ['\u0000' + group(String(r[props.split] ?? ''))]: agg === 'count' ? 1 : num(r[y]) }));
      names = (top.length > 8 ? [...own, 'Other'] : own).map((k) => k || 'none'); ys = (top.length > 8 ? [...own, 'Other'] : own).map((k) => '\u0000' + k); if (agg === 'count') how = 'sum';
    }
    const rows = type === 'scatter' ? input : combine(source, x, ys, how).rows;
    const nameOf = (y, i) => names[i] || nice(y);
    const show = (v) => (v == null ? '–' : prefix + Number(v).toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) < 10 ? 2 : 1 }) + suffix);
    const compact = (v) => prefix + (Math.abs(v) >= 10000 ? Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(v) : Number(v).toLocaleString('en-US')) + suffix;

    React.useEffect(() => {
      if (!canvas.current || !rows.length || !window.Chart) return undefined;
      const back = surface(box.current);
      const dark = (back[0] * 299 + back[1] * 587 + back[2] * 114) / 1000 < 128;
      const ground = `rgb(${back.slice(0, 3).join(',')})`;
      const palette = list(props.colors).length ? list(props.colors) : dark ? DARK : LIGHT;
      const color = (i) => palette[i % palette.length];
      const style = getComputedStyle(box.current);
      const ink = rgb(style.color) || [30, 30, 30, 1];
      const tint = (a) => `rgba(${ink.slice(0, 3).join(',')},${a})`;
      const round = type === 'pie' || type === 'donut';
      const line = type === 'line' || type === 'area';
      const wash = (c) => { const p = document.createElement('canvas').getContext('2d'); p.fillStyle = c; return /^#/.test(p.fillStyle) ? p.fillStyle + '22' : p.fillStyle; };

      // bars of one group stay together however wide the chart is
      const slot = (horizontal ? Number(height) || 300 : box.current.clientWidth) / rows.length;
      const snug = Math.max(0.2, Math.min(0.72, ((stacked ? 1 : ys.length) * 44) / slot));

      const datasets = ys.map((y, i) => {
        const base = { label: nameOf(y, i), data: rows.map((r) => (type === 'scatter' ? { x: num(r[x]), y: num(r[y]) } : num(r[y]))) };
        if (round) return { ...base, backgroundColor: rows.map((_, k) => color(k)), borderColor: ground, borderWidth: 2, hoverOffset: 4 };
        if (line) return { ...base, borderColor: color(i), backgroundColor: type === 'area' ? wash(color(i)) : color(i), fill: type === 'area' ? (stacked && i ? '-1' : 'origin') : false, borderWidth: 2, borderJoinStyle: 'round', borderCapStyle: 'round', tension: 0, pointRadius: rows.length <= 12 ? 4 : 0, pointHoverRadius: 5, pointHitRadius: 14, pointBackgroundColor: color(i), pointBorderColor: ground, pointBorderWidth: 2, spanGaps: true };
        if (type === 'scatter') return { ...base, backgroundColor: color(i), borderColor: ground, borderWidth: 1.5, pointRadius: 5, pointHoverRadius: 7, pointHitRadius: 8 };
        if (type === 'radar') return { ...base, borderColor: color(i), backgroundColor: wash(color(i)), borderWidth: 2, pointRadius: 3, pointBackgroundColor: color(i) };
        return { ...base, backgroundColor: color(i), hoverBackgroundColor: color(i), borderRadius: 4, borderSkipped: 'start', maxBarThickness: 40, categoryPercentage: snug, barPercentage: ys.length > 1 && !stacked ? 0.92 : 1, ...(stacked ? { borderColor: ground, borderWidth: horizontal ? { right: 2 } : { top: 2 }, borderRadius: 2 } : {}) };
      });

      const font = { family: style.fontFamily, size: 12 };
      const valueAxis = { stacked: !!stacked, beginAtZero: type !== 'line' && type !== 'scatter', grace: '4%', border: { display: false }, grid: { color: tint(0.12), lineWidth: 1, drawTicks: false }, ticks: { color: tint(0.72), font, padding: 8, maxTicksLimit: 6, callback: (v) => compact(v) } };
      const labelAxis = { stacked: !!stacked, border: { color: tint(0.3) }, grid: { display: false }, ticks: { color: tint(0.8), font, maxRotation: 40, autoSkipPadding: 12 } };
      const scales = round ? {} : type === 'radar'
        ? { r: { beginAtZero: true, grid: { color: tint(0.14) }, angleLines: { color: tint(0.14) }, pointLabels: { color: tint(0.85), font }, ticks: { display: false } } }
        : type === 'scatter'
          ? { x: { ...valueAxis, ticks: { ...valueAxis.ticks, callback: (v) => Number(v).toLocaleString('en-US') }, title: { display: true, text: nice(x), color: tint(0.72), font } }, y: { ...valueAxis, title: { display: ys.length === 1, text: nameOf(ys[0], 0), color: tint(0.72), font } } }
          : horizontal ? { x: valueAxis, y: { ...labelAxis, ticks: { ...labelAxis.ticks, autoSkip: false } } } : { x: labelAxis, y: valueAxis };
      const still = window.__studioStill || matchMedia('(prefers-reduced-motion: reduce)').matches;

      const chart = new Chart(canvas.current, {
        type: round ? (type === 'pie' ? 'pie' : 'doughnut') : line ? 'line' : type,
        data: { labels: rows.map((r) => String(r[x] ?? '')), datasets },
        options: {
          responsive: true, maintainAspectRatio: false, animation: still ? false : { duration: 500 },
          indexAxis: horizontal && type === 'bar' ? 'y' : 'x', cutout: type === 'donut' ? '62%' : undefined, scales,
          interaction: round || type === 'scatter' ? { mode: 'nearest', intersect: true } : { mode: 'index', intersect: false, axis: horizontal ? 'y' : 'x' },
          plugins: {
            legend: { display: round || ys.length > 1, position: 'bottom', labels: { color: tint(0.88), font, usePointStyle: true, pointStyle: 'rectRounded', boxWidth: 10, boxHeight: 10, padding: 14 } },
            tooltip: { backgroundColor: dark ? '#f4f4f4' : '#1b1b1b', titleColor: dark ? '#111' : '#fff', bodyColor: dark ? '#222' : '#eee', titleFont: font, bodyFont: font, padding: 10, cornerRadius: 6, usePointStyle: true, boxPadding: 4,
              callbacks: { label: (c) => {
                if (type === 'scatter') return `${nice(x)} ${Number(c.parsed.x).toLocaleString('en-US')}, ${c.dataset.label} ${show(c.parsed.y)}`;
                const v = round ? c.parsed : type === 'radar' ? c.parsed.r : horizontal ? c.parsed.x : c.parsed.y;
                if (!round) return `${c.dataset.label}: ${show(v)}`;
                const all = c.dataset.data.reduce((a, b) => a + (b || 0), 0);
                return `${c.label}: ${show(v)}${all ? ` (${Math.round((v / all) * 100)}%)` : ''}`;
              } } },
          },
        },
      });
      const fit = () => chart.resize();
      addEventListener('beforeprint', fit); addEventListener('afterprint', fit);
      return () => { removeEventListener('beforeprint', fit); removeEventListener('afterprint', fit); chart.destroy(); };
    }, [JSON.stringify([type, x, ys, stacked, horizontal, prefix, suffix, props.colors, rows.length, rows.slice(0, 500)])]);

    if (!rows.length) return h('p', { style: { opacity: 0.7 } }, 'No data for this chart.');
    const summary = title || `${nice(type)} chart: ${ys.map(nameOf).join(', ')} by ${nice(x)}`;
    const hidden = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' };
    return h('figure', { ref: box, className: props.className, 'data-s': props['data-s'], 'data-chart': `${type} ${height}`, style: { margin: 0, width: '100%', minWidth: 0, position: 'relative', ...props.style } },
      title && h('figcaption', { style: { fontWeight: 600, marginBottom: 10 } }, title),
      h('div', { style: { position: 'relative', height: Number(height) || 300 } }, h('canvas', { ref: canvas, role: 'img', 'aria-label': summary })),
      rows.length <= 60 && h('table', { style: hidden }, h('caption', null, summary),
        h('thead', null, h('tr', null, [nice(x), ...ys.map(nameOf)].map((k) => h('th', { key: k, scope: 'col' }, k)))),
        h('tbody', null, rows.map((r, i) => h('tr', { key: i }, [x, ...ys].map((k) => h('td', { key: k }, String(r[k] ?? ''))))))));
  }

  // Filters shared by everything on the page that shows the data: { region: 'North' }
  const chosen = {}, watchers = new Set();
  const choose = (key, value) => { chosen[key] = value; watchers.forEach((f) => f()); };
  /** The rows that pass the filters in use. */
  function useRows(rows) {
    const [, again] = React.useReducer((n) => n + 1, 0);
    React.useEffect(() => { watchers.add(again); return () => { watchers.delete(again); }; }, []);
    return rows.filter((r) => Object.entries(chosen).every(([k, v]) => v == null || !(k in r) || String(r[k]) === v));
  }

  /** <DataFilter by="region" rows={rows} />: buttons that filter every chart and total on the page. */
  function DataFilter({ by, rows = [], label, className, style }) {
    useRows(rows);
    const options = [...new Set(rows.map((r) => String(r[by])))].slice(0, 14), now = chosen[by] ?? null;
    const button = (value, text) => h('button', { key: text, type: 'button', 'aria-pressed': now === value, onClick: () => choose(by, value), style: { font: 'inherit', fontSize: 14, fontWeight: 600, padding: '7px 14px', borderRadius: 999, cursor: 'pointer', border: '1px solid currentColor', color: 'inherit', background: 'transparent', opacity: now === value ? 1 : 0.62, boxShadow: now === value ? 'inset 0 0 0 1px currentColor' : 'none' } }, text);
    return h('div', { role: 'group', 'aria-label': label || 'Filter by ' + nice(by).toLowerCase(), className, style: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', ...style } }, button(null, 'All'), options.map((o) => button(o, o)));
  }

  /** <DataTotal y="revenue" rows={rows} time="month" />: the total of what is filtered, and how the latest period compares. */
  function DataTotal({ y, rows = [], time, prefix = '', suffix = '', label, className, style }) {
    const list = useRows(rows), add = (l) => (y ? l.reduce((a, r) => a + (num(r[y]) || 0), 0) : l.length);
    const show = (v) => prefix + Math.round(v).toLocaleString('en-US') + suffix;
    const when = time ? [...new Set(rows.map((r) => String(r[time] ?? '')).filter((w) => /^\d{4}/.test(w)))].sort().slice(-2) : [];
    const [before, now] = when.map((w) => add(list.filter((r) => String(r[time]) === w)));
    const percent = when.length === 2 && before ? Math.round(((now - before) / before) * 1000) / 10 : null;
    return h('div', { className, style },
      h('div', { style: { fontSize: 14, opacity: 0.75 } }, label || 'Total ' + nice(y || 'rows').toLowerCase()),
      h('div', { style: { fontSize: 32, fontWeight: 700, lineHeight: 1.2, letterSpacing: '-0.01em' } }, show(add(list))),
      percent !== null && h('div', { style: { fontSize: 14, opacity: 0.85 } }, `${percent > 0 ? '▲ ' : percent < 0 ? '▼ ' : ''}${Math.abs(percent)}% in ${when[1]}, against ${when[0]}`));
  }
  Object.assign(window, { DataChart, DataFilter, DataTotal, useRows });
})();
