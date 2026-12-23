import test from 'node:test';
import assert from 'node:assert/strict';
import { START, analyze, formatReport } from '../src/index.js';
import { rng } from '../src/random.js';

const EXP = { baseline: 'plain' };
const tokens = { input: 1, write5m: 0, write1h: 100, read: 1000, output: 50 };

/** Rows of a finished experiment where arm "other" costs `factor` times as much. */
function rows({ tasks = 6, reps = 8, factor = 0.6, noise = 0.1, seed = 3 } = {}) {
  const random = rng(seed);
  const row = (task, arm, rep, cost) => ({ task: `t${task}`, arm, rep, status: 'ok', cost, costKnown: true, coldPenalty: 0, pass: true, score: 1,
    tokens, requests: 5, toolCalls: 4, toolsBeforeEdit: 2, peakContext: 1000, ms: 1000, denials: 0, startRead: 5, startWrite: 5, outsidePaths: 0 });
  const jitter = () => 1 + noise * (random() - 0.5);
  return Array.from({ length: tasks }, (_, t) => Array.from({ length: reps }, (_, r) => [
    row(t, 'plain', r + 1, (t + 1) * jitter()), row(t, 'other', r + 1, (t + 1) * factor * jitter())])).flat(2);
}
const compare = (list, exp = EXP) => analyze(list, exp).comparisons[0];
const spoil = (list, share) => list.map((r) => (r.arm === 'other' && r.rep <= share ? { ...r, pass: false, score: 0.5 } : r));

test('a real saving is found', () => {
  const c = compare(rows());
  assert.ok(c.general && c.cost.low < -0.4 && c.cost.high > -0.4 && c.cost.high < 0);
  assert.equal(c.verdict.code, 'helps');
});

test('cheaper but worse is never called a saving', () => {
  assert.equal(compare(spoil(rows(), 4)).verdict.code, 'worse');
  assert.notEqual(compare(spoil(rows(), 1)).verdict.code, 'helps');
  assert.equal(compare(rows({ reps: 3 })).verdict.code, 'quality-unproven', '18 of 18 against 18 of 18 does not prove equal quality');
});

test('one expensive task does not decide alone', () => {
  const list = rows({ factor: 1 }).map((r) => (r.task === 't5' && r.arm === 'other' ? { ...r, cost: r.cost * 0.3 } : r));
  assert.notEqual(compare(list).verdict.code, 'helps');
});

test('an arm is not rewarded for finding a warm cache', () => {
  // Same work: the second arm paid less only because the first one had filled the cache.
  const list = rows({ factor: 1 }).map((r) => (r.arm === 'other' ? { ...r, cost: r.cost * 0.5, coldPenalty: r.cost * 0.5 } : r));
  assert.equal(compare(list).verdict.code, 'no-difference');
});

test('lost runs are listed, rerun rows replace nothing twice, and the shared start is not an arm', () => {
  const list = [...rows(), { task: 't0', arm: 'other', rep: 9, status: 'limit', cost: 0 }, { ...rows()[0], arm: START }];
  const a = analyze(list, EXP);
  assert.deepEqual(a.arms.map((x) => x.arm), ['plain', 'other']);
  assert.deepEqual(a.dropped, { other: ['limit'] });
  assert.match(formatReport(a, 'x'), /other: 1 run\(s\) not counted \(limit\)/);
});

test('with few tasks the report says that it speaks about these only', () => {
  const text = formatReport(analyze(rows({ tasks: 3 }), EXP), 'x');
  assert.match(text, /valid for these tasks only/);
  assert.match(formatReport(analyze(rows({ tasks: 3, reps: 1 }), EXP), 'x'), /NOT ENOUGH DATA/);
});

test('several comparisons share one error rate', () => {
  const three = [...rows(), ...rows({ seed: 9 }).filter((r) => r.arm === 'other').map((r) => ({ ...r, arm: 'third' }))];
  assert.equal(analyze(three, EXP).level, 0.975);
});

test('equal scores in every pair are not reported as certainty', () => {
  const list = rows({ tasks: 3, reps: 4 }).map((r) => (r.rep === 2 ? { ...r, pass: false, score: 0.9 } : r));
  const exp = { ...EXP, sharedStart: true, quality: 'score', margin: 0.05 };
  assert.equal(compare(list, exp).verdict.code, 'quality-unproven');
  assert.match(formatReport(analyze(list, exp), 'x'), /too few differences for an interval/);
});
