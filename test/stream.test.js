import test from 'node:test';
import assert from 'node:assert/strict';
import { countOutside, readStream, usageDelta } from '../src/stream.js';
import { allowedTools, classify, buildArgs } from '../src/claude.js';
import { coldPenalty, costOf } from '../src/price.js';

const ROOT = process.platform === 'win32' ? 'C:\\work\\a1\\r' : '/work/a1/r';
const TEMP = process.platform === 'win32' ? 'C:\\work\\a1\\t' : '/work/a1/t';
const outside = (input) => countOutside([{ input }], [ROOT, TEMP]);

test('paths outside the run folder are noticed, in shell commands too', () => {
  const root = ROOT.replaceAll('\\', '/');
  assert.equal(outside({ file_path: 'src/a.js' }), 0);
  assert.equal(outside({ file_path: `${root}/src/a.js` }), 0);
  assert.equal(outside({ command: `cd "${root}" && node --test > /dev/null` }), 0);
  assert.equal(outside({ command: `cat > ${TEMP.replaceAll('\\', '/')}/x.py` }), 0);
  assert.equal(outside({ command: 'python /tmp/x.py' }), 0, '/tmp is the private temp folder');
  assert.equal(outside({ command: "grep -n 'a/b' src/*.js | sed 's/x/y/'" }), 0);
  assert.equal(outside({ file_path: `${root}/../../other/a.js` }), 1);
  assert.equal(outside({ command: `cat "${root.replace('/a1/r', '/b2/r')}/a.js"` }), 1);
  assert.equal(outside({ command: 'cat ~/.claude/settings.json' }), 1);
});

test('the copy of another run is noticed when all of them are in /tmp', { skip: process.platform === 'win32' && '/tmp is the private folder of a run here' }, () => {
  const count = (input) => countOutside([{ input }], ['/tmp/projects/a1/r', '/tmp/projects/a1/t']);
  assert.equal(count({ command: 'cat /tmp/projects/a1/r/x.js' }), 0);
  assert.equal(count({ command: 'cat /tmp/projects/a1/t/x.js' }), 0);
  assert.equal(count({ command: 'python /tmp/x.py' }), 0);
  assert.equal(count({ command: 'cat /tmp/projects/b2/r/x.js' }), 1);
});

const usage = (input, write, read) => ({ input_tokens: input, cache_creation_input_tokens: write, cache_read_input_tokens: read, output_tokens: 1, cache_creation: { ephemeral_1h_input_tokens: write, ephemeral_5m_input_tokens: 0 } });
const line = (o) => JSON.stringify(o);

test('a killed run keeps what is known and says that the output is estimated', () => {
  const text = [
    line({ type: 'system', subtype: 'init', session_id: 's', cwd: ROOT, model: 'claude-sonnet-5-6' }),
    line({ type: 'assistant', message: { id: 'm1', model: 'claude-sonnet-5-6', usage: usage(2, 1000, 5000), content: [{ type: 'text', text: 'x'.repeat(350) }] } }),
    '{"type":"assis',
  ].join('\n');
  const call = readStream(text);
  assert.equal(call.costKnown, false);
  assert.equal(call.tokens.output, 100);
  assert.ok(Math.abs(call.cost - (2 * 2 + 1000 * 4 + 5000 * 0.1 + 100 * 10) / 1e6) < 1e-12);
});

test('missing requests show up as a mismatch', () => {
  const text = [
    line({ type: 'assistant', message: { id: 'm1', model: 'claude-haiku-5-5', usage: usage(0, 0, 500), content: [] } }),
    line({ type: 'result', is_error: false, modelUsage: { 'claude-haiku-5-5': { inputTokens: 0, outputTokens: 1, cacheReadInputTokens: 1000, cacheCreationInputTokens: 0, costUSD: 1 } } }),
  ].join('\n');
  assert.equal(readStream(text).mismatch, 0.5);
});

test('usage of a resumed session is the difference to what it had, per model', () => {
  const m = (i, o, c) => ({ inputTokens: i, outputTokens: o, costUSD: c, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 });
  const d = usageDelta({ a: m(10, 5, 2), b: m(3, 1, 1) }, { a: m(4, 2, 1.5) });
  assert.deepEqual([d.input, d.output, d.cost], [9, 4, 1.5]);
});

test('list prices: a published example, the long-context step of Haiku, and unknown models', () => {
  const t = { input: 1e6, write5m: 0, write1h: 0, read: 1e6, output: 1e6 };
  assert.equal(costOf('claude-sonnet-5-6', t), 12.1);
  assert.equal(costOf('claude-haiku-5-5', { output: 1e6 }, 100_000), 0.5);
  assert.equal(costOf('claude-haiku-5-5', { output: 1e6 }, 100_001), 2.5);
  assert.equal(costOf('some-other-model', t), null);
  assert.equal(coldPenalty('claude-sonnet-5-6', { input: 0, write5m: 0, write1h: 10, read: 1e6 }), 3.9);
});

test('limits and API failures are told apart from wrong results', () => {
  const call = { isError: true, limits: {}, text: '', apiErrorStatus: null };
  assert.equal(classify({ ...call, apiErrorStatus: 429 }, {}), 'limit');
  assert.equal(classify({ ...call, text: "You've hit your session limit" }, {}), 'limit');
  assert.equal(classify({ ...call, apiErrorStatus: 529 }, {}), 'infra');
  assert.equal(classify({ ...call, subtype: 'error_max_budget_usd' }, {}), 'overbudget');
  assert.equal(classify({ ...call, isError: false, text: 'the usage limit reached message is fixed' }, {}), 'ok');
});

test('an arm can add flags and remove a default one', () => {
  const args = buildArgs({ arm: { dropFlags: ['--disable-slash-commands'], pluginDirs: ['/p'], settings: { a: 1 } }, model: 'haiku', resume: 'x', fork: true });
  assert.ok(!args.includes('--disable-slash-commands') && args.includes('--fork-session'));
  assert.equal(args[args.indexOf('--plugin-dir') + 1], '/p');
  assert.equal(args[args.indexOf('--settings') + 1], '{"a":1}');
});

test('the write permission names the run folder itself, not the current folder of the shell', () => {
  const rule = /Edit\((.*?)\)/.exec(allowedTools(ROOT))[1];
  assert.equal(rule, process.platform === 'win32' ? '//c/work/a1/r/**' : '//work/a1/r/**');
});
