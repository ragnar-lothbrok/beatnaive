import test from 'node:test';
import assert from 'node:assert/strict';
import { tableFromRows, readTable, buildSeries, guessColumns, parseCSV, toNumber, guessDecimal, parseDate, dateOrder, detectSpacing, labelOf, isoDay } from '../src/index.js';

const load = (text, options) => buildSeries(readTable(text), options);
const days = (from, n) => Array.from({ length: n }, (_, i) => isoDay(parseDate(from) + i));

test('CSV: quotes, commas inside quotes, semicolons, a byte order mark, blank lines', () => {
  assert.deepEqual(parseCSV('\uFEFFa,b\r\n"x, y","say ""hi"""\n\n1,2\n').rows, [['a', 'b'], ['x, y', 'say "hi"'], ['1', '2']]);
  assert.deepEqual(parseCSV('date;sales\n2026-01-01;1,5\n').rows[1], ['2026-01-01', '1,5']);
});

test('numbers: Indian and western grouping, currency, brackets, empty and unreadable cells', () => {
  assert.equal(toNumber('1,23,456'), 123456);
  assert.equal(toNumber('12,34,56,789.50'), 123456789.5);
  assert.equal(toNumber('₹ 1,23,456.75'), 123456.75);
  assert.equal(toNumber('Rs. 2,500/-'), 2500);
  assert.equal(toNumber('1,234,567'), 1234567);
  assert.equal(toNumber('(1,200)'), -1200);
  assert.equal(toNumber('-3.5'), -3.5);
  assert.equal(toNumber(''), null);
  assert.equal(toNumber('n/a'), null);
  assert.ok(Number.isNaN(toNumber('12 boxes')));
  assert.ok(Number.isNaN(toNumber('1,2,3')));
  assert.equal(guessDecimal(['1,5', '2,25']), ',');
  assert.equal(guessDecimal(['1,500', '2,250']), '.');
  assert.equal(toNumber('1.234,5', ','), 1234.5);
});

test('dates: common layouts, and impossible dates are refused', () => {
  const d = parseDate('2026-04-03');
  for (const s of ['03/04/2026', '3-4-2026', '03.04.26', '3 Apr 2026', '03-Apr-2026', 'April 3, 2026', '20260403', '2026-04-03T10:30:00Z', '2026/04/03 00:00'])
    assert.equal(parseDate(s), d, s);
  assert.equal(parseDate('04/03/2026', 'mdy'), d);
  assert.equal(parseDate('Apr 2026'), parseDate('2026-04-01'));
  assert.equal(parseDate('2026-04'), parseDate('2026-04-01'));
  assert.equal(parseDate('2026-W01'), parseDate('2025-12-29'));
  assert.equal(parseDate('31/02/2026'), null);
  assert.equal(parseDate('29/02/2023'), null);
  assert.notEqual(parseDate('29/02/2024'), null);
  assert.equal(parseDate('hello'), null);
});

test('date order: decided by the whole column, and asked when it cannot be known', () => {
  assert.equal(dateOrder(['03/04/2026', '13/04/2026']), 'dmy');
  assert.equal(dateOrder(['03/04/2026', '04/13/2026']), 'mdy');
  assert.equal(dateOrder(['03/04/2026', '05/06/2026']), 'ambiguous');
  assert.equal(dateOrder(['2026-04-03']), 'any');
  const asked = load('date,sales\n03/04/2026,5\n04/04/2026,6\n05/04/2026,7\n');
  assert.equal(asked.series.length, 0);
  assert.equal(asked.questions[0].kind, 'dateOrder');
  assert.match(asked.questions[0].text, /2026-04-03.*2026-03-04/);
  const dmy = load('date,sales\n03/04/2026,5\n04/04/2026,6\n05/04/2026,7\n', { dateOrder: 'dmy' });
  assert.equal(dmy.series[0].every, 'daily');
  assert.equal(labelOf(dmy.series[0], 0), '2026-04-03');
  const mdy = load('date,sales\n03/04/2026,5\n04/04/2026,6\n05/04/2026,7\n', { dateOrder: 'mdy' });
  assert.equal(mdy.series[0].every, 'monthly');
});

