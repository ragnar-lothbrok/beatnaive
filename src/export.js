// CSV out. Text cells that a spreadsheet could run as a formula get a leading apostrophe.

import { labelOf } from './load.js';
import { runOut } from './stock.js';

export function safeCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(Math.round(value * 1e6) / 1e6) : '';
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** One row per future period. `stock`, if given, is { onHand, leadTime } for this series. */
export function forecastRows(series, result, stock = null) {
  const last = result.offset + result.n - 1;
  const settings = Object.entries(result.settings ?? {}).map(([k, v]) => `${k}=${v}`).join('; ') || 'none';
  const method = result.methods.find(r => r.id === result.chosen);
  const name = step => (step === null ? '' : labelOf(series, last + step));
  const out = stock && Number.isFinite(stock.onHand) ? runOut(result, stock.onHand, { leadTime: stock.leadTime }) : null;
  return result.forecast.map((f, i) => ({
    series: series.name, period: labelOf(series, last + f.step), forecast: f.value, low: f.low, high: f.high,
    range: result.range?.level ? `${Math.round(result.range.level * 100)}%` : 'not shown',
    total_so_far: result.totals[i].value, total_low: result.totals[i].low, total_high: result.totals[i].high,
    method: method.name, settings, season_length: result.season, test_points: method.tests,
    average_miss: method.miss, mase: method.mase, verdict: result.verdict.headline,
    stock_in_hand: out?.stock ?? null, may_run_out: out ? name(out.likely) : null, run_out_early: out ? name(out.early) : null, run_out_late: out ? name(out.late) : null,
  }));
}

/** pairs: [series, result] or [series, result, { onHand, leadTime }] for each series. */
export function toCSV(pairs) {
  const rows = pairs.flatMap(([series, result, stock]) => forecastRows(series, result, stock));
  const head = ['series', 'period', 'forecast', 'low', 'high', 'range', 'total_so_far', 'total_low', 'total_high', 'method',
    'settings', 'season_length', 'test_points', 'average_miss', 'mase', 'verdict', 'stock_in_hand', 'may_run_out', 'run_out_early', 'run_out_late'];
  return [head.join(','), ...rows.map(r => head.map(h => safeCell(r[h])).join(','))].join('\r\n') + '\r\n';
}

/**
 * The result as a few lines of plain text, to paste into a message or a note: the verdict and why, each period with its
 * range, the total and, with `stock` as { onHand, leadTime }, when it may run out. `format` turns a number into text.
 */
export function summaryText(series, result, { format = v => String(Math.round(v * 100) / 100), stock = null } = {}) {
  const last = result.offset + result.n - 1, ahead = result.forecast.map(f => labelOf(series, last + f.step));
  const level = result.range?.level ? `${Math.round(result.range.level * 100)}%` : null;
  const lines = [`${series.name}: ${result.verdict.headline}`, result.verdict.detail];
  if (result.forecast.length) {
    const method = result.methods.find(r => r.id === result.chosen).name, total = result.totals.at(-1);
    lines.push('', `Forecast with "${method}"${level ? `, with the ${level} range` : ', too little history for a range'}:`);
    result.forecast.forEach((f, i) => lines.push(`${ahead[i]}: ${format(f.value)}${level ? ` (${format(f.low)} to ${format(f.high)})` : ''}`));
    if (result.forecast.length > 1) lines.push(`Total: ${format(total.value)}${level ? ` (${format(total.low)} to ${format(total.high)})` : ''}`);
    const out = stock && stock.onHand > 0 ? runOut(result, stock.onHand, { leadTime: stock.leadTime, labels: ahead, format }) : null;
    if (out) lines.push('', `In hand: ${format(stock.onHand)}.`, ...out.text);
    lines.push('', 'This is an estimate from past numbers, not advice.');
  }
  return lines.join('\n');
}
