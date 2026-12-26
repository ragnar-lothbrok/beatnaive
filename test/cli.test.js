import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync } from 'node:fs';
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
  assert.doesNotMatch(html.replace(/<a href="https:\/\/github\.com\/ragnar-lothbrok\/beatnaive">/, ''), /(src|href)="(https?:)?\/\//);
  for (const file of ['app.js', 'worker.js', 'chart.js', 'backtest.js', 'load.js', 'methods.js', 'csv.js', 'dates.js', 'export.js', 'index.js']) {
    const code = readFileSync(join(root, 'src', file), 'utf8');
    assert.doesNotMatch(code, /localStorage|sessionStorage|indexedDB|document\.cookie|caches\.|XMLHttpRequest|WebSocket|sendBeacon|innerHTML|eval\(/, file);
  }
});
