import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { smooth, tsb, harmonic } from '../src/index.js';

const ref = JSON.parse(readFileSync(new URL('../reference/reference.json', import.meta.url)));
const close = (a, b, what, tol = 1e-8) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= tol * Math.max(1, Math.abs(b[i])), `${what} [${i}]: ${v} vs ${b[i]}`));

for (const c of ref.smoothing) {
  test(`matches statsmodels: ${c.settings.name}`, () => {
    const model = smooth(ref.y, c.settings);
    close(model.fitted, c.fitted, 'fitted');
    const steps = c.statsmodels_step_12_differs ? 11 : 12; // see the note in reference/make_reference.py
    close(model.forecast(steps), c.forecast.slice(0, steps), 'forecast');
    close([model.level], [c.level], 'level');
    if (c.trend !== undefined) close([model.slope], [c.trend], 'trend');
    if (c.season) {
      // statsmodels lists the latest seasonal values oldest first; here they are kept by position in the season.
      const latest = c.season.map((_, i) => model.season[(ref.y.length + i) % c.settings.m]);
      close(latest, c.season, 'season');
      const phi = c.settings.phi ?? 1;
      let damp = 0;
      for (let k = 1; k <= 12; k++) damp += phi ** k;
      const base = c.level + damp * c.trend, s = c.season.at(-1);
      close([model.forecast(12)[11]], [c.settings.seasonal === 'mul' ? base * s : base + s], 'step 12 by the textbook formula');
    }
  });
}
for (const c of ref.tsb) {
  test(`matches statsforecast TSB: ${c.alpha_demand}, ${c.alpha_chance}`, () => {
    close(tsb(ref.slow, c.alpha_demand, c.alpha_chance).forecast(3), c.forecast, 'forecast', 1e-6); // statsforecast works in 32-bit numbers
  });
}

test('matches statsmodels least squares: weekday levels, a trend and two yearly waves', () => {
  const w = ref.waves, shape = harmonic(w.y, w.season, w.long, w.waves), n = w.y.length;
  close(w.last.map((_, i) => shape.at(n - 14 + i)), w.last, 'fitted');
  close(w.next.map((_, i) => shape.at(n + i)), w.next, 'forecast');
});
