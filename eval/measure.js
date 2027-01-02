// Measures how the tool behaves on made-up series where the right answer is known.
//   node eval/measure.js [repeats]        prints a table and writes eval/results.json
// "Nothing to find" kinds: any model declared better is a false win.
// Every series has extra future values the tool never sees; ranges are checked against those.

import { writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { analyse } from '../src/index.js';
import { rng, KINDS } from './generate.js';

const SHAPES = [
  { every: 'monthly', n: 72, horizon: 3 },
  { every: 'monthly', n: 120, horizon: 6 },
  { every: 'weekly', n: 208, horizon: 8 },
  { every: 'daily', n: 180, horizon: 14 },
];
// Long enough for a weekly and a yearly pattern together.
const LONG = { every: 'daily', n: 900, horizon: 14 };
const SEASON = { monthly: 12, weekly: 52, daily: 7 };
const NOTHING = ['noise', 'walk', 'seasonalWalk', 'slow'];
const SOMETHING = ['seasonal', 'seasonalTrend', 'trend', 'weekAndYear'];

function run({ shape, kind, repeats }) {
  const m = SEASON[shape.every];
  const tally = { ...shape, kind, repeats, modelChosen: 0, baseline: 0, tooShort: 0, seasonalModel: 0, waves: 0, inside: 0, points: 0, totalInside: 0, totals: 0, ranges: 0, gain: 0, pastCoverage: 0, pastChecked: 0 };
  for (let i = 0; i < repeats; i++) {
    const all = KINDS[kind](shape.n + shape.horizon, rng(1000 * i + kind.length * 77 + shape.n), m);
    const r = analyse({ name: kind, every: shape.every, values: all.slice(0, shape.n) }, { horizon: shape.horizon });
    if (r.verdict.kind === 'better') { tally.modelChosen++; if (r.chosen.startsWith('hw')) tally.seasonalModel++; if (r.chosen === 'waves') tally.waves++; tally.gain += 1 - r.methods.find(x => x.id === r.chosen).vsReference; }
    else tally[r.verdict.kind]++;
    if (!r.range.level) continue;
    tally.ranges++;
    if (r.range.coverage !== null) { tally.pastCoverage += r.range.coverage; tally.pastChecked++; }
    let sum = 0;
    r.forecast.forEach((f, k) => { const a = all[shape.n + k]; sum += a; tally.points++; if (a >= f.low && a <= f.high) tally.inside++; });
    const t = r.totals.at(-1);
    tally.totals++; if (sum >= t.low && sum <= t.high) tally.totalInside++;
  }
  return tally;
}

if (!isMainThread) parentPort.postMessage(run(workerData));
else {
  const repeats = Number(process.argv[2] ?? 200);
  const jobs = [...SHAPES.flatMap(shape => [...NOTHING, ...SOMETHING].filter(kind => kind !== 'weekAndYear').map(kind => ({ shape, kind, repeats }))),
    ...['noise', 'walk', 'seasonalWalk', 'weekAndYear'].map(kind => ({ shape: LONG, kind, repeats: Math.ceil(repeats / 5) }))]; // long series are slow, so fewer of them
  const queue = [...jobs], results = [];
  const next = () => new Promise(done => {
    const job = queue.shift();
    if (!job) return done();
    const w = new Worker(new URL(import.meta.url), { workerData: job });
    w.on('message', r => results.push(r));
    w.on('exit', () => next().then(done));
  });
  await Promise.all(Array.from({ length: 4 }, next));
  const order = r => jobs.findIndex(j => j.kind === r.kind && j.shape.n === r.n && j.shape.every === r.every);
  results.sort((a, b) => order(a) - order(b));
  const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '-');
  console.log('| Series | Spacing, length, steps ahead | Model called better | Average gain when called | 80% range held (each step) | 80% range held (total) |');
  console.log('|---|---|---|---|---|---|');
  for (const r of results) console.log(`| ${r.kind} | ${r.every}, ${r.n}, ${r.horizon} | ${r.modelChosen} of ${r.repeats} (${pct(r.modelChosen, r.repeats)}) | ${r.modelChosen ? pct(r.gain, r.modelChosen) : '-'} | ${pct(r.inside, r.points)} | ${pct(r.totalInside, r.totals)} |`);
  const sum = (kinds, key) => results.filter(r => kinds.includes(r.kind)).reduce((s, r) => s + r[key], 0);
  const summary = {
    repeats,
    falseWins: sum(NOTHING, 'modelChosen'), nothingSeries: sum(NOTHING, 'repeats'),
    seasonalWins: sum(['seasonal', 'seasonalTrend'], 'modelChosen'), seasonalSeries: sum(['seasonal', 'seasonalTrend'], 'repeats'),
    inside: sum([...NOTHING, ...SOMETHING], 'inside'), points: sum([...NOTHING, ...SOMETHING], 'points'),
    totalInside: sum([...NOTHING, ...SOMETHING], 'totalInside'), totals: sum([...NOTHING, ...SOMETHING], 'totals'),
  };
  console.log(`\nFalse wins: ${summary.falseWins} of ${summary.nothingSeries} (${(100 * summary.falseWins / summary.nothingSeries).toFixed(1)}%)`);
  console.log(`Seasonal series where a model was called better: ${summary.seasonalWins} of ${summary.seasonalSeries} (${pct(summary.seasonalWins, summary.seasonalSeries)})`);
  console.log(`80% ranges held on ${pct(summary.inside, summary.points)} of future values and ${pct(summary.totalInside, summary.totals)} of future totals`);
  writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify({ summary, results }, null, 1) + '\n');
}
