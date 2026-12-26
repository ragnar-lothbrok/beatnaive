// Writes the sample files in samples/. All numbers are made up by this script; none come from a real business.
//   node eval/make-samples.js

import { writeFileSync } from 'node:fs';
import { rng } from './generate.js';

const out = (name, text) => writeFileSync(new URL(`../samples/${name}`, import.meta.url), text);
const pad = n => String(n).padStart(2, '0');
const indian = n => Math.round(n).toLocaleString('en-IN');
const day = i => { const d = new Date(Date.UTC(2024, 0, 1) + i * 86400000); return { d, iso: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` }; };

// 1. A shop's monthly sales in rupees for six years: growth, a festival peak in October and November, one odd month.
{
  const r = rng(11), shape = [0.92, 0.88, 0.97, 0.95, 0.9, 0.86, 0.9, 0.98, 1.05, 1.32, 1.28, 0.99];
  const rows = ['Month,Sales (Rs)'];
  for (let i = 0; i < 72; i++) {
    let v = (180000 + 2100 * i) * shape[i % 12] * (1 + 0.04 * r.normal());
    if (i === 51) v *= 0.45; // a month the shop was shut for repairs
    rows.push(`${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][i % 12]} ${2019 + Math.floor(i / 12)},"${indian(v)}"`);
  }
  out('shop-monthly-sales.csv', rows.join('\n') + '\n');
}

// 2. Daily units for three products, as a long table with day-first dates. One product is a slow seller.
//    The shop is shut on some days, so those dates are absent: the tool will ask what a missing day means.
{
  const r = rng(22), rows = ['Date,Product,Units'];
  const week = [1, 0.9, 0.95, 1, 1.25, 1.7, 1.5];
  for (let i = 0; i < 240; i++) {
    const { d } = day(i), stamp = `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
    if ([59, 60, 133, 200].includes(i)) continue;
    rows.push(`${stamp},Tea 250g,${Math.max(0, Math.round(40 * week[i % 7] + 5 * r.normal()))}`);
    rows.push(`${stamp},Bath soap,${Math.max(0, Math.round(22 + 0.03 * i + 6 * r.normal()))}`);
    const sold = r.next() < 0.2 ? 1 + Math.floor(r.next() * 4) : 0;
    if (sold) rows.push(`${stamp},Pressure cooker,${sold}`);
  }
  out('daily-units-by-product.csv', rows.join('\n') + '\n');
}

// 3. Weekly footfall with no pattern to find: the honest answer is a simple method.
{
  const r = rng(33), rows = ['Week starting,Visitors'];
  let v = 900;
  for (let i = 0; i < 130; i++) { v += 35 * r.normal(); rows.push(`${day(i * 7).iso},${Math.round(v)}`); }
  out('weekly-visitors.csv', rows.join('\n') + '\n');
}

// 4. A new product with eight months of history: too short to judge.
{
  const r = rng(44), rows = ['Month,Orders'];
  for (let i = 0; i < 8; i++) rows.push(`2026-${pad(i + 1)},${Math.round(60 + 9 * i + 10 * r.normal())}`);
  out('new-product-short-history.csv', rows.join('\n') + '\n');
}
