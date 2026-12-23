import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { START, analyze, ledgerTotal } from '../src/index.js';
import { secondHalf } from '../src/session.js';
import { makeLab } from '../fixtures/lab.mjs';

const plain = { name: 'plain' };
const FOUR = ['do 1', 'do 2', 'do 3', 'do 4'];
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('a sequence in one session: resumed totals are not counted twice', async (t) => {
  const lab = makeLab(t, { prompts: FOUR, arms: [plain] });
  await lab.run();
  const [row] = lab.rows();
  assert.equal(row.pass, true);
  assert.equal(row.requests, 12);
  // Context starts at 10k and grows by 1k per request, 12 requests in a row.
  assert.equal(row.tokens.read, 12 * 10_000 + 66_000);
  assert.equal(row.tokens.write1h, 12_000);
  assert.ok(row.calls.every((c) => c.mismatch === 0));
  near(row.cost, ledgerTotal(lab.outDir));
  assert.equal(new Set(lab.calls().map((c) => c.id)).size, 1);
});

test('shared start: every arm continues from the same state and only its own second half is counted', async (t) => {
  const arms = [plain, { name: 'note', session: { kind: 'handoff', notePrompt: 'note.md' } }, { name: 'bare', session: { kind: 'fresh' } }];
  const lab = makeLab(t, { prompts: FOUR, arms, experiment: { sharedStart: true, reps: 2 } });
  await lab.run();
  const rows = lab.rows();
  assert.equal(rows.filter((r) => r.arm === START).length, 2);
  for (const r of rows) assert.equal(r.pass, true, `${r.arm} should see the first half in the repo`);
  const by = (arm) => rows.find((r) => r.arm === arm && r.rep === 1);
  assert.equal(by('plain').startRead, 16_000, 'resumed with the history of six requests');
  assert.equal(by('bare').startRead, 10_000, 'started empty');
  assert.equal(by('note').calls[0].role, 'note');
  assert.equal(by('note').calls[0].firstRequest.read, 16_000, 'the note is written with full knowledge and is paid for');
  assert.equal(by('note').startRead, 10_000);
  const calls = lab.calls();
  assert.ok(calls.some((c) => !c.parent && c.prompt.includes('the note') && c.prompt.endsWith('do 3')));
  // Forks must not write into the shared session, or later arms would inherit an earlier arm's work.
  const start = calls.find((c) => c.prompt === 'do 1' && !c.parent).id;
  assert.equal(calls.filter((c) => c.id === start).length, 2);
});

test('folders do not reveal the arm, and variables of the calling session do not leak in', async (t) => {
  process.env.CLAUDE_CODE_TEST_LEAK = '1';
  t.after(() => delete process.env.CLAUDE_CODE_TEST_LEAK);
  const lab = makeLab(t, { arms: [plain, { name: 'secretarm', appendSystemPrompt: 'CHEAP' }] });
  await lab.run();
  for (const c of lab.calls()) {
    assert.ok(!c.cwd.includes('secretarm') && !c.cwd.includes('plain'));
    assert.ok(!c.env.includes('CLAUDE_CODE_TEST_LEAK'));
    assert.ok(c.env.includes('CLAUDE_CODE_DISABLE_AUTO_MEMORY'));
  }
});

test('a timeout kills the grandchildren too and counts as a failed run', async (t) => {
  const lab = makeLab(t, { prompts: ['HANG do 1'], arms: [plain], experiment: { timeoutSec: 3 } });
  await lab.run();
  const [row] = lab.rows();
  assert.equal(row.status, 'timeout');
  assert.equal(row.pass, false);
  assert.equal(row.costKnown, false);
  const pid = Number(fs.readFileSync(path.join(lab.state, 'grandchild.pid'), 'utf8'));
  await new Promise((r) => setTimeout(r, 300));
  assert.throws(() => process.kill(pid, 0), 'the grandchild must be gone');
});

test('a usage limit stops everything, is not a result, and the run continues later', async (t) => {
  const lab = makeLab(t, { prompts: ['LIMIT do 1'], arms: [plain], experiment: { reps: 4 } });
  const first = await lab.run({ parallel: 1 });
  assert.match(first.stopped, /usage limit/);
  assert.equal(lab.calls().length, 1);
  assert.equal(analyze(lab.rows(), lab.load()).arms.length, 0);
  fs.writeFileSync(path.join(lab.state, 'limit-lifted'), '');
  const second = await lab.run();
  assert.equal(second.stopped, null);
  assert.equal(lab.rows().filter((r) => r.status === 'ok').length, 4);
  const count = lab.calls().length;
  await lab.run();
  assert.equal(lab.calls().length, count, 'finished runs are not repeated');
});

