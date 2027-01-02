// Leaving out one-off periods, and when stock in hand may run out.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readTable, buildSeries, analyse, runOut, summaryText, readStockList, parseCSV, labelOf } from '../src/index.js';

const sample = name => readTable(readFileSync(new URL(`../samples/${name}`, import.meta.url), 'utf8'));
const result = (totals, level = 0.8, every = 'monthly') => ({ every, range: { level }, totals: totals.map(([value, low, high], i) => ({ steps: i + 1, value, low, high })) });

test('leave out: a named period becomes "not known" and nothing else changes', () => {
  const table = sample('shop-monthly-sales.csv');
  const before = buildSeries(table, {});
  const after = buildSeries(table, { leaveOut: ['2023-04'] });
  const at = before.series[0].values.findIndex((_, i) => labelOf(before.series[0], i) === '2023-04');
  assert.equal(before.series[0].values[at], 116350);
  assert.deepEqual(after.series[0].values, before.series[0].values.map((v, i) => (i === at ? null : v)));
  assert.deepEqual(after.series[0].issues.leftOut, [{ index: at, label: '2023-04', value: 116350 }]);
  assert.deepEqual(before.series[0].issues.leftOut, []);
  assert.match(after.notes.join(' '), /1 number left out at your request and treated as not known\./);
  assert.deepEqual(after.settings.leaveOut, ['2023-04']);
  // Any way of writing a day in that month names the same period, and naming it twice changes nothing.
  for (const period of ['Apr 2023', '2023-04-17', '17/04/2023']) assert.deepEqual(buildSeries(table, { leaveOut: [period, '2023-04'] }).series, after.series);
});

test('leave out: the odd month stops distorting the forecast and its range', () => {
  const table = sample('shop-monthly-sales.csv');
  const before = analyse(buildSeries(table, {}).series[0], { horizon: 3 });
  const after = analyse(buildSeries(table, { leaveOut: ['2023-04'] }).series[0], { horizon: 3 });
  assert.ok(before.unusual.some(u => u.value === 116350));
  assert.ok(!after.unusual.some(u => u.value === 116350), 'a number that was left out is not flagged again');
  assert.equal(after.verdict.kind, 'better');
  const width = r => r.totals.at(-1).high - r.totals.at(-1).low;
  assert.ok(width(after) < width(before), 'the range for the total is narrower without the repair month');
  assert.ok(after.range.coverage >= before.range.coverage);
  // Exactly the same as handing analyse a series with that value missing: no other path is involved.
  const series = buildSeries(table, {}).series[0];
  const byHand = { ...series, values: series.values.map(v => (v === 116350 ? null : v)) };
  assert.deepEqual(analyse(byHand, { horizon: 3 }).forecast, after.forecast);
});

test('leave out: one product only, days added up into months, and answers that cannot be used', () => {
  const table = sample('daily-units-by-product.csv');
  const plain = buildSeries(table, { gap: 'zero' });
  const tea = plain.series.find(s => s.name === 'Tea 250g'), soap = plain.series.find(s => s.name === 'Bath soap');
  const one = buildSeries(table, { gap: 'zero', leaveOut: [{ period: '2024-03-05', series: 'Tea 250g' }] });
  const i = tea.values.findIndex((_, k) => labelOf(tea, k) === '2024-03-05');
  assert.equal(one.series.find(s => s.name === 'Tea 250g').values[i], null);
  assert.deepEqual(one.series.find(s => s.name === 'Bath soap').values, soap.values);
  const all = buildSeries(table, { gap: 'zero', leaveOut: ['2024-03-05'] });
  assert.ok(all.series.every(s => s.issues.leftOut.length === 1), 'a plain date applies to every series');
  assert.equal(all.series.find(s => s.name === 'Bath soap').values[i - (soap.start - tea.start)], null);
  // "Zero" is the answer for empty days; a day left out stays not known even so.
  assert.equal(all.series[0].issues.leftOut[0].value, tea.values[i]);

  const monthly = buildSeries(table, { gap: 'zero', every: 'monthly', leaveOut: ['2024-03-05'] });
  assert.deepEqual(monthly.series[0].issues.leftOut.map(l => l.label), ['2024-03'], 'the month that holds the day is left out');

  assert.throws(() => buildSeries(table, { gap: 'zero', leaveOut: ['soon'] }), /"soon" is not a date this tool can read, so it cannot be left out\./);
  const outside = buildSeries(table, { gap: 'zero', leaveOut: ['2031-01-01', { period: '2024-03-05', series: 'No such product' }] });
  assert.deepEqual(outside.series, plain.series);
  assert.match(outside.notes.join(' '), /"2031-01-01" is outside the dates in the file, so nothing was left out for it\./);
  // While a question is open there are no series, with or without a leave-out.
  assert.equal(buildSeries(table, { leaveOut: ['2024-03-05'] }).series.length, 0);
});

