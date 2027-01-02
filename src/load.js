// From CSV text to evenly spaced series. Anything that needs a human decision is returned as a question,
// never decided quietly.

import { parseCSV, toNumber, guessDecimal, isEmptyCell, isIndianGrouping } from './csv.js';
import { parseDate, timeOf, dateOrder, isoDay, fromDay, dayNumber, weekday } from './dates.js';

export function readTable(text) {
  const { rows, unclosedQuote } = parseCSV(text);
  return { ...tableFromRows(rows), unclosedQuote };
}

/** A table from rows of cell text, however they were read (a CSV file, pasted cells, a workbook sheet). */
export function tableFromRows(input) {
  const rows = input.map(r => r.map(c => String(c ?? '').trim())).filter(r => r.some(c => c !== ''));
  if (!rows.length) throw new Error('The file is empty.');
  const width = Math.max(...rows.map(r => r.length));
  const looksLikeData = rows[0].some(c => parseDate(c) !== null) && rows[0].some(c => typeof toNumber(c) === 'number' && !Number.isNaN(toNumber(c)));
  const first = looksLikeData ? [] : rows.shift();
  const used = new Set();
  const headers = Array.from({ length: width }, (_, i) => {
    let name = first[i] || `Column ${i + 1}`;
    while (used.has(name)) name += ' (again)';
    used.add(name);
    return name;
  });
  if (!rows.length) throw new Error('The file has a header row but no data under it.');
  return { headers, rows, unclosedQuote: false };
}

// A column of bare years, such as 2019, 2020, 2021. Only a whole column in rising order counts: a sale of 2,019 units is not a year.
const isYear = c => /^(19|20)\d\d$/.test(c);
function onlyYears(cells) {
  const years = cells.filter(c => !isEmptyCell(c));
  return years.length > 2 && years.every(isYear) && new Set(years).size > 2;
}

const column = (table, i) => table.rows.map(r => r[i] ?? '');

/** A first guess at which column is which. The user can change every part of it. */
export function guessColumns(table) {
  const info = table.headers.map((name, i) => {
    const cells = column(table, i).filter(c => !isEmptyCell(c));
    const n = cells.length || 1;
    const decimal = guessDecimal(cells);
    const dates = cells.filter(c => parseDate(c, 'dmy') !== null || parseDate(c, 'mdy') !== null).length / n;
    const numbers = cells.filter(c => !Number.isNaN(toNumber(c, decimal))).length / n;
    return { name, i, filled: cells.length, dates, numbers, distinct: new Set(cells).size };
  });
  const filled = info.filter(c => c.filled);
  const years = info.find(c => c.filled && /year|^fy$/i.test(c.name) && onlyYears(column(table, c.i)));
  const nameIs = (c, re) => (re.test(c.name) ? 1 : 0);
  const date = filled.filter(c => c.dates > 0.8)
    .sort((a, b) => nameIs(b, /date|day|week|month|quarter|period|hour|time/i) - nameIs(a, /date|day|week|month|quarter|period|hour|time/i) || b.dates - a.dates)[0] ?? years;
  const idLike = /^(id|sr\.?|s\.?\s?no\.?|no\.?|invoice.*|bill.*|order.*(id|no).*|pin.*|phone.*)$/i;
  const values = filled.filter(c => c !== date && c.numbers > 0.8 && !idLike.test(c.name.trim()));
  let product = null;
  if (date && date.distinct < date.filled) {
    product = filled.filter(c => c !== date && !values.includes(c) && c.distinct > 1 && c.distinct <= c.filled / 2)
      .sort((a, b) => nameIs(b, /product|item|sku|name|store|shop/i) - nameIs(a, /product|item|sku|name|store|shop/i) || a.i - b.i)[0] ?? null;
  }
  return { date: date?.name ?? null, values: values.map(c => c.name), product: product?.name ?? null };
}

const median = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)]; };

