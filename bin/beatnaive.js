#!/usr/bin/env node
// Command line: forecast every series in a CSV file and say whether the forecast beats a simple baseline.

import { readFileSync, writeFileSync } from 'node:fs';
import { readTable, buildSeries, analyse, toCSV, labelOf, fmt, parseDate } from '../src/index.js';

const HELP = `beatnaive <file.csv> [options]

  --steps N            how many periods ahead (default: 14 days, 8 weeks or 3 months)
  --date COLUMN        the date column (default: guessed)
  --value COLUMN       a number column to forecast; repeat for more (default: every number column)
  --product COLUMN     the column that names the product, for long tables (default: guessed)
  --date-order dmy|mdy needed when dates such as 03/04/2026 could be read both ways
  --gap zero|missing   what a period with no number means; needed when the file has gaps
  --every daily|weekly|monthly   add days up into weeks or months
  --repeats sum|mean|last        what to do when a date appears twice (default: sum)
  --last-period auto|keep|drop   a part-finished last period is dropped by default
  --season N           periods in one season (default: 7 daily, 52 weekly, 12 monthly; 1 for none)
  --range 80|95        the range to show (default 80; 95 needs 39 test points)
  --tests N            most test points to use (default: 40, or 5 times the steps ahead)
  --csv FILE           write the forecast as CSV
  --json               print everything as JSON
  --help

A forecast is an estimate from past numbers. It is not advice.`;

function fail(message) { console.error(message); process.exit(2); }

const args = process.argv.slice(2);
const opt = { values: [] };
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
  else if (a === '--season') opt.season = Number(next());
  else if (a === '--range') opt.level = Number(next()) / 100;
  else if (a === '--tests') opt.tests = Number(next());
  else if (a === '--csv') opt.csv = next();
  else if (a === '--json') opt.json = true;
  else if (a.startsWith('--')) fail(`Unknown option ${a}. Try --help.`);
  else if (file) fail('Give one file at a time.');
  else file = a;
}
if (!file) fail(HELP);
for (const [name, value, ok] of [['--steps', opt.horizon, v => Number.isInteger(v) && v >= 1 && v <= 366], ['--season', opt.season, v => Number.isInteger(v) && v >= 1],
  ['--tests', opt.tests, v => Number.isInteger(v) && v >= 1], ['--range', opt.level, v => v === 0.8 || v === 0.95]])
  if (value !== undefined && !ok(value)) fail(`${name} has a value that cannot be used. Try --help.`);

let text;
try { text = readFileSync(file, 'utf8'); } catch (e) { fail(`Cannot read ${file}: ${e.code ?? e.message}`); }
let loaded;
try {
  const now = new Date();
  loaded = buildSeries(readTable(text), { ...opt, values: opt.values.length ? opt.values : undefined, today: parseDate(`${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`) });
} catch (e) { fail(e.message); }
if (loaded.questions.length) {
  for (const q of loaded.questions) console.error(`${q.text}\n  Answer with ${q.kind === 'dateOrder' ? '--date-order dmy or --date-order mdy' : '--gap zero or --gap missing'}.`);
  process.exit(2);
}

const pairs = loaded.series.map(s => [s, analyse(s, { horizon: opt.horizon, season: opt.season, level: opt.level, tests: opt.tests })]);
if (opt.csv) writeFileSync(opt.csv, toCSV(pairs));
if (opt.json) console.log(JSON.stringify({ notes: loaded.notes, settings: loaded.settings, series: pairs.map(([s, r]) => ({ ...r, periods: r.forecast.map(f => labelOf(s, r.offset + r.n - 1 + f.step)) })) }, null, 1));
else {
  const n = v => fmt(v, loaded.indian);
  for (const note of loaded.notes) console.log(`Note: ${note}`);
  for (const [s, r] of pairs) {
    const dropped = loaded.preview.find(p => p.name === s.name)?.issues.droppedLast;
    console.log(`\n${s.name}: ${r.n} ${s.every} numbers, ${labelOf(s, r.offset)} to ${labelOf(s, r.offset + r.n - 1)}`);
    if (dropped) console.log(`  The last period (${dropped.label}) looks part-finished and was left out. Use --last-period keep to include it.`);
    console.log(`  ${r.verdict.headline}\n  ${r.verdict.detail}`);
    console.log('\n  Method                           Average miss   MASE   Against the baseline to beat   Test points');
    for (const m of r.methods) {
      const tag = { reference: 'the baseline to beat', better: 'clearly better', notClear: 'not clearly better', worse: 'no better', tooFew: 'too few test points', baseline: '', notTested: `not tested: ${m.reason}` }[m.result] ?? '';
      const versus = m.result === 'reference' || m.vsReference === null ? '' : `${m.vsReference <= 1 ? Math.round((1 - m.vsReference) * 100) + '% less' : Math.round((m.vsReference - 1) * 100) + '% more'}`;
      console.log(`  ${m.name.padEnd(32)} ${n(m.miss).padStart(12)} ${(m.mase === null ? '' : m.mase.toFixed(2)).padStart(6)}   ${`${versus}${versus && tag ? ', ' : ''}${tag}`.padEnd(29)} ${m.tests || ''}`);
    }
    const level = r.range.level ? `${Math.round(r.range.level * 100)}%` : null;
    console.log(`\n  Forecast with "${r.methods.find(m => m.id === r.chosen).name}"${level ? `, with the ${level} range` : ''}`);
    for (const f of r.forecast) console.log(`  ${labelOf(s, r.offset + r.n - 1 + f.step).padEnd(12)} ${n(f.value).padStart(12)}${level ? `   ${n(f.low)} to ${n(f.high)}` : ''}`);
    const t = r.totals.at(-1), unit = { daily: 'days', weekly: 'weeks', monthly: 'months' }[s.every];
    if (level) console.log(`  Over the next ${t.steps} ${unit} you may need between ${n(t.low)} and ${n(t.high)} (most likely about ${n(t.value)}).`);
    else console.log(`  Over the next ${t.steps} ${unit}: about ${n(t.value)}. ${r.range.reason ?? ''}`);
    if (r.range.reason && level) console.log(`  ${r.range.reason}`);
    if (r.range.coverage !== null) console.log(`  In testing, ranges built this way held ${Math.round(r.range.coverage * 100)}% of the time (${r.range.checked} checks).`);
    for (const u of r.unusual.slice(0, 10)) console.log(`  Worth a look: ${labelOf(s, u.index)} was ${n(u.value)}, expected about ${n(u.expected)}.`);
    if (r.unusual.length > 10) console.log(`  ...and ${r.unusual.length - 10} more unusual points.`);
    for (const note of r.notes) console.log(`  Note: ${note}`);
  }
  if (opt.csv) console.log(`\nWrote ${opt.csv}`);
  console.log('\nA forecast is an estimate from past numbers. It is not advice.');
}
