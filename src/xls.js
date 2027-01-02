// Reading old .xls workbooks (Excel 97 to 2003) with no dependencies. The file is a small file system (sectors chained
// by a table); inside it one stream holds the workbook as a list of records. Only the records that carry cells are read.

import { MOST, u16, u32, tooBig, damaged, locked, showsDate, serialToText, pickSheet } from './cells.js';

const END = 0xfffffffa; // from here on a sector number means free, end of chain or a table

/** The streams of a compound file, by name: { names, read(name) }. */
function streams(b) {
  if (b.length < 512 || u16(b, 28) !== 0xfffe) throw damaged();
  const size = 1 << u16(b, 30), small = 1 << u16(b, 32), cutoff = u32(b, 56);
  if (size < 512 || size > 4096 || small > size) throw damaged();
  const sector = i => { const at = (i + 1) * size; if (at >= b.length) throw damaged(); return b.subarray(at, at + size); };
  const tables = [];
  for (let i = 0; i < 109; i++) { const s = u32(b, 76 + 4 * i); if (s < END) tables.push(s); }
  for (let s = u32(b, 68), seen = 0; s < END; seen++) { // files over about 7 MB list more tables in a chain
    if (seen > b.length / size) throw damaged();
    const d = sector(s);
    for (let i = 0; i < size / 4 - 1; i++) { const t = u32(d, 4 * i); if (t < END) tables.push(t); }
    s = u32(d, size - 4);
  }
  const next = i => { const t = tables[Math.floor((i * 4) / size)]; if (t === undefined) throw damaged(); return u32(sector(t), (i * 4) % size); };
  const join = (start, step, take, limit) => {
    const parts = [];
    for (let s = start; s < END; s = step(s)) { parts.push(take(s)); if (parts.length > limit) throw damaged(); }
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  };
  const chain = start => join(start, next, sector, b.length / size);
  const folder = chain(u32(b, 48)), entries = new Map();
  let root = null;
  for (let p = 0; p + 128 <= folder.length; p += 128) {
    const length = u16(folder, p + 64), type = folder[p + 66];
    if (!type || length < 2 || length > 64) continue;
    const e = { start: u32(folder, p + 116), size: u32(folder, p + 120) };
    if (type === 5) root = e;
    if (type === 2) entries.set(new TextDecoder('utf-16le').decode(folder.subarray(p, p + 64 - (66 - length))), e);
  }
  let pool, steps;
  return {
    names: [...entries.keys()],
    read(name) {
      const e = entries.get(name);
      if (e.size > MOST) throw tooBig();
      if (e.size >= cutoff) return chain(e.start).subarray(0, e.size);
      pool ??= root ? chain(root.start) : new Uint8Array(0);
      steps ??= chain(u32(b, 60));
      return join(e.start, s => (4 * s + 4 <= steps.length ? u32(steps, 4 * s) : 0xffffffff), s => pool.subarray(s * small, (s + 1) * small), pool.length / small + 1).subarray(0, e.size);
    },
  };
}

/** Text that may run on into the next records. Each new record starts by saying again how wide its letters are. */
function textReader(parts) {
  let k = 0, p = 0;
  const step = () => { while (k < parts.length && p >= parts[k].length) { k++; p = 0; } if (k >= parts.length) throw damaged(); };
  const byte = () => { step(); return parts[k][p++]; };
  const two = () => byte() | (byte() << 8);
  const skip = n => { while (n > 0) { step(); const go = Math.min(n, parts[k].length - p); p += go; n -= go; } };
  return {
    two, skip,
    string(count = two()) {
      const flags = byte();
      const runs = flags & 8 ? two() : 0, extra = flags & 4 ? two() | (two() << 16) : 0;
      let wide = flags & 1, out = '';
      for (let i = 0; i < count; i++) {
        if (p >= parts[k].length) { step(); wide = byte() & 1; }
        out += String.fromCharCode(wide ? two() : byte());
      }
      skip(runs * 4 + extra);
      return out;
    },
  };
}

const float = (b, i) => new DataView(b.buffer, b.byteOffset + i, 8).getFloat64(0, true);
// A number packed into 30 bits: whole or the top of a float, and perhaps divided by 100.
function packed(b, i) {
  const raw = u32(b, i) | 0;
  let v;
  if (raw & 2) v = raw >> 2;
  else { const d = new DataView(new ArrayBuffer(8)); d.setInt32(4, raw & ~3, true); v = d.getFloat64(0, true); }
  return raw & 1 ? v / 100 : v;
}