test('run out: the step where the forecast total first reaches the stock in hand', () => {
  const r = result([[100, 80, 130], [200, 160, 260], [300, 240, 390], [400, 320, 520]]);
  const labels = ['2025-01', '2025-02', '2025-03', '2025-04'];
  const a = runOut(r, 250, { labels });
  assert.deepEqual([a.likely, a.early, a.late], [3, 2, 4]);
  assert.deepEqual(a.text, ['With 250 in hand, stock may run out around 2025-03. It could be as early as 2025-02, or as late as 2025-04.']);
  assert.equal(a.beforeDelivery, null);
  // Exactly enough for two periods: it runs out in the second.
  assert.equal(runOut(r, 200).likely, 2);
  assert.equal(runOut(r, 200.01).likely, 3);
  // More than the middle estimate needs, but not more than the high case.
  const b = runOut(r, 450, { labels });
  assert.deepEqual([b.likely, b.early, b.late], [null, 4, null]);
  assert.deepEqual(b.text, ['With 450 in hand, the middle estimate is that stock lasts beyond 2025-04, where this forecast ends. It could still run out as early as 2025-04.']);
  const c = runOut(r, 600, { labels });
  assert.deepEqual([c.likely, c.early, c.late], [null, null, null]);
  assert.deepEqual(c.text, ['With 600 in hand, the middle estimate is that stock lasts beyond 2025-04, where this forecast ends.']);
  const d = runOut(r, 350, { labels });
  assert.deepEqual(d.text, ['With 350 in hand, stock may run out around 2025-04. It could be as early as 2025-03, or last beyond 2025-04.']);
  assert.match(runOut(r, 50).text[0], /^With 50 in hand, stock may run out around month 1\.$/, 'no spread to report, and no labels given');
  assert.equal(runOut(r, -1), null);
  assert.equal(runOut(r, NaN), null);
  assert.equal(runOut(result([]), 10), null);
});

test('run out: whether stock lasts until an order arrives, and by how much it falls short', () => {
  const r = result([[100, 80, 130], [200, 160, 260], [300, 240, 390], [400, 320, 520]], 0.8, 'weekly');
  const likely = runOut(r, 150, { leadTime: 2 });
  assert.equal(likely.beforeDelivery, 'likely');
  assert.deepEqual(likely.short, { value: 50, low: 10, high: 110 });
  assert.equal(likely.text[1], 'An order placed now arrives in 2 weeks. Stock is likely to run out before then, short by about 50 (between 10 and 110).');
  const possible = runOut(r, 230, { leadTime: 2 });
  assert.equal(possible.beforeDelivery, 'possible');
  assert.equal(possible.text[1], 'An order placed now arrives in 2 weeks. On the middle estimate stock lasts until then, but it could fall short by up to 30.');
  const fine = runOut(r, 140, { leadTime: 1 });
  assert.equal(fine.beforeDelivery, 'unlikely');
  assert.equal(fine.text[1], 'An order placed now arrives in 1 week. Stock should last until then.');
  const far = runOut(r, 140, { leadTime: 9 });
  assert.equal(far.beforeDelivery, 'unknown');
  assert.equal(far.short, null);
  assert.equal(far.text[1], 'This forecast covers 4 weeks, so it cannot say whether stock lasts the 9 weeks an order takes to arrive. Forecast further ahead to find out.');
  for (const leadTime of [0, -2, 1.5, undefined, null]) assert.equal(runOut(r, 140, { leadTime }).text.length, 1);
});

test('run out: with too little history there is one estimate and no range is invented', () => {
  const short = analyse(buildSeries(sample('new-product-short-history.csv'), {}).series[0]);
  assert.equal(short.range.level, null);
  const total = short.totals.at(-1).value;
  const a = runOut(short, total / 2, { leadTime: 3 });
  assert.deepEqual([a.early, a.late], [null, null]);
  assert.deepEqual([a.short.low, a.short.high], [null, null]);
  assert.doesNotMatch(a.text.join(' '), /between|as early as|as late as/);
  assert.match(runOut(short, total * 2, { leadTime: 1 }).text[1], /Stock should last until then, though there is too little history to give a range\./);
  // On a real result the steps agree with the totals they came from.
  const shop = analyse(buildSeries(sample('shop-monthly-sales.csv'), {}).series[0], { horizon: 6 });
  const stock = shop.totals[2].value + 1;
  const b = runOut(shop, stock, { format: v => String(Math.round(v)) });
  assert.equal(b.likely, 4);
  assert.ok(b.early <= b.likely && (b.late === null || b.late >= b.likely));
  assert.ok(b.text[0].startsWith(`With ${Math.round(stock)} in hand`));
});

