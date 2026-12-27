// The docs pages must not drift from the code: every exported name, command line option, method and
// CSV column has to be documented, and nothing may be documented that does not exist.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as engine from '../src/index.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const page = name => readFileSync(join(root, 'docs', name), 'utf8');
const sorted = list => [...new Set(list)].sort();

test('docs: the engine page lists exactly what src/index.js exports', () => {
  const documented = [...page('api.html').matchAll(/id="api-([A-Za-z]+)"/g)].map(k => k[1]);
  assert.deepEqual(sorted(documented), sorted(Object.keys(engine)));
});

test('docs: the engine page lists exactly the methods the engine has', () => {
  const table = page('api.html').split('id="api-METHODS"')[1].split('</table>')[0];
  const documented = [...table.matchAll(/<tr><td><code>([a-z_]+)<\/code><\/td><td>([^<]+)<\/td><td>([a-z]+)<\/td>/g)].map(k => `${k[1]}|${k[2]}|${k[3]}`);
  assert.deepEqual(documented, engine.METHODS.map(m => `${m.id}|${m.name}|${m.kind}`));
});

test('docs: the command line page and the README list exactly the options --help prints', () => {
  const help = execFileSync(process.execPath, [join(root, 'bin/beatnaive.js'), '--help'], { encoding: 'utf8' });
  const flags = text => sorted(text.match(/--[a-z][a-z-]*/g) ?? []);
  const inTable = html => flags(html.split('id="options"')[1].split('</table>')[0]);
  assert.deepEqual(inTable(page('cli.html')), flags(help));
  const readme = readFileSync(join(root, 'README.md'), 'utf8').split('## Every option')[1].split('\n## ')[0];
  assert.deepEqual(flags(readme), flags(help));
});

test('docs: the file format page lists exactly the columns of the CSV export', () => {
  const columns = engine.toCSV([]).trim().split(',');
  const html = page('file-format.html');
  assert.ok(html.includes(columns.join(',')), 'the example header row is out of date');
  const table = html.split('id="output"')[1].split('</table>')[0].split('<tbody>')[1];
  const documented = [...table.matchAll(/<tr><td>(.*?)<\/td>/g)].flatMap(k => [...k[1].matchAll(/<code>([a-z_]+)<\/code>/g)].map(c => c[1]));
  assert.deepEqual(documented, columns);
});

test('docs: every page is plain HTML that loads nothing from another site, and its links resolve', () => {
  const files = readdirSync(join(root, 'docs'));
  const pages = files.filter(f => f.endsWith('.html'));
  assert.ok(pages.length >= 4);
  for (const name of pages) {
    const html = page(name);
    assert.match(html, /Content-Security-Policy" content="default-src 'none'; style-src 'self'; img-src 'self'/, name);
    assert.doesNotMatch(html, /<script|<iframe|<form|\son[a-z]+=|style=/i, name);
    for (const [, url] of html.matchAll(/(?:src|<link[^>]*href)="([^"]+)"/g)) assert.doesNotMatch(url, /^(https?:)?\/\//, `${name} loads ${url}`);
    for (const [, url] of html.matchAll(/<a[^>]*href="([^"]+)"/g)) {
      if (/^https:\/\/(github\.com\/ragnar-lothbrok\/beatnaive|nodejs\.org)/.test(url) || url === '../') continue;
      const [file, anchor] = url.split('#');
      const target = file || name;
      assert.ok(files.includes(target), `${name} links to ${url}, which does not exist`);
      if (anchor) assert.ok(page(target).includes(`id="${anchor}"`), `${name} links to ${url}, but that heading is not there`);
    }
  }
});
