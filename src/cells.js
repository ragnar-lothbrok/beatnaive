// What the three workbook readers share: reading numbers from bytes, spreadsheet dates, and choosing a sheet.

import { isoDay } from './dates.js';

export const MOST = 200e6; // bytes one unpacked part may hold; a guard against files built to exhaust memory
export const u16 = (b, i) => b[i] | (b[i + 1] << 8);
export const u32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
export const tooBig = () => new Error('This workbook is too large to read here. Save the sheet you need as CSV.');
export const damaged = () => new Error('This workbook is damaged or incomplete, so it could not be read. Open it in your spreadsheet and save it again, or save it as CSV.');
export const locked = () => new Error('This workbook has a password. Save it without a password, or as CSV.');

// Number formats that show a date. 14 to 22 and 45 to 47 are built in everywhere; 27 to 36 and 50 to 58 in some languages.
const builtInDate = id => (id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) || (id >= 50 && id <= 58);
const looksLikeDate = code => !/general/i.test(code) && /[dmyhs]/i.test(code.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[[^\]]*\]/g, ''));
/** Does number format `id` show a date? `custom` maps the ids a workbook defines itself to their format codes. */
export const showsDate = (id, custom) => (custom.has(id) ? looksLikeDate(custom.get(id)) : builtInDate(id));

/**
 * A spreadsheet day count as 2026-04-03, with the time of day after it when there is one: 2026-04-03 14:00.
 * Workbooks count from 1900 (with a leap day that never was) or from 1904.
 */
export function serialToText(serial, from1904) {
  const minutes = Math.round(serial * 1440), whole = Math.floor(minutes / 1440), m = minutes - whole * 1440;
  if (!from1904 && whole < 1) return '';
  const day = isoDay(from1904 ? whole - 24107 : whole - 25569 + (whole < 60 ? 1 : 0));
  return m ? `${day} ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` : day;
}

/** Reads the sheet asked for by name, or else the first one that holds a table. `read(i)` gives the rows of sheet i. */
export async function pickSheet(names, wanted, read) {
  if (!names.length) throw new Error('This workbook has no sheets with cells.');
  if (wanted !== undefined && wanted !== null) {
    const i = names.indexOf(wanted);
    if (i < 0) throw new Error(`There is no sheet called "${wanted}". The sheets are: ${names.join(', ')}.`);
    return { names, name: wanted, rows: await read(i) };
  }
  let first = null;
  for (let i = 0; i < names.length; i++) {
    const rows = await read(i);
    first ??= { names, name: names[i], rows };
    if (rows.length >= 2) return { names, name: names[i], rows };
  }
  return first;
}
