// Dates as whole day numbers (days since 1 Jan 1970), so time zones and clock changes cannot move them.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function dayNumber(y, m, d) {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1000 && y <= 9999)) return null;
  const t = Date.UTC(y, m - 1, d);
  const x = new Date(t);
  return x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? t / 86400000 : null;
}
export function fromDay(day) {
  const x = new Date(day * 86400000);
  return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() };
}
const pad = n => String(n).padStart(2, '0');
export const isoDay = day => { const { y, m, d } = fromDay(day); return `${y}-${pad(m)}-${pad(d)}`; };
/** 0 = Monday ... 6 = Sunday */
export const weekday = day => (((day + 3) % 7) + 7) % 7;
const fullYear = y => (y.length <= 2 ? 2000 + Number(y) : Number(y));
const monthOf = word => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;

/** Hour of the day (0 to 23.99) in a cell such as "2024-01-05 14:30" or "5/1/24 2:30 pm", or null when it has no time. */
export function timeOf(cell) {
  const k = /[T ]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*([ap]m)?\s*(?:Z|[+-]\d{2}:?\d{2})?$/i.exec(String(cell ?? '').trim());
  if (!k) return null;
  let hour = Number(k[1]);
  if (k[4]) { if (hour < 1 || hour > 12) return null; hour = (hour % 12) + (/p/i.test(k[4]) ? 12 : 0); }
  return hour < 24 && Number(k[2]) < 60 ? hour + Number(k[2]) / 60 : null;
}

const NUMERIC = /^(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{4}|\d{2})$/;
const dropTime = s => String(s ?? '').trim()
  .replace(/[T ]+\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?\s*([ap]m)?\s*(Z|[+-]\d{2}:?\d{2})?$/i, '')
  .replace(/^(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*,?\s+/i, '');

/** Day number for one cell. `order` ('dmy' or 'mdy') matters only for dates such as 03/04/2026. */
export function parseDate(cell, order = 'dmy') {
  const s = dropTime(cell);
  let k;
  if ((k = /^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/.exec(s))) return dayNumber(+k[1], +k[2], +k[3]);
  if ((k = /^(\d{4})(\d{2})(\d{2})$/.exec(s))) return dayNumber(+k[1], +k[2], +k[3]);
  if ((k = NUMERIC.exec(s))) {
    const [a, b] = [+k[1], +k[2]];
    return order === 'mdy' ? dayNumber(fullYear(k[3]), a, b) : dayNumber(fullYear(k[3]), b, a);
  }
  if ((k = /^(\d{4})-?W(\d{1,2})$/i.exec(s))) {
    const week = +k[2], jan4 = dayNumber(+k[1], 1, 4), day = jan4 - weekday(jan4) + (week - 1) * 7;
    const thursday = fromDay(day + 3);
    return week >= 1 && thursday.y === +k[1] ? day : null;
  }
  if ((k = /^(\d{4})[\s\-/]*Q([1-4])$/i.exec(s))) return dayNumber(+k[1], 3 * k[2] - 2, 1);
  if ((k = /^Q([1-4])[\s\-/,']*(\d{4}|\d{2})$/i.exec(s))) return dayNumber(fullYear(k[2]), 3 * k[1] - 2, 1);
  if ((k = /^(\d{4})[/\-.](\d{1,2})$/.exec(s))) return dayNumber(+k[1], +k[2], 1);
  if ((k = /^(\d{1,2})[/\-.](\d{4})$/.exec(s))) return dayNumber(+k[2], +k[1], 1);
  if ((k = /^(\d{1,2})(?:st|nd|rd|th)?[\s\-/.]*([a-z]{3,9})\.?[\s\-/.,]*(\d{4}|\d{2})$/i.exec(s)) && monthOf(k[2]))
    return dayNumber(fullYear(k[3]), monthOf(k[2]), +k[1]);
  if ((k = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i.exec(s)) && monthOf(k[1]))
    return dayNumber(+k[3], monthOf(k[1]), +k[2]);
  if ((k = /^([a-z]{3,9})\.?[\s\-/.,']*(\d{4}|\d{2})$/i.exec(s)) && monthOf(k[1]))
    return dayNumber(fullYear(k[2]), monthOf(k[1]), 1);
  return null;
}

/**
 * Which order do dates such as 03/04/2026 use? The whole column decides.
 * Returns 'dmy', 'mdy', 'any' (no such dates), 'ambiguous' or 'mixed'.
 */
export function dateOrder(cells) {
  let seen = false, firstBig = false, secondBig = false, differs = false;
  for (const c of cells) {
    const k = NUMERIC.exec(dropTime(c));
    if (!k) continue;
    seen = true;
    if (+k[1] > 12) firstBig = true;
    if (+k[2] > 12) secondBig = true;
    if (k[1] !== k[2]) differs = true;
  }
  if (!seen) return 'any';
  if (firstBig && secondBig) return 'mixed';
  if (firstBig) return 'dmy';
  if (secondBig) return 'mdy';
  return differs ? 'ambiguous' : 'dmy';
}
