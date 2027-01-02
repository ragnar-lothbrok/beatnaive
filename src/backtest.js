// Rolling-origin testing, the verdict, ranges from past misses, and unusual points.

import { METHODS, methodById } from './methods.js';
import { UNITS } from './load.js';
import { readEvent, eventShares, hideEvents, eventEffects, withEvents, withoutEvents } from './events.js';

const present = v => v !== null && v !== undefined;
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
export const SEASON = { hourly: 24, daily: 7, weekly: 52, monthly: 12, quarterly: 4, yearly: 1 };
export const HORIZON = { hourly: 24, daily: 14, weekly: 8, monthly: 3, quarterly: 2, yearly: 1 };
/** What one season back is called. */
export const LAST_SEASON = { hourly: 'yesterday', daily: 'last week' };
export const MIN_TESTS = 6;       // fewer test points than this: "not enough history to tell"
export const MIN_TESTS_TO_WIN = 8; // a model needs at least this many to be called better
export const SLOW = 0.25;         // a slow seller: at least this share of its numbers are zero
export const MIN_GAIN = 0.05;     // and an average miss at least 5% smaller

// 99th percentile of Student's t, by degrees of freedom.
const T99 = [31.82, 6.965, 4.541, 3.747, 3.365, 3.143, 2.998, 2.896, 2.821, 2.764, 2.718, 2.681, 2.65, 2.624, 2.602,
  2.583, 2.567, 2.552, 2.539, 2.528, 2.518, 2.508, 2.5, 2.492, 2.485, 2.479, 2.473, 2.467, 2.462, 2.457];
const t99 = df => (df <= 30 ? T99[df - 1] : df <= 40 ? 2.44 : df <= 60 ? 2.41 : df <= 120 ? 2.375 : 2.34);

/** Is the average of `d` above zero by more than chance? Neighbouring test points overlap, so they count for less. */
export function clearlyAbove(d, overlap) {
  const n = d.length;
  if (n < 2) return { t: 0, clear: false };
  const avg = mean(d);
  const lags = Math.min(overlap, n - 2);
  let variance = d.reduce((s, v) => s + (v - avg) ** 2, 0) / n;
  for (let k = 1; k <= lags; k++) {
    let c = 0;
    for (let i = k; i < n; i++) c += (d[i] - avg) * (d[i - k] - avg);
    variance += 2 * (1 - k / (lags + 1)) * Math.max(0, c / n);
  }
  if (!(variance > 0)) return { t: 0, clear: false };
  const t = avg / Math.sqrt(variance / n);
  return { t, clear: t > t99(n - 1) };
}

function seasonalScale(train, m) {
  let sum = 0, n = 0;
  const lag = train.length > m && m > 1 ? m : 1;
  for (let t = lag; t < train.length; t++) if (present(train[t]) && present(train[t - lag])) { sum += Math.abs(train[t] - train[t - lag]); n++; }
  return n ? sum / n : 0;
}

/**
 * Fit on `train` and forecast h steps. `shares` are the marked dates, if any. Every method gets them, the simple ones
 * too: someone repeating last year by hand would also move the festival to its new date, so that is what has to be beaten.
 */
function forecastFrom(method, train, m, h, shares = []) {
  if (method.why(train, m)) return null;
  const marked = shares.length > 0;
  const learn = marked ? hideEvents(train, shares) : train;
  if (marked && (!learn.some(present) || method.why(learn, m))) return null;
  let fit = method.fit(learn, m);
  if (!fit) return null;
  if (marked) {
    const { effects, seen } = eventEffects(train, fit.fitted, shares);
    // The simple methods copy past numbers, so give them the past with the events taken out instead of holes.
    if (method.kind === 'baseline') fit = method.fit(train.map((v, t) => (present(v) ? withoutEvents(v, t, shares, effects) : v)), m);
    const plain = fit;
    fit = { ...plain, effects, seen, fitted: plain.fitted.map((v, t) => withEvents(v, t, shares, effects)),
      forecast: steps => plain.forecast(steps).map((v, k) => withEvents(v, train.length + k, shares, effects)) };
  }
  let f = fit.forecast(h);
  if (f.some(v => !Number.isFinite(v))) return null;
  if (train.every(v => !present(v) || v >= 0)) f = f.map(v => Math.max(0, v));
  return { f, fit };
}

