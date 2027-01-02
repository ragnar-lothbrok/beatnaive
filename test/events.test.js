// Marked dates: festivals and sales that move, and what they did to the numbers.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { analyse, easter, eventShares, readEvent, KNOWN_EVENTS, parseDate, isoDay } from '../src/index.js';
import { calendar } from '../src/load.js';
import { rng } from '../eval/generate.js';

const near = (a, b, gap, text) => assert.ok(Math.abs(a - b) <= gap, `${text ?? ''} ${a} is not within ${gap} of ${b}`);

test('Easter Sunday is right for known years', () => {
  for (const day of ['2000-04-23', '2008-03-23', '2011-04-24', '2016-03-27', '2019-04-21', '2024-03-31', '2025-04-20', '2026-04-05', '2038-04-25']) assert.equal(isoDay(easter(Number(day.slice(0, 4)))), day);
});

test('the built-in Diwali and Eid dates fit the new moon', () => {
  // Average new moons counted from the one of 6 January 2000, 18:14 UTC. The true moment can be over half a day away.
  const month = 29.530588861, first = parseDate('2000-01-06') + 18.23 / 24;
  const sinceNewMoon = noon => { const x = (noon - first) / month; return (x - Math.round(x)) * month; };
  for (const d of KNOWN_EVENTS.diwali.dates) near(sinceNewMoon(parseDate(d) + 0.5), 0, 1.8, `Diwali ${d}:`);
  for (const d of KNOWN_EVENTS.eid.dates) near(sinceNewMoon(parseDate(d) + 0.5), 1.6, 1.8, `Eid ${d}:`);
  for (const d of KNOWN_EVENTS.diwali.dates) assert.match(d, /-(10-(1[5-9]|2\d|3[01])|11-(0\d|1[0-5]))$/);
  // Eid moves about 11 days earlier each year.
  const eid = KNOWN_EVENTS.eid.dates.map(d => parseDate(d));
  eid.slice(1).forEach((d, i) => near(d - eid[i], 354.4, 1.5, `Eid ${KNOWN_EVENTS.eid.dates[i + 1]}:`));
});

test('an event is split between the periods it falls in', () => {
  const event = readEvent({ name: 'Festival', dates: '2024-11-02', before: 7 });
  const monthly = eventShares({ every: 'monthly', start: 2024 * 12 + 8, anchor: 0, values: [1, 1] }, [event], 2)[0];
  [0, 6 / 8, 2 / 8, 0].forEach((x, i) => near(monthly.share[i], x, 1e-9, `month ${i}`));
  const daily = eventShares({ every: 'daily', start: parseDate('2024-10-25'), anchor: 0, values: Array(5).fill(1) }, [event], 6)[0];
  assert.deepEqual(daily.share, [0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0]);
});

// Monthly sales with a fixed yearly shape, and a festival that moves between October and November.
function festival(lift, seed = 5, n = 93) {
  const cal = calendar('monthly'), start = 2017 * 12, days = KNOWN_EVENTS.diwali.dates.map(d => parseDate(d)), r = rng(seed);
  const all = Array.from({ length: n + 3 }, (_, t) => {
    let share = 0;
    for (let d = cal.start(start + t); d < cal.start(start + t + 1); d++) if (days.some(e => d >= e - 7 && d <= e)) share += 1 / 8;
    return 200 * (1 + 0.2 * Math.sin((2 * Math.PI * t) / 12)) * (1 + lift * share) + 4 * r.normal();
  });
  return { series: { name: 'Sweets', every: 'monthly', start, anchor: 0, values: all.slice(0, n) }, future: all.slice(n) };
}
const events = [{ name: 'Diwali', dates: KNOWN_EVENTS.diwali.dates, before: 7 }];

