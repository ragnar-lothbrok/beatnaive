import test from 'node:test';
import assert from 'node:assert/strict';
import { analyse, rangeFrom, rangeForTotal, needFor, METHODS, toCSV, safeCell, readTable, buildSeries } from '../src/index.js';
import { rng, KINDS } from '../eval/generate.js';

const monthly = (values, options) => analyse({ name: 'x', every: 'monthly', start: 24312, values }, options);
const made = (kind, n, seed = 1, m = 12) => KINDS[kind](n, rng(seed), m);

test('no look-ahead: changing later values does not change any earlier forecast', () => {
  const y = made('seasonalTrend', 60);
  for (const method of METHODS.filter(m => m.id !== 'tsb' && m.id !== 'waves')) {
    for (const cut of [30, 41]) {
      const a = method.fit(y.slice(0, cut), 12);
      const changed = y.map((v, i) => (i >= cut ? v * 7 + 1000 : v));
      const b = method.fit(changed.slice(0, cut), 12);
      assert.deepEqual(a.forecast(6), b.forecast(6), method.id);
      // One-step values inside a fit only use the values before them.
      const c = method.fit(changed, 12);
      const full = method.fit(y, 12);
      if (method.kind === 'baseline') assert.deepEqual(c.fitted.slice(0, cut + 1), full.fitted.slice(0, cut + 1), method.id);
    }
  }
});

test('no look-ahead: changing the last year changes only the test points that reach into it', () => {
  const base = made('seasonalTrend', 72, 3);
  const other = base.map((v, i) => (i >= 60 ? 5000 - v : v));
  const a = monthly(base, { horizon: 3, tests: 20, keepPoints: true });
  const b = monthly(other, { horizon: 3, tests: 20, keepPoints: true });
  let same = 0, different = 0;
  for (const row of a.methods) {
    const twin = b.methods.find(m => m.id === row.id);
    for (const [i, point] of row.points.entries()) {
      assert.equal(point.at, twin.points[i].at);
      if (point.at + 3 <= 60) { assert.equal(point.miss, twin.points[i].miss, `${row.id} at ${point.at}`); same++; }
      else if (point.miss !== twin.points[i].miss) different++;
    }
  }
  assert.ok(same >= 8 * 5 && different > 50, `${same} unchanged, ${different} changed`);
});

test('no look-ahead: a method is never handed values at or after its test point', () => {
  const y = made('seasonal', 60, 5);
  const seen = [];
  const originals = METHODS.map(m => m.fit);
  METHODS.forEach((m, i) => { m.fit = (train, s) => { seen.push({ id: m.id, train: [...train] }); return originals[i](train, s); }; });
  try { monthly(y, { horizon: 4, tests: 10 }); } finally { METHODS.forEach((m, i) => { m.fit = originals[i]; }); }
  assert.ok(seen.length > 50);
  for (const call of seen) assert.deepEqual(call.train, y.slice(0, call.train.length));
  const lengths = [...new Set(seen.map(c => c.train.length))].sort((a, b) => a - b);
  assert.deepEqual(lengths, [47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 60]);
});

test('known season: a seasonal model is called better than every simple method', () => {
  const r = monthly(made('seasonalTrend', 96, 2), { horizon: 3 });
  assert.equal(r.verdict.kind, 'better');
  assert.match(r.chosen, /^hw_/);
  assert.equal(r.reference, 'seasonal');
  assert.match(r.verdict.detail, /best of several/);
  const row = r.methods.find(m => m.id === r.chosen);
  assert.ok(row.mase < 0.8 && row.vsSeasonal < 0.8);
});

test('noise, a random walk and a seasonal random walk: the matching simple method is kept', () => {
  const noise = monthly(made('noise', 96, 4), { horizon: 3 });
  assert.equal(noise.verdict.headline, 'Nothing here beats the plain average. Use that.');
  const walk = monthly(made('walk', 96, 4), { horizon: 3 });
  assert.equal(walk.verdict.headline, 'Nothing here beats repeating the last value. Use that.');
  const seasonalWalk = monthly(made('seasonalWalk', 96, 4), { horizon: 3 });
  assert.equal(seasonalWalk.verdict.headline, 'Nothing here beats repeating last year. Use that.');
  assert.equal(seasonalWalk.chosen, 'seasonal');
});