/** All the spacings, from fine to coarse. */
export const SPACINGS = ['hourly', 'daily', 'weekly', 'monthly', 'quarterly', 'yearly'];
/** What a spacing can be added up into. Weeks fall across months, so they go no further. */
export const COARSER = {
  hourly: ['hourly', 'daily', 'weekly', 'monthly', 'quarterly', 'yearly'], daily: ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'], weekly: ['weekly'],
  monthly: ['monthly', 'quarterly', 'yearly'], quarterly: ['quarterly', 'yearly'], yearly: ['yearly'],
};

/**
 * 'hourly', 'daily', 'weekly', 'monthly', 'quarterly' or 'yearly' from the distinct days in the file, or null when none fits.
 * `times` (hours of the day, null where a cell has none) is needed for hourly data only.
 */
export function detectSpacing(days, times = null) {
  // Hourly means every row sits on the hour and most neighbours are one hour apart. Single bills with a time of day are daily data.
  if (times?.length && times.every(t => t !== null && Number.isInteger(t))) {
    const h = [...new Set(days.map((d, i) => d * 24 + times[i]))].sort((a, b) => a - b);
    if (h.length > 24 && median(h.slice(1).map((x, i) => x - h[i])) === 1) return 'hourly';
  }
  const d = [...new Set(days)].sort((a, b) => a - b);
  if (d.length < 2) return null;
  const parts = d.map(fromDay);
  const months = new Set(parts.map(p => p.y * 12 + p.m));
  const step = median(d.slice(1).map((x, i) => x - d[i]));
  if (months.size === d.length && step >= 28 && step <= 31) return 'monthly';
  if (months.size === d.length && step >= 89 && step <= 92 && new Set(parts.map(p => p.m % 3)).size === 1) return 'quarterly';
  if (new Set(parts.map(p => p.y)).size === d.length && step >= 364 && step <= 366) return 'yearly';
  if (step === 7) return 'weekly';
  if (step >= 1 && step <= 6) return 'daily';
  return null;
}

/** Turns days into period numbers and back, for one spacing. Hours are parts of a day: 6 in the morning is day + 0.25. */
export function calendar(every, anchor = 0) {
  // Months in one period. A file of quarters or years may start in any month, such as April; `anchor` says which.
  const width = { monthly: 1, quarterly: 3, yearly: 12 }[every];
  if (width) {
    const shift = width === 1 ? 0 : anchor, month = i => i * width + shift;
    return {
      index: day => { const p = fromDay(Math.floor(day)); return Math.floor((p.y * 12 + p.m - 1 - shift) / width); },
      start: i => dayNumber(Math.floor(month(i) / 12), (month(i) % 12) + 1, 1),
      label: i => {
        const y = Math.floor(month(i) / 12), m = month(i) % 12, name = `${y}-${String(m + 1).padStart(2, '0')}`;
        if (every === 'yearly') return m === 0 ? String(y) : `${name} year`;
        return every === 'quarterly' && m % 3 === 0 ? `${y}-Q${m / 3 + 1}` : name;
      },
    };
  }
  if (every === 'weekly') {
    const start = i => anchor + 7 * i;
    return { index: day => Math.floor((Math.floor(day) - anchor) / 7), start, label: i => isoDay(start(i)) };
  }
  if (every === 'hourly') return { index: day => Math.floor(day * 24 + 1e-6), start: i => i / 24, label: i => `${isoDay(Math.floor(i / 24))} ${String(((i % 24) + 24) % 24).padStart(2, '0')}:00` };
  return { index: day => Math.floor(day), start: i => i, label: i => isoDay(i) };
}

/**
 * Build series.
 * options: date, values[], product, dateOrder 'dmy'|'mdy', every 'auto' or one of SPACINGS,
 *   gap 'zero'|'missing', repeats 'sum'|'mean'|'last', lastPeriod 'auto'|'keep'|'drop', today (day number),
 *   leaveOut: periods to treat as not known, each a date such as '2023-04' or { period, series }
 * Returns { series, preview, questions, notes, columns, settings, indian }. When `questions` is not empty, `series` is empty.
 * While the order of the dates is an open question, `preview` is empty too and `settings` is null.
 */
