// The look and the search details: both themes stay readable, every page has its own title and
// description, and the track tells the truth about the misses.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTable, buildSeries, analyse } from '../src/index.js';
import { standings } from '../src/track.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = name => readFileSync(join(root, name), 'utf8');
const SITE = 'https://ragnar-lothbrok.github.io/beatnaive/';
const pages = ['index.html', ...readdirSync(join(root, 'docs')).filter(f => f.endsWith('.html')).map(f => `docs/${f}`)];
const attr = (html, pattern) => pattern.exec(html)?.[1] ?? null;
const addressOf = name => SITE + name.replace(/index\.html$/, '');

test('search details: every page has its own title, description, address and preview picture', () => {
  const titles = new Set(), descriptions = new Set();
  for (const name of pages) {
    const html = read(name);
    const title = attr(html, /<title>([^<]+)<\/title>/), description = attr(html, /<meta name="description" content="([^"]+)"/);
    assert.ok(title.length <= 60, `${name}: title is ${title.length} characters`);
    assert.ok(description.length >= 120 && description.length <= 155, `${name}: description is ${description.length} characters`);
    titles.add(title); descriptions.add(description);
    assert.match(html, /<html lang="en">/, name);
    assert.equal(attr(html, /<link rel="canonical" href="([^"]+)"/), addressOf(name), name);
    assert.equal(attr(html, /property="og:url" content="([^"]+)"/), addressOf(name), name);
    for (const tag of ['og:title', 'og:description', 'og:image:alt']) assert.match(html, new RegExp(`property="${tag}" content="[^"]{10,}"`), `${name}: ${tag}`);
    for (const tag of ['twitter:card', 'twitter:title', 'twitter:description', 'twitter:image']) assert.match(html, new RegExp(`name="${tag}" content="[^"]{10,}"`), `${name}: ${tag}`);
    const picture = attr(html, /property="og:image" content="([^"]+)"/);
    assert.ok(picture.startsWith(SITE) && existsSync(join(root, picture.slice(SITE.length))), `${name}: ${picture}`);
    const levels = [...html.matchAll(/<h([1-6])[\s>]/g)].map(k => Number(k[1]));
    assert.equal(levels.filter(l => l === 1).length, 1, `${name}: one h1`);
    assert.equal(levels[0], 1, name);
    levels.forEach((l, i) => assert.ok(i === 0 || l <= levels[i - 1] + 1, `${name}: a heading level is skipped`));
    for (const [tag] of html.matchAll(/<img[^>]*>/g)) assert.match(tag, /alt="[^"]{10,}"/, `${name}: ${tag}`);
  }
  assert.equal(titles.size, pages.length);
  assert.equal(descriptions.size, pages.length);
  const card = readFileSync(join(root, 'docs/images/social-card.png'));
  assert.deepEqual([card.readUInt32BE(16), card.readUInt32BE(20)], [1200, 630]);
});

