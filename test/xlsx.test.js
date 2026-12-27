// Reading .xlsx workbooks: a file written by another program (openpyxl, see reference/make_workbook.py),
// and small hand-built workbooks for the corners that program does not produce.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { readWorkbook, looksLikeWorkbook, tableFromRows, readTable, buildSeries, analyse } from '../src/index.js';
import { inflate } from '../src/xlsx.js';

const fixture = new Uint8Array(readFileSync(new URL('./fixtures/shop.xlsx', import.meta.url)));

/** A ZIP archive from { name: text }. `pack` false stores the parts unpacked, as some programs do. */
function zip(files, { pack = true, flags = 0 } = {}) {
  const enc = new TextEncoder(), local = [], central = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = enc.encode(text), data = pack ? new Uint8Array(deflateRawSync(raw)) : raw, n = enc.encode(name);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true); head.setUint16(6, flags, true); head.setUint16(8, pack ? 8 : 0, true);
    head.setUint32(18, data.length, true); head.setUint32(22, raw.length, true); head.setUint16(26, n.length, true);
    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true); dir.setUint16(8, flags, true); dir.setUint16(10, pack ? 8 : 0, true);
    dir.setUint32(20, data.length, true); dir.setUint32(24, raw.length, true); dir.setUint16(28, n.length, true); dir.setUint32(42, at, true);
    local.push(new Uint8Array(head.buffer), n, data);
    central.push(new Uint8Array(dir.buffer), n);
    at += 30 + n.length + data.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, Object.keys(files).length, true); end.setUint16(10, Object.keys(files).length, true);
  end.setUint32(12, size, true); end.setUint32(16, at, true);
  const all = [...local, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let p = 0;
  for (const c of all) { out.set(c, p); p += c.length; }
  return out;
}

const BOOK = (sheets, extra = '') => `<?xml version="1.0"?><workbook xmlns:r="x">${extra}<sheets>${sheets.map((s, i) => `<sheet name="${s}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`;
const RELS = n => `<Relationships>${Array.from({ length: n }, (_, i) => `<Relationship Id="rId${i + 1}" Type="x/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`;
const STYLES = '<styleSheet><numFmts count="2"><numFmt numFmtId="164" formatCode="[$-409]d\\-mmm\\-yy;@"/><numFmt numFmtId="165" formatCode="#,##0.00 &quot;Rs&quot;"/></numFmts>'
  + '<cellStyleXfs count="1"><xf numFmtId="14"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>';

test('workbook: a file written by another program is read like the same table as CSV', async () => {
  const book = await readWorkbook(fixture);
  assert.deepEqual(book.names, ['Read me', 'Monthly sales', 'Daily units']);
  assert.equal(book.name, 'Monthly sales', 'the first sheet holds one line of notes, so the first table is used');
  assert.equal(book.rows.length, 49, 'a header and 48 months; the empty row is dropped');
  assert.deepEqual(book.rows[0].slice(0, 4), ['Month', 'Sales (Rs)', 'Bills', 'Note']);
  assert.match(book.rows[1][0], /^2021-01-01$/);
  assert.match(book.rows[48][0], /^2024-12-01$/);
  assert.equal(book.rows[21][3], 'Shop "shut" for repairs & paint <1 week>');
  for (const row of book.rows.slice(1)) assert.match(row[1], /^\d{6}$/);

  const fromBook = buildSeries(tableFromRows(book.rows), {});
  const csv = book.rows.map(r => r.map(c => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n');
  const fromCsv = buildSeries(readTable(csv), {});
  assert.deepEqual(fromBook.series, fromCsv.series);
  assert.equal(fromBook.series[0].every, 'monthly');
  assert.equal(fromBook.series[0].values.length, 48);
  assert.equal(analyse(fromBook.series[0]).verdict.kind, 'better');
});

test('workbook: a sheet can be asked for by name, and a wrong name lists the sheets', async () => {
  const daily = await readWorkbook(fixture, { sheet: 'Daily units' });
  assert.equal(daily.name, 'Daily units');
  assert.deepEqual(daily.rows[1].slice(0, 2), ['2024-02-26', 'Tea 250g']);
  const loaded = buildSeries(tableFromRows(daily.rows), {});
  assert.deepEqual(loaded.series.map(s => [s.name, s.every, s.values.length]), [['Tea 250g', 'daily', 10], ['Bath soap', 'daily', 10]]);
  assert.equal(loaded.questions.length, 0, 'real date cells leave no doubt about day and month');
  const notes = await readWorkbook(fixture, { sheet: 'Read me' });
  assert.equal(notes.rows.length, 1);
  await assert.rejects(readWorkbook(fixture, { sheet: 'Nope' }), /There is no sheet called "Nope"\. The sheets are: Read me, Monthly sales, Daily units\./);
});

test('workbook: the browser way of unpacking gives the same bytes as the Node way', async t => {
  const packed = new Uint8Array(deflateRawSync(Buffer.from('date,units\n'.repeat(5000))));
  let viaStream;
  try { viaStream = await inflate(packed, 'stream'); } catch { return t.skip('this Node version has no deflate-raw stream'); }
  assert.deepEqual(viaStream, await inflate(packed, 'node'));
  assert.deepEqual((await readWorkbook(fixture, { inflate: 'stream' })).rows, (await readWorkbook(fixture, { inflate: 'node' })).rows);
  await assert.rejects(inflate(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]), 'stream'), /damaged/);
  await assert.rejects(inflate(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]), 'node'), /damaged/);
});

