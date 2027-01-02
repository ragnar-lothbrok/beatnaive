// The page. All the work happens in src/worker.js; this file only shows things.

import { fmt, LAST_SEASON } from './backtest.js';
import { UNITS as UNIT, COARSER } from './load.js';
import { toCSV, summaryText } from './export.js';
import { runOut } from './stock.js';
import { drawChart } from './chart.js';
import { drawTrack } from './track.js';
import { KNOWN_EVENTS } from './events.js';

const $ = id => document.getElementById(id);
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list' && k !== 'form') el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  return el;
}

const SAMPLES = [
  ['shop-monthly-sales.csv', 'Shop sales by month'],
  ['daily-units-by-product.csv', 'Daily units, three products'],
  ['weekly-visitors.csv', 'Weekly visitors'],
  ['new-product-short-history.csv', 'New product, 8 months'],
];

const state = { text: null, bytes: null, fileName: '', load: {}, run: {}, answer: null, picked: 0, jobs: 0, stockSteps: null, stock: {}, batch: 0, sample: null, events: [] };
let worker = null;

// Slow sellers are judged by the root of the mean squared miss; everything else by the plain average.
const missName = r => (r.measure === 'rms' ? 'typical miss' : 'average miss');

function start() {
  if (worker) worker.terminate(); // a newer request replaces an unfinished one
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.id !== state.jobs) return;
    if (data.progress) { $('busy').textContent = data.progress; return; }
    $('busy').hidden = true;
    if (data.error) {
      // The file was read but not understood: keep the column pickers in reach, so the message can be acted on.
      if (data.headers) { state.answer = null; $('all').replaceChildren(); $('one').replaceChildren(); renderSetup(data); $('options').open = true; }
      return showError(data.error);
    }
    state.answer = data;
    state.batch = data.batch ?? 0;
    render();
  };
  worker.onerror = e => showError(`Something went wrong while working on the file: ${e.message ?? 'unknown error'}`);
  const now = new Date();
  const today = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
  $('error').hidden = true;
  $('results').hidden = false;
  $('busy').hidden = false;
  $('busy').textContent = 'Reading the file…';
  worker.postMessage({ id: ++state.jobs, text: state.text, bytes: state.bytes, load: { ...state.load, today }, run: state.run, batch: state.batch });
}

function showError(message) {
  $('error').textContent = message;
  $('error').hidden = false;
  $('busy').hidden = true;
  if (!state.answer) $('results').hidden = true;
}

function open(content, name, sample = null) {
  const bytes = typeof content === 'string' ? null : content;
  Object.assign(state, { text: bytes ? null : content, bytes, fileName: name, load: {}, run: {}, answer: null, picked: 0, stockSteps: null, stock: {}, batch: 0, sample, events: [] });
  for (const b of $('samples').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.textContent === sample));
  $('setup').hidden = true;
  $('check-box').open = $('options').open = $('events-box').open = false;
  $('all').replaceChildren(); $('one').replaceChildren();
  start();
}

async function openFile(file) {
  if (!file) return;
  if (file.size > 30e6) return showError('This file is larger than 30 MB. Add it up to days, weeks or months first.');
  // A workbook starts with the letters PK (or, for an old .xls or a locked one, with D0 CF); anything else is read as text.
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const workbook = (head[0] === 0x50 && head[1] === 0x4b) || (head[0] === 0xd0 && head[1] === 0xcf);
  open(workbook ? await file.arrayBuffer() : await file.text(), file.name);
}

function usePasted() {
  const text = $('paste').value;
  if (!text.trim()) return showError('Nothing was pasted. Copy the cells in your spreadsheet, with their headings, and paste them into the box.');
  open(text, 'pasted numbers');
}
$('use-paste').addEventListener('click', usePasted);

// ---- loading ----
$('file').addEventListener('change', e => { openFile(e.target.files[0]); e.target.value = ''; });
const drop = $('drop');
for (const type of ['dragenter', 'dragover']) drop.addEventListener(type, e => { e.preventDefault(); drop.classList.add('over'); });
for (const type of ['dragleave', 'drop']) drop.addEventListener(type, e => { e.preventDefault(); drop.classList.remove('over'); });
drop.addEventListener('drop', e => openFile(e.dataTransfer.files[0]));
async function openSample([file, label], first = false) {
  try {
    const response = await fetch(`samples/${file}`);
    if (!response.ok) throw new Error(response.status);
    const text = await response.text();
    if (first && state.jobs) return; // a file was chosen before the sample arrived
    open(text, file, label);
  } catch { if (!first) showError('The sample could not be loaded. Check your connection and try again.'); }
}
for (const sample of SAMPLES) $('samples').append(h('button', { class: 'plain', type: 'button', 'aria-pressed': 'false', onclick: () => openSample(sample) }, sample[1]));

