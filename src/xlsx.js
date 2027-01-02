// Reading .xlsx workbooks with no dependencies: a small ZIP reader, then just enough of the spreadsheet XML
// to get rows of cell text. Dates come out as 2026-04-03 and numbers as plain digits, so the rest of the
// tool reads them exactly as it reads a CSV file.

import { MOST, u16, u32, tooBig, damaged, locked, showsDate, serialToText, pickSheet } from './cells.js';
import { readXls } from './xls.js';
import { readOds } from './ods.js';

/** The list of files inside a ZIP archive. */
function zipEntries(bytes) {
  if (bytes.length < 22 || u32(bytes, 0) !== 0x04034b50) throw new Error('This is not a workbook. Choose a CSV, .xlsx, .xls or .ods file.');
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) if (u32(bytes, i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw damaged();
  const count = u16(bytes, end + 10);
  let p = u32(bytes, end + 16);
  if (count === 0xffff || p === 0xffffffff) throw tooBig();
  const names = new TextDecoder();
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (p + 46 > bytes.length || u32(bytes, p) !== 0x02014b50) throw damaged();
    const nameLength = u16(bytes, p + 28);
    entries.set(names.decode(bytes.subarray(p + 46, p + 46 + nameLength)), {
      locked: (u16(bytes, p + 8) & 1) === 1, method: u16(bytes, p + 10), packed: u32(bytes, p + 20), size: u32(bytes, p + 24), at: u32(bytes, p + 42),
    });
    p += 46 + nameLength + u16(bytes, p + 30) + u16(bytes, p + 32);
  }
  return entries;
}

/** Unpacks raw deflate data. Node's own zlib in Node, the browser's DecompressionStream elsewhere; `way` forces one. */
export async function inflate(data, way = null) {
  const inNode = typeof process !== 'undefined' && Boolean(process.versions?.node);
  if (way === 'node' || (way === null && inNode)) {
    const { inflateRawSync } = await import('node:zlib');
    try { return new Uint8Array(inflateRawSync(data, { maxOutputLength: MOST })); } catch (e) { throw e.code === 'ERR_BUFFER_TOO_LARGE' ? tooBig() : damaged(); }
  }
  const chunks = [];
  let total = 0;
  try {
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MOST) { await reader.cancel(); break; }
      chunks.push(value);
    }
  } catch { throw damaged(); }
  if (total > MOST) throw tooBig();
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