test('short history: says there is not enough to tell, shows no range, and still forecasts', () => {
  const r = monthly([5, 7, 6, 8, 7, 9], { horizon: 3 });
  assert.equal(r.verdict.kind, 'tooShort');
  assert.equal(r.verdict.headline, 'Not enough history to tell.');
  assert.equal(r.range.level, null);
  assert.equal(r.forecast.length, 3);
  assert.ok(r.forecast.every(f => f.value === 9 && f.low === null));
  assert.equal(monthly([5]).verdict.kind, 'tooShort');
  assert.equal(monthly([]).verdict.kind, 'tooShort');
  // 18 months: enough to test, not enough for the seasonal comparison.
  const some = monthly(made('noise', 18, 2), { horizon: 3 });
  assert.match(some.notes.join(' '), /not enough history to test "Same period last season"/);
  assert.equal(some.methods.find(m => m.id === 'hw_add').result, 'notTested');
});

test('all zeros and a constant series: no crash, no win, a flat forecast', () => {
  const zeros = monthly(Array(48).fill(0), { horizon: 3 });
  assert.equal(zeros.verdict.kind, 'baseline');
  assert.ok(zeros.forecast.every(f => f.value === 0 && f.low === 0 && f.high === 0));
  assert.match(zeros.notes.join(' '), /Every number is zero/);
  assert.equal(zeros.unusual.length, 0);
  const flat = monthly(Array(48).fill(250), { horizon: 3 });
  assert.equal(flat.verdict.kind, 'baseline');
  assert.ok(flat.forecast.every(f => f.value === 250));
  assert.ok(flat.methods.every(m => m.mase === null), 'MASE is not defined when the past never changes');
  assert.match(flat.verdict.detail, /nothing to improve/);
});

test('one huge outlier is flagged as unusual, once, and nothing breaks', () => {
  const y = made('seasonal', 72, 6);
  y[40] = 5000;
  const r = monthly(y, { horizon: 3 });
  assert.ok(r.unusual.some(u => u.index === 40 && u.value === 5000));
  assert.ok(r.unusual.length <= 3, `flagged ${r.unusual.map(u => u.index)}`);
  assert.ok(r.forecast.every(f => Number.isFinite(f.value)));
  const calm = monthly(made('seasonal', 72, 6), { horizon: 3 });
  assert.equal(calm.unusual.length, 0);
});

test('missing values: methods run over them, and they are not scored', () => {
  const y = made('seasonalTrend', 72, 8);
  [10, 11, 30, 55, 66].forEach(i => { y[i] = null; });
  const r = monthly(y, { horizon: 3 });
  assert.ok(r.forecast.every(f => Number.isFinite(f.value)));
  assert.ok(r.methods.filter(m => m.tests).every(m => Number.isFinite(m.miss)));
  const lead = monthly([null, null, ...made('noise', 40, 1)], { horizon: 3 });
  assert.equal(lead.offset, 2);
});

