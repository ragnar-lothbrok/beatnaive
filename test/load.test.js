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
  assert.match(asked.questions[0].text, /3 April 2026 \(day first\) or 4 March 2026 \(month first\)/);
  assert.deepEqual([asked.preview, asked.settings, asked.indian], [[], null, false], 'the same shape as any other answer');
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
  assert.equal(detectSpacing(['2026-01-01', '2026-04-01', '2026-07-01'].map(s => parseDate(s))), 'quarterly');
  assert.equal(detectSpacing(['2024-04-01', '2025-04-01', '2026-04-01'].map(s => parseDate(s))), 'yearly');
  assert.equal(detectSpacing(['2026-01-01', '2026-03-01', '2026-05-01'].map(s => parseDate(s))), null);
  assert.throws(() => load('date,sales\n2026-01-01,1\n2026-03-01,2\n2026-05-01,3\n'), /not evenly spaced/);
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

test('separator: one that is only inside some cells does not split the file', () => {
  const read = text => parseCSV(text).delimiter;
  assert.equal(read('Date,Note,Sales\n2024-01-01,tea; milk,5\n2024-01-02,,6\n'), ',');
  assert.equal(read('Date,Note,Sales\n2024-01-01,a\tb,5\n'), ',');
  assert.equal(read('Date;Sales\n2024-01-01;1,5\n\n2024-01-02;2,5\n'), ';');
  assert.equal(read('Date\tSales\r\n2024-01-01\t1,500\r\n'), '\t');
  assert.equal(read('Date|Sales\n2024-01-01|1\n'), '|');
  assert.equal(read('Date;Sales'), ';');
  assert.equal(read('"a;b",c\n"d;e",f'), ',');
  assert.equal(read(''), ',');
});

test('quarters: read in several layouts, keep an uneven first month, and add up from months', () => {
  for (const cells of [['2024-Q1', '2024-Q2', '2024-Q3', '2024-Q4'], ['Q1 2024', 'Q2 2024', 'Q3 2024', 'Q4 2024'], ['2024-01-01', '2024-04-01', '2024-07-01', '2024-10-01'], ['31/03/2024', '30/06/2024', '30/09/2024', '31/12/2024']]) {
    const s = load('Quarter,Sales\n' + cells.map((c, i) => `${c},${i + 1}`).join('\n')).series[0];
    assert.equal(s.every, 'quarterly', cells[0]);
    assert.deepEqual(s.values, [1, 2, 3, 4], cells[0]);
  }
  const s = load('Quarter,Sales\n2024-Q1,1\n2024-Q2,2\n2024-Q4,4\n', { gap: 'missing' }).series[0];
  assert.deepEqual([s.values, labelOf(s, 0), labelOf(s, 2), labelOf(s, 4)], [[1, 2, null, 4], '2024-Q1', '2024-Q3', '2025-Q1']);
  // Quarters that start in February keep their own months.
  const odd = load('Quarter start,Sales\n2024-02-01,1\n2024-05-01,2\n2024-08-01,3\n2024-11-01,4\n').series[0];
  assert.deepEqual([odd.values, labelOf(odd, 0), labelOf(odd, 3), labelOf(odd, 4)], [[1, 2, 3, 4], '2024-02', '2024-11', '2025-02']);
  const months = 'Month,Sales\n' + Array.from({ length: 14 }, (_, i) => `${2024 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')},${i + 1}`).join('\n');
  const q = load(months, { every: 'quarterly' });
  assert.deepEqual(q.series[0].values, [6, 15, 24, 33], 'January and February 2025 are only part of a quarter');
  assert.deepEqual(q.series[0].issues.droppedLast, { label: '2025-Q1', value: 27 });
  assert.deepEqual(load(months, { every: 'quarterly', repeats: 'mean' }).series[0].values, [2, 5, 8, 11]);
});

