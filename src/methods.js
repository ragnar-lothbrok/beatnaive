// Forecasting methods in plain code. A series is an array of numbers; null means "missing".
// Every method is fitted on the array it is given and nothing else.

const present = v => v !== null && v !== undefined;
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;

/**
 * Exponential smoothing with optional trend, damping and season (the classic Holt-Winters recursions).
 * `level0`, `trend0` and `season0` are the states just before the first value.
 * A missing value leaves the states to run forward on their own.
 */
export function smooth(y, p) {
  const { alpha, beta = 0, gamma = 0, phi = 1, m = 1, seasonal = null, trend = false } = p;
  let level = p.level0, slope = trend ? p.trend0 : 0;
  const season = seasonal ? [...p.season0] : null;
  const fitted = new Array(y.length);
  let sse = 0, count = 0;
  for (let t = 0; t < y.length; t++) {
    const base = level + phi * slope;
    const s = season ? season[t % m] : seasonal === 'mul' ? 1 : 0;
    const guess = seasonal === 'mul' ? base * s : base + s;
    fitted[t] = guess;
    const v = y[t];
    if (!present(v)) { level = base; slope = phi * slope; continue; }
    sse += (v - guess) ** 2; count++;
    const before = level;
    level = seasonal === 'mul' ? alpha * (v / s) + (1 - alpha) * base
      : alpha * (v - s) + (1 - alpha) * base;
    if (trend) slope = beta * (level - before) + (1 - beta) * phi * slope;
    if (season) season[t % m] = seasonal === 'mul' ? gamma * (v / base) + (1 - gamma) * s : gamma * (v - base) + (1 - gamma) * s;
  }
  const n = y.length;
  const forecast = h => {
    const out = [];
    let damp = 0;
    for (let k = 1; k <= h; k++) {
      damp += phi ** k;
      const base = level + (trend ? damp * slope : 0);
      const s = season ? season[(n + k - 1) % m] : seasonal === 'mul' ? 1 : 0;
      out.push(seasonal === 'mul' ? base * s : base + s);
    }
    return out;
  };
  return { fitted, forecast, level, slope, season, mse: count ? sse / count : Infinity };
}

/** Teunter-Syntetos-Babai method for items that often sell nothing. */
export function tsb(y, alphaDemand, alphaChance) {
  let size = null, chance = null;
  const fitted = new Array(y.length);
  let sse = 0, count = 0;
  for (let t = 0; t < y.length; t++) {
    const guess = size === null ? 0 : size * chance;
    fitted[t] = guess;
    const v = y[t];
    if (!present(v)) continue;
    sse += (v - guess) ** 2; count++;
    const sold = v !== 0 ? 1 : 0;
    chance = chance === null ? sold : alphaChance * sold + (1 - alphaChance) * chance;
    if (sold) size = size === null ? v : alphaDemand * v + (1 - alphaDemand) * size;
  }
  const value = size === null ? 0 : size * chance;
  return { fitted, forecast: h => Array(h).fill(value), size, chance, mse: count ? sse / count : Infinity };
}

// ---- starting states, from the start of the training data only ----

