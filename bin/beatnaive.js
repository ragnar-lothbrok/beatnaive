#!/usr/bin/env node
// Command line: forecast every series in a CSV file or a workbook and say whether the forecast beats a simple baseline.

import { readFileSync, writeFileSync } from 'node:fs';
import { readTable, tableFromRows, readWorkbook, looksLikeWorkbook, buildSeries, analyse, runOut, readStockList, toCSV, labelOf, fmt, parseDate, KNOWN_EVENTS, UNITS } from '../src/index.js';

const HELP = `beatnaive <file.csv, .xlsx, .xls or .ods> [options]

  Use - as the file to read CSV text, or cells pasted from a spreadsheet, from standard input.

  --steps N            how many periods ahead (default: 24 hours, 14 days, 8 weeks, 3 months, 2 quarters or 1 year)
  --date COLUMN        the date column (default: guessed)
  --value COLUMN       a number column to forecast; repeat for more (default: every number column)
  --product COLUMN     the column that names the product, for long tables (default: guessed)
  --date-order dmy|mdy needed when dates such as 03/04/2026 could be read both ways
  --gap zero|missing   what a period with no number means; needed when the file has gaps
  --every daily|weekly|monthly|quarterly|yearly   add smaller periods up into larger ones
  --repeats sum|mean|last        what to do when a date appears twice (default: sum)
  --last-period auto|keep|drop   a part-finished last period is dropped by default
  --sheet NAME         which sheet of a workbook to read (default: the first one that holds a table)
  --leave-out [SERIES=]DATE   treat one past period as not known, for a one-off such as a closure; repeat for more
  --event NAME=DATES   mark a festival or sale on its past and coming dates, split by commas; repeat for more.
                       diwali, eid, easter or christmas alone use built-in dates: check them
  --event-days B,A     days before and after each marked date that belong to it (default 0,0; 7,0 or 14,0 for built-in ones)
  --season N           periods in one season (default: 24 hourly, 7 daily, 52 weekly, 12 monthly, 4 quarterly; 1 for none)
  --range 80|95        the range to show (default 80; 95 needs 39 test points)
  --tests N            most test points to use (default: 40, or 5 times the steps ahead)
  --stock [SERIES=]N   units in hand now; adds when the stock may run out; repeat for more series
  --lead-time [SERIES=]N   periods an order placed now takes to arrive; used with --stock
  --stock-file FILE    the same from a list (CSV or workbook): product, stock in hand and, if known, lead time
  --csv FILE           write the forecast as CSV
  --json               print everything as JSON
  --help

A forecast is an estimate from past numbers. It is not advice.`;

function fail(message) { console.error(message); process.exit(2); }

const args = process.argv.slice(2);
const opt = { values: [], leaveOut: [], events: [], stock: [], leadTime: [] };
let file = null;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  const next = () => (i + 1 < args.length ? args[++i] : fail(`${a} needs a value. Try --help.`));
  if (a === '--help' || a === '-h') { console.log(HELP); process.exit(0); }
  else if (a === '--steps') opt.horizon = Number(next());
  else if (a === '--date') opt.date = next();
  else if (a === '--value') opt.values.push(next());
  else if (a === '--product') opt.product = next();
  else if (a === '--date-order') opt.dateOrder = next();
  else if (a === '--gap') opt.gap = next();
  else if (a === '--every') opt.every = next();
  else if (a === '--repeats') opt.repeats = next();
  else if (a === '--last-period') opt.lastPeriod = next();
  else if (a === '--sheet') opt.sheet = next();
  else if (a === '--leave-out') opt.leaveOut.push(next());
  else if (a === '--event') opt.events.push(next());
  else if (a === '--event-days') opt.eventDays = next();
  else if (a === '--stock') opt.stock.push(next());
  else if (a === '--lead-time') opt.leadTime.push(next());
  else if (a === '--stock-file') opt.stockFile = next();
  else if (a === '--season') opt.season = Number(next());
  else if (a === '--range') opt.level = Number(next()) / 100;
  else if (a === '--tests') opt.tests = Number(next());
  else if (a === '--csv') opt.csv = next();
  else if (a === '--json') opt.json = true;
  else if (a.startsWith('-') && a !== '-') fail(`Unknown option ${a}. Try --help.`);
  else if (file) fail('Give one file at a time.');
  else file = a;
}
if (!file) fail(HELP);
for (const [name, value, ok] of [['--steps', opt.horizon, v => Number.isInteger(v) && v >= 1 && v <= 366], ['--season', opt.season, v => Number.isInteger(v) && v >= 1],
  ['--tests', opt.tests, v => Number.isInteger(v) && v >= 1], ['--range', opt.level, v => v === 0.8 || v === 0.95]])
  if (value !== undefined && !ok(value)) fail(`${name} has a value that cannot be used. Try --help.`);

