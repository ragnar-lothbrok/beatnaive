// Runs the reading and the testing off the page's main thread, so the page stays responsive.

import { readTable, tableFromRows, readWorkbook, guessColumns, buildSeries, analyse, labelOf } from './index.js';

const MOST = 60; // series forecast in one go

self.onmessage = async ({ data }) => {
  const { id, text, bytes, load, run } = data;
  try {
    const book = bytes ? await readWorkbook(bytes, { sheet: load.sheet }) : null;
    const table = book ? tableFromRows(book.rows) : readTable(text);
    const guess = guessColumns(table);
    const loaded = buildSeries(table, load);
    const base = { id, headers: table.headers, guess, columns: loaded.columns, questions: loaded.questions, notes: loaded.notes,
      settings: loaded.settings, indian: loaded.indian, unclosedQuote: table.unclosedQuote, sheets: book?.names ?? null, sheet: book?.name ?? null,
      preview: (loaded.preview ?? []).map(s => ({ name: s.name, every: s.every, count: s.values.length, issues: s.issues,
        first: s.values.length ? labelOf(s, 0) : '', last: s.values.length ? labelOf(s, s.values.length - 1) : '' })) };
    if (loaded.questions.length) return self.postMessage({ ...base, done: true, results: [] });
    // Biggest sellers first when there are too many to do at once.
    const total = s => s.values.reduce((a, v) => a + Math.abs(v ?? 0), 0);
    const picked = loaded.series.length > MOST ? [...loaded.series].sort((a, b) => total(b) - total(a)).slice(0, MOST) : loaded.series;
    const results = [];
    picked.forEach((series, i) => {
      self.postMessage({ id, progress: `Testing ${i + 1} of ${picked.length}: ${series.name}` });
      const result = analyse(series, run);
      const labels = series.values.map((_, k) => labelOf(series, k));
      const ahead = result.forecast.map(f => labelOf(series, result.offset + result.n - 1 + f.step));
      results.push({ series, result, labels, ahead });
    });
    self.postMessage({ ...base, done: true, results, left: loaded.series.length - picked.length });
  } catch (error) {
    self.postMessage({ id, done: true, error: error.message });
  }
};