/** The k-th smallest and largest misses that give a range of the wanted level, or null when there are too few. */
export function rangeFrom(errors, level) {
  const n = errors.length;
  const lowRank = Math.floor((n + 1) * tailOf(level) + 1e-9), highRank = n + 1 - lowRank;
  if (lowRank < 1 || highRank > n) return null;
  const s = [...errors].sort((a, b) => a - b);
  return { low: s[lowRank - 1], high: s[highRank - 1] };
}
/**
 * The same for a total over `steps` periods. Totals from neighbouring test points share most of their periods, so `n` of
 * them hold only about n / steps separate pieces of information. The range is widened around its middle the way a
 * prediction range from so small a sample is: by Student's t in place of the normal curve.
 */
export function rangeForTotal(errors, level, steps) {
  const r = rangeFrom(errors, level);
  if (!r || steps < 2) return r;
  const s = [...errors].sort((a, b) => a - b), middle = s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  const own = Math.max(2, errors.length / steps), wide = (tOver(level, own - 1) / tOver(level, Infinity)) * Math.sqrt(1 + 1 / own);
  return { low: middle + (r.low - middle) * wide, high: middle + (r.high - middle) * wide };
}
// Upper point of Student's t that leaves half of (1 - level) above it, by the Cornish-Fisher expansion in 1 / df.
function tOver(level, df) {
  const z = level === 0.95 ? 1.959964 : 1.281552, d = 1 / df;
  return z + (d * (z ** 3 + z)) / 4 + (d ** 2 * (5 * z ** 5 + 16 * z ** 3 + 3 * z)) / 96 + (d ** 3 * (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z)) / 384;
}
/** Fewest past misses that can support a range of this level. */
export const needFor = level => Math.ceil(1 / tailOf(level) - 1e-9) - 1;
const tailOf = level => Math.round((1 - level) * 1e6) / 2e6;

/**
 * Test every method on the past, pick one honestly, and forecast.
 * series: { name, every, values } with null for missing.
 * options: horizon, season, tests (most test points to use), level (0.8 or 0.95), methods (ids to try),
 *   events: marked dates, each { name, dates, before, after } (see src/events.js), dateOrder for reading those dates
 */