test('spacing: daily, weekly and monthly are detected', () => {
  assert.equal(detectSpacing([0, 1, 2, 3, 5]), 'daily');
  assert.equal(detectSpacing([0, 7, 14, 28]), 'weekly');
  assert.equal(detectSpacing(['2026-01-31', '2026-02-28', '2026-03-31'].map(s => parseDate(s))), 'monthly');
  assert.equal(detectSpacing(['2026-01-01', '2026-04-01', '2026-07-01'].map(s => parseDate(s))), null);
  assert.throws(() => load('date,sales\n2026-01-01,1\n2026-04-01,2\n2026-07-01,3\n'), /daily, weekly or monthly/);
});

test('gaps are never filled silently: the user is asked, and both answers work', () => {
  const text = 'date,sales\n' + days('2026-01-01', 10).filter((_, i) => i !== 4 && i !== 5).map((d, i) => `${d},${i + 1}`).join('\n');
  const asked = load(text);
  assert.equal(asked.series.length, 0);
  assert.equal(asked.questions[0].kind, 'gap');
  assert.equal(asked.questions[0].count, 2);
  assert.match(asked.questions[0].text, /2026-01-05/);
  assert.deepEqual(load(text, { gap: 'zero' }).series[0].values, [1, 2, 3, 4, 0, 0, 5, 6, 7, 8]);
  assert.deepEqual(load(text, { gap: 'missing' }).series[0].values, [1, 2, 3, 4, null, null, 5, 6, 7, 8]);
});

test('an empty cell is a gap too, and an unreadable cell is reported', () => {
  const r = load('date,sales\n2026-01-01,5\n2026-01-02,\n2026-01-03,abc\n2026-01-04,8\n2026-01-05,9\n2026-01-06,4\n2026-01-07,6\n', { gap: 'missing' });
  assert.deepEqual(r.series[0].values, [5, null, null, 8, 9, 4, 6]);
  assert.match(r.notes.join(' '), /1 cell could not be read/);
});

test('repeated dates are added up by default, and counted', () => {
  const text = 'date,sales\n2026-01-01,5\n2026-01-01,7\n2026-01-02,3\n2026-01-03,4\n';
  const r = load(text);
  assert.deepEqual(r.series[0].values, [12, 3, 4]);
  assert.equal(r.series[0].issues.repeats, 1);
  assert.deepEqual(load(text, { repeats: 'last' }).series[0].values, [7, 3, 4]);
  assert.deepEqual(load(text, { repeats: 'mean' }).series[0].values, [6, 3, 4]);
});

test('leap years: 29 February is a day like any other, and its absence in other years is not a gap', () => {
  const leap = load('date,sales\n' + days('2024-02-26', 8).map((d, i) => `${d},${i}`).join('\n'));
  assert.equal(leap.questions.length, 0);
  assert.equal(leap.series[0].values.length, 8);
  assert.equal(labelOf(leap.series[0], 3), '2024-02-29');
  const plain = load('date,sales\n' + days('2023-02-26', 8).map((d, i) => `${d},${i}`).join('\n'));
  assert.equal(plain.questions.length, 0);
  assert.equal(labelOf(plain.series[0], 3), '2023-03-01');
  const monthly = load('month,sales\n2024-01-31,1\n2024-02-29,2\n2024-03-31,3\n2024-04-30,4\n');
  assert.equal(monthly.series[0].every, 'monthly');
  assert.deepEqual(monthly.series[0].values, [1, 2, 3, 4]);
});

