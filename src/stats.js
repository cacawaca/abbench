import { rng } from './random.js';

export const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

export function quantile(sorted, q) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (pos - lo);
}

/** Inverse normal, Acklam's approximation. */
export function normalQuantile(p) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  if (p < 0.02425) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - 0.02425) return -normalQuantile(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** Student t quantile through the Hill expansion; exact forms for 1 and 2 degrees of freedom, where it is poor. */
export function tQuantile(p, df) {
  if (df === 1) return Math.tan(Math.PI * (p - 0.5));
  if (df === 2) { const x = 2 * p - 1; return x * Math.sqrt(2 / (1 - x * x)); }
  const z = normalQuantile(p);
  const g1 = (z ** 3 + z) / 4;
  const g2 = (5 * z ** 5 + 16 * z ** 3 + 3 * z) / 96;
  const g3 = (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z) / 384;
  const g4 = (79 * z ** 9 + 776 * z ** 7 + 1482 * z ** 5 - 1920 * z ** 3 - 945 * z) / 92160;
  return z + g1 / df + g2 / df ** 2 + g3 / df ** 3 + g4 / df ** 4;
}

const resample = (a, random) => a.map(() => a[Math.floor(random() * a.length)]);

/**
 * Bootstrap interval, stretched for small samples. A plain percentile bootstrap of 3 to 8 values is far too narrow:
 * it uses n instead of n-1 and normal instead of t quantiles, which would produce false "it helps" results.
 */
function interval(estimate, draws, level, n, df) {
  const sorted = draws.filter(Number.isFinite).sort((x, y) => x - y);
  const alpha = (1 - level) / 2;
  const stretch = Math.sqrt(n / (n - 1)) * (tQuantile(1 - alpha, df) / normalQuantile(1 - alpha));
  return {
    estimate,
    low: estimate + (quantile(sorted, alpha) - estimate) * stretch,
    high: estimate + (quantile(sorted, 1 - alpha) - estimate) * stretch,
  };
}

const DRAWS = 4000;

/**
 * cells: one entry per task, { a: number[], b: number[], paired }. With `paired`, a[i] and b[i] share the same start.
 * effect(aValues, bValues) gives one number per task; the result is its mean over tasks.
 * `here`: only the runs are resampled, so it speaks about these very tasks.
 * `general`: the tasks are resampled, so it speaks about tasks like these. Needs several tasks.
 */
export function bootstrapEffect(cells, effect, { level = 0.95, seed = 7, draws = DRAWS } = {}) {
  const random = rng(seed);
  const perTask = cells.map((c) => effect(c.a, c.b));
  const estimate = mean(perTask);
  const minRuns = Math.min(...cells.map((c) => Math.min(c.a.length, c.b.length)));
  let here = null;
  if (minRuns >= 2) {
    const values = Array.from({ length: draws }, () => mean(cells.map((c) => {
      if (!c.paired) return effect(resample(c.a, random), resample(c.b, random));
      const picks = resample(c.a.map((_, i) => i), random);
      return effect(picks.map((i) => c.a[i]), picks.map((i) => c.b[i]));
    })));
    const df = cells.reduce((n, c) => n + (c.paired ? c.a.length - 1 : c.a.length + c.b.length - 2), 0);
    here = interval(estimate, values, level, minRuns, df);
  }
  const general = cells.length >= 5
    ? interval(estimate, Array.from({ length: draws }, () => mean(resample(perTask, random))), level, cells.length, cells.length - 1)
    : null;
  return { estimate, perTask, here, general };
}

/** Log of the cost ratio B/A: a task that costs ten times more must not decide alone. */
export const logRatio = (a, b) => Math.log(mean(b) / mean(a));
export const difference = (a, b) => mean(b) - mean(a);

export function wilson(k, n, level = 0.95) {
  if (!n) return { low: 0, high: 1 };
  const z = normalQuantile(1 - (1 - level) / 2);
  const p = k / n;
  const mid = p + (z * z) / (2 * n);
  const half = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  const norm = 1 + (z * z) / n;
  return { low: Math.max(0, (mid - half) / norm), high: Math.min(1, (mid + half) / norm) };
}

/** Newcombe's interval for pB - pA. Unlike a bootstrap it stays honest when everything passed: 5/5 against 5/5 is not "no difference". */
export function passDifference(kA, nA, kB, nB, level = 0.95) {
  const a = wilson(kA, nA, level);
  const b = wilson(kB, nB, level);
  const pA = kA / nA;
  const pB = kB / nB;
  const estimate = pB - pA;
  return {
    estimate,
    low: estimate - Math.hypot(pB - b.low, a.high - pA),
    high: estimate + Math.hypot(b.high - pB, pA - a.low),
  };
}