test('search details: the site map lists every page, and the facts for search engines are true', () => {
  const listed = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(k => k[1]);
  assert.deepEqual(listed.sort(), pages.map(addressOf).sort());
  assert.match(read('robots.txt'), /^Sitemap: https:\/\/ragnar-lothbrok\.github\.io\/beatnaive\/sitemap\.xml$/m);
  const blocks = [...read('index.html').matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  assert.equal(blocks.length, 1);
  const facts = JSON.parse(blocks[0][1]);
  assert.equal(facts['@type'], 'WebApplication');
  assert.equal(facts.url, SITE);
  assert.equal(facts.offers.price, '0');
  for (const claim of ['aggregateRating', 'review', 'interactionStatistic']) assert.ok(!(claim in facts), claim);
});

test('theme: the switch is on every page, needs no script and saves nothing, and its two dark blocks agree', () => {
  const css = read('theme.css');
  const values = block => Object.fromEntries([...block.matchAll(/(--[a-z0-9]+|color-scheme):\s*([^;]+);/g)].map(k => [k[1], k[2]]));
  const bySystem = values(/prefers-color-scheme: dark\) \{\s*:root:not\(:has\(#theme-light:checked\)\) \{([^}]*)\}/.exec(css)[1]);
  const bySwitch = values(/\n:root:has\(#theme-dark:checked\) \{([^}]*)\}/.exec(css)[1]);
  assert.deepEqual(bySwitch, bySystem);
  assert.equal(bySwitch['color-scheme'], 'dark');
  for (const name of pages) {
    const html = read(name);
    for (const id of ['theme-auto', 'theme-light', 'theme-dark']) assert.match(html, new RegExp(`<input type="radio" name="theme" id="${id}"`), `${name}: ${id}`);
    assert.match(html, /theme\.css"/, name);
  }
  for (const file of ['style.css', 'docs/docs.css']) assert.doesNotMatch(read(file), /#[0-9a-f]{3,8}\b(?![^{]*\{)|rgba?\(/i, `${file}: colours belong in theme.css`);
});

test('theme: text is readable on every background it is used on, light and dark', () => {
  const css = read('theme.css');
  const values = block => Object.fromEntries([...block.matchAll(/(--[a-z0-9]+(?:-[a-z]+)?):\s*(#[0-9a-f]{6});/g)].map(k => [k[1].slice(2), k[2]]));
  const light = values(/:root \{([^}]*)\}/.exec(css)[1]);
  const dark = { ...light, ...values(/\n:root:has\(#theme-dark:checked\) \{([^}]*)\}/.exec(css)[1]) };
  const shine = hex => { const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const contrast = (a, b) => { const [x, y] = [shine(a), shine(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const [name, t] of [['light', light], ['dark', dark]]) {
    for (const back of ['paper', 'sheet']) {
      for (const text of ['ink', 'ink2', 'link', 'turf', 'flag']) assert.ok(contrast(t[text], t[back]) >= 4.5, `${name}: ${text} on ${back} is ${contrast(t[text], t[back]).toFixed(2)}`);
      for (const line of ['edge', 'post']) assert.ok(contrast(t[line], t[back]) >= 3, `${name}: ${line} on ${back} is ${contrast(t[line], t[back]).toFixed(2)}`);
    }
    for (const lane of ['lane', 'lane2']) { assert.ok(contrast(t.ink, t[lane]) >= 4.5, `${name}: ink on ${lane}`); assert.ok(contrast(t.post, t[lane]) >= 3, `${name}: post on ${lane}`); }
    assert.ok(contrast(t['button-ink'], t.button) >= 4.5, `${name}: button`);
    assert.ok(contrast(t.ink, t.code) >= 4.5, `${name}: code`);
  }
});

test('track: a runner stands as far from the post as its average miss, and the line to beat is the best simple method', () => {
  const load = name => analyse(buildSeries(readTable(read(`samples/${name}`)), {}).series[0]);
  const shop = load('shop-monthly-sales.csv'), s = standings(shop);
  assert.equal(s.runners.length + s.out.length, shop.methods.length, 'every method is shown');
  assert.deepEqual(s.runners.map(r => r.miss), s.runners.map(r => r.miss).toSorted((a, b) => a - b));
  const longest = Math.max(...s.runners.map(r => r.miss));
  for (const r of s.runners) assert.ok(Math.abs((1 - r.at) * longest - r.miss) < 1e-6, r.id);
  assert.equal(s.runners.filter(r => r.used)[0].id, shop.chosen);
  assert.equal(s.line, s.runners.find(r => r.id === shop.reference).at);
  assert.deepEqual(s.out.map(o => [o.id, o.reason]), [['waves', 'only for hourly, daily and weekly data'], ['tsb', 'only for series with zeros']]);
  // Equal misses share a place, and a perfect record stands at the post.
  const row = (id, miss) => ({ id, name: id, miss, tests: 9 });
  assert.deepEqual(standings({ methods: [row('last', 4), row('average', 2), row('ses', 4)], chosen: 'average', reference: 'average' }).runners.map(r => [r.id, r.place, r.at]), [['average', 1, 0.5], ['last', 2, 0], ['ses', 2, 0]]);
  assert.deepEqual(standings({ methods: [row('last', 0)], chosen: 'last', reference: 'last' }).runners[0].at, 1);
  const none = standings({ methods: [{ id: 'last', name: 'Last', miss: null, tests: 0, reason: 'no test points' }], chosen: 'last', reference: null });
  assert.deepEqual([none.runners.length, none.out.length, none.line], [0, 1, null]);
});