/** Reads one sheet of an old .xls workbook. Takes and returns the same as readWorkbook. */
export async function readXls(bytes, options = {}) {
  const files = streams(bytes);
  if (files.names.includes('EncryptedPackage')) throw locked();
  if (!files.names.includes('Workbook')) {
    if (files.names.includes('Book')) throw new Error('This .xls file is from Excel 95 or older. Open it in your spreadsheet and save it as .xlsx or CSV.');
    throw new Error('This file is not an Excel workbook. Choose a CSV, .xlsx, .xls or .ods file.');
  }
  const book = files.read('Workbook');
  const record = p => {
    if (p + 4 > book.length) return null;
    const id = u16(book, p), end = p + 4 + u16(book, p + 2);
    if (end > book.length) throw damaged();
    return { id, data: book.subarray(p + 4, end), end };
  };

  const sheets = [], custom = new Map(), styles = [];
  let from1904 = false, shared = [];
  for (let p = 0, r; (r = record(p)) && r.id !== 0x0a; p = r.end) {
    const d = r.data;
    if (r.id === 0x809 && u16(d, 0) !== 0x600) throw new Error('This .xls file is from Excel 95 or older. Open it in your spreadsheet and save it as .xlsx or CSV.');
    else if (r.id === 0x2f) throw locked();
    else if (r.id === 0x22) from1904 = u16(d, 0) === 1;
    else if (r.id === 0x85 && d[5] === 0) sheets.push({ at: u32(d, 0), name: textReader([d.subarray(7)]).string(d[6]) });
    else if (r.id === 0x41e) custom.set(u16(d, 0), textReader([d.subarray(2)]).string());
    else if (r.id === 0xe0) styles.push(u16(d, 2));
    else if (r.id === 0xfc) {
      const parts = [d.subarray(8)], count = u32(d, 4);
      for (let c; (c = record(r.end)) && c.id === 0x3c; r.end = c.end) parts.push(c.data);
      const read = textReader(parts);
      for (let i = 0; i < count; i++) shared.push(read.string());
    }
  }

  const rowsOf = sheet => {
    const rows = [];
    const set = (row, col, text) => { if (text !== '') (rows[row] ??= [])[col] = text; };
    const number = (v, style) => (showsDate(styles[style] ?? 0, custom) ? serialToText(v, from1904) : String(v));
    let waiting = null, depth = 0;
    for (let p = sheet.at, r; (r = record(p)); p = r.end) {
      const d = r.data;
      if (r.id === 0x809) { depth++; continue; }
      if (r.id === 0x0a) { if (--depth <= 0) break; continue; }
      if (depth !== 1) continue; // a chart kept inside the sheet
      if (r.id === 0x207 && waiting) { set(...waiting, textReader([d]).string().trim()); waiting = null; continue; }
      if (r.id === 0xbd) { for (let i = 4, col = u16(d, 2); i + 6 <= d.length - 2; i += 6) set(u16(d, 0), col++, number(packed(d, i + 2), u16(d, i))); continue; }
      if (![0x203, 0x27e, 0xfd, 0x204, 0x205, 0x06].includes(r.id)) continue;
      const row = u16(d, 0), col = u16(d, 2), style = u16(d, 4);
      if (r.id === 0x203) set(row, col, number(float(d, 6), style));
      else if (r.id === 0x27e) set(row, col, number(packed(d, 6), style));
      else if (r.id === 0xfd) set(row, col, (shared[u32(d, 6)] ?? '').trim());
      else if (r.id === 0x204) set(row, col, textReader([d.subarray(6)]).string().trim());
      else if (r.id === 0x205) { if (!d[7]) set(row, col, d[6] ? 'TRUE' : 'FALSE'); }
      else if (d[12] === 0xff && d[13] === 0xff) { // a formula whose result is not a number
        if (d[6] === 0) waiting = [row, col];
        else if (d[6] === 1) set(row, col, d[8] ? 'TRUE' : 'FALSE');
      } else set(row, col, number(float(d, 6), style));
    }
    return rows.filter(Boolean).map(row => Array.from(row, c => c ?? ''));
  };
  return pickSheet(sheets.map(s => s.name), options.sheet, i => rowsOf(sheets[i]));
}