test('years: a column of bare years is read as years, but sales of 2,019 are not', () => {
  const s = load('Year,Sales\n2019,2020\n2020,2021\n2021,2035\n2022,2040\n').series[0];
  assert.deepEqual([s.name, s.every, s.values, labelOf(s, 0), labelOf(s, 4)], ['Sales', 'yearly', [2020, 2021, 2035, 2040], '2019', '2023']);
  const year = load('Year ending,Sales\n2022-03-31,5\n2023-03-31,6\n2024-03-31,7\n').series[0];
  assert.deepEqual([year.every, year.values, labelOf(year, 0)], ['yearly', [5, 6, 7], '2022-03 year']);
  assert.deepEqual(load('Year,Sales\n2019,1\n2020,2\n2021,3\n2022,4\n', { leaveOut: ['2020'] }).series[0].values, [1, null, 3, 4]);
  const daily = load('Date,Sales\n' + days('2022-12-30', 400).map(d => `${d},1`).join('\n'), { every: 'yearly' }).series[0];
  assert.deepEqual([daily.values, labelOf(daily, 0)], [[365], '2023']);
});

test('hours: on-the-hour rows are hourly, bills with a time of day stay daily', () => {
  const hour = i => `${isoDay(20000 + Math.floor(i / 24))} ${String(i % 24).padStart(2, '0')}:00`;
  const rows = Array.from({ length: 72 }, (_, i) => i).filter(i => i !== 30).map(i => `${hour(i)},${i}`).join('\n');
  const asked = load('Time,Visits\n' + rows);
  assert.match(asked.questions[0].text, /^1 hour has no number \(for example .* 06:00\)/);
  const s = load('Time,Visits\n' + rows, { gap: 'missing' }).series[0];
  assert.deepEqual([s.every, s.values.length, s.values[30], s.values[71], labelOf(s, 72)], ['hourly', 72, null, 71, `${isoDay(20003)} 00:00`]);
  assert.deepEqual(load('Time,Visits\n' + rows, { gap: 'zero', every: 'daily' }).series[0].values, [276, 852 - 30, 1428]);
  const left = load('Time,Visits\n' + rows, { gap: 'missing', leaveOut: [hour(5)] }).series[0];
  assert.deepEqual([left.values[4], left.values[5], left.values[6]], [4, null, 6]);
  const pm = 'Time,Visits\n' + Array.from({ length: 48 }, (_, i) => `${1 + Math.floor(i / 24)}/13/2024 ${(i % 12) || 12}:00 ${i % 24 < 12 ? 'AM' : 'PM'},${i}`.replace(/^(\d)\/13/, (_, d) => `1/${12 + Number(d)}`)).join('\n');
  assert.deepEqual(load(pm).series[0].values, Array.from({ length: 48 }, (_, i) => i));
  const bills = 'Date,Amount\n' + days('2024-01-01', 30).flatMap(d => [`${d} 10:12,5`, `${d} 17:45,6`]).join('\n');
  const b = load(bills).series[0];
  assert.deepEqual([b.every, b.values.length, b.values[0]], ['daily', 30, 11]);
});

test('spacings: every allowed step up adds up to the same total', () => {
  const text = 'Date,Sales\n' + days('2023-01-01', 731).map((d, i) => `${d},${i % 9}`).join('\n');
  const total = Array.from({ length: 731 }, (_, i) => i % 9).reduce((a, b) => a + b, 0);
  for (const every of ['daily', 'monthly', 'quarterly', 'yearly']) assert.equal(load(text, { every }).series[0].values.reduce((a, b) => a + b, 0), total, every);
  assert.throws(() => load(text, { every: 'hourly' }), /cannot be split into hourly/);
  const weeks = 'Week,Sales\n' + [0, 7, 14, 21].map(i => `${isoDay(19000 + i)},1`).join('\n');
  assert.throws(() => load(weeks, { every: 'quarterly' }), /some weeks fall in two months/);
});