test('ranges: only shown when there are enough past misses, and 95% needs 39', () => {
  assert.equal(needFor(0.8), 9);
  assert.equal(needFor(0.95), 39);
  assert.equal(rangeFrom([1, 2, 3, 4, 5, 6, 7, 8], 0.8), null);
  assert.deepEqual(rangeFrom([1, 2, 3, 4, 5, 6, 7, 8, 9], 0.8), { low: 1, high: 9 });
  assert.equal(rangeFrom(Array.from({ length: 38 }, (_, i) => i), 0.95), null);
  assert.deepEqual(rangeFrom(Array.from({ length: 39 }, (_, i) => i), 0.95), { low: 0, high: 38 });
  const few = monthly(made('noise', 40, 3), { horizon: 3, level: 0.95 });
  assert.equal(few.range.level, 0.8);
  assert.match(few.range.reason, /95% range needs 39 past misses/);
  const many = monthly(made('noise', 120, 3), { horizon: 3, level: 0.95 });
  assert.equal(many.range.level, 0.95);
  const tiny = monthly(made('noise', 20, 3), { horizon: 3 });
  assert.equal(tiny.range.level, null);
  assert.match(tiny.range.reason, /No range is shown/);
  const r = monthly(made('noise', 96, 3), { horizon: 3 });
  assert.ok(r.forecast.every(f => f.low <= f.value && f.value <= f.high));
  assert.ok(r.range.coverage > 0.5 && r.range.coverage <= 1);
  assert.ok(r.totals[2].low < r.totals[2].value && r.totals[2].value < r.totals[2].high);
});

test('numbers that never go below zero get forecasts and ranges that do not either', () => {
  const r = monthly(made('slow', 96, 2), { horizon: 3 });
  assert.ok(r.forecast.every(f => f.value >= 0 && f.low >= 0));
  const falling = monthly(Array.from({ length: 30 }, (_, i) => Math.max(0, 60 - 3 * i)), { horizon: 6 });
  assert.ok(falling.forecast.every(f => f.value >= 0));
});

test('a slow seller with many zeros gets the slow-seller method tried', () => {
  const r = analyse({ name: 'x', every: 'weekly', values: made('slow', 150, 9) }, { horizon: 4 });
  const row = r.methods.find(m => m.id === 'tsb');
  assert.ok(row.tests > 0 && Number.isFinite(row.miss));
  assert.equal(r.methods.find(m => m.id === 'hw_mul').result, 'notTested');
  const busy = monthly(made('seasonal', 60, 1), { horizon: 3 });
  assert.equal(busy.methods.find(m => m.id === 'tsb').reason, 'only for series with zeros');
});

