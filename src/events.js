// Marked dates: festivals, sales and other events, past and coming. Each one may fall on a different date every year.
//
// The effect of an event is measured the plain way. The marked periods are hidden from a method while it learns,
// so they cannot bend its level or its season. What really happened in them is then compared with what the method
// expected, and the average difference, as a percentage, is applied to marked periods still to come.

import { parseDate, isoDay, dayNumber } from './dates.js';
import { calendar } from './load.js';

const present = v => v !== null && v !== undefined;

/** Western Easter Sunday, by the usual calendar arithmetic (Meeus, Jones and Butcher). */
export function easter(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = b >> 2, e = b % 4, g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - d - g + 15) % 30, i = c >> 2, k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return dayNumber(year, month, day);
}

// Main day of Diwali (Lakshmi Puja) in most of India, and Eid al-Fitr in India. The moon decides both, and some
// places keep the day before or after, so the page shows these dates for the user to check and change.
const DIWALI = ['2015-11-11', '2016-10-30', '2017-10-19', '2018-11-07', '2019-10-27', '2020-11-14', '2021-11-04', '2022-10-24',
  '2023-11-12', '2024-10-31', '2025-10-20', '2026-11-08', '2027-10-29', '2028-10-17', '2029-11-05', '2030-10-26'];
const EID = ['2015-07-18', '2016-07-07', '2017-06-26', '2018-06-16', '2019-06-05', '2020-05-25', '2021-05-14', '2022-05-03',
  '2023-04-22', '2024-04-11', '2025-03-31', '2026-03-21', '2027-03-10', '2028-02-27', '2029-02-15', '2030-02-05'];
/** Dates offered as a start. Every one of them should be checked against a local calendar. */
export const KNOWN_EVENTS = {
  diwali: { name: 'Diwali', dates: DIWALI, before: 7 },
  eid: { name: 'Eid al-Fitr', dates: EID, before: 7 },
  easter: { name: 'Easter', dates: Array.from({ length: 16 }, (_, i) => isoDay(easter(2015 + i))), before: 7 },
  christmas: { name: 'Christmas', dates: Array.from({ length: 16 }, (_, i) => `${2015 + i}-12-25`), before: 14 },
};

/** Checks one event and turns its dates into day numbers. `dates` may be a list or text split by commas, spaces or new lines. */
export function readEvent(event, order = 'dmy') {
  const name = String(event.name ?? '').trim() || 'Marked dates';
  const list = Array.isArray(event.dates) ? event.dates : String(event.dates ?? '').split(/[\n,;]+/);
  const days = [];
  for (const text of list.map(x => String(x).trim()).filter(Boolean)) {
    const day = parseDate(text, order);
    if (day === null) throw new Error(`"${text}" in "${name}" is not a date this tool can read.`);
    days.push(day);
  }
  if (!days.length) throw new Error(`"${name}" has no dates. Give at least one past date and the coming one.`);
  const count = (v, what) => {
    const n = v === undefined || v === '' ? 0 : Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 60) throw new Error(`The days ${what} "${name}" must be a whole number from 0 to 60.`);
    return n;
  };
  return { name, days: [...new Set(days)].sort((a, b) => a - b), before: count(event.before, 'before'), after: count(event.after, 'after') };
}

/**
 * How much of each event falls in each period of a series, from its first value to `ahead` periods past its last.
 * A whole event in one period is 1. An event of 8 days with 6 in October and 2 in November is 0.75 and 0.25.
 * For hourly and daily series every period inside the event counts in full.
 */
export function eventShares(series, events, ahead) {
  const cal = calendar(series.every, series.anchor), length = series.values.length + ahead;
  return events.map(event => {
    const share = new Array(length).fill(0), width = event.before + event.after + 1, fine = series.every === 'daily' || series.every === 'hourly';
    for (const day of event.days) for (let d = day - event.before; d <= day + event.after; d++) {
      const from = Math.round(cal.index(d)) - series.start;
      if (!fine) { if (from >= 0 && from < length) share[from] += 1 / width; continue; }
      for (let i = Math.max(0, from); i < length && cal.start(series.start + i) < d + 1; i++) share[i] = 1;
    }
    return { name: event.name, share };
  });
}

/** Hides the marked periods, so that a method learns the ordinary pattern only. */
export const hideEvents = (y, shares) => y.map((v, t) => (shares.some(e => e.share[t] > 0) ? null : v));

/**
 * The effect of each event, as a part of the ordinary number: 0.5 means half as much again.
 * y: what happened. expected: what the method expected without the event. Only periods in `y` are used.
 */
export function eventEffects(y, expected, shares) {
  const effects = shares.map(() => 0), seen = shares.map(() => 0);
  const rows = [];
  for (let t = 0; t < y.length; t++) {
    if (!present(y[t]) || !Number.isFinite(expected[t]) || !(Math.abs(expected[t]) > 1e-9)) continue;
    if (!shares.some(e => e.share[t] > 0)) continue;
    rows.push({ size: Math.abs(expected[t]), lift: (y[t] - expected[t]) / Math.abs(expected[t]), share: shares.map(e => e.share[t]) });
  }
  // Least squares, each period weighted by its ordinary size. A few rounds of one event at a time settle events that overlap.
  for (let round = 0; round < (shares.length > 1 ? 30 : 1); round++) shares.forEach((_, k) => {
    let top = 0, bottom = 0;
    for (const r of rows) if (r.share[k] > 0) {
      const others = r.share.reduce((s, x, j) => (j === k ? s : s + x * effects[j]), 0);
      top += r.size * r.share[k] * (r.lift - others); bottom += r.size * r.share[k] ** 2;
    }
    effects[k] = bottom > 0 ? top / bottom : 0;
  });
  shares.forEach((e, k) => { seen[k] = rows.filter(r => r.share[k] > 0).length; });
  return { effects, seen };
}

/** The expected number once the events of period `t` are added. */
export const withEvents = (value, t, shares, effects) => value + Math.abs(value) * shares.reduce((s, e, k) => s + (e.share[t] ?? 0) * effects[k], 0);

/** The other way round: what a past number would have been without the events. */
export const withoutEvents = (value, t, shares, effects) => {
  const times = 1 + Math.sign(value) * shares.reduce((s, e, k) => s + (e.share[t] ?? 0) * effects[k], 0);
  return times > 0.05 ? value / times : value;
};