test('stock list: finds the product, stock and delivery columns, and refuses what it cannot use', () => {
  const read = text => readStockList(readTable(text));
  assert.deepEqual([...read('Lead time,Item,In hand\n5,Tea 250g,"1,200"\n,Bath soap,40\n3,Ghee,\n')], [['Tea 250g', { onHand: 1200, leadTime: 5 }], ['Bath soap', { onHand: 40, leadTime: undefined }]]);
  assert.deepEqual([...read('What,How many\nTea,12')], [['Tea', { onHand: 12, leadTime: undefined }]]);
  assert.throws(() => read('Item,Note\nTea,lots'), /needs a column of product names and a column of numbers/);
  assert.throws(() => read('Item,Stock\nTea,1\nTea,2'), /"Tea" is in the stock list twice/);
  assert.throws(() => read('Item,Stock,Lead time\nTea,1,2.5'), /not a whole number/);
  assert.throws(() => read('Item,Stock\nTea,-4'), /below zero/);
});

test('command line: stock, lead time and leaving out for one series, and a stock list', () => {
  const dir = mkdtempSync(join(tmpdir(), 'beatnaive-')), list = join(dir, 'stock.csv'), csv = join(dir, 'out.csv');
  writeFileSync(list, 'Product,In hand,Lead time\nTea 250g,300,7\nBath soap,90,\nNot sold here,5,\n');
  const args = ['bin/beatnaive.js', 'samples/daily-units-by-product.csv', '--gap', 'zero', '--tests', '20'];
  const at = { encoding: 'utf8', cwd: new URL('..', import.meta.url) };
  const made = JSON.parse(execFileSync(process.execPath, [...args, '--json', '--csv', csv, '--stock-file', list, '--stock', 'Bath soap=500', '--lead-time', '3', '--leave-out', 'Tea 250g=2024-05-01'], at));
  const by = Object.fromEntries(made.series.map(s => [s.name, s]));
  assert.equal(by['Tea 250g'].runOut.stock, 300);
  assert.match(by['Tea 250g'].runOut.text[1], /arrives in 7 days/);
  assert.equal(by['Bath soap'].runOut.stock, 500, 'what is said about one series beats the list');
  assert.match(by['Bath soap'].runOut.text[1], /arrives in 3 days/);
  assert.equal(by['Pressure cooker'].runOut, undefined);
  assert.ok(made.notes.some(n => /"Not sold here" is in the stock list but not in the file/.test(n)));
  assert.ok(made.notes.some(n => /^1 number left out/.test(n)), 'left out for one series only');
  const { rows } = parseCSV(readFileSync(csv, 'utf8')), col = name => rows[0].indexOf(name);
  const tea = rows.find(r => r[0] === 'Tea 250g'), cooker = rows.find(r => r[0] === 'Pressure cooker');
  assert.equal(tea[col('stock_in_hand')], '300');
  assert.equal(tea[col('may_run_out')], by['Tea 250g'].periods[by['Tea 250g'].runOut.likely - 1]);
  assert.equal(cooker[col('stock_in_hand')], '');
  for (const bad of [['--stock', 'Coffee=5'], ['--stock', 'Tea 250g='], ['--lead-time', '2'], ['--stock-file', join(dir, 'none.csv')]]) assert.equal(spawnSync(process.execPath, [...args, ...bad], at).status, 2, bad.join(' '));
});

test('copy as text: the verdict, each period, the total and the stock, in plain lines', () => {
  const { series } = buildSeries(readTable(readFileSync(new URL('../samples/shop-monthly-sales.csv', import.meta.url), 'utf8')), {});
  const r = analyse(series[0], { horizon: 3 }), lines = summaryText(series[0], r, { format: v => String(Math.round(v)), stock: { onHand: 500000, leadTime: 2 } }).split('\n');
  assert.equal(lines[0], `Sales (Rs): ${r.verdict.headline}`);
  assert.match(lines[4], /^2025-01: 297207 \(276524 to 324429\)$/);
  assert.match(lines[7], /^Total: 918164 \(\d+ to \d+\)$/);
  assert.ok(lines.includes('In hand: 500000.') && lines.some(l => /2025-02/.test(l) && /run out/.test(l)), lines.join('\n'));
  const short = summaryText(series[0], analyse({ ...series[0], values: series[0].values.slice(0, 5) }, { horizon: 2 }));
  assert.match(short, /too little history for a range/);
});