function startStates(y, m, seasonal, trend) {
  const seen = y.filter(present);
  if (!seasonal) {
    const head = [];
    for (let t = 0; t < y.length && head.length < 10; t++) if (present(y[t])) head.push([t, y[t]]);
    if (!trend || head.length < 3) return { level0: mean(head.slice(0, 5).map(p => p[1])), trend0: 0 };
    const tx = mean(head.map(p => p[0])), ty = mean(head.map(p => p[1]));
    const slope = head.reduce((s, p) => s + (p[0] - tx) * (p[1] - ty), 0) / head.reduce((s, p) => s + (p[0] - tx) ** 2, 0);
    return { level0: ty - slope * (tx + 1), trend0: slope };
  }
  const cycles = Math.floor(y.length / m);
  const cycleMean = [];
  for (let c = 0; c < cycles; c++) {
    const part = y.slice(c * m, (c + 1) * m).filter(present);
    cycleMean.push(part.length ? mean(part) : mean(seen));
  }
  const trend0 = trend && cycles > 1 ? (cycleMean[cycles - 1] - cycleMean[0]) / ((cycles - 1) * m) : 0;
  const season0 = [];
  for (let i = 0; i < m; i++) {
    const parts = [];
    for (let c = 0; c < cycles; c++) {
      const v = y[c * m + i];
      // Take the trend inside each season out first, or it would be mistaken for a seasonal shape.
      const expected = cycleMean[c] + trend0 * (i - (m - 1) / 2);
      if (present(v)) parts.push(seasonal === 'mul' ? v / expected : v - expected);
    }
    season0.push(parts.length ? mean(parts) : seasonal === 'mul' ? 1 : 0);
  }
  // Seasonal effects should average to nothing (or to one when they multiply).
  const centre = mean(season0);
  for (let i = 0; i < m; i++) season0[i] = seasonal === 'mul' ? season0[i] / centre : season0[i] - centre;
  return { level0: cycleMean[0] - trend0 * (m + 1) / 2, trend0, season0 };
}

// ---- choosing the smoothing settings: a coarse grid, then smaller and smaller steps around the best ----

const GRID = {
  alpha: [0.02, 0.1, 0.25, 0.5, 0.8], beta: [0.01, 0.05, 0.15, 0.3], gamma: [0.01, 0.1, 0.3, 0.5],
  phi: [0.8, 0.9, 0.95, 0.98],
};
const BOUNDS = { alpha: [0.01, 0.99], beta: [0.001, 0.6], gamma: [0.001, 0.9], phi: [0.8, 0.98] };

function search(names, score) {
  let best = null, bestScore = Infinity;
  const walk = (i, at) => {
    if (i === names.length) {
      const s = score(at);
      if (s < bestScore) { bestScore = s; best = { ...at }; }
      return;
    }
    for (const v of GRID[names[i]]) walk(i + 1, { ...at, [names[i]]: v });
  };
  walk(0, {});
  if (!best) return null;
  for (let round = 0, step = 0.5; round < 5; round++, step /= 2) {
    for (const name of names) {
      const [lo, hi] = BOUNDS[name];
      const width = name === 'phi' ? 0.04 : name === 'alpha' ? 0.15 : 0.1;
      for (const dir of [-1, 1]) {
        const v = Math.min(hi, Math.max(lo, best[name] + dir * step * width));
        const s = score({ ...best, [name]: v });
        if (s < bestScore) { bestScore = s; best = { ...best, [name]: v }; }
      }
    }
  }
  return best;
}

// ---- two patterns at once: a smooth long wave on top of the short season ----

/** The longer cycle that sits on top of a season of `m` periods: a year for days and weeks, a week for hours. */
export const LONG_CYCLE = { 7: 365.25, 52: 365.25 / 7, 24: 168 };
const WAVES = [1, 2, 3, 5, 8];

/** Solves A x = b for a symmetric positive definite A, or returns null. */
function solve(A, b) {
  const n = b.length, L = Array.from({ length: n }, () => new Float64Array(n)), x = [...b];
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = A[i][j];
    for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
    if (i === j) { if (!(s > 1e-9 * (A[i][i] + 1e-12))) return null; L[i][i] = Math.sqrt(s); } else L[i][j] = s / L[j][j];
  }
  for (let i = 0; i < n; i++) { for (let k = 0; k < i; k++) x[i] -= L[i][k] * x[k]; x[i] /= L[i][i]; }
  for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) x[i] -= L[k][i] * x[k]; x[i] /= L[i][i]; }
  return x;
}

/**
 * Least squares on a level for each place in the short season, a straight trend, and `waves` pairs of sine and cosine
 * with the long cycle `long`. With waves = null the number of pairs is chosen by the corrected Akaike criterion.
 * (Harmonic regression, as in Hyndman and Athanasopoulos, Forecasting: Principles and Practice, chapters 7 and 12.)
 */