// "Tea 250g=120" is for one series, "120" for every series.
const forSeries = (flag, text, ok) => {
  const at = text.lastIndexOf('='), value = Number(text.slice(at + 1));
  if (text.slice(at + 1).trim() === '' || !ok(value)) fail(`${flag} has a value that cannot be used. Try --help.`);
  return { series: at > 0 ? text.slice(0, at) : null, value };
};
const stocks = opt.stock.map(t => forSeries('--stock', t, v => Number.isFinite(v) && v >= 0));
const leads = opt.leadTime.map(t => forSeries('--lead-time', t, v => Number.isInteger(v) && v >= 1));
const leaveOut = opt.leaveOut.map(t => { const at = t.lastIndexOf('='); return at > 0 ? { series: t.slice(0, at), period: t.slice(at + 1) } : t; });
if (leads.length && !stocks.length && !opt.stockFile) fail('--lead-time needs --stock or --stock-file. Try --help.');
if (opt.eventDays !== undefined && !/^\d{1,2}(,\d{1,2})?$/.test(opt.eventDays)) fail('--event-days needs one or two whole numbers, such as 7 or 7,2. Try --help.');
if (opt.eventDays !== undefined && !opt.events.length) fail('--event-days needs --event. Try --help.');
const events = opt.events.map(text => {
  const [before, after] = (opt.eventDays ?? '').split(',').map(x => (x === '' || x === undefined ? undefined : Number(x)));
  const at = text.indexOf('='), known = KNOWN_EVENTS[text.toLowerCase()];
  if (at < 1 && !known) fail(`--event ${text} needs dates, such as --event "Summer sale=2024-06-01,2025-06-07", or one of: ${Object.keys(KNOWN_EVENTS).join(', ')}.`);
  return known ? { ...known, before: before ?? known.before, after: after ?? 0 } : { name: text.slice(0, at), dates: text.slice(at + 1), before, after };
});
let bytes;
try { bytes = readFileSync(file === '-' ? 0 : file); } catch (e) { fail(`Cannot read ${file === '-' ? 'standard input' : file}: ${e.code ?? e.message}`); }
let loaded, book = null;
try {
  const now = new Date();
  if (looksLikeWorkbook(bytes)) book = await readWorkbook(bytes, { sheet: opt.sheet });
  else if (opt.sheet !== undefined) throw new Error('--sheet is only for workbooks.');
  loaded = buildSeries(book ? tableFromRows(book.rows) : readTable(bytes.toString('utf8')), { ...opt, leaveOut, values: opt.values.length ? opt.values : undefined, today: parseDate(`${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`) });
} catch (e) { fail(e.message); }
if (loaded.questions.length) {
  for (const q of loaded.questions) console.error(`${q.text}\n  Answer with ${q.kind === 'dateOrder' ? '--date-order dmy or --date-order mdy' : '--gap zero or --gap missing'}.`);
  process.exit(2);
}

let list = new Map();
if (opt.stockFile) try {
  const raw = readFileSync(opt.stockFile);
  list = readStockList(looksLikeWorkbook(raw) ? tableFromRows((await readWorkbook(raw)).rows) : readTable(raw.toString('utf8')));
} catch (e) { fail(`Cannot use the stock list ${opt.stockFile}: ${e.code ?? e.message}`); }
const names = loaded.series.map(s => s.name);
for (const x of [...stocks, ...leads, ...leaveOut]) if (x.series && !names.includes(x.series)) fail(`There is no series called "${x.series}". The series are: ${names.slice(0, 20).join(', ')}${names.length > 20 ? ', ...' : ''}.`);
for (const name of list.keys()) if (!names.includes(name)) loaded.notes.push(`"${name}" is in the stock list but not in the file, so it was not used.`);
// What was said about one series beats the list, and the list beats what was said about all of them.
const last = (said, name) => said.findLast(x => x.series === name)?.value;
const stockFor = name => {
  const onHand = last(stocks, name) ?? list.get(name)?.onHand ?? last(stocks, null);
  return onHand === undefined ? null : { onHand, leadTime: last(leads, name) ?? list.get(name)?.leadTime ?? last(leads, null) };
};
let pairs;
try { pairs = loaded.series.map(s => [s, analyse(s, { horizon: opt.horizon, season: opt.season, level: opt.level, tests: opt.tests, events, dateOrder: loaded.settings.dateOrder })]); } catch (e) { fail(e.message); }
if (opt.csv) writeFileSync(opt.csv, toCSV(pairs.map(([s, r]) => [s, r, stockFor(s.name)])));
const periodsOf = (s, r) => r.forecast.map(f => labelOf(s, r.offset + r.n - 1 + f.step));
const stockOf = (s, r) => (!stockFor(s.name) || !r.forecast.length ? null : runOut(r, stockFor(s.name).onHand, { leadTime: stockFor(s.name).leadTime, labels: periodsOf(s, r), format: v => fmt(v, loaded.indian) }));
if (opt.json) console.log(JSON.stringify({ notes: loaded.notes, settings: { ...loaded.settings, ...(book ? { sheet: book.name, sheets: book.names } : {}) },
  series: pairs.map(([s, r]) => ({ ...r, periods: periodsOf(s, r), ...(stockFor(s.name) ? { runOut: stockOf(s, r) } : {}) })) }, null, 1));