// ---- setup ----
function setLoad(key, value) {
  if (value === '' || value === undefined) delete state.load[key]; else state.load[key] = value;
  start();
}
function setRun(key, value) {
  if (value === '' || value === undefined || Number.isNaN(value)) delete state.run[key]; else state.run[key] = value;
  start();
}
function choice(label, help, options, value, onchange) {
  const id = `f-${label.replace(/\W+/g, '-').toLowerCase()}`;
  return h('div', { class: 'field' }, h('label', { for: id }, label),
    h('select', { id, onchange: e => onchange(e.target.value) }, options.map(([v, text]) => h('option', { value: v, selected: v === value }, text))),
    help && h('small', {}, help));
}
function number(label, help, value, placeholder, min, max, onchange) {
  const id = `f-${label.replace(/\W+/g, '-').toLowerCase()}`;
  return h('div', { class: 'field' }, h('label', { for: id }, label),
    h('input', { id, type: 'number', min, max, step: 1, value: value ?? '', placeholder, onchange: e => {
      const v = e.target.value === '' ? undefined : Math.round(Number(e.target.value));
      if (v !== undefined && !(v >= min && v <= max)) { e.target.value = value ?? ''; return; }
      onchange(v);
    } }),
    help && h('small', {}, help));
}

function renderSetup(a) {
  $('setup').hidden = false;
  const questions = $('questions');
  questions.replaceChildren();
  const radios = (name, text, options, current, onpick) => h('fieldset', { class: 'ask' }, h('legend', {}, text),
    options.map(([v, label]) => h('label', {}, h('input', { type: 'radio', name, value: v, checked: current === v, onchange: () => onpick(v) }), ' ', label)));
  const dateQuestion = a.questions.find(q => q.kind === 'dateOrder');
  if (dateQuestion || state.load.dateOrder)
    questions.append(radios('order', (dateQuestion ? `How should ${dateQuestion.example} be read?` : null) ?? 'Dates such as 03/04/2026 could be read two ways.', [['dmy', `Day first (${dateQuestion?.readings.dmy ?? '3 April'})`], ['mdy', `Month first (${dateQuestion?.readings.mdy ?? '4 March'})`]], state.load.dateOrder, v => setLoad('dateOrder', v)));
  const gapQuestion = a.questions.find(q => q.kind === 'gap');
  if (gapQuestion || state.load.gap) {
    const unit = UNIT[a.settings?.native]?.[0] ?? 'period';
    questions.append(radios('gap', gapQuestion?.text ?? `Some ${unit}s have no number.`, [['zero', `Zero: nothing was sold that ${unit}`], ['missing', `Missing: the number is not known (closed, not recorded)`]], state.load.gap, v => setLoad('gap', v)));
  }

  const check = $('check');
  check.replaceChildren();
  $('read-line').replaceChildren();
  if (a.preview.length) {
    const s0 = a.preview[0];
    $('read-line').replaceChildren(state.sample ? h('span', { class: 'sample-flag' }, 'Made-up sample. ') : '', h('span', {}, `${state.fileName}: ${a.preview.length === 1 ? 'one series' : `${a.preview.length} series`}, ${a.settings.every}`,
      a.settings.every !== a.settings.native ? ` (added up from ${a.settings.native})` : '', `, ${s0.first} to ${s0.last}.`,
      a.indian ? ' Numbers grouped the Indian way (1,23,456) were read as written.' : ''));
    const rows = a.preview.slice(0, 60).map(s => {
      const i = s.issues, unit = UNIT[a.settings.native], notes = [];
      if (i.gaps) notes.push(`${i.gaps} ${unit[i.gaps === 1 ? 0 : 1]} with no number (first: ${i.gapExamples[0]}), ${state.load.gap === 'zero' ? 'counted as zero' : state.load.gap === 'missing' ? 'kept as missing' : 'not yet decided'}`);
      if (i.repeats) notes.push(`${i.repeats} date${i.repeats === 1 ? '' : 's'} appeared more than once (${{ sum: 'added up', mean: 'averaged', last: 'last one kept' }[a.settings.repeats]})${i.copies ? `, ${i.copies} with identical numbers` : ''}`);
      if (i.zeros) notes.push(`${i.zeros} zero${i.zeros === 1 ? '' : 's'} in the file`);
      if (i.droppedFirst) notes.push('part-finished first period left out');
      if (i.droppedLast) notes.push(`last period ${i.droppedLast.label} looks part-finished (${fmt(i.droppedLast.value, a.indian)} so far) and was left out`);
      else if (i.partial) notes.push('last period may be part-finished but was kept');
      else if (i.looksLow) notes.push('the last number is much lower than the ones before it: if that period is not over yet, leave it out below');
      if (i.incomplete) notes.push(`${i.incomplete} period${i.incomplete === 1 ? '' : 's'} with missing days kept as missing`);
      return h('tr', {}, h('td', {}, s.name), h('td', { class: 'num' }, String(s.count)), h('td', {}, notes.length ? h('ul', {}, notes.map(n => h('li', {}, n))) : 'No gaps, repeats or zeros.'));
    });
    check.append(h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Series'), h('th', { class: 'num' }, 'Numbers'), h('th', {}, 'What was found'))), h('tbody', {}, rows))));
  }
  const leftOut = a.preview.flatMap(s => (s.issues.leftOut ?? []).map(l => ({ ...l, series: s.name })));
  $('left-out').replaceChildren();
  if (leftOut.length) $('left-out').append(h('div', { class: 'left-out' }, h('p', {}, 'Left out at your request, and treated as not known:'),
    h('ul', {}, leftOut.map(l => h('li', {}, `${a.preview.length > 1 ? `${l.series}: ` : ''}${l.label} (${fmt(l.value, a.indian)}) `,
      h('button', { class: 'plain', type: 'button', onclick: () => {
        const rest = (state.load.leaveOut ?? []).filter(x => !(x.period === l.label && x.series === l.series));
        setLoad('leaveOut', rest.length ? rest : undefined);
      } }, 'Put back'))))));
  if (a.notes.length || a.unclosedQuote) check.append(h('ul', {}, [...a.notes, a.unclosedQuote ? 'A quote mark in the file is never closed, so the end of the file may have been read wrongly.' : null].filter(Boolean).map(n => h('li', {}, n))));

  renderEvents(a);

  // Columns and options
  const fields = $('fields');
  fields.replaceChildren();
  const columns = a.headers.map(name => [name, name]);
  const values = state.load.values ?? a.columns.values;
  if (a.sheets?.length > 1) fields.append(choice('Sheet', `This workbook has ${a.sheets.length} sheets.`, a.sheets.map(name => [name, name]), a.sheet, v => {
    state.load = { sheet: v }; state.run = {}; state.events = []; state.picked = 0; state.batch = 0; state.stockSteps = null; start();
  }));
  fields.append(
    choice('Date column', null, a.columns.date ? columns : [['', 'Choose a column'], ...columns], a.columns.date ?? '', v => setLoad('date', v)),
    h('div', { class: 'field' }, h('span', { class: 'name' }, 'Numbers to forecast'),
      a.headers.filter(n => n !== a.columns.date && n !== a.columns.product).map(name => h('label', { class: 'tick' },
        h('input', { type: 'checkbox', checked: values.includes(name), onchange: e => {
          const next = e.target.checked ? [...values, name] : values.filter(v => v !== name);
          if (!next.length) { e.target.checked = true; return; }
          setLoad('values', a.headers.filter(n => next.includes(n)));
        } }), ' ', name))),
    choice('Product column', 'For files with one row per date and product.', [['', 'None'], ...columns.filter(([n]) => n !== a.columns.date)], a.columns.product ?? '', v => { state.load.product = v === '' ? null : v; delete state.load.values; start(); }),
  );
  if (a.settings) {
    const native = a.settings.native, every = COARSER[native];
    const unit = UNIT[a.settings.every];
    const r = a.results[0]?.result;
    fields.append(
      choice('Forecast by', `The file is ${native}.`, every.map(e => [e, UNIT[e][0][0].toUpperCase() + UNIT[e][0].slice(1)]), a.settings.every, v => { delete state.run.horizon; delete state.run.season; state.stockSteps = null; setLoad('every', v); }),
      number('How far ahead', `In ${unit[1]}. Testing is done at this distance.`, state.run.horizon, r ? String(r.horizon) : '', 1, 366, v => { state.stockSteps = null; setRun('horizon', v); }),
      number('Season length', `${unit[1][0].toUpperCase() + unit[1].slice(1)} in one repeat of the pattern. 1 means no season.`, state.run.season, r ? String(r.season) : '', 1, 400, v => setRun('season', v)),
      choice('Range', 'A 95% range needs 39 test points.', [['0.8', '80%'], ['0.95', '95%']], String(state.run.level ?? 0.8), v => setRun('level', Number(v))),
      number('Most test points', 'More is steadier but reaches further back.', state.run.tests, r ? String(Math.max(40, 5 * r.horizon)) : '', 1, 500, v => setRun('tests', v)),
      choice('A date that appears twice', null, [['sum', 'Add the numbers up'], ['mean', 'Average them'], ['last', 'Keep the last one']], a.settings.repeats, v => setLoad('repeats', v)),
      choice('Last period', 'A period that is not over yet would look like a drop.', [['auto', 'Leave out if part-finished'], ['keep', 'Always keep'], ['drop', 'Always leave out']], a.settings.lastPeriod, v => setLoad('lastPeriod', v)),
    );
    if (state.load.dateOrder) fields.append(choice('Date order', null, [['dmy', 'Day first'], ['mdy', 'Month first']], state.load.dateOrder, v => setLoad('dateOrder', v)));
  }
  // Say how much there is to check, so nothing found in the file hides behind a closed heading.
  const found = a.notes.length + (a.unclosedQuote ? 1 : 0) + a.preview.filter(s => s.issues.gaps || s.issues.repeats || s.issues.zeros || s.issues.droppedFirst || s.issues.droppedLast || s.issues.partial || s.issues.looksLow || s.issues.incomplete).length;
  $('check-title').textContent = found ? `What was found in the file (${found} to look at)` : 'What was found in the file (nothing odd)';
  $('check-box').hidden = !a.preview.length && !found;
  if (a.questions.length) $('check-box').open = true;
}

// ---- festivals and special dates ----
function useEvents() {
  const ready = state.events.filter(e => String(e.dates).trim());
  setRun('events', ready.length ? ready : undefined);
}
for (const [key, known] of [...Object.entries(KNOWN_EVENTS), ['own', null]])
  $('add-event').append(h('button', { class: 'plain', type: 'button', onclick: () => {
    const last = state.answer?.preview[0], years = [last?.first, last?.last].map(x => Number(String(x ?? '').slice(0, 4)));
    // Only the years that matter: those in the file and the two after it.
    const dates = known ? known.dates.filter(d => !(years[0] > 0) || (Number(d.slice(0, 4)) >= years[0] - 1 && Number(d.slice(0, 4)) <= years[1] + 2)) : [];
    state.events.push({ name: known?.name ?? '', dates: dates.join(', '), before: known?.before ?? 0, after: 0, check: key === 'diwali' || key === 'eid' });
    if (known) useEvents(); else renderEvents(state.answer);
  } }, known ? `Add ${known.name}` : 'Add your own'));

function renderEvents(a) {
  const box = $('events');
  box.replaceChildren();
  $('events-box').hidden = !a.settings;
  $('events-title').textContent = state.events.length ? `Festivals and special dates (${state.events.length} marked)` : 'Festivals and special dates';
  const shown = a.results?.[state.picked]?.result;
  state.events.forEach((event, i) => {
    const set = (key, value) => { event[key] = value; useEvents(); };
    const field = (label, control) => h('div', { class: 'field' }, h('label', { for: control.id }, label), control);
    const days = (key, label) => field(label, h('input', { id: `event-${i}-${key}`, type: 'number', min: 0, max: 60, step: 1, value: String(event[key]), onchange: e => set(key, e.target.value) }));
    const used = state.run.events?.indexOf(event) ?? -1, found = shown?.events?.[used];
    box.append(h('fieldset', { class: 'event' }, h('legend', {}, event.name || 'Your own dates'),
      h('div', {}, field('Name', h('input', { id: `event-${i}-name`, type: 'text', value: event.name, placeholder: 'For example Summer sale', onchange: e => set('name', e.target.value) })),
        h('div', { class: 'days' }, days('before', 'Days before'), days('after', 'Days after'))),
      h('div', { class: 'field' }, h('label', { for: `event-${i}-dates` }, 'Dates, past and coming'),
        h('textarea', { id: `event-${i}-dates`, rows: 3, spellcheck: false, value: event.dates, placeholder: '2024-10-31, 2025-10-20', onchange: e => set('dates', e.target.value) }),
        event.check && h('small', {}, 'The moon decides these dates and they can differ by a day from place to place. Check them.')),
      h('button', { class: 'plain', type: 'button', onclick: () => { state.events.splice(i, 1); useEvents(); } }, 'Remove'),
      found && h('p', { class: 'found' }, eventLine(found))));
  });
}
const percent = v => (Math.abs(v) < 0.005 ? 'no change' : `${v > 0 ? '+' : '−'}${Math.round(Math.abs(v) * 100)}%`);
const eventLine = e => (e.effect === null ? `${e.name}: no marked date falls inside the history, so its effect is not known.`
  : `${e.name}: ${percent(e.effect)} on the numbers when it falls wholly in one period, from ${e.past} marked period${e.past === 1 ? '' : 's'} in the past. ${e.ahead.length ? 'It falls in this forecast.' : 'It does not fall in this forecast.'}`);

// ---- results ----
const RESULT = {
  reference: ['The simple method to beat', ''], better: ['Clearly better', 'yes'], notClear: ['Not clearly better', ''], worse: ['No better', ''],
  tooFew: ['Too few test points', ''], baseline: ['', ''],
};
const versus = v => (v === null ? '' : Math.abs(v - 1) < 0.005 ? 'same' : v < 1 ? `${Math.round((1 - v) * 100)}% less` : `${Math.round((v - 1) * 100)}% more`);

// Stock in hand and delivery time, kept for each series by name while the page is open.
const stockOf = name => (state.stock[name] ??= { onHand: '', leadTime: '' });
function stockNumbers(name) {
  const { onHand, leadTime } = stockOf(name), lead = Math.round(Number(leadTime));
  return onHand !== '' && Number(onHand) >= 0 ? { onHand: Number(onHand), leadTime: lead >= 1 ? lead : undefined } : null;
}
function outOf({ series, result, ahead }, format) {
  const stock = stockNumbers(series.name);
  return stock && stock.onHand > 0 && result.forecast.length ? runOut(result, stock.onHand, { leadTime: stock.leadTime, labels: ahead, format }) : null;
}

function render() {
  const a = state.answer;
  renderSetup(a);
  const all = $('all'), one = $('one');
  all.replaceChildren(); one.replaceChildren();
  if (a.questions.length) { $('results').hidden = true; $('setup').scrollIntoView({ block: 'nearest' }); return; }
  $('results').hidden = false;
  if (!a.results.length) { one.append(h('p', {}, 'There were no numbers to forecast.')); return; }
  state.picked = Math.min(state.picked, a.results.length - 1);
  const n = v => fmt(v, a.indian);

  // More series than are done in one go: choose which ones, or find one by name.
  if (a.names.length > a.most) {
    const groups = Array.from({ length: Math.ceil(a.names.length / a.most) }, (_, i) => [String(i), `${i * a.most + 1} to ${Math.min(a.names.length, (i + 1) * a.most)}${i ? '' : ' (the largest)'}`]);
    const go = (batch, picked) => { state.picked = picked; if (batch === a.batch) render(); else { state.batch = batch; start(); } };
    const find = h('input', { id: 'find-series', type: 'text', autocomplete: 'off', onchange: e => {
      const wanted = e.target.value.trim().toLowerCase();
      if (!wanted) return;
      const exact = a.names.findIndex(x => x.toLowerCase() === wanted), i = exact >= 0 ? exact : a.names.findIndex(x => x.toLowerCase().includes(wanted));
      if (i < 0) { $('find-none').textContent = `No series has "${e.target.value.trim()}" in its name.`; return; }
      go(Math.floor(i / a.most), i % a.most);
    } });
    find.setAttribute('list', 'series-names');
    all.append(h('div', { class: 'which' }, choice('Series shown', `The file has ${a.names.length}. They are forecast ${a.most} at a time, largest first.`, groups, String(a.batch), v => go(Number(v), 0)),
      h('div', { class: 'field' }, h('label', { for: 'find-series' }, 'Find a series'), find, h('datalist', { id: 'series-names' }, a.names.map(x => h('option', { value: x }))), h('small', { id: 'find-none', role: 'status' }, ''))));
  }

  if (a.results.length > 1) {
    const rows = a.results.map(({ series, result }, i) => h('tr', { class: i === state.picked ? 'picked' : '' },
      h('td', {}, h('button', { class: 'plain', type: 'button', 'aria-pressed': String(i === state.picked), onclick: () => { state.picked = i; state.stockSteps = null; render(); } }, series.name)),
      h('td', {}, result.verdict.headline), h('td', { class: 'num' }, n(result.totals.at(-1).value)),
      h('td', { class: 'num' }, result.range.level ? `${n(result.totals.at(-1).low)} to ${n(result.totals.at(-1).high)}` : 'no range'),
      h('td', { class: 'num' }, h('input', { type: 'number', min: 0, value: stockOf(series.name).onHand, 'aria-label': `In hand: ${series.name}`, onchange: e => { stockOf(series.name).onHand = e.target.value; render(); } })),
      h('td', { class: 'num' }, (o => (!o ? '' : o.likely === null ? 'later than this' : a.results[i].ahead[o.likely - 1]))(outOf(a.results[i], n)))));
    const r0 = a.results[0].result;
    all.append(h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Series'), h('th', {}, 'Verdict'),
      h('th', { class: 'num' }, `Next ${r0.horizon} ${UNIT[r0.every][1]}`), h('th', { class: 'num' }, 'Range'), h('th', { class: 'num' }, 'In hand'), h('th', { class: 'num' }, 'May run out'))), h('tbody', {}, rows))));
  }

  const { series, result: r, labels, ahead } = a.results[state.picked];
  const unit = UNIT[r.every], chosen = r.methods.find(m => m.id === r.chosen);
  if (a.results.length > 1) one.append(h('h3', {}, series.name));
  one.append(h('p', { class: 'verdict' }, r.verdict.headline), h('p', { class: 'why' }, r.verdict.detail));
  const seasonalName = LAST_SEASON[r.every] ?? 'last year';
  if (r.methods.length) one.append(drawTrack(r, n), h('p', { class: 'track-key' },
    h('span', { class: 'post' }, 'Winning post: a forecast with no miss. The distance from it is the ' + missName(r) + ', shown at the right.'),
    r.reference && h('span', { class: 'beat' }, 'The line to beat: the best simple method.')));
  if (!r.forecast.length) return;

  // chart
  const level = r.range.level ? `${Math.round(r.range.level * 100)}%` : null;
  const chart = h('div', { class: 'chart' });
  const picture = h('div', {}, h('h3', {}, 'The past and the forecast'));
  const spread = h('div', { class: 'spread' }, picture);
  one.append(spread);
  picture.append(chart, h('div', { class: 'legend' }, h('span', { class: 'past' }, 'Past'), h('span', { class: 'future' }, `Forecast (${chosen.name})`),
    level && h('span', { class: 'band' }, `${level} range`), r.events.length > 0 && h('span', { class: 'marked' }, 'Marked dates'), r.unusual.length > 0 && h('span', { class: 'odd' }, 'Worth a look')));
  drawChart(chart, { labels, values: series.values, ahead, forecast: r.forecast, unusual: r.unusual, marked: r.events.flatMap(e => [...e.marked, ...e.ahead.map(k => r.offset + r.n - 1 + k)]), format: n, season: r.season, title: `${series.name}: past numbers and forecast` });
  if (r.events.length) picture.append(h('ul', {}, r.events.map(e => h('li', {}, eventLine(e)))));
  if (r.eventTest) picture.append(h('p', {}, r.eventTest.miss < 0.995 * r.eventTest.without
    ? `Marking the dates helped: in testing the ${missName(r)} was ${n(r.eventTest.miss)} with them and ${n(r.eventTest.without)} without.`
    : `Marking the dates did not help in testing: the ${missName(r)} was ${n(r.eventTest.miss)} with them and ${n(r.eventTest.without)} without. That can also mean no marked date fell inside the test points.`));
  if (r.range.reason) picture.append(h('p', { class: 'quiet' }, r.range.reason));
  if (level) picture.append(h('p', { class: 'quiet' }, `The range comes from how far this method missed in testing, at each distance ahead. `,
    r.range.coverage !== null ? `Ranges built the same way from earlier misses held ${Math.round(r.range.coverage * 100)}% of the time on later test points (${r.range.checked} checks).`
      : 'There are too few test points to check how often such a range holds.'));

  // stock view
  const steps = Math.min(state.stockSteps ?? r.horizon, r.horizon), t = r.totals[steps - 1];
  const mine = stockOf(series.name), onHand = mine.onHand === '' ? null : Number(mine.onHand);
  const need = v => Math.max(0, v - (onHand ?? 0));
  const out = outOf(a.results[state.picked], n);
  const stock = h('div', { class: 'stock' }, h('h3', {}, 'How much you may need'),
    h('p', { class: 'big' }, level
      ? `Over the next ${steps} ${unit[steps === 1 ? 0 : 1]} you may need between ${n(t.low)} and ${n(t.high)}. The middle estimate is ${n(t.value)}.`
      : `Over the next ${steps} ${unit[steps === 1 ? 0 : 1]} the estimate is ${n(t.value)}. There is too little history to give a range.`),
    onHand !== null && onHand > 0 && h('p', {}, level ? `With ${n(onHand)} in hand, that leaves between ${n(need(t.low))} and ${n(need(t.high))} to get.` : `With ${n(onHand)} in hand, that leaves about ${n(need(t.value))} to get.`),
    h('div', { class: 'asks' }, h('label', {}, `${unit[1][0].toUpperCase() + unit[1].slice(1)} to cover `, h('select', { onchange: e => { state.stockSteps = Number(e.target.value); render(); } },
      r.totals.map(x => h('option', { value: String(x.steps), selected: x.steps === steps }, String(x.steps))))),
    h('label', {}, 'Already in hand ', h('input', { type: 'number', min: 0, value: mine.onHand, onchange: e => { mine.onHand = e.target.value; render(); } })),
    h('label', {}, `${unit[1][0].toUpperCase() + unit[1].slice(1)} an order takes to arrive `, h('input', { type: 'number', min: 1, max: 366, step: 1, value: mine.leadTime, onchange: e => { mine.leadTime = e.target.value; render(); } }))),
    out && h('div', { class: 'run-out' }, out.text.map(line => h('p', {}, line))),
    onHand === null && mine.leadTime !== '' && h('p', { class: 'quiet' }, 'Type what you have in hand to see when it may run out.'),
    h('p', { class: 'quiet' }, level ? `About one time in ${Math.round(1 / (1 - r.range.level))} the real total should fall outside this range, and more often if something changes that the past did not show. Delivery time and how much risk of running out you accept are for you to add.` : 'Treat this as a rough guide only.'));
  spread.append(stock);

  // forecast table
  const table = h('div', {}), odd = h('div', {});
  one.append(h('div', { class: 'spread even' }, table, odd));
  table.append(h('h3', {}, 'Forecast'), h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, unit[0][0].toUpperCase() + unit[0].slice(1)), h('th', { class: 'num' }, 'Forecast'),
    level && h('th', { class: 'num' }, `${level} range`), h('th', { class: 'num' }, 'Total so far'))),
  h('tbody', {}, r.forecast.map((f, i) => h('tr', {}, h('td', {}, ahead[i]), h('td', { class: 'num' }, n(f.value)), level && h('td', { class: 'num' }, `${n(f.low)} to ${n(f.high)}`), h('td', { class: 'num' }, n(r.totals[i].value))))))));
  table.append(h('p', {}, h('button', { type: 'button', onclick: download }, a.results.length > 1 ? `Download all ${a.results.length} forecasts (CSV)` : 'Download the forecast (CSV)'),
    ' ', h('button', { class: 'plain', type: 'button', onclick: () => copy(summaryText(series, r, { format: n, stock: stockNumbers(series.name) })) }, 'Copy as text'),
    h('button', { class: 'plain', type: 'button', onclick: () => window.print() }, 'Print or save as PDF')),
  h('div', { id: 'copied', role: 'status' }));
  const settings = Object.entries(r.settings ?? {}).map(([k, v]) => `${k} ${v}`).join(', ');
  table.append(h('p', { class: 'quiet' }, `Method: ${chosen.name}${settings ? ` (${settings})` : ''}. Season length ${r.season}. Tested ${r.horizon} ${unit[r.horizon === 1 ? 0 : 1]} ahead at ${chosen.tests} points in the past.`));

  // methods
  const tests = h('div', { class: 'block methods' });
  one.append(tests);
  tests.append(h('h3', {}, 'How each method did in testing'),
    h('p', { class: 'quiet' }, `Each method forecast ${r.horizon} ${unit[r.horizon === 1 ? 0 : 1]} ahead from ${r.tests} points in the past, seeing only the numbers before each point. ${r.measure === 'rms' ? 'This item often sells nothing, so methods are compared by typical miss (the root of the mean squared miss), which does not reward forecasting too low. "Typical miss"' : '"Average miss"'} is in your own units. MASE compares the miss with repeating ${seasonalName} inside the earlier data: below 1 is better than that.`),
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Method'), h('th', { class: 'num' }, r.measure === 'rms' ? 'Typical miss' : 'Average miss'), h('th', { class: 'num' }, 'MASE'),
      h('th', { class: 'num' }, `Against repeating ${seasonalName}`), h('th', { class: 'num' }, 'Test points'), h('th', {}, 'Result'))),
    h('tbody', {}, r.methods.map(m => {
      const [text, cls] = RESULT[m.result] ?? ['', ''];
      const used = m.id === r.chosen;
      return h('tr', { class: used ? 'picked' : '' }, h('td', {}, m.name, h('br'), h('small', { class: 'quiet' }, m.about)),
        h('td', { class: 'num' }, n(m.miss)), h('td', { class: 'num' }, m.mase === null ? '' : m.mase.toFixed(2)),
        h('td', { class: 'num' }, m.id === 'seasonal' ? '' : versus(m.vsSeasonal)), h('td', { class: 'num' }, m.tests ? String(m.tests) : ''),
        h('td', {}, m.result === 'notTested' ? `Not tested: ${m.reason}` : text && h('span', { class: `tag ${cls}` }, text), used && h('span', { class: 'tag' }, 'Used')));
    })))));
  if (r.verdict.kind === 'better') tests.append(h('p', { class: 'quiet' }, 'A model is called clearly better only when its miss is at least 5% smaller and the gap is bigger than chance usually gives across the test points.'));

  // unusual points
  odd.append(h('h3', {}, 'Unusual points'));
  if (!r.unusual.length) odd.append(h('p', {}, 'No past number was far from what the method expected.'));
  else odd.append(h('p', {}, 'These past numbers were far from what the method expected one step earlier. They may be real (a festival, a stock-out, a bulk order) or a typing slip. They are worth a look, not errors, and nothing was changed. If one was a one-off that will not come again, such as a closure, you can leave it out: it is then treated as not known.'),
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, unit[0][0].toUpperCase() + unit[0].slice(1)), h('th', { class: 'num' }, 'Number'), h('th', { class: 'num' }, 'Expected about'), h('th', {}, ''))),
      h('tbody', {}, r.unusual.slice(0, 30).map(u => h('tr', {}, h('td', {}, labels[u.index]), h('td', { class: 'num' }, n(u.value)), h('td', { class: 'num' }, n(u.expected)),
        h('td', {}, h('button', { class: 'plain', type: 'button', 'aria-label': `Leave out ${labels[u.index]}`, onclick: () => setLoad('leaveOut', [...(state.load.leaveOut ?? []), { period: labels[u.index], series: series.name }]) }, 'Leave out'))))))),
    r.unusual.length > 30 ? h('p', { class: 'quiet' }, `${r.unusual.length - 30} more are not listed.`) : '');
  if (r.notes.length) odd.append(h('h3', {}, 'Notes'), h('ul', {}, r.notes.map(x => h('li', {}, x))));
}

// Copies, or where the browser refuses, shows the text selected so it can be copied by hand.
async function copy(text) {
  try { await navigator.clipboard.writeText(text); $('copied').replaceChildren(h('p', {}, 'Copied. Paste it into a message or a note.')); } catch {
    const box = h('textarea', { id: 'copy-text', rows: 10, readonly: true }, text);
    $('copied').replaceChildren(h('label', { for: 'copy-text' }, 'The browser did not allow copying. Copy this text yourself:'), box);
    box.focus(); box.select();
  }
}

function download() {
  const csv = toCSV(state.answer.results.map(x => [x.series, x.result, stockNumbers(x.series.name)]));
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  const link = h('a', { href: url, download: `forecast-${state.fileName.replace(/\.[^.]*$/, '').replace(/[^\w.-]+/g, '_') || 'data'}.csv` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// The page opens on a worked example, clearly marked as made up, so there is something to look at.
openSample(SAMPLES[0], true);
