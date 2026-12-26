// Reading CSV text and the numbers inside it. No dependencies.

export function parseCSV(input) {
  let text = String(input).replace(/^\uFEFF/, '');
  const delimiter = guessDelimiter(text);
  const rows = [];
  let row = [], cell = '', quoted = false, wasQuoted = false;
  const endCell = () => { row.push(wasQuoted ? cell : cell.trim()); cell = ''; wasQuoted = false; };
  const endRow = () => { endCell(); if (row.some(c => c !== '')) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell.trim() === '') { quoted = true; wasQuoted = true; cell = ''; }
    else if (c === delimiter) endCell();
    else if (c === '\n') endRow();
    else if (c === '\r') { if (text[i + 1] !== '\n') endRow(); }
    else cell += c;
  }
  if (cell !== '' || row.length) endRow();
  return { rows, delimiter, unclosedQuote: quoted };
}

function guessDelimiter(text) {
  const counts = { ',': 0, ';': 0, '\t': 0, '|': 0 };
  let quoted = false, lines = 0;
  for (let i = 0; i < text.length && lines < 5; i++) {
    const c = text[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === '\n') lines++;
    else if (!quoted && c in counts) counts[c]++;
  }
  // A semicolon or tab file often has commas inside its numbers, so those win when present.
  if (counts['\t']) return '\t';
  if (counts[';']) return ';';
  if (counts['|'] && !counts[',']) return '|';
  return ',';
}

const EMPTY = /^(|-|–|—|na|n\/a|nan|null|none|nil)$/i;
export const isEmptyCell = s => EMPTY.test(String(s ?? '').trim());

function strip(s) {
  let t = String(s).trim().replace(/[\u00A0\u202F\s]/g, '').replace(/\u2212/g, '-');
  let negative = false;
  if (/^\(.*\)$/.test(t)) { negative = true; t = t.slice(1, -1); }
  t = t.replace(/^([+-]?)(₹|rs\.?|inr|\$|€|£)/i, '$1').replace(/(₹|inr|\$|€|£|\/-)$/i, '');
  if (t[0] === '-') { negative = !negative; t = t.slice(1); } else if (t[0] === '+') t = t.slice(1);
  return { t, negative };
}

const WESTERN = /^\d{1,3}(,\d{3})+(\.\d+)?$/;
const INDIAN = /^\d{1,2}(,\d{2})*,\d{3}(\.\d+)?$/;
const PLAIN = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/** '.' or ',' for a whole column. A comma followed by anything but three digits must be a decimal comma. */
export function guessDecimal(cells) {
  for (const c of cells) {
    if (isEmptyCell(c)) continue;
    const { t } = strip(c);
    if (/^\d+,(\d{1,2}|\d{4,})$/.test(t) || /^\d{1,3}(\.\d{3})+,\d+$/.test(t)) return ',';
  }
  return '.';
}

/** A number, or null when the cell is empty, or NaN when it cannot be read. */
export function toNumber(cell, decimal = '.') {
  if (isEmptyCell(cell)) return null;
  let { t, negative } = strip(cell);
  if (decimal === ',') {
    if (!/^\d{1,3}(\.\d{3})*(,\d+)?$/.test(t) && !/^\d+(,\d+)?$/.test(t)) return NaN;
    t = t.replace(/\./g, '').replace(',', '.');
  } else if (WESTERN.test(t) || INDIAN.test(t)) t = t.replace(/,/g, '');
  else if (!PLAIN.test(t)) return NaN;
  const n = Number(t);
  if (!Number.isFinite(n)) return NaN;
  return negative && n !== 0 ? -n : n;
}

/** True when a cell is grouped the Indian way (1,23,456). */
export const isIndianGrouping = cell => {
  const { t } = strip(cell ?? '');
  return INDIAN.test(t) && !WESTERN.test(t);
};