test('workbook: every kind of cell comes out as the text a CSV would hold', async () => {
  const sheet = '<worksheet><sheetData>'
    + '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>Open?</t></is></c><c r="E1" t="str"><f>"No"&amp;"te"</f><v>Note</v></c></row>'
    + '<row r="2"><c r="A2" s="1"><v>46115</v></c><c r="B2" s="3"><v>1234.5</v></c><c r="C2" t="b"><v>1</v></c><c r="D2"/><c r="E2" t="e"><v>#DIV/0!</v></c></row>'
    + '<row r="3"><c r="A3" s="2"><v>46116.75</v></c><c r="B3"><f>B2*2</f><v>2469</v></c><c r="C3" t="b"><v>0</v></c><c r="E3" t="s"><v>2</v></c></row>'
    + '<row r="4"></row><row r="5"/>'
    + '<row r="6"><c t="d"><v>2026-04-05T00:00:00Z</v></c><c><v>1.5E3</v></c><c s="1" t="n"><v></v></c></row>'
    + '</sheetData></worksheet>';
  const strings = '<sst><si><t>Day</t></si><si><r><t>Sales </t></r><r><rPr><b/></rPr><t xml:space="preserve">(Rs)</t></r><rPh><t>ignored</t></rPh></si><si><t>A &amp; B &lt;ok&gt; &#8377;&#x20B9;</t></si></sst>';
  const files = { 'xl/workbook.xml': BOOK(['Data']), 'xl/_rels/workbook.xml.rels': RELS(1), 'xl/styles.xml': STYLES, 'xl/sharedStrings.xml': strings, 'xl/worksheets/sheet1.xml': sheet };
  for (const pack of [true, false]) {
    const { rows } = await readWorkbook(zip(files, { pack }));
    assert.deepEqual(rows, [
      ['Day', 'Sales (Rs)', 'Open?', '', 'Note'],
      ['2026-04-03', '1234.5', 'TRUE', '', ''],
      ['2026-04-04', '2469', 'FALSE', '', 'A & B <ok> ₹₹'],
      ['2026-04-05', '1.5E3', ''],
    ]);
  }
  const loaded = buildSeries(tableFromRows((await readWorkbook(zip(files))).rows), {});
  assert.deepEqual(loaded.series[0].values, [1234.5, 2469, 1500]);
});

test('workbook: dates counted from 1904, tags with a prefix, and parts named by the links file', async () => {
  const sheet = '<x:worksheet xmlns:x="m"><x:sheetData><x:row><x:c r="A1" t="inlineStr"><x:is><x:t>When</x:t></x:is></x:c><x:c r="B1" t="inlineStr"><x:is><x:t>Units</x:t></x:is></x:c></x:row>'
    + '<x:row><x:c r="A2" s="1"><x:v>44653</x:v></x:c><x:c r="B2"><x:v>7</x:v></x:c></x:row></x:sheetData></x:worksheet>';
  const files = { 'xl/workbook.xml': BOOK(['Chart', 'Data'], '<workbookPr date1904="1"/>'),
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="chartsheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/data.xml"/></Relationships>',
    'xl/styles.xml': STYLES, 'xl/worksheets/data.xml': sheet };
  const book = await readWorkbook(zip(files));
  assert.deepEqual(book.names, ['Data'], 'a chart sheet has no cells and is not offered');
  assert.deepEqual(book.rows, [['When', 'Units'], ['2026-04-03', '7']]);
  // The same day count in a 1900 workbook is four years and a day earlier.
  files['xl/workbook.xml'] = BOOK(['Chart', 'Data']);
  assert.equal((await readWorkbook(zip(files))).rows[1][0], '2022-04-02');
});

test('workbook: files that cannot be read say why in plain words', async () => {
  const text = new TextEncoder().encode('Date,Units\n2026-01-01,5\n');
  assert.equal(looksLikeWorkbook(text), false);
  assert.equal(looksLikeWorkbook(fixture), true);
  assert.equal(looksLikeWorkbook(fixture.buffer.slice(fixture.byteOffset, fixture.byteOffset + fixture.byteLength)), true);
  await assert.rejects(readWorkbook(text), /not an \.xlsx workbook/);
  const old = new Uint8Array(600); old.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  assert.equal(looksLikeWorkbook(old), true);
  await assert.rejects(readWorkbook(old), /old \.xls file or a workbook with a password/);
  await assert.rejects(readWorkbook(fixture.subarray(0, fixture.length - 40)), /damaged or incomplete/);
  await assert.rejects(readWorkbook(fixture.subarray(0, 300)), /damaged or incomplete/);
  await assert.rejects(readWorkbook(zip({ 'word/document.xml': '<w/>' })), /not an Excel workbook/);
  const minimal = { 'xl/workbook.xml': BOOK(['Data']), 'xl/_rels/workbook.xml.rels': RELS(1), 'xl/worksheets/sheet1.xml': '<worksheet><sheetData/></worksheet>' };
  await assert.rejects(readWorkbook(zip(minimal, { flags: 1 })), /has a password/);
  assert.deepEqual((await readWorkbook(zip(minimal))).rows, []);
  assert.throws(() => tableFromRows([]), /The file is empty/);
  await assert.rejects(readWorkbook(zip({ 'xl/workbook.xml': BOOK(['Data']), 'xl/_rels/workbook.xml.rels': RELS(1) })), /damaged or incomplete/);
  await assert.rejects(readWorkbook(zip({ 'xl/workbook.xml': '<workbook><sheets/></workbook>' })), /no sheets with cells/);
  // A part that claims to unpack to more than the limit is refused before any unpacking.
  const bomb = zip(minimal);
  const view = new DataView(bomb.buffer);
  for (let i = 0; i < bomb.length - 4; i++) if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, 3e9, true);
  await assert.rejects(readWorkbook(bomb), /too large to read here/);
});
