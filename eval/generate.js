// Made-up series for tests, samples and measurements. A fixed seed gives the same numbers every time.

export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  return { next, normal };
}

export const KINDS = {
  // Nothing to find: the plain average is the best possible forecast.
  noise: (n, r) => Array.from({ length: n }, () => 100 + 10 * r.normal()),
  // Nothing to find: the last value is the best possible forecast.
  walk: (n, r) => { let v = 100; return Array.from({ length: n }, () => (v += 5 * r.normal())); },
  // Nothing to find: the same period last season is the best possible forecast.
  seasonalWalk: (n, r, m) => { const s = Array.from({ length: m }, () => 100 + 20 * r.normal()); return Array.from({ length: n }, (_, t) => (s[t % m] += 5 * r.normal())); },
  // A fixed seasonal shape plus noise: a seasonal model should beat every simple method.
  seasonal: (n, r, m) => Array.from({ length: n }, (_, t) => 200 + 60 * Math.sin((2 * Math.PI * t) / m) + 25 * Math.cos((4 * Math.PI * t) / m) + 12 * r.normal()),
  // The same with steady growth.
  seasonalTrend: (n, r, m) => Array.from({ length: n }, (_, t) => (150 + 1.5 * t) * (1 + 0.3 * Math.sin((2 * Math.PI * t) / m)) + 10 * r.normal()),
  // Daily sales with a weekly pattern and a yearly wave on top.
  weekAndYear: (n, r) => Array.from({ length: n }, (_, t) => 300 + [0, -20, -10, 0, 20, 60, 40][t % 7] + 80 * Math.sin((2 * Math.PI * t) / 365.25) + 30 * Math.cos((4 * Math.PI * t) / 365.25) + 20 * r.normal()),
  // A straight rise plus noise, no season.
  trend: (n, r) => Array.from({ length: n }, (_, t) => 100 + 2 * t + 8 * r.normal()),
  // A slow seller: most periods sell nothing.
  slow: (n, r) => Array.from({ length: n }, () => (r.next() < 0.25 ? 1 + Math.floor(r.next() * 5) : 0)),
};
