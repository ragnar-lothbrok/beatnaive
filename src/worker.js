// Runs the reading and the testing off the page's main thread, so the page stays responsive.

import { readTable, tableFromRows, readWorkbook, guessColumns, buildSeries, analyse, labelOf } from './index.js';

const MOST = 60; // series forecast in one go

self.onmessage = async ({ data }) => {
  const { id, text, bytes, load, run } = data;
  let asked = null; // what the page needs to offer the column pickers when the guess did not work
  try {
    const book = bytes ? await readWorkbook(bytes, { sheet: load.sheet }) : null;
    const table = book ? tableFromRows(book.rows) : readTable(text);
    const guess = guessColumns(table);
    asked = { headers: table.headers, sheets: book?.names ?? null, sheet: book?.name ?? null, columns: { date: load.date ?? guess.date, values: load.values ?? guess.values, product: load.product === undefined ? guess.product : load.product },
      questions: [], notes: [], preview: [], results: [] };
    const loaded = buildSeries(table, load);
    const base = { id, headers: table.headers, guess, columns: loaded.columns, questions: loaded.questions, notes: loaded.notes,
      settings: loaded.settings, indian: loaded.indian, unclosedQuote: table.unclosedQuote, sheets: book?.names ?? null, sheet: book?.name ?? null,
      preview: (loaded.preview ?? []).map(s => ({ name: s.name, every: s.every, count: s.values.length, issues: s.issues,
        first: s.values.length ? labelOf(s, 0) : '', last: s.values.length ? labelOf(s, s.values.length - 1) : '' })) };
    if (loaded.questions.length) return self.postMessage({ ...base, done: true, results: [] });
    // Biggest sellers first when there are too many to do at once.
    const total = s => s.values.reduce((a, v) => a + Math.abs(v ?? 0), 0);
    const sorted = loaded.series.length > MOST ? [...loaded.series].sort((a, b) => total(b) - total(a)) : loaded.series;
    const batch = (data.batch ?? 0) * MOST < sorted.length ? data.batch ?? 0 : 0;
    const picked = sorted.slice(batch * MOST, (batch + 1) * MOST);
    const results = [];
    picked.forEach((series, i) => {
      self.postMessage({ id, progress: `Testing ${i + 1} of ${picked.length}: ${series.name}` });
      const result = analyse(series, { ...run, dateOrder: loaded.settings.dateOrder });
      const labels = series.values.map((_, k) => labelOf(series, k));
      const ahead = result.forecast.map(f => labelOf(series, result.offset + result.n - 1 + f.step));
      results.push({ series, result, labels, ahead });
    });
    self.postMessage({ ...base, done: true, results, names: sorted.map(s => s.name), batch, most: MOST });
  } catch (error) {
    self.postMessage({ ...asked, id, done: true, error: error.message });
  }
};