test('a moving festival is measured from the past and moved to its coming date', () => {
  const { series, future } = festival(0.6);
  const marked = analyse(series, { events }), plain = analyse(series);
  near(marked.events[0].effect, 0.6, 0.08, 'effect');
  assert.deepEqual(marked.events[0].ahead, [1], 'the festival falls in October 2024, the first month ahead');
  const miss = r => r.forecast.reduce((s, f, k) => s + Math.abs(f.value - future[k]), 0) / 3;
  assert.ok(miss(marked) < miss(plain) / 2, `${miss(marked)} against ${miss(plain)}`);
  assert.ok(marked.eventTest.miss < 0.8 * marked.eventTest.without, 'and the test points say so');
  assert.equal(plain.events.length, 0);
  assert.equal(plain.eventTest, undefined);
});

test('marked dates see no later numbers, and dates with no past are not guessed', () => {
  const { series } = festival(0.6);
  const points = r => r.methods.map(m => m.points.filter(p => p.at <= 80));
  const changed = { ...series, values: series.values.map((v, t) => (t > 83 ? 9999 : v)) };
  const options = { events, keepPoints: true, tests: 30 };
  assert.deepEqual(points(analyse(changed, options)), points(analyse(series, options)));
  const coming = analyse(series, { events: [{ name: 'First sale', dates: ['2024-11-05'] }] });
  assert.equal(coming.events[0].effect, null);
  assert.ok(coming.notes.some(x => /"First sale" has no marked date inside the history/.test(x)));
  assert.deepEqual(coming.forecast.map(f => f.value), analyse(series).forecast.map(f => f.value));
});

test('two events that overlap are told apart', () => {
  const r = rng(3), start = parseDate('2023-01-01'), sale = ['2023-03-10', '2023-06-10', '2023-09-10', '2023-12-25'], feast = ['2023-04-15', '2023-08-15', '2023-12-25'];
  const on = (list, d) => list.some(x => Math.abs(parseDate(x) - d) <= 1);
  const values = Array.from({ length: 400 }, (_, t) => 100 * (1 + (on(sale, start + t) ? 0.5 : 0) + (on(feast, start + t) ? 1 : 0)) + 2 * r.normal());
  const out = analyse({ name: 'x', every: 'daily', start, anchor: 0, values }, { tests: 10, events: [{ name: 'Sale', dates: sale, before: 1, after: 1 }, { name: 'Feast', dates: feast, before: 1, after: 1 }] });
  near(out.events[0].effect, 0.5, 0.05); near(out.events[1].effect, 1, 0.05);
});

test('dates that cannot be read stop with a clear message', () => {
  assert.throws(() => readEvent({ name: 'Sale', dates: 'soon' }), /"soon" in "Sale" is not a date/);
  assert.throws(() => readEvent({ name: 'Sale', dates: ' ' }), /"Sale" has no dates/);
  assert.throws(() => readEvent({ name: 'Sale', dates: '2024-01-01', before: 99 }), /whole number from 0 to 60/);
  assert.deepEqual(readEvent({ name: 'Sale', dates: '05/04/2024; 2024-04-05', before: '2' }, 'mdy').days, [parseDate('2024-05-04'), parseDate('2024-04-05')].sort((a, b) => a - b));
});

test('command line: --event and --event-days', () => {
  const run = (...args) => execFileSync(process.execPath, ['bin/beatnaive.js', 'samples/shop-monthly-sales.csv', ...args], { encoding: 'utf8', cwd: new URL('..', import.meta.url) });
  assert.match(run('--event', 'Spring sale=2022-02-10,2023-02-10,2024-02-10,2025-02-10'), /Spring sale: [+-]\d+% when it falls wholly in one period, from 3 marked periods\. In this forecast: 2025-02\./);
  const made = JSON.parse(run('--json', '--event', 'diwali', '--event-days', '3,1'));
  assert.equal(made.series[0].events[0].name, 'Diwali');
  for (const bad of [['--event', 'nothing'], ['--event-days', '7'], ['--event', 'easter', '--event-days', 'x'], ['--event', 'Sale=never']]) {
    const r = spawnSync(process.execPath, ['bin/beatnaive.js', 'samples/shop-monthly-sales.csv', ...bad], { encoding: 'utf8', cwd: new URL('..', import.meta.url) });
    assert.equal(r.status, 2, bad.join(' '));
    assert.doesNotMatch(r.stderr, /at .*\.js:\d+/);
  }
});