else {
  const n = v => fmt(v, loaded.indian);
  if (book && book.names.length > 1) console.log(`Note: This workbook has ${book.names.length} sheets. "${book.name}" was read. Use --sheet to read another: ${book.names.filter(x => x !== book.name).join(', ')}.`);
  for (const note of loaded.notes) console.log(`Note: ${note}`);
  for (const [s, r] of pairs) {
    const dropped = loaded.preview.find(p => p.name === s.name)?.issues.droppedLast;
    console.log(`\n${s.name}: ${r.n} ${s.every} numbers, ${labelOf(s, r.offset)} to ${labelOf(s, r.offset + r.n - 1)}`);
    const left = loaded.preview.find(p => p.name === s.name)?.issues.leftOut ?? [];
    if (left.length) console.log(`  Left out at your request: ${left.map(l => `${l.label} (${n(l.value)})`).join(', ')}.`);
    if (dropped) console.log(`  The last period (${dropped.label}) looks part-finished and was left out. Use --last-period keep to include it.`);
    console.log(`  ${r.verdict.headline}\n  ${r.verdict.detail}`);
    console.log(`\n  Method                           ${r.measure === 'rms' ? 'Typical miss' : 'Average miss'}   MASE   Against the baseline to beat   Test points`);
    for (const m of r.methods) {
      const tag = { reference: 'the baseline to beat', better: 'clearly better', notClear: 'not clearly better', worse: 'no better', tooFew: 'too few test points', baseline: '', notTested: `not tested: ${m.reason}` }[m.result] ?? '';
      const versus = m.result === 'reference' || m.vsReference === null ? '' : `${m.vsReference <= 1 ? Math.round((1 - m.vsReference) * 100) + '% less' : Math.round((m.vsReference - 1) * 100) + '% more'}`;
      console.log(`  ${m.name.padEnd(32)} ${n(m.miss).padStart(12)} ${(m.mase === null ? '' : m.mase.toFixed(2)).padStart(6)}   ${`${versus}${versus && tag ? ', ' : ''}${tag}`.padEnd(29)} ${m.tests || ''}`);
    }
    const level = r.range.level ? `${Math.round(r.range.level * 100)}%` : null;
    console.log(`\n  Forecast with "${r.methods.find(m => m.id === r.chosen).name}"${level ? `, with the ${level} range` : ''}`);
    for (const f of r.forecast) console.log(`  ${labelOf(s, r.offset + r.n - 1 + f.step).padEnd(16)} ${n(f.value).padStart(12)}${level ? `   ${n(f.low)} to ${n(f.high)}` : ''}`);
    const t = r.totals.at(-1), unit = UNITS[s.every][t.steps === 1 ? 0 : 1];
    if (level) console.log(`  Over the next ${t.steps} ${unit} you may need between ${n(t.low)} and ${n(t.high)} (most likely about ${n(t.value)}).`);
    else console.log(`  Over the next ${t.steps} ${unit}: about ${n(t.value)}. ${r.range.reason ?? ''}`);
    if (r.range.reason && level) console.log(`  ${r.range.reason}`);
    if (r.range.coverage !== null) console.log(`  In testing, ranges built this way held ${Math.round(r.range.coverage * 100)}% of the time (${r.range.checked} checks).`);
    for (const e of r.events) if (e.effect !== null) console.log(`  ${e.name}: ${e.effect >= 0 ? '+' : '-'}${Math.round(Math.abs(e.effect) * 100)}% when it falls wholly in one period, from ${e.past} marked period${e.past === 1 ? '' : 's'}. ${e.ahead.length ? `In this forecast: ${e.ahead.map(k => labelOf(s, r.offset + r.n - 1 + k)).join(', ')}.` : 'Not in this forecast.'}`);
    if (r.eventTest) console.log(`  ${r.measure === 'rms' ? 'Typical' : 'Average'} miss in testing with the marked dates ${n(r.eventTest.miss)}, without them ${n(r.eventTest.without)}.`);
    for (const line of stockOf(s, r)?.text ?? []) console.log(`  ${line}`);
    for (const u of r.unusual.slice(0, 10)) console.log(`  Worth a look: ${labelOf(s, u.index)} was ${n(u.value)}, expected about ${n(u.expected)}.`);
    if (r.unusual.length > 10) console.log(`  ...and ${r.unusual.length - 10} more unusual points.`);
    for (const note of r.notes) console.log(`  Note: ${note}`);
  }
  if (opt.csv) console.log(`\nWrote ${opt.csv}`);
  console.log('\nA forecast is an estimate from past numbers. It is not advice.');
}
