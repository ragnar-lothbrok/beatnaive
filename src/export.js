// CSV out. Text cells that a spreadsheet could run as a formula get a leading apostrophe.

import { labelOf } from './load.js';

export function safeCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(Math.round(value * 1e6) / 1e6) : '';
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function forecastRows(series, result) {
  const last = result.offset + result.n - 1;
  const settings = Object.entries(result.settings ?? {}).map(([k, v]) => `${k}=${v}`).join('; ') || 'none';
  const method = result.methods.find(r => r.id === result.chosen);
  return result.forecast.map((f, i) => ({
    series: series.name, period: labelOf(series, last + f.step), forecast: f.value, low: f.low, high: f.high,
    range: result.range?.level ? `${Math.round(result.range.level * 100)}%` : 'not shown',
    total_so_far: result.totals[i].value, total_low: result.totals[i].low, total_high: result.totals[i].high,
    method: method.name, settings, season_length: result.season, test_points: method.tests,
    average_miss: method.miss, mase: method.mase, verdict: result.verdict.headline,
  }));
}

export function toCSV(pairs) {
  const rows = pairs.flatMap(([series, result]) => forecastRows(series, result));
  const head = ['series', 'period', 'forecast', 'low', 'high', 'range', 'total_so_far', 'total_low', 'total_high', 'method',
    'settings', 'season_length', 'test_points', 'average_miss', 'mase', 'verdict'];
  return [head.join(','), ...rows.map(r => head.map(h => safeCell(r[h])).join(','))].join('\r\n') + '\r\n';
}
