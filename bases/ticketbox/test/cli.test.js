import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';

test('a small session on the command line', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ticketbox-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const run = (...args) => {
    const out = [];
    const code = main(['--db', path.join(dir, 'd.json'), '--now', '2026-11-05T10:00:00Z', ...args], (s) => out.push(s), (s) => out.push(s));
    return [code, out.join('\n')];
  };
  assert.deepEqual(run('agent', 'add', 'ann', '--skills', 'billing'), [0, 'added ann']);
  assert.deepEqual(run('new', 'Cannot pay', '--priority', 'high', '--tags', 'billing'), [0, '#1 opened, agent: ann']);
  assert.match(run('due')[1], /#1 +2026-11-05 14:00 +ok +ann +Cannot pay/);
  assert.match(run('list', 'agent:ann')[1], /#1 +high +open +ann/);
  assert.deepEqual(run('assign', '1', 'zoe'), [1, 'error: no such agent: zoe']);
});