async function part(bytes, entries, name, way) {
  const e = entries.get(name);
  if (!e) return null;
  if (e.locked) throw locked();
  if (e.size > MOST) throw tooBig();
  if (e.at + 30 > bytes.length || u32(bytes, e.at) !== 0x04034b50) throw damaged();
  const start = e.at + 30 + u16(bytes, e.at + 26) + u16(bytes, e.at + 28);
  const data = bytes.subarray(start, start + e.packed);
  if (e.method !== 0 && e.method !== 8) throw damaged();
  const raw = e.method === 0 ? data : await inflate(data, way);
  // Some programs write tags as <x:row>; drop the prefix so one set of patterns fits all.
  return new TextDecoder().decode(raw).replace(/<(\/?)[A-Za-z][A-Za-z0-9]*:/g, '<$1');
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
  if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? all;
  const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
});
const attr = (tag, name) => { const k = new RegExp(`\\s${name}="([^"]*)"`).exec(tag); return k ? plain(k[1]) : null; };
const texts = xml => [...xml.replace(/<rPh[\s>][\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(k => plain(k[1])).join('');

function dateStyles(xml) {
  if (!xml) return [];
  const custom = new Map();
  for (const [tag] of xml.matchAll(/<numFmt\s[^>]*>/g)) custom.set(Number(attr(tag, 'numFmtId')), attr(tag, 'formatCode') ?? '');
  const block = /<cellXfs[\s>][\s\S]*?<\/cellXfs>/.exec(xml)?.[0] ?? '';
  return [...block.matchAll(/<xf\s[^>]*>/g)].map(([tag]) => {
    const id = Number(attr(tag, 'numFmtId') ?? 0);
    return showsDate(id, custom);
  });
}

const columnOf = ref => { let n = 0; for (const c of ref) { const v = c.charCodeAt(0) - 64; if (v < 1 || v > 26) break; n = n * 26 + v; } return n - 1; };

function sheetRows(xml, shared, isDate, from1904) {
  const rows = [];
  for (const [rowXml] of xml.matchAll(/<row(?:\s[^>]*)?>[\s\S]*?<\/row>/g)) {
    const row = [];
    const open = /<c(?=[\s>/])([^>]*?)(\/)?>/g;
    let k, next = 0;
    while ((k = open.exec(rowXml))) {
      const ref = attr(k[0], 'r');
      const col = ref ? columnOf(ref.toUpperCase()) : next;
      next = col + 1;
      if (k[2] || col < 0) continue;
      const close = rowXml.indexOf('</c>', open.lastIndex);
      if (close < 0) break;
      const inner = rowXml.slice(open.lastIndex, close);
      open.lastIndex = close + 4;
      const type = attr(k[0], 't') ?? 'n';
      const v = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      let text = '';
      if (type === 'inlineStr') text = texts(inner);
      else if (v === undefined) text = '';
      else if (type === 's') text = shared[Number(v)] ?? '';
      else if (type === 'str') text = plain(v);
      else if (type === 'b') text = v.trim() === '1' ? 'TRUE' : 'FALSE';
      else if (type === 'e') text = '';
      else if (type === 'd') text = v.trim().slice(0, 16).replace('T', ' ').replace(' 00:00', '');
      else {
        const n = Number(v);
        text = v.trim() !== '' && Number.isFinite(n) && isDate[Number(attr(k[0], 's') ?? 0)] ? serialToText(n, from1904) : v.trim();
      }
      while (row.length < col) row.push('');
      row[col] = text.trim();
    }
    if (row.some(c => c !== '')) rows.push(row);
  }
  return rows;
}

/**
 * Reads one sheet of an .xlsx, .xls or .ods workbook.
 * bytes: a Uint8Array or ArrayBuffer. options: sheet (a sheet name; by default the first sheet that holds a table).
 * Returns { names, name, rows }: every sheet name, the name of the sheet that was read, and its rows as arrays of cell text.
 */
export async function readWorkbook(input, options = {}) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length >= 8 && u32(bytes, 0) === 0xe011cfd0) return readXls(bytes, options);
  const entries = zipEntries(bytes);
  const get = name => part(bytes, entries, name, options.inflate ?? null);
  const book = await get('xl/workbook.xml');
  if (!book && entries.has('content.xml')) return readOds(get, options, { plain, attr });
  if (!book) throw new Error('This file is not a workbook. Choose a CSV, .xlsx, .xls or .ods file.');
  const links = new Map();
  for (const [tag] of ((await get('xl/_rels/workbook.xml.rels')) ?? '').matchAll(/<Relationship\s[^>]*>/g)) links.set(attr(tag, 'Id'), attr(tag, 'Target'));
  const sheets = [...book.matchAll(/<sheet\s[^>]*>/g)].map(([tag], i) => {
    const target = links.get(attr(tag, 'r:id') ?? attr(tag, 'id')) ?? `worksheets/sheet${i + 1}.xml`;
    return { name: attr(tag, 'name') ?? `Sheet ${i + 1}`, file: target.startsWith('/') ? target.slice(1) : `xl/${target}` };
  }).filter(s => /worksheets\//.test(s.file));
  const from1904 = /<workbookPr\s[^>]*date1904="(1|true)"/.test(book);
  const stringsXml = await get('xl/sharedStrings.xml');
  const shared = stringsXml ? [...stringsXml.matchAll(/<si\s*\/>|<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map(k => texts(k[1] ?? '')) : [];
  const isDate = dateStyles(await get('xl/styles.xml'));
  const read = async sheet => { const xml = await get(sheet.file); if (xml === null) throw damaged(); return sheetRows(xml, shared, isDate, from1904); };

  return pickSheet(sheets.map(s => s.name), options.sheet, i => read(sheets[i]));
}

/** True when the bytes start like a workbook (.xlsx, .ods) or an old or locked one (.xls), not like text. */
export const looksLikeWorkbook = input => {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  return b.length >= 4 && (u32(b, 0) === 0x04034b50 || u32(b, 0) === 0xe011cfd0);
};
