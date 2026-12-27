// From a forecast and the stock in hand: when the stock may run out, and whether it lasts until a delivery.

import { fmt } from './backtest.js';

const UNIT = { daily: ['day', 'days'], weekly: ['week', 'weeks'], monthly: ['month', 'months'] };

/**
 * result: what analyse() returned. stock: units in hand now.
 * options: leadTime (periods until an order placed now arrives), labels (names of the future periods), format (number to text).
 * Steps are counted from 1; null means "not within the forecast".
 */
export function runOut(result, stock, options = {}) {
  const totals = result.totals;
  if (!totals.length || !Number.isFinite(stock) || stock < 0) return null;
  const ranged = Boolean(result.range?.level) && totals.every(t => t.low !== null && t.high !== null);
  const first = key => totals.find(t => t[key] >= stock)?.steps ?? null;
  const likely = first('value'), early = ranged ? first('high') : null, late = ranged ? first('low') : null;
  const [one, many] = UNIT[result.every] ?? ['period', 'periods'];
  const n = options.format ?? fmt;
  const label = step => options.labels?.[step - 1] ?? `${one} ${step}`;
  const end = label(totals.length);
  const text = [];
  if (likely !== null) {
    let spread = '';
    if (ranged && (early !== likely || late !== likely))
      spread = ` It could be as early as ${label(early)}${late === null ? `, or last beyond ${end}` : late !== likely ? `, or as late as ${label(late)}` : ''}.`;
    text.push(`With ${n(stock)} in hand, stock may run out around ${label(likely)}.${spread}`);
  } else {
    text.push(`With ${n(stock)} in hand, the middle estimate is that stock lasts beyond ${end}, where this forecast ends.${early !== null ? ` It could still run out as early as ${label(early)}.` : ''}`);
  }

  const lead = options.leadTime;
  let beforeDelivery = null, short = null;
  if (Number.isInteger(lead) && lead >= 1) {
    const wait = `${lead} ${lead === 1 ? one : many}`;
    if (lead > totals.length) {
      beforeDelivery = 'unknown';
      text.push(`This forecast covers ${totals.length} ${totals.length === 1 ? one : many}, so it cannot say whether stock lasts the ${wait} an order takes to arrive. Forecast further ahead to find out.`);
    } else {
      const t = totals[lead - 1], gap = v => Math.max(0, v - stock);
      short = { value: gap(t.value), low: ranged ? gap(t.low) : null, high: ranged ? gap(t.high) : null };
      if (short.value > 0) {
        beforeDelivery = 'likely';
        text.push(`An order placed now arrives in ${wait}. Stock is likely to run out before then, short by about ${n(short.value)}${ranged ? ` (between ${n(short.low)} and ${n(short.high)})` : ''}.`);
      } else if (ranged && short.high > 0) {
        beforeDelivery = 'possible';
        text.push(`An order placed now arrives in ${wait}. On the middle estimate stock lasts until then, but it could fall short by up to ${n(short.high)}.`);
      } else {
        beforeDelivery = 'unlikely';
        text.push(`An order placed now arrives in ${wait}. Stock should last until then${ranged ? '' : ', though there is too little history to give a range'}.`);
      }
    }
  }
  return { stock, likely, early, late, beforeDelivery, short, text };
}
