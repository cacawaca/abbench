import test from 'node:test';
import assert from 'node:assert/strict';
import { bootstrapEffect, logRatio, normalQuantile, passDifference, tQuantile, wilson } from '../src/stats.js';
import { rng } from '../src/random.js';
import { verdict } from '../src/report.js';

const close = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);

test('quantiles agree with published tables', () => {
  close(normalQuantile(0.975), 1.959964, 1e-5);
  close(normalQuantile(0.01), -2.326348, 1e-5);
  for (const [df, t] of [[1, 12.706], [2, 4.303], [3, 3.182], [4, 2.776], [7, 2.365], [10, 2.228], [30, 2.042]]) close(tQuantile(0.975, df), t, t * 0.01);
  close(tQuantile(0.99375, 7), 3.335, 0.05);
});

test('Wilson and Newcombe intervals agree with published examples', () => {
  const w = wilson(81, 263); // Newcombe 1998, table I
  close(w.low, 0.2553, 1e-4);
  close(w.high, 0.3662, 1e-4);
  const d = passDifference(48, 80, 56, 70); // Newcombe 1998 (II), 56/70 - 48/80, method 10
  close(d.low, 0.0524, 1e-4);
  close(d.high, 0.3339, 1e-4);
});

test('all passed on both sides still leaves room for a difference', () => {
  const d = passDifference(5, 5, 5, 5);
  assert.equal(d.estimate, 0);
  assert.ok(d.low < -0.4);
});

function gauss(random) {
  return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}

/** Share of simulated experiments without any true effect whose interval leaves out zero. */
function falseAlarms({ tasks, reps, paired, taskNoise, runNoise, scope, trials = 600 }) {
  const random = rng(42);
  let alarms = 0;
  for (let i = 0; i < trials; i++) {
    const cells = Array.from({ length: tasks }, () => {
      const base = Math.exp(gauss(random));
      const shift = taskNoise * gauss(random); // this task happens to suit one arm; on average there is no effect
      const start = Array.from({ length: reps }, () => 0.3 * gauss(random));
      const run = (extra) => start.map((s) => base * Math.exp((paired ? s : 0) + extra + runNoise * gauss(random)));
      return { paired, a: run(0), b: run(shift) };
    });
    const r = bootstrapEffect(cells, logRatio, { draws: 400, seed: i })[scope];
    if (r.low > 0 || r.high < 0) alarms++;
  }
  return alarms / trials;
}

test('without a true effect the intervals raise a false alarm in about 5% of experiments', () => {
  const settings = [
    { tasks: 8, reps: 3, paired: false, taskNoise: 0.1, runNoise: 0.3, scope: 'general' },
    { tasks: 5, reps: 4, paired: false, taskNoise: 0.2, runNoise: 0.2, scope: 'general' },
    { tasks: 3, reps: 4, paired: true, taskNoise: 0, runNoise: 0.25, scope: 'here' },
    { tasks: 8, reps: 3, paired: false, taskNoise: 0, runNoise: 0.4, scope: 'here' },
  ];
  for (const s of settings) {
    const share = falseAlarms(s);
    assert.ok(share <= 0.085, `${share} for ${JSON.stringify(s)}`);
    assert.ok(share >= 0.005, `${share}: intervals are uselessly wide for ${JSON.stringify(s)}`);
  }
});

test('no statement about other tasks from fewer than five', () => {
  const cell = { a: [1, 1.1, 0.9], b: [0.5, 0.6, 0.55] };
  assert.equal(bootstrapEffect([cell, cell, cell], logRatio).general, null);
  assert.equal(bootstrapEffect([{ a: [1], b: [0.5] }], logRatio).here, null);
});

test('verdicts: silence instead of a guess', () => {
  const good = { low: -0.05, high: 0.05 };
  const code = (cost, quality, runs = 5) => verdict({ cost, quality, runs, margin: 0.1 }).code;
  assert.equal(code({ low: -0.5, high: -0.2 }, good), 'helps');
  assert.equal(code({ low: -0.5, high: -0.2 }, good, 2), 'no-data');
  assert.equal(code({ low: -0.5, high: -0.2 }, { low: -0.3, high: 0.1 }), 'quality-unproven');
  assert.equal(code({ low: -0.5, high: -0.2 }, { low: -0.3, high: -0.02 }), 'worse');
  assert.equal(code({ low: -0.3, high: 0.02 }, good), 'no-data');
  assert.equal(code({ low: -0.08, high: 0.05 }, good), 'no-difference');
  assert.equal(code({ low: 0.01, high: 0.3 }, good), 'costs-more');
  assert.equal(code(null, good), 'no-data');
});