export function harmonic(y, m, long, waves = null) {
  const places = m === 52 ? 1 : m, n = y.length, most = waves ?? WAVES.at(-1), size = places + 1 + 2 * most;
  const row = t => {
    const x = new Float64Array(size);
    x[t % places] = 1; x[places] = t / n;
    for (let k = 1; k <= most; k++) { const a = (2 * Math.PI * k * t) / long; x[places + 2 * k - 1] = Math.sin(a); x[places + 2 * k] = Math.cos(a); }
    return x;
  };
  const A = Array.from({ length: size }, () => new Float64Array(size)), b = new Float64Array(size);
  let seen = 0, squares = 0;
  for (let t = 0; t < n; t++) {
    if (!present(y[t])) continue;
    const x = row(t); seen++; squares += y[t] ** 2;
    for (let i = 0; i < size; i++) if (x[i] !== 0) { b[i] += x[i] * y[t]; for (let j = 0; j <= i; j++) A[i][j] += x[i] * x[j]; }
  }
  let best = null;
  for (const w of waves ? [waves] : WAVES) {
    const p = places + 1 + 2 * w;
    if (seen < p + 3) break;
    const beta = solve(A, Array.from(b.slice(0, p)));
    if (!beta) break;
    let explained = 0;
    for (let i = 0; i < p; i++) explained += beta[i] * b[i];
    const sse = Math.max(1e-12 * squares + 1e-300, squares - explained);
    const score = seen * Math.log(sse / seen) + 2 * p + (2 * p * (p + 1)) / (seen - p - 1);
    if (!best || score < best.score) best = { score, beta, waves: w };
  }
  if (!best) return null;
  const at = t => { const x = row(t); let s = 0; for (let i = 0; i < best.beta.length; i++) s += best.beta[i] * x[i]; return s; };
  return { at, waves: best.waves };
}

const round = v => Math.round(v * 1000) / 1000;
const settingsOf = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, round(v)]));

function fitSmoothing(y, m, seasonal, trend, damped) {
  const start = startStates(y, m, seasonal, trend);
  const names = ['alpha', ...(trend ? ['beta'] : []), ...(seasonal ? ['gamma'] : []), ...(damped ? ['phi'] : [])];
  const build = at => smooth(y, { ...at, m, seasonal, trend, ...start });
  const best = search(names, at => { const s = build(at).mse; return Number.isFinite(s) ? s : Infinity; });
  if (!best) return null;
  const model = build(best);
  if (model.forecast(1).some(v => !Number.isFinite(v))) return null;
  return { fitted: model.fitted, forecast: model.forecast, settings: settingsOf(best) };
}

const lastSeen = y => { for (let t = y.length - 1; t >= 0; t--) if (present(y[t])) return y[t]; return null; };
const allAtLeastZero = y => y.every(v => !present(v) || v >= 0);