test('several products: each is judged on its own', () => {
  const rows = ['date,product,qty'];
  const tea = made('seasonalTrend', 72, 11), soap = made('walk', 72, 12);
  for (let i = 0; i < 72; i++) {
    const month = `${2020 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
    rows.push(`${month},Tea,${tea[i].toFixed(1)}`, `${month},Soap,${soap[i].toFixed(1)}`);
  }
  const { series } = buildSeries(readTable(rows.join('\n')));
  assert.deepEqual(series.map(s => s.name), ['Tea', 'Soap']);
  const results = series.map(s => analyse(s, { horizon: 3 }));
  assert.equal(results[0].verdict.kind, 'better');
  assert.equal(results[1].chosen, 'last');
  const csv = toCSV(series.map((s, i) => [s, results[i]]));
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 7);
  assert.match(lines[1], /^Tea,2026-01,/);
  assert.match(lines[4], /^Soap,2026-01,.*Last value,none,12,/);
});

test('CSV export: text that a spreadsheet could run as a formula is defused, numbers are left alone', () => {
  assert.equal(safeCell('=HYPERLINK("http://x","y")'), `"'=HYPERLINK(""http://x"",""y"")"`);
  assert.equal(safeCell('+1+1'), "'+1+1");
  assert.equal(safeCell('-cmd'), "'-cmd");
  assert.equal(safeCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(safeCell(-12.5), '-12.5');
  assert.equal(safeCell('Tea, green'), '"Tea, green"');
  const series = { name: '=cmd|calc', every: 'monthly', start: 24312, values: made('noise', 40, 1) };
  const csv = toCSV([[series, analyse(series, { horizon: 2 })]]);
  assert.match(csv.split('\r\n')[1], /^'=cmd\|calc,2029-05,/);
});

test('options: steps ahead, season length, number of test points and a shorter list of methods', () => {
  const y = made('seasonal', 96, 2);
  const r = monthly(y, { horizon: 5, tests: 12, methods: ['ses'] });
  assert.equal(r.forecast.length, 5);
  assert.equal(r.tests, 12);
  assert.deepEqual(r.methods.map(m => m.id), ['last', 'seasonal', 'average', 'ses']);
  const quarter = monthly(made('seasonal', 96, 2, 4), { horizon: 2, season: 4 });
  assert.equal(quarter.season, 4);
  assert.equal(quarter.verdict.kind, 'better');
});

test('series with nothing to find: a model is almost never called better', () => {
  let wins = 0;
  for (let seed = 100; seed < 120; seed++) for (const kind of ['noise', 'walk', 'seasonalWalk']) {
    if (monthly(made(kind, 72, seed), { horizon: 3 }).verdict.kind === 'better') wins++;
  }
  assert.ok(wins <= 3, `${wins} of 60 were called better; the measured rate is about 1 in 40 (see eval/results.md)`);
});

test('two patterns at once: a yearly wave on top of the weekly pattern is found, and later values are never used', () => {
  const y = made('weekAndYear', 900, 7), known = y.slice(0, 886);
  const waves = METHODS.find(m => m.id === 'waves');
  const a = waves.fit(known, 7).forecast(14), b = waves.fit(y.map((v, i) => (i < 886 ? v : 9999)).slice(0, 886), 7).forecast(14);
  assert.deepEqual(a, b);
  const r = analyse({ name: 'x', every: 'daily', values: known }, { horizon: 14, tests: 20 });
  assert.equal(r.chosen, 'waves', r.verdict.headline);
  const off = f => f.reduce((s, v, i) => s + Math.abs(v - y[886 + i]), 0) / 14;
  assert.ok(off(r.forecast.map(f => f.value)) < off(known.slice(-7).concat(known.slice(-7))), 'closer than repeating last week');
  assert.match(waves.why(y.slice(0, 700), 7), /needs 731 periods/);
  assert.match(waves.why(y, 12), /only for hourly, daily and weekly/);
});

test('weekly data follows a year of 365.25 days, not 52 weeks', () => {
  const y = Array.from({ length: 420 }, (_, t) => 200 + 80 * Math.sin((2 * Math.PI * t * 7) / 365.25));
  const waves = METHODS.find(m => m.id === 'waves'), same = METHODS.find(m => m.id === 'seasonal');
  const off = m => m.fit(y.slice(0, 400), 52).forecast(20).reduce((s, v, i) => s + Math.abs(v - y[400 + i]), 0) / 20;
  assert.ok(off(waves) < 0.1 && off(same) > 0.5, `${off(waves)} and ${off(same)}`);
});

test('slow sellers are judged by the typical miss, so forecasting too low does not look good', () => {
  const values = Array.from({ length: 72 }, (_, i) => (i % 3 === 0 ? 6 : 0));
  const r = monthly(values, { horizon: 3, season: 1 });
  assert.equal(r.measure, 'rms');
  const last = r.methods.find(m => m.id === 'last'); // right 5 times in 9 and off by 6 otherwise: 2.67 on average, 4 by squares
  assert.ok(Math.abs(last.miss - 4) < 0.05, String(last.miss));
  assert.equal(monthly(made('noise', 72, 3), { horizon: 3 }).measure, 'average');
});

test('the range for a total is wider when the test points share most of their periods', () => {
  const errors = Array.from({ length: 41 }, (_, i) => i - 20), plain = rangeFrom(errors, 0.8);
  assert.deepEqual(rangeForTotal(errors, 0.8, 1), plain);
  const six = rangeForTotal(errors, 0.8, 6), fourteen = rangeForTotal(errors, 0.8, 14);
  assert.ok(six.high > plain.high && fourteen.high > six.high && six.low < plain.low);
  // By hand: 41 / 6 = 6.83 pieces, t with 5.83 degrees of freedom 1.4457 over 1.2816, times sqrt(1 + 1 / 6.83).
  assert.ok(Math.abs(six.high / plain.high - 1.208) < 0.004, String(six.high / plain.high));
});