test('a part-finished last period is spotted and left out, unless the user keeps it', () => {
  const text = 'date,sales\n' + days('2026-01-01', 45).map(d => `${d},10`).join('\n'); // ends 14 Feb
  const monthly = load(text, { every: 'monthly' });
  assert.deepEqual(monthly.series[0].values, [310]);
  assert.equal(monthly.preview[0].issues.partial, 'incomplete');
  assert.deepEqual(monthly.preview[0].issues.droppedLast, { label: '2026-02', value: 140 });
  assert.deepEqual(load(text, { every: 'monthly', lastPeriod: 'keep' }).series[0].values, [310, 140]);
  const month = 'month,sales\n2026-01,5\n2026-02,6\n2026-03,2\n';
  assert.equal(load(month, { today: parseDate('2026-03-10') }).series[0].values.length, 2);
  assert.equal(load(month, { today: parseDate('2026-04-02') }).series[0].values.length, 3);
});

test('days are grouped into weeks that start on Monday, and a part week at the start is left out', () => {
  const r = load('date,sales\n' + days('2026-01-01', 25).map(d => `${d},1`).join('\n'), { every: 'weekly' }); // Thu 1 Jan to Sun 25 Jan
  assert.deepEqual(r.series[0].values, [7, 7, 7]);
  assert.equal(labelOf(r.series[0], 0), '2026-01-05');
  assert.equal(r.series[0].issues.droppedFirst, true);
});

test('a long table with a product column gives one series per product', () => {
  const text = 'Date,Product,Qty\n2026-01-01,Tea,5\n2026-01-01,Soap,2\n2026-01-02,Tea,6\n2026-01-03,Tea,7\n2026-01-03,Soap,1\n';
  const table = readTable(text);
  assert.deepEqual(guessColumns(table), { date: 'Date', values: ['Qty'], product: 'Product' });
  const asked = buildSeries(table);
  assert.equal(asked.questions[0].kind, 'gap');
  const r = buildSeries(table, { gap: 'zero' });
  assert.deepEqual(r.series.map(s => [s.name, s.values]), [['Tea', [5, 6, 7]], ['Soap', [2, 0, 1]]]);
});

test('a wide table gives one series per number column, and Indian grouping is noticed', () => {
  const r = load('Month,Tea,Soap\nJan 2026,"1,20,000","45,000"\nFeb 2026,"1,35,500","47,250"\nMar 2026,"1,10,250","51,000"\n');
  assert.deepEqual(r.series.map(s => s.name), ['Tea', 'Soap']);
  assert.deepEqual(r.series[0].values, [120000, 135500, 110250]);
  assert.equal(r.indian, true);
  assert.equal(r.series[0].every, 'monthly');
});

test('a file without a header row, and helpful errors', () => {
  assert.deepEqual(load('2026-01-01,5\n2026-01-02,6\n2026-01-03,7\n').series[0].values, [5, 6, 7]);
  assert.throws(() => load(''), /empty/);
  assert.throws(() => load('a,b\nx,y\n'), /No date column/);
  assert.throws(() => load('date,sales\n2026-01-01,5\n2026-01-02,6\n', { date: 'nope' }), /no column called "nope"/);
});

test('pasted cells: tabs between cells, with numbers and dates as the spreadsheet shows them', () => {
  const pasted = 'Date\tShop sales\tNote\r\n01-Jan-2026\t1,23,456\t\r\n02-Jan-2026\t98,500.50\tmarket day, busy\r\n03-Jan-2026\t₹ 1,02,000\t\r\n\r\n';
  const table = readTable(pasted);
  assert.deepEqual(table.headers, ['Date', 'Shop sales', 'Note']);
  assert.equal(table.rows.length, 3);
  assert.equal(table.rows[1][2], 'market day, busy', 'a comma inside a pasted cell does not split it');
  const loaded = buildSeries(table, {});
  assert.deepEqual(loaded.series[0].values, [123456, 98500.5, 102000]);
  assert.equal(loaded.indian, true);
  // Rows of cells from any source make the same table as the same cells read from text.
  const fromRows = tableFromRows([['Date', 'Shop sales', 'Note'], [' 01-Jan-2026 ', '1,23,456', null], [], ['02-Jan-2026', '98,500.50', 'market day, busy'], ['03-Jan-2026', '₹ 1,02,000']]);
  assert.deepEqual(buildSeries(fromRows, {}).series, loaded.series);
  assert.equal(fromRows.unclosedQuote, false);
});