export const METHODS = [
  {
    id: 'last', kind: 'baseline', name: 'Last value',
    about: 'Repeats the most recent number.',
    why: () => null,
    fit(y) {
      const fitted = []; let last = null;
      for (const v of y) { fitted.push(last ?? NaN); if (present(v)) last = v; }
      return { fitted, forecast: h => Array(h).fill(last), settings: {} };
    },
  },
  {
    id: 'seasonal', kind: 'baseline', name: 'Same period last season',
    about: 'Repeats the number from the same weekday last week, the same week last year or the same month last year.',
    why: (y, m) => (m < 2 ? 'no season to repeat' : y.length < m ? `needs ${m} periods of history` : null),
    fit(y, m) {
      const back = t => { for (let k = t - m; k >= 0; k -= m) if (present(y[k])) return y[k]; return null; };
      const fallback = lastSeen(y);
      return {
        fitted: y.map((_, t) => back(t) ?? NaN),
        forecast: h => Array.from({ length: h }, (_, k) => back(y.length + k) ?? fallback),
        settings: { season: m },
      };
    },
  },
  {
    id: 'average', kind: 'baseline', name: 'Average of all history',
    about: 'Uses the average of every number so far.',
    why: () => null,
    fit(y) {
      const fitted = []; let sum = 0, n = 0;
      for (const v of y) { fitted.push(n ? sum / n : NaN); if (present(v)) { sum += v; n++; } }
      return { fitted, forecast: h => Array(h).fill(sum / n), settings: {} };
    },
  },
  {
    id: 'ses', kind: 'model', name: 'Simple smoothing',
    about: 'A running average that trusts recent numbers more than old ones. No trend, no season.',
    why: y => (y.length < 4 ? 'needs 4 periods of history' : null),
    fit: y => fitSmoothing(y, 1, null, false, false),
  },
  {
    id: 'trend', kind: 'model', name: 'Smoothing with trend',
    about: 'Also follows a steady rise or fall, and continues it in a straight line.',
    why: y => (y.length < 6 ? 'needs 6 periods of history' : null),
    fit: y => fitSmoothing(y, 1, null, true, false),
  },
  {
    id: 'damped', kind: 'model', name: 'Smoothing with fading trend',
    about: 'Follows a rise or fall but lets it flatten out, which is usually safer further ahead.',
    why: y => (y.length < 8 ? 'needs 8 periods of history' : null),
    fit: y => fitSmoothing(y, 1, null, true, true),
  },
  {
    id: 'hw_add', kind: 'model', name: 'Seasonal smoothing (adds)',
    about: 'Level, trend and a seasonal pattern that adds or takes away the same amount each season (Holt-Winters, additive).',
    why: (y, m) => (m < 2 ? 'no season to learn' : y.length < 2 * m ? `needs ${2 * m} periods of history (two seasons)` : null),
    fit: (y, m) => fitSmoothing(y, m, 'add', true, false),
  },
  {
    id: 'hw_mul', kind: 'model', name: 'Seasonal smoothing (multiplies)',
    about: 'The same, but the seasonal pattern is a percentage, so it grows as sales grow (Holt-Winters, multiplicative).',
    why: (y, m) => (m < 2 ? 'no season to learn' : y.length < 2 * m ? `needs ${2 * m} periods of history (two seasons)`
      : y.some(v => present(v) && v <= 0) ? 'needs every number to be above zero' : null),
    fit: (y, m) => fitSmoothing(y, m, 'mul', true, false),
  },
  {
    id: 'waves', kind: 'model', name: 'Two patterns at once',
    about: 'A yearly wave on top of the weekly pattern for days, a true year of 365.25 days for weeks, or a weekly wave on top of the daily pattern for hours.',
    why: (y, m) => (!LONG_CYCLE[m] ? 'only for hourly, daily and weekly data' : y.length < 2 * LONG_CYCLE[m] ? `needs ${Math.ceil(2 * LONG_CYCLE[m])} periods of history (two full ${m === 24 ? 'weeks' : 'years'})` : null),
    fit(y, m) {
      const shape = harmonic(y, m, LONG_CYCLE[m]);
      if (!shape) return null;
      const base = y.map((_, t) => shape.at(t));
      // What the shape leaves over is followed with simple smoothing, so a change of level is picked up.
      const rest = fitSmoothing(y.map((v, t) => (present(v) ? v - base[t] : null)), 1, null, false, false);
      if (!rest) return null;
      return { fitted: base.map((v, t) => v + rest.fitted[t]), forecast: h => rest.forecast(h).map((v, k) => v + shape.at(y.length + k)), settings: { ...rest.settings, waves: shape.waves } };
    },
  },
  {
    id: 'tsb', kind: 'model', name: 'Slow seller (TSB)',
    about: 'For items that often sell nothing: tracks how often a sale happens and how big it is, separately.',
    why: y => (!allAtLeastZero(y) ? 'needs numbers of zero or more' : !y.some(v => v === 0) ? 'only for series with zeros'
      : y.filter(present).length < 6 ? 'needs 6 periods of history' : null),
    fit(y) {
      const grid = [0.05, 0.1, 0.2, 0.3, 0.5];
      let best = null;
      for (const d of grid) for (const c of grid) {
        const model = tsb(y, d, c);
        if (!best || model.mse < best.model.mse) best = { model, d, c };
      }
      return { fitted: best.model.fitted, forecast: best.model.forecast, settings: { demand: best.d, chance: best.c } };
    },
  },
];
export const methodById = id => METHODS.find(m => m.id === id);
