// The track: every method is a runner, and its distance from the winning post is its average miss.
// `standings` works out the places; `drawTrack` shows them.

const NS = 'http://www.w3.org/2000/svg';

/** Who finished where. `at` is the share of the track covered: 1 is the post (no miss at all), 0 the largest miss. */
export function standings(result) {
  const ran = result.methods.filter(m => m.miss !== null && m.tests > 0).sort((a, b) => a.miss - b.miss);
  const longest = Math.max(0, ...ran.map(m => m.miss));
  const runners = ran.map(m => ({ id: m.id, name: m.name, miss: m.miss, at: longest > 0 ? 1 - m.miss / longest : 1, used: m.id === result.chosen, toBeat: m.id === result.reference,
    place: 1 + ran.filter(o => o.miss < m.miss).length }));
  return { runners, out: result.methods.filter(m => !ran.includes(m)).map(m => ({ id: m.id, name: m.name, reason: m.reason, used: m.id === result.chosen })),
    line: runners.find(r => r.toBeat)?.at ?? null };
}

// One racing silk per method: a shape as well as a colour, so they can be told apart without colour.
const SILKS = {
  last: ['#f4f1e4', 'M0 0H10V20H0Z', '#1c1c1c'],
  seasonal: ['#f4f1e4', 'M0 7H20V13H0Z', '#a3201a'],
  average: ['#f4f1e4', 'M7 0H13V20H7Z', '#23457d'],
  ses: ['#e9b93c', 'M0 0H10V10H0ZM10 10H20V20H10Z', '#1c1c1c'],
  trend: ['#23457d', 'M0 20L20 0V8L8 20Z', '#f4f1e4'],
  damped: ['#a3201a', 'M0 14L10 5L20 14V19L10 10L0 19Z', '#f4f1e4'],
  hw_add: ['#5b2d6e', 'M10 3L17 10L10 17L3 10Z', '#e9b93c'],
  hw_mul: ['#12492a', 'M8 0H12V8H20V12H12V20H8V12H0V8H8Z', '#f4f1e4'],
  waves: ['#5a5f66', 'M0 6C4 2 6 2 10 6S16 10 20 6V11C16 15 14 15 10 11S4 7 0 11Z', '#f4f1e4'],
  tsb: ['#7a4a1c', 'M4 4H8V8H4ZM12 4H16V8H12ZM8 11H12V15H8Z', '#f4f1e4'],
};
export function silk(id) {
  const [ground, shape, colour] = SILKS[id] ?? SILKS.last;
  const make = (tag, attrs) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };
  const svg = make('svg', { viewBox: '-1 -1 22 22', class: 'silk', 'aria-hidden': 'true' });
  const clip = make('clipPath', { id: `silk-${id}` });
  clip.append(make('circle', { cx: 10, cy: 10, r: 10 }));
  const body = make('g', { 'clip-path': `url(#silk-${id})` });
  body.append(make('rect', { width: 20, height: 20, fill: ground }), make('path', { d: shape, fill: colour }));
  svg.append(clip, body, make('circle', { cx: 10, cy: 10, r: 10, fill: 'none', stroke: 'var(--ink)', 'stroke-width': 1.5 }));
  return svg;
}

export function drawTrack(result, format) {
  const { runners, out, line } = standings(result);
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
  const list = el('ol', 'track');
  for (const r of runners) {
    const runner = el('span', 'runner', silk(r.id)), run = el('span', 'run', runner);
    run.style.setProperty('--at', `${(100 * r.at).toFixed(2)}%`);
    if (line !== null) { const mark = el('span', 'line'); mark.style.setProperty('--line', `${(100 * line).toFixed(2)}%`); run.append(mark); }
    run.setAttribute('aria-hidden', 'true');
    const note = [r.used && 'used', r.toBeat && 'to beat'].filter(Boolean).join(', ');
    list.append(el('li', r.used ? 'used' : '', el('span', 'who', el('span', 'place', String(r.place)), el('span', '', r.name + (note ? ` (${note})` : ''))), run, el('span', 'miss', format(r.miss))));
  }
  for (const m of out) list.append(el('li', `out${m.used ? ' used' : ''}`, el('span', 'who', el('span', 'place', '–'), el('span', '', m.name + (m.used ? ' (used)' : ''))), el('span', 'why-not', `Did not run: ${m.reason}`)));
  return list;
}
