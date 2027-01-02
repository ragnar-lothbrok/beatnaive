// From a forecast and the stock in hand: when the stock may run out, and whether it lasts until a delivery.

import { fmt } from './backtest.js';
import { toNumber } from './csv.js';
import { UNITS } from './load.js';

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
  const [one, many] = UNITS[result.every] ?? ['period', 'periods'];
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

/**
 * A stock list: one row per product, with what is in hand and, if there is such a column, how long an order takes.
 * table: from readTable(). Returns a Map of product name to { onHand, leadTime }.
 */
export function readStockList(table) {
  const numbers = table.headers.map((_, i) => table.rows.every(r => !Number.isNaN(toNumber(r[i] ?? ''))) && table.rows.some(r => toNumber(r[i] ?? '') !== null));
  const named = (re, ok) => table.headers.findIndex((h, i) => re.test(h) && ok(i));
  const lead = named(/lead|arriv|deliver/i, i => numbers[i]);
  let hand = named(/stock|hand|qty|quantity|units/i, i => numbers[i] && i !== lead);
  if (hand < 0) hand = numbers.findIndex((yes, i) => yes && i !== lead);
  let product = named(/product|item|sku|name|series/i, i => i !== hand && i !== lead);
  if (product < 0) product = numbers.findIndex(yes => !yes);
  if (product < 0 || hand < 0) throw new Error('The stock list needs a column of product names and a column of numbers in hand.');
  const list = new Map();
  for (const row of table.rows) {
    const name = String(row[product] ?? '').trim(), onHand = toNumber(row[hand] ?? ''), leadTime = lead < 0 ? null : toNumber(row[lead] ?? '');
    if (!name || onHand === null) continue;
    if (onHand < 0) throw new Error(`The stock list has a number below zero for "${name}".`);
    if (leadTime !== null && !(Number.isInteger(leadTime) && leadTime >= 1)) throw new Error(`The stock list has a delivery time for "${name}" that is not a whole number of periods.`);
    if (list.has(name)) throw new Error(`"${name}" is in the stock list twice.`);
    list.set(name, { onHand, leadTime: leadTime ?? undefined });
  }
  return list;
}
