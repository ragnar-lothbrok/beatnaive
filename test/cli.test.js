import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = (...args) => spawnSync(process.execPath, [join(root, 'bin/beatnaive.js'), ...args], { encoding: 'utf8' });

test('command line: the monthly sample gives a verdict, a range and a CSV file', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'beatnaive-')), 'out.csv');
  const r = cli(join(root, 'samples/shop-monthly-sales.csv'), '--csv', file);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /"Seasonal smoothing \(multiplies\)" beats repeating last year\./);
  assert.match(r.stdout, /Over the next 3 months you may need between 8,60,477 and 9,87,285/);
  assert.match(r.stdout, /Worth a look: 2023-04 was 1,16,350/);
  assert.match(r.stdout, /not advice/);
  const lines = readFileSync(file, 'utf8').trim().split('\r\n');
  assert.equal(lines.length, 4);
  assert.match(lines[1], /^Sales \(Rs\),2025-01,297207\.\d+,.*,80%,.*Seasonal smoothing \(multiplies\),alpha=/);
});

test('command line: asks instead of guessing, and stops with a clear message', () => {
  const gap = cli(join(root, 'samples/daily-units-by-product.csv'));
  assert.equal(gap.status, 2);
  assert.match(gap.stderr, /Does an empty day mean zero, or that the number is missing\?\n\s+Answer with --gap zero or --gap missing/);
  const ok = cli(join(root, 'samples/daily-units-by-product.csv'), '--gap', 'zero', '--steps', '7', '--json');
  assert.equal(ok.status, 0, ok.stderr);
  const out = JSON.parse(ok.stdout);
  assert.deepEqual(out.series.map(s => s.name), ['Tea 250g', 'Bath soap', 'Pressure cooker']);
  assert.equal(out.series[0].periods[0], '2024-08-28');
  assert.match(cli(join(root, 'samples/new-product-short-history.csv')).stdout, /Not enough history to tell\./);
  assert.match(cli(join(root, 'samples/weekly-visitors.csv')).stdout, /Nothing here beats repeating the last value\. Use that\./);
  assert.equal(cli('nope.csv').status, 2);
  assert.equal(cli(join(root, 'samples/weekly-visitors.csv'), '--range', '50').status, 2);
  assert.match(execFileSync(process.execPath, [join(root, 'bin/beatnaive.js'), '--help'], { encoding: 'utf8' }), /--date-order dmy\|mdy/);
});

test('the page blocks requests to other sites and uses no browser storage', () => {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /connect-src 'self'/);
  assert.doesNotMatch(policy, /https?:|\*|unsafe/);
  // Links to the source and the page's own address load nothing. Nothing else may point outside.
  const rest = html.replace(/<a href="https:\/\/github\.com\/ragnar-lothbrok\/beatnaive">/g, '').replace(/<link rel="canonical" href="[^"]+">/, '');
  assert.doesNotMatch(rest, /(src|href)="(https?:)?\/\//);
  const sources = readdirSync(join(root, 'src'));
  assert.ok(sources.length >= 12);
  for (const file of sources) {
    const code = readFileSync(join(root, 'src', file), 'utf8');
    assert.doesNotMatch(code, /localStorage|sessionStorage|indexedDB|document\.cookie|caches\.|XMLHttpRequest|WebSocket|sendBeacon|innerHTML|eval\(/, file);
  }
});

test('command line: reads an .xlsx workbook, names its sheets, and takes --sheet', () => {
  const book = join(root, 'test/fixtures/shop.xlsx');
  const r = cli(book);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Note: This workbook has 3 sheets\. "Monthly sales" was read\. Use --sheet to read another: Read me, Daily units\./);
  assert.match(r.stdout, /Sales \(Rs\): 48 monthly numbers, 2021-01 to 2024-12/);
  const daily = cli(book, '--sheet', 'Daily units', '--json');
  assert.equal(daily.status, 0, daily.stderr);
  const out = JSON.parse(daily.stdout);
  assert.deepEqual(out.series.map(s => s.name), ['Tea 250g', 'Bath soap']);
  assert.equal(out.settings.sheet, 'Daily units');
  assert.deepEqual(out.settings.sheets, ['Read me', 'Monthly sales', 'Daily units']);
  const wrong = cli(book, '--sheet', 'Nope');
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /There is no sheet called "Nope"/);
  const notBook = cli(join(root, 'samples/weekly-visitors.csv'), '--sheet', 'Data');
  assert.equal(notBook.status, 2);
  assert.match(notBook.stderr, /--sheet is only for \.xlsx workbooks/);
});

test('command line: reads pasted cells from standard input', () => {
  const pasted = 'Month\tSales\r\n' + Array.from({ length: 30 }, (_, i) => `${String((i % 12) + 1).padStart(2, '0')}/${2022 + Math.floor(i / 12)}\t1,${20 + (i % 7)},${String(100 + i * 9)}`).join('\r\n') + '\r\n';
  const r = spawnSync(process.execPath, [join(root, 'bin/beatnaive.js'), '-'], { encoding: 'utf8', input: pasted });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Sales: 30 monthly numbers, 2022-01 to 2024-06/);
  assert.match(r.stdout, /1,2\d,\d{3}/, 'numbers grouped the Indian way are shown the same way');
  const empty = spawnSync(process.execPath, [join(root, 'bin/beatnaive.js'), '-'], { encoding: 'utf8', input: '' });
  assert.equal(empty.status, 2);
  assert.match(empty.stderr, /The file is empty/);
});

test('command line: --leave-out, --stock and --lead-time', () => {
  const file = join(root, 'samples/shop-monthly-sales.csv');
  const plain = cli(file);
  assert.match(plain.stdout, /Worth a look: 2023-04/);
  assert.doesNotMatch(plain.stdout, /in hand|Left out/);
  const left = cli(file, '--leave-out', '2023-04');
  assert.equal(left.status, 0, left.stderr);
  assert.match(left.stdout, /Note: 1 number left out at your request and treated as not known\./);
  assert.match(left.stdout, /Left out at your request: 2023-04 \(1,16,350\)\./);
  assert.doesNotMatch(left.stdout, /Worth a look: 2023-04/);
  const bad = cli(file, '--leave-out', 'sometime');
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /"sometime" is not a date this tool can read/);

  const stock = cli(file, '--stock', '500000', '--lead-time', '1');
  assert.equal(stock.status, 0, stock.stderr);
  assert.match(stock.stdout, /With 5,00,000 in hand, stock may run out around 2025-02\./);
  assert.match(stock.stdout, /An order placed now arrives in 1 month\. Stock should last until then\./);
  const json = JSON.parse(cli(file, '--stock', '500000', '--lead-time', '2', '--json').stdout);
  assert.equal(json.series[0].runOut.likely, 2);
  assert.equal(json.series[0].runOut.beforeDelivery, 'likely');
  assert.ok(json.series[0].runOut.short.value > 0);
  assert.equal(JSON.parse(cli(file, '--json').stdout).series[0].runOut, undefined);
  for (const args of [['--lead-time', '2'], ['--stock', '-5'], ['--stock', 'lots'], ['--stock', '10', '--lead-time', '0'], ['--stock', '10', '--lead-time', '1.5']])
    assert.equal(cli(file, ...args).status, 2, args.join(' '));
});
