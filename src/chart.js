// One chart in plain SVG: past numbers, the forecast, its range, and unusual points.

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, text) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
};

function niceTicks(low, high, count = 5) {
  if (high === low) { high = low + 1; }
  const raw = (high - low) / count, power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * power).find(s => s >= raw);
  const ticks = [];
  for (let v = Math.floor(low / step) * step; v <= high + step * 0.999; v += step) ticks.push(Math.round(v / step) * step);
  return ticks;
}

export function drawChart(host, data) {
  const draw = () => paint(host, data, Math.max(280, Math.round(host.clientWidth || 720)));
  draw();
  // Redraw at the new width when the page is resized or a phone is turned, so the text stays readable.
  host.chartWatcher?.disconnect();
  let width = host.clientWidth;
  host.chartWatcher = new ResizeObserver(() => { if (Math.abs(host.clientWidth - width) > 4) { width = host.clientWidth; draw(); } });
  host.chartWatcher.observe(host);
}

function paint(host, { labels, values, ahead, forecast, unusual, marked = [], format, title, season = 12 }, W) {
  // Enough of the past to see the pattern, not so much that the forecast shrinks to a speck.
  const MOST = Math.min(160, Math.max(24, 3 * season, 6 * forecast.length));
  const from = Math.max(0, values.length - MOST);
  const past = values.slice(from).map((v, i) => ({ label: labels[from + i], value: v, index: from + i }));
  const points = [...past, ...forecast.map((f, i) => ({ label: ahead[i], forecast: f.value, low: f.low, high: f.high }))];
  const numbers = points.flatMap(p => [p.value, p.forecast, p.low, p.high]).filter(v => v !== null && v !== undefined);
  let low = Math.min(...numbers), high = Math.max(...numbers);
  if (low >= 0 && low < high * 0.6) low = 0;
  const ticks = niceTicks(low, high);
  low = ticks[0]; high = ticks.at(-1);

  const H = W < 480 ? 230 : 300, left = 8 + Math.max(...ticks.map(t => format(t).length)) * 7, right = 12, top = 12, bottom = 28;
  const x = i => left + (points.length === 1 ? 0.5 : i / (points.length - 1)) * (W - left - right);
  const y = v => top + (1 - (v - low) / (high - low)) * (H - top - bottom);
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': `${title}. The table below has the forecast numbers.` });

  for (const t of ticks) {
    root.append(svg('line', { x1: left, x2: W - right, y1: y(t), y2: y(t), stroke: 'var(--hair)', 'stroke-width': 1 }));
    root.append(svg('text', { x: left - 6, y: y(t) + 4, 'text-anchor': 'end' }, format(t)));
  }
  root.append(svg('line', { x1: left, x2: W - right, y1: y(low), y2: y(low), stroke: 'var(--rule)', 'stroke-width': 1.5 }));
  const every = Math.ceil(points.length / Math.max(2, Math.floor((W - left) / 110)));
  for (let i = 0; i < points.length; i += every) {
    if (x(i) > W - right - 34) continue;
    root.append(svg('text', { x: x(i), y: H - 8, 'text-anchor': i === 0 ? 'start' : 'middle' }, points[i].label));
  }

  const firstAhead = past.length;
  // Marked dates stand behind everything else.
  const step = points.length > 1 ? x(1) - x(0) : 8;
  for (const i of marked) if (i >= from && i - from < points.length) root.append(svg('rect', { x: x(i - from) - Math.max(2, step / 2), y: top, width: Math.max(4, step), height: H - bottom - top, fill: 'var(--lane)' }));
  if (forecast.length && forecast[0].low !== null) {
    const upper = forecast.map((f, i) => `${x(firstAhead + i)},${y(f.high)}`);
    const lower = forecast.map((f, i) => `${x(firstAhead + i)},${y(f.low)}`).reverse();
    if (forecast.length === 1) root.append(svg('line', { x1: x(firstAhead), x2: x(firstAhead), y1: y(forecast[0].high), y2: y(forecast[0].low), stroke: 'var(--turf-soft)', 'stroke-width': 10, 'stroke-linecap': 'round' }));
    else root.append(svg('polygon', { points: [...upper, ...lower].join(' '), fill: 'var(--turf-soft)' }));
  }
  // The past, broken where numbers are missing.
  let d = '', pen = false;
  past.forEach((p, i) => {
    if (p.value === null) { pen = false; return; }
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`;
    pen = true;
  });
  root.append(svg('path', { d, fill: 'none', stroke: 'var(--ink)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  past.forEach((p, i) => { // a lone number between two missing ones would not show as a line
    if (p.value !== null && (past[i - 1]?.value ?? null) === null && (past[i + 1]?.value ?? null) === null) root.append(svg('circle', { cx: x(i), cy: y(p.value), r: 2.5, fill: 'var(--ink)' }));
  });
  const lastSeen = past.findLast(p => p.value !== null);
  const lead = lastSeen ? `M${x(past.indexOf(lastSeen)).toFixed(1)},${y(lastSeen.value).toFixed(1)}` : '';
  root.append(svg('path', { d: lead + forecast.map((f, i) => `${lead || i ? 'L' : 'M'}${x(firstAhead + i).toFixed(1)},${y(f.value).toFixed(1)}`).join(''), fill: 'none', stroke: 'var(--turf)', 'stroke-width': 3, 'stroke-linejoin': 'round' }));
  if (forecast.length === 1) root.append(svg('circle', { cx: x(firstAhead), cy: y(forecast[0].value), r: 4, fill: 'var(--turf)', stroke: 'var(--paper)', 'stroke-width': 2 }));
  for (const u of unusual) if (u.index >= from) root.append(svg('circle', { cx: x(u.index - from), cy: y(u.value), r: 5.5, fill: 'var(--paper)', stroke: 'var(--post)', 'stroke-width': 2 }));

  // hover and touch: a line and a small box with the numbers
  const cross = svg('line', { y1: top, y2: H - bottom, stroke: 'var(--edge)', 'stroke-width': 1, visibility: 'hidden' });
  const dot = svg('circle', { r: 4, fill: 'var(--turf)', stroke: 'var(--paper)', 'stroke-width': 2, visibility: 'hidden' });
  root.append(cross, dot);
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.hidden = true;
  const odd = new Set(unusual.map(u => u.index));
  const show = event => {
    const box = root.getBoundingClientRect();
    const px = ((event.clientX - box.left) / box.width) * W;
    const i = Math.max(0, Math.min(points.length - 1, Math.round(((px - left) / (W - left - right)) * (points.length - 1))));
    const p = points[i], v = p.value ?? p.forecast;
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    if (v === null || v === undefined) dot.setAttribute('visibility', 'hidden');
    else { dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(v)); dot.setAttribute('visibility', 'visible'); }
    tip.replaceChildren();
    const strong = document.createElement('strong');
    strong.textContent = p.forecast !== undefined ? `${format(p.forecast)} forecast` : p.value === null ? 'No number' : format(p.value);
    tip.append(strong, document.createElement('br'), p.label);
    if (p.forecast !== undefined && p.low !== null) tip.append(document.createElement('br'), `${format(p.low)} to ${format(p.high)}`);
    if (odd.has(p.index)) tip.append(document.createElement('br'), 'Worth a look');
    tip.hidden = false;
    const at = (x(i) / W) * box.width;
    tip.style.top = '4px';
    if (at > box.width / 2) { tip.style.left = ''; tip.style.right = `${box.width - at + 10}px`; } else { tip.style.right = ''; tip.style.left = `${at + 10}px`; }
  };
  const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); };
  root.addEventListener('pointermove', show);
  root.addEventListener('pointerdown', show);
  root.addEventListener('pointerleave', hide);
  host.replaceChildren(root, tip);
  if (from > 0) { const note = document.createElement('p'); note.className = 'quiet'; note.textContent = `The chart shows the last ${MOST} of ${values.length} past numbers.`; host.append(note); }
}