export function buildSeries(table, options = {}) {
  const guess = guessColumns(table);
  const opt = { every: 'auto', repeats: 'sum', lastPeriod: 'auto', ...options };
  const dateName = opt.date ?? guess.date;
  const valueNames = opt.values?.length ? opt.values : opt.product || guess.product ? guess.values.slice(0, 1) : guess.values;
  const productName = opt.product === undefined ? guess.product : opt.product;
  const at = name => {
    const i = table.headers.indexOf(name);
    if (i < 0) throw new Error(`There is no column called "${name}". The columns are: ${table.headers.join(', ')}.`);
    return i;
  };
  if (!dateName) throw new Error('No date column was found. Choose the column that holds the dates.');
  if (!valueNames.length) throw new Error('No number column was found. Choose the column to forecast.');
  const oneOf = (name, allowed) => {
    if (opt[name] !== undefined && !allowed.includes(opt[name])) throw new Error(`${name} must be one of: ${allowed.join(', ')}.`);
  };
  oneOf('every', ['auto', ...SPACINGS]);
  oneOf('gap', ['zero', 'missing']);
  oneOf('repeats', ['sum', 'mean', 'last']);
  oneOf('lastPeriod', ['auto', 'keep', 'drop']);
  oneOf('dateOrder', ['dmy', 'mdy']);

  const questions = [], notes = [];
  const dateCells = column(table, at(dateName));
  const found = dateOrder(dateCells);
  let order = opt.dateOrder;
  if (!order && found === 'ambiguous') {
    const example = dateCells.find(c => { const a = parseDate(c, 'dmy'), b = parseDate(c, 'mdy'); return a !== null && a !== b; });
    questions.push({ kind: 'dateOrder', example,
      text: `How should ${example} be read: as ${longDay(parseDate(example, 'dmy'))} (day first) or ${longDay(parseDate(example, 'mdy'))} (month first)?`,
      readings: { dmy: longDay(parseDate(example, 'dmy')), mdy: longDay(parseDate(example, 'mdy')) } });
    return { series: [], preview: [], questions, notes, columns: { date: dateName, values: valueNames, product: productName }, settings: null, indian: false };
  }
  if (found === 'mixed') notes.push('Some dates only make sense day first and others only month first. Rows that do not fit the chosen order are left out.');
  order ??= found === 'mdy' ? 'mdy' : 'dmy';

  const years = onlyYears(dateCells);
  const days = dateCells.map(c => (isEmptyCell(c) ? null : years ? dayNumber(Number(c), 1, 1) : parseDate(c, order)));
  const badDates = dateCells.filter((c, i) => days[i] === null);
  if (badDates.length) notes.push(`${count(badDates.length, 'row')} left out because the date could not be read (first one: "${String(badDates[0]).slice(0, 40)}").`);
  const good = days.filter(d => d !== null);
  if (!good.length) throw new Error(`No dates could be read in the column "${dateName}".`);

  // Programs leave the time off at midnight, so a bare date among rows with a time is hour 0.
  const hours = dateCells.filter((c, i) => days[i] !== null).map(timeOf);
  const times = hours.some(h => h !== null) ? hours.map(h => h ?? 0) : hours;
  const native = detectSpacing(good, times);
  if (!native) throw new Error('The dates are not evenly spaced by hour, day, week, month, quarter or year, so there is nothing regular to forecast.');
  if (native === 'hourly') dateCells.forEach((c, i) => { if (days[i] !== null) days[i] += (timeOf(c) ?? 0) / 24; });
  const every = opt.every === 'auto' ? native : opt.every;
  if (SPACINGS.indexOf(every) < SPACINGS.indexOf(native)) throw new Error(`The file is ${native}, so it cannot be split into ${every} numbers.`);
  if (!COARSER[native].includes(every)) throw new Error(`Weekly numbers cannot be turned into ${every} ones fairly, because some weeks fall in two months. Use weekly.`);
  const grouped = every !== native;

  // Weekly files keep their own weekday. Days grouped into weeks start on Monday.
  const min = good.reduce((a, b) => Math.min(a, b));
  let anchor = min - weekday(min);
  // Quarters and years in the file keep their own first month. Grouped ones follow the calendar year.
  if (native === 'quarterly') anchor = (fromDay(min).m - 1) % 3;
  if (native === 'yearly') anchor = fromDay(min).m - 1;
  if (every === 'yearly' && native === 'quarterly' && anchor) throw new Error('These quarters do not fit inside calendar years. Use quarterly.');
  const coarseAnchor = every !== native && every !== 'weekly' ? 0 : anchor;
  if (native === 'weekly') {
    const tally = Array(7).fill(0);
    for (const d of new Set(good)) tally[weekday(d)]++;
    const main = tally.indexOf(Math.max(...tally));
    anchor = min - ((weekday(min) - main + 7) % 7);
    const off = [...new Set(good)].filter(d => weekday(d) !== main).length;
    if (off) notes.push(`${count(off, 'date')} fell on a different weekday and went into the week they belong to.`);
  }
  const fine = calendar(native, anchor), coarse = calendar(every, coarseAnchor);

  // Collect numbers per series and period.
  const bag = new Map();
  let badNumbers = 0, firstBad = null, indian = false;
  const pIdx = productName ? at(productName) : -1;
  for (const v of valueNames) {
    const vi = at(v), cells = column(table, vi), decimal = guessDecimal(cells);
    if (decimal === ',') notes.push(`"${v}" uses a comma as the decimal mark, so 1,5 was read as one and a half.`);
    cells.forEach((cell, r) => {
      if (days[r] === null) return;
      const label = productName ? String(table.rows[r][pIdx] ?? '').trim() || '(no name)' : null;
      const name = label === null ? v : valueNames.length > 1 ? `${label} / ${v}` : label;
      if (!bag.has(name)) bag.set(name, new Map());
      const n = toNumber(cell, decimal);
      if (Number.isNaN(n)) { badNumbers++; firstBad ??= cell; return; }
      if (n === null) return;
      if (!indian && isIndianGrouping(cell)) indian = true;
      const cellsAt = bag.get(name), i = fine.index(days[r]);
      if (!cellsAt.has(i)) cellsAt.set(i, []);
      cellsAt.get(i).push(n);
    });
  }
  if (badNumbers) notes.push(`${count(badNumbers, 'cell')} could not be read as a number and ${badNumbers === 1 ? 'is' : 'are'} treated as empty (first one: "${String(firstBad).slice(0, 40)}").`);

  const lastFine = fine.index(days.reduce((a, d) => (d === null ? a : Math.max(a, d)), -Infinity));
  const series = [];
  let gapTotal = 0;
  for (const [name, cells] of bag) {
    if (!cells.size) { notes.push(`"${name}" has no numbers and was left out.`); continue; }
    const from = Math.min(...cells.keys());
    const values = [], gaps = [];
    let repeats = 0, copies = 0;
    for (let i = from; i <= lastFine; i++) {
      const c = cells.get(i);
      if (!c) { gaps.push(i); values.push(null); continue; }
      if (c.length > 1) { repeats++; if (new Set(c).size < c.length) copies++; }
      values.push(opt.repeats === 'last' ? c[c.length - 1] : c.reduce((a, b) => a + b, 0) / (opt.repeats === 'mean' ? c.length : 1));
    }
    gapTotal += gaps.length;
    const zeros = values.filter(v => v === 0).length;
    series.push({ name, from, values, issues: { gaps: gaps.length, gapExamples: gaps.slice(0, 3).map(fine.label), repeats, copies, zeros } });
  }
  if (!series.length) throw new Error('No numbers were found to forecast.');

  if (gapTotal && !opt.gap) {
    const s = series.find(x => x.issues.gaps);
    const unit = UNITS[native][0];
    questions.push({ kind: 'gap', count: gapTotal, examples: s.issues.gapExamples,
      text: `${count(gapTotal, unit)} ${gapTotal === 1 ? 'has' : 'have'} no number (for example ${s.issues.gapExamples.join(', ')}${series.length > 1 ? ` in "${s.name}"` : ''}). Does an empty ${unit} mean zero, or that the number is missing?` });
  }

  // Periods the user asked to leave out: one-off events that should not shape the forecast.
  const leave = (opt.leaveOut ?? []).map(x => (typeof x === 'string' ? { period: x } : x)).map(x => {
    const text = String(x.period).replace(/ year$/, ''), date = isYear(text) ? dayNumber(Number(text), 1, 1) : parseDate(text, order);
    const day = date === null ? null : date + (every === 'hourly' ? (timeOf(text) ?? 0) / 24 : 0);
    if (day === null) throw new Error(`"${x.period}" is not a date this tool can read, so it cannot be left out.`);
    return { ...x, day, used: false };
  });

  const today = opt.today ?? null;
  const out = series.map(s => {
    let values = s.values.map(v => (v === null && opt.gap === 'zero' ? 0 : v));
    let start = s.from, partial = null, droppedFirst = false, incomplete = 0;
    if (grouped) {
      const g0 = coarse.index(fine.start(s.from)), g1 = coarse.index(fine.start(lastFine));
      const sums = Array.from({ length: g1 - g0 + 1 }, () => ({ sum: 0, parts: 0, missing: false }));
      values.forEach((v, i) => {
        const group = sums[coarse.index(fine.start(s.from + i)) - g0];
        group.parts++;
        if (v === null) group.missing = true; else group.sum += v;
      });
      incomplete = sums.filter(g => g.missing).length;
      start = g0; values = sums.map(g => (g.missing ? null : opt.repeats === 'mean' ? g.sum / g.parts : g.sum));
      if (fine.start(s.from) > coarse.start(g0)) { values = values.slice(1); start++; droppedFirst = true; }
      if (fine.start(lastFine + 1) < coarse.start(g1 + 1)) partial = 'incomplete';
    }
    const lastIndex = start + values.length - 1;
    if (today !== null && values.length && coarse.start(lastIndex + 1) - 1 >= today) partial = 'today';
    let looksLow = false;
    const seen = values.filter(v => v !== null);
    if (!partial && every !== 'daily' && every !== 'hourly' && seen.length > 8 && values.at(-1) !== null) {
      const recent = seen.slice(-9, -1);
      looksLow = Math.min(...recent) > 0 && values.at(-1) < 0.6 * Math.min(...recent);
    }
    const drop = values.length > 1 && (opt.lastPeriod === 'drop' || (opt.lastPeriod === 'auto' && partial !== null));
    const issues = { ...s.issues, partial, looksLow, droppedLast: drop ? { label: coarse.label(lastIndex), value: values.at(-1) } : null, droppedFirst, incomplete };
    if (drop) values = values.slice(0, -1);
    issues.leftOut = [];
    for (const x of leave) {
      if (x.series !== undefined && x.series !== null && x.series !== s.name) continue;
      const i = coarse.index(x.day) - start;
      if (i < 0 || i >= values.length) continue;
      x.used = true;
      if (values[i] === null || issues.leftOut.some(l => l.index === i)) continue;
      issues.leftOut.push({ index: i, label: coarse.label(start + i), value: values[i] });
      values = values.map((v, k) => (k === i ? null : v));
    }
    return { name: s.name, every, start, values, anchor: coarseAnchor, issues };
  });
  for (const x of leave) if (!x.used) notes.push(`"${x.period}" is outside the dates in the file, so nothing was left out for it.`);
  const leftOut = out.reduce((n, s) => n + s.issues.leftOut.length, 0);
  if (leftOut) notes.push(`${count(leftOut, 'number')} left out at your request and treated as not known.`);
  return {
    series: questions.length ? [] : out.filter(s => s.values.some(v => v !== null)),
    preview: out, questions, notes,
    columns: { date: dateName, values: valueNames, product: productName },
    settings: { dateOrder: order, native, every, gap: opt.gap ?? null, repeats: opt.repeats, lastPeriod: opt.lastPeriod, leaveOut: leave.map(x => x.period) },
    indian,
  };
}

/** One and many, for each spacing. */
export const UNITS = { hourly: ['hour', 'hours'], daily: ['day', 'days'], weekly: ['week', 'weeks'], monthly: ['month', 'months'], quarterly: ['quarter', 'quarters'], yearly: ['year', 'years'] };
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDay = day => { const { y, m, d } = fromDay(day); return `${d} ${MONTH_NAMES[m - 1]} ${y}`; };
export const labelOf = (series, i) => calendar(series.every, series.anchor).label(series.start + i);
export const count = (n, word) => `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`;
