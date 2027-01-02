// Reading .ods workbooks (LibreOffice and others). `get` reads one part of the unpacked file as text, and `plain` and
// `attr` are the XML helpers of src/xlsx.js.

import { tooBig, locked, pickSheet } from './cells.js';

const FAR = 20000; // programs fill the rest of a sheet with one cell or row repeated many times

const words = (xml, plain) => plain(xml.replace(/<annotation[\s>][\s\S]*?<\/annotation>/g, '')
  .replace(/<s(?:\s[^>]*?\sc="(\d+)"|\s+(?:\w+:)?c="(\d+)")?[^>]*\/>/g, (_, a, b) => ' '.repeat(Math.min(1000, Number(a ?? b ?? 1))))
  .replace(/<(?:tab|line-break)\s*\/>/g, ' ').replace(/<\/p>\s*<p[\s>]/g, ' <p>').replace(/<[^>]*>/g, '')).trim();

export async function readOds(get, options, { plain, attr }) {
  if (/<encryption-data\b/.test((await get('META-INF/manifest.xml')) ?? '')) throw locked();
  const xml = (await get('content.xml')) ?? '';
  const tables = [...xml.matchAll(/<table\s[^>]*>[\s\S]*?<\/table>/g)].map(k => k[0]);
  const rowsOf = table => {
    const rows = [];
    for (const [rowXml, open] of table.matchAll(/<table-row((?:\s[^>]*?)?)(?:\/>|>[\s\S]*?<\/table-row>)/g)) {
      const row = [];
      let col = 0;
      for (const [, tag, inner = ''] of rowXml.matchAll(/<(?:covered-)?table-cell((?:\s[^>]*?)?)(?:\/>|>([\s\S]*?)<\/(?:covered-)?table-cell>)/g)) {
        const times = Number(attr(tag, 'table:number-columns-repeated') ?? 1), type = attr(tag, 'office:value-type');
        let text = '';
        if (type === 'float' || type === 'percentage' || type === 'currency') text = attr(tag, 'office:value') ?? '';
        else if (type === 'date') text = (attr(tag, 'office:date-value') ?? '').slice(0, 16).replace('T', ' ').replace(' 00:00', '');
        else if (type === 'boolean') text = attr(tag, 'office:boolean-value') === 'true' ? 'TRUE' : 'FALSE';
        else if (type) text = words(inner, plain);
        if (text !== '') { if (times > FAR) throw tooBig(); while (row.length < col) row.push(''); for (let i = 0; i < times; i++) row.push(text); }
        col += times;
      }
      if (!row.length) continue;
      const again = Number(attr(open, 'table:number-rows-repeated') ?? 1);
      if (again > FAR) throw tooBig();
      for (let i = 0; i < again; i++) rows.push([...row]);
    }
    return rows;
  };
  return pickSheet(tables.map((t, i) => attr(/^<[^>]*>/.exec(t)[0], 'table:name') ?? `Sheet ${i + 1}`), options.sheet, i => rowsOf(tables[i]));
}