test('the budget holds even with parallel runs, and the 5-hour guard stops early', async (t) => {
  const lab = makeLab(t, { arms: [plain], experiment: { reps: 12 } });
  const r = await lab.run({ budgetUsd: 0.034 });
  assert.match(r.stopped, /budget/);
  assert.ok(ledgerTotal(lab.outDir) <= 0.034);
  assert.ok(lab.rows().length > 1);
  const late = makeLab(t, { arms: [plain] });
  assert.match((await late.run({ minutes: 0 })).stopped, /time given/);
  assert.equal(late.calls().length, 0);
  const guarded = makeLab(t, { arms: [plain], experiment: { reps: 5 } });
  const g = await guarded.run({ parallel: 1, env: { FAKE_FIVE: '0.95' } });
  assert.match(g.stopped, /5-hour usage is at 95%/);
  assert.equal(guarded.rows().length, 1);
});

test('an interrupted block continues from its saved start instead of a new one', async (t) => {
  const arms = [plain, { name: 'bare', session: { kind: 'fresh' } }];
  const lab = makeLab(t, { prompts: FOUR, arms, experiment: { sharedStart: true } });
  await lab.run({ parallel: 1, budgetUsd: 0.0145 }); // enough for the start, not for both arms
  const before = lab.rows().length;
  assert.ok(before < 3, `${before} rows`);
  await lab.run();
  const rows = lab.rows();
  assert.equal(rows.filter((r) => r.arm === START).length, 1);
  assert.deepEqual(rows.filter((r) => r.arm !== START).map((r) => r.arm).sort(), ['bare', 'plain']);
  assert.ok(rows.every((r) => r.pass));
});

test('a crashing checker is reported as such, never as a failed task', async (t) => {
  const lab = makeLab(t, { arms: [plain], repoFiles: { 'crash-checker': '' } });
  await lab.run();
  const [row] = lab.rows();
  assert.match(row.error, /boom|checker failed/);
  const a = analyze(lab.rows(), lab.load());
  assert.deepEqual(a.dropped, { plain: ['checker error'] });
});

test('the second half is judged by its own checks and by what it broke', () => {
  const check = (id, step, ok) => ({ id, step, ok });
  const r = secondHalf({ checks: [check('a', 1, false), check('b', 2, false), check('c', 3, true), check('d', 4, true)] }, 2, ['a']);
  assert.deepEqual([r.broken, r.pass, r.score], [['b'], false, 2 / 3], '"a" failed before the split and is nobody\'s fault here');
  assert.equal(secondHalf({ checks: [check('a', 1, false), check('c', 3, true)] }, 2, ['a']).pass, true);
});

test('a note can come from a program that reads the transcript of the shared start', async (t) => {
  const script = "const [t, r] = process.argv.slice(1); console.log('SCRIPT NOTE ' + require('fs').existsSync(t) + ' ' + require('fs').existsSync(r + '/log.txt'))";
  const arms = [plain, { name: 'script', session: { kind: 'script', command: [process.execPath, '-e', script, '{transcript}', '{repo}'] } }];
  const lab = makeLab(t, { prompts: FOUR, arms, experiment: { sharedStart: true } });
  await lab.run({ transcriptOf: (id) => path.join(lab.state, `${id}.json`) });
  const row = lab.rows().find((r) => r.arm === 'script');
  assert.equal(row.pass, true);
  assert.equal(row.calls.length, 2, 'no model call for the note');
  assert.ok(row.note.chars > 10);
  assert.ok(lab.calls().some((c) => !c.parent && c.prompt.includes('SCRIPT NOTE true true') && c.prompt.endsWith('do 3')));
});

test('a failing note program stops the experiment instead of producing a run without a note', async (t) => {
  const arms = [plain, { name: 'script', session: { kind: 'script', command: [process.execPath, '-e', 'process.exit(1)'] } }];
  const lab = makeLab(t, { prompts: FOUR, arms, experiment: { sharedStart: true } });
  await assert.rejects(lab.run({ transcriptOf: () => 'x' }), /note command of "script" failed/);
  assert.ok(!lab.rows().some((r) => r.arm === 'script'));
});