export function analyse(series, options = {}) {
  let first = series.values.findIndex(present);
  if (first < 0) first = series.values.length;
  const y = series.values.slice(first);
  const n = y.length;
  const m = options.season ?? SEASON[series.every] ?? 1;
  const H = Math.max(1, Math.round(options.horizon ?? HORIZON[series.every] ?? 3));
  const maxTests = Math.max(1, Math.round(options.tests ?? Math.max(40, 5 * H)));
  const wanted = options.level ?? 0.8;
  const tried = METHODS.filter(x => !options.methods || x.kind === 'baseline' || options.methods.includes(x.id));
  const nonNegative = y.every(v => !present(v) || v >= 0);
  // On items that often sell nothing, the average miss rewards forecasting too low: always saying zero can look best.
  // The root of the mean squared miss does not, so slow sellers are judged by that.
  const slow = nonNegative && y.filter(v => v === 0).length >= SLOW * y.filter(present).length && y.some(v => v > 0);
  const lossOf = e => (slow ? e * e : Math.abs(e)), back = v => (slow ? Math.sqrt(v) : v);
  const events = (options.events ?? []).map(e => readEvent(e, options.dateOrder));
  const shares = eventShares(series, events, H).map(e => ({ ...e, share: e.share.slice(first) }));
  const out = {
    name: series.name, every: series.every, offset: first, n, season: m, horizon: H, methods: [], notes: [],
    tests: 0, chosen: null, reference: null, verdict: null, forecast: [], totals: [], range: null, unusual: [], events: [], measure: slow ? 'rms' : 'average',
  };
  if (n < 2) {
    out.verdict = { kind: 'tooShort', headline: 'Not enough history to tell.', detail: 'There are fewer than two numbers here, so there is nothing to forecast from.' };
    return out;
  }

  // Test points. Start late enough for the seasonal baseline when history allows it.
  const seasonalPossible = m > 1 && n - H - m + 1 >= MIN_TESTS;
  const firstOrigin = Math.max(n - H - maxTests + 1, seasonalPossible ? m : Math.min(4, n - 1));
  const origins = [];
  for (let t = firstOrigin; t <= n - H; t++) origins.push(t);
  out.tests = origins.length;

  const runs = new Map(tried.map(x => [x.id, { method: x, byOrigin: new Map(), reason: null }]));
  for (const t of origins) {
    const train = y.slice(0, t);
    if (!train.some(present)) continue;
    const scale = seasonalScale(train, m);
    const actual = y.slice(t, t + H);
    if (!actual.some(present)) continue;
    for (const run of runs.values()) {
      const got = forecastFrom(run.method, train, m, H, shares);
      if (!got) continue;
      const errors = actual.map((a, k) => (present(a) ? a - got.f[k] : null));
      const seen = errors.filter(present);
      const whole = errors.every(present);
      let sum = 0;
      const cumulative = errors.map(e => (whole ? (sum += e) : null));
      run.byOrigin.set(t, { errors, loss: mean(seen.map(lossOf)), scale, cumulative });
    }
  }
  const stats = run => {
    const all = [], scaled = [];
    for (const o of run.byOrigin.values()) for (const e of o.errors) if (present(e)) {
      all.push(lossOf(e));
      if (o.scale > 0) scaled.push(Math.abs(e) / o.scale);
    }
    return { tests: run.byOrigin.size, miss: all.length ? back(mean(all)) : null, mase: scaled.length ? mean(scaled) : null };
  };
  const paired = (a, b) => { // misses of a and b on the test points they share
    const A = [], B = [];
    for (const [t, o] of a.byOrigin) if (b.byOrigin.has(t)) { A.push(o.loss); B.push(b.byOrigin.get(t).loss); }
    return { A, B };
  };

  // The baseline to beat: the best of the three simple ones on the same test points.
  const baselines = ['last', 'seasonal', 'average'].map(id => runs.get(id)).filter(r => r.byOrigin.size === runs.get('last').byOrigin.size && r.byOrigin.size > 0);
  let reference = null;
  for (const r of baselines) if (!reference || stats(r).miss < stats(reference).miss - 1e-12) reference = r;
  const seasonalRun = runs.get('seasonal');
  const enough = reference && reference.byOrigin.size >= MIN_TESTS;

  let chosen = reference, chosenGain = null;
  for (const run of runs.values()) {
    const s = stats(run), method = run.method;
    const row = { id: method.id, name: method.name, kind: method.kind, about: method.about, tests: s.tests, miss: s.miss, mase: s.mase,
      vsSeasonal: null, vsReference: null, result: null, reason: null, wins: null };
    if (options.keepPoints) row.points = [...run.byOrigin].map(([at, o]) => ({ at: at + first, miss: back(o.loss) }));
    if (!s.tests) {
      row.reason = method.why(y, m) ?? (origins.length ? `needs more history before the test points` : 'no test points');
      row.result = 'notTested';
    } else {
      if (seasonalRun.byOrigin.size) {
        const { A, B } = paired(run, seasonalRun);
        if (A.length && mean(B) > 0) row.vsSeasonal = back(mean(A) / mean(B));
      }
      if (reference) {
        const { A, B } = paired(run, reference);
        if (A.length && mean(B) > 0) row.vsReference = back(mean(A) / mean(B));
        row.wins = A.filter((a, i) => a < B[i]).length;
        row.shared = A.length;
        if (run === reference) row.result = 'reference';
        else if (method.kind === 'baseline') row.result = 'baseline';
        else {
          const test = clearlyAbove(B.map((b, i) => b - A[i]), H - 1);
          const gain = mean(B) > 0 ? 1 - back(mean(A) / mean(B)) : 0;
          row.t = test.t;
          if (enough && A.length >= MIN_TESTS_TO_WIN && gain >= MIN_GAIN && test.clear) {
            row.result = 'better';
            if (chosenGain === null || s.miss < stats(chosen).miss) { chosen = run; chosenGain = gain; }
          } else row.result = A.length < MIN_TESTS_TO_WIN ? 'tooFew' : gain > 0 ? 'notClear' : 'worse';
        }
      }
    }
    out.methods.push(row);
  }

  // With too little history, fall back to the plainest thing that works and say so.
  if (!enough) {
    chosen = n >= m && m > 1 ? runs.get('seasonal') : runs.get('last');
    out.verdict = { kind: 'tooShort', headline: 'Not enough history to tell.',
      detail: `Only ${out.tests} test point${out.tests === 1 ? '' : 's'} fit in this history, and ${MIN_TESTS} is the least this tool will judge on. The forecast shown is "${chosen.method.name}", untested. More history is the only real fix.` };
  } else {
    const ref = stats(reference), refName = reference.method.name;
    const unit = UNITS[series.every]?.[0] ?? 'period';
    const missed = (v, u) => (slow ? `had a typical miss of ${fmt(v)} per ${u}` : `missed by ${fmt(v)} per ${u} on average`);
    if (chosen === reference) {
      const headline = reference.method.id === 'seasonal' ? `Nothing here beats ${describe('seasonal', series.every)}. Use that.`
        : reference.method.id === 'last' ? 'Nothing here beats repeating the last value. Use that.'
          : 'Nothing here beats the plain average. Use that.';
      out.verdict = { kind: 'baseline', headline,
        detail: `"${refName}" ${missed(ref.miss, unit)} over ${ref.tests} test points. No model was clearly better.` };
      if (ref.miss === 0) out.verdict.detail = `Every test point was forecast exactly by "${refName}", so there is nothing to improve.`;
    } else {
      const s = stats(chosen), row = out.methods.find(r => r.id === chosen.method.id);
      out.verdict = { kind: 'better', headline: `"${chosen.method.name}" beats ${describe(reference.method.id, series.every)}.`,
        detail: `It ${missed(s.miss, unit)}, against ${fmt(back(mean(paired(chosen, reference).B)))} for "${refName}" (${Math.round(chosenGain * 100)}% less), and was closer on ${row.wins} of ${row.shared} test points. It was the best of ${out.methods.filter(r => r.kind === 'model' && r.tests).length} models tried, and the best of several always looks a little better in testing than it will be in use.` };
    }
  }
  out.reference = reference?.method.id ?? null;
  out.chosen = chosen.method.id;
  if (m > 1 && !baselines.includes(seasonalRun)) out.notes.push(`There is not enough history to test "Same period last season" (it needs ${m + H + MIN_TESTS - 1} periods), so the comparison is with the other simple methods.`);
  if (y.every(v => !present(v) || v === 0)) out.notes.push('Every number is zero, so every method forecasts zero.');

  // The forecast, from all the data.
  const final = forecastFrom(chosen.method, y, m, H, shares) ?? forecastFrom(methodById('last'), y, m, H);
  out.settings = final.fit.settings;
  if (events.length) {
    const from = out.offset;
    out.events = events.map((e, k) => {
      const past = shares[k].share.slice(0, n).filter((s, t) => s > 0 && present(y[t])).length;
      return { name: e.name, past, effect: final.fit.seen?.[k] ? final.fit.effects[k] : null,
        ahead: shares[k].share.slice(n, n + H).flatMap((s, i) => (s > 0 ? [i + 1] : [])), marked: shares[k].share.slice(0, n).flatMap((s, t) => (s > 0 ? [t + from] : [])) };
    });
    for (const e of out.events) if (!e.past) out.notes.push(`"${e.name}" has no marked date inside the history, so its effect is not known and the forecast leaves it out.`);
    // Did marking the dates help? The same method on the same test points, without them.
    const without = analyse(series, { ...options, events: [], keepPoints: true }).methods.find(r => r.id === chosen.method.id);
    const before = new Map(without.points.map(p => [p.at - first, p.miss]));
    const both = [...chosen.byOrigin].filter(([t]) => before.has(t));
    if (both.length) out.eventTest = { miss: back(mean(both.map(([, o]) => o.loss))), without: back(mean(both.map(([t]) => lossOf(before.get(t))))), points: both.length };
  }
  if (nonNegative) out.notes.push('The numbers never go below zero, so forecasts and ranges are not allowed to either.');

  // Ranges from the chosen method's own past misses, one set per step ahead.
  const errorsAt = k => [...chosen.byOrigin.values()].map(o => o.errors[k]).filter(present);
  const totalsAt = k => [...chosen.byOrigin.values()].map(o => o.cumulative[k]).filter(present);
  const fewest = enough ? Math.min(...Array.from({ length: H }, (_, k) => Math.min(errorsAt(k).length, totalsAt(k).length))) : 0;
  let level = null;
  if (fewest >= needFor(wanted)) level = wanted;
  else if (wanted > 0.8 && fewest >= needFor(0.8)) level = 0.8;
  out.range = { level, wanted, have: fewest, need: needFor(wanted), coverage: null, checked: 0,
    reason: level === wanted ? null : level ? `A ${Math.round(wanted * 100)}% range needs ${needFor(wanted)} past misses at each step and there are ${fewest}, so an ${Math.round(level * 100)}% range is shown.`
      : `No range is shown: ${wanted === 0.8 ? 'an' : 'a'} ${Math.round(wanted * 100)}% range needs ${needFor(wanted)} past misses at each step and there are ${fewest}.` };
  const clamp = v => (nonNegative ? Math.max(0, v) : v);
  let running = 0;
  for (let k = 0; k < H; k++) {
    const r = level ? rangeFrom(errorsAt(k), level) : null;
    out.forecast.push({ step: k + 1, value: final.f[k], low: r ? clamp(final.f[k] + r.low) : null, high: r ? clamp(final.f[k] + r.high) : null });
    running += final.f[k];
    const rt = level ? rangeForTotal(totalsAt(k), level, k + 1) : null;
    out.totals.push({ steps: k + 1, value: running, low: rt ? clamp(running + rt.low) : null, high: rt ? clamp(running + rt.high) : null });
  }

  // How often would such a range have held? Each test point is checked against a range built only from
  // misses that were already known at that time.
  if (level) {
    let inside = 0, checked = 0;
    const list = [...chosen.byOrigin.entries()];
    for (let k = 0; k < H; k++) {
      for (let i = 0; i < list.length; i++) {
        const [t, o] = list[i];
        if (!present(o.errors[k])) continue;
        const earlier = list.filter(([t2, o2]) => t2 + k < t && present(o2.errors[k])).map(([, o2]) => o2.errors[k]);
        const r = rangeFrom(earlier, level);
        if (!r) continue;
        checked++;
        if (o.errors[k] >= r.low && o.errors[k] <= r.high) inside++;
      }
    }
    out.range.checked = checked;
    if (checked >= 10) out.range.coverage = inside / checked;
  }

  // Unusual points: past values far from what the chosen method expected one step before.
  const fitted = final.fit.fitted, resid = [];
  const warm = Math.min(n - 1, chosen.method.id.startsWith('hw') || chosen.method.id === 'seasonal' ? m : 2);
  for (let t = warm; t < n; t++) if (present(y[t]) && Number.isFinite(fitted[t])) resid.push({ t, r: y[t] - fitted[t], expected: fitted[t] });
  if (resid.length >= 8) {
    const med = median(resid.map(x => x.r));
    const spread = 1.4826 * median(resid.map(x => Math.abs(x.r - med)));
    if (spread > 0) {
      const flagged = new Map();
      for (const x of resid) {
        const z = (x.r - med) / spread;
        if (Math.abs(z) < 4) continue;
        // Repeating last season echoes an odd value one season later; that echo is not news.
        const echo = chosen.method.id === 'seasonal' && flagged.has(x.t - m) && Math.sign(flagged.get(x.t - m)) !== Math.sign(z);
        if (!echo) { flagged.set(x.t, z); out.unusual.push({ index: x.t + first, value: y[x.t], expected: clamp(x.expected), times: Math.abs(z) }); }
      }
    }
  }
  return out;
}

const median = a => { const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const describe = (id, every) => (id === 'seasonal' ? `repeating ${LAST_SEASON[every] ?? 'last year'}` : id === 'last' ? 'repeating the last value' : 'the plain average');

/** A number written for reading: 1,234 or 12.5 or 0.042 */
export function fmt(v, indian = false) {
  if (v === null || v === undefined || Number.isNaN(v)) return '';
  const a = Math.abs(v);
  const digits = a >= 100 || Number.isInteger(v) ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 3;
  return v.toLocaleString(indian ? 'en-IN' : 'en-US', { maximumFractionDigits: digits });
}
