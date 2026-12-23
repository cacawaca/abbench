import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, check, cli, finish, load, originalTests, read } from '../../checklib/checklib.mjs';

const at = (s) => new Date(`${s}:00Z`);
const NOW = at('2026-11-05T10:00');
const db = path.join(REPO, 'check.json');
const run = (...args) => cli(['--db', db, '--now', '2026-11-05T10:00:00Z', ...args]).stdout.trim();
const fresh = () => fs.rmSync(db, { force: true });
const old = () => ({
  version: 1, nextId: 3, calendar: { open: '09:00', close: '18:00', holidays: [] }, agents: [{ name: 'ann', skills: [], away: false }],
  tickets: [
    { id: 1, title: 'Old agent', body: '', from: '', priority: 'high', status: 'open', agent: 'ann', tags: [], created: '2026-11-04T10:00:00.000Z', updated: '2026-11-04T10:00:00.000Z', answered: null, comments: [],
      history: [{ at: '2026-11-04T11:00:00.000Z', by: 'x', field: 'agent', from: null, to: 'ann' }, { at: '2026-11-04T11:00:00.000Z', by: 'x', field: 'title', from: 'agent', to: 'Old agent' }] },
    { id: 2, title: 'Nobody', body: '', from: '', priority: 'low', status: 'open', agent: null, tags: [], created: '2026-11-04T10:00:00.000Z', updated: '2026-11-04T10:00:00.000Z', answered: null, comments: [], history: [] },
  ],
});

await check('field-and-history', async () => {
  const { emptyDesk, addAgent, openTicket, setAway, assign } = await load('src/desk.js');
  const d = emptyDesk(); addAgent(d, 'ann'); addAgent(d, 'bob');
  const t = openTicket(d, { title: 'x' }, NOW);
  assert.equal(t.assignee, 'ann'); assert.ok(!('agent' in t));
  assert.equal(openTicket(d, { title: 'y', assignee: 'bob' }, NOW).assignee, 'bob');
  setAway(d, 'ann', NOW);
  assert.equal(t.assignee, 'bob');
  assert.deepEqual(t.history.map((h) => h.field), ['assignee']);
  assign(d, t.id, null, NOW); assert.equal(t.assignee, null);
});
await check('load-of-the-agents-counts', async () => {
  const { emptyDesk, addAgent, openTicket } = await load('src/desk.js');
  const d = emptyDesk(); addAgent(d, 'ann'); addAgent(d, 'bob');
  assert.deepEqual([1, 2, 3].map(() => openTicket(d, { title: 'x' }, NOW).assignee), ['ann', 'bob', 'ann']);
});
await check('queries-new-and-old', async () => {
  const { compileQuery } = await load('src/query.js');
  const t = { assignee: 'ann', tags: [], comments: [], title: '', body: '' };
  for (const q of ['assignee:ann', 'agent:ann']) assert.equal(compileQuery(q)(t), true, q);
  for (const q of ['assignee:none', 'agent:none']) { assert.equal(compileQuery(q)(t), false, q); assert.equal(compileQuery(q)({ ...t, assignee: null }), true, q); }
});
await check('command-line', () => {
  fresh();
  run('agent', 'add', 'ann'); run('agent', 'add', 'bob');
  assert.equal(run('new', 'Hello', '--assignee', 'bob'), '#1 opened, assignee: bob');
  assert.equal(run('assign', '1', 'ann'), '#1 assignee: ann');
  assert.match(run('show', '1'), /assignee: ann/);
  assert.match(run('list', 'assignee:ann').split('\n')[0], /\bassignee\b/); assert.doesNotMatch(run('list').split('\n')[0], /\bagent\b/);
  assert.match(run('due').split('\n')[0], /\bassignee\b/);
  assert.match(run('export').split('\n')[0], /^id,title,status,priority,assignee,from/); assert.match(run('export').split('\n')[1], /,ann,/);
});
await check('people-stay-agents', async () => {
  assert.match(run('agent', 'list').split('\n')[0], /^agent\b/); assert.match(run('stats').split('\n')[0], /^agent\b/);
  const { agentStats } = await load('src/stats.js');
  const { load: loadFile } = await load('src/store.js');
  const desk = loadFile(db); assert.ok(Array.isArray(desk.agents)); assert.equal(agentStats(desk, NOW)[0].agent, 'ann'); assert.equal(agentStats(desk, NOW)[0].open, 1);
});
await check('version-1-files', async () => {
  const { load: loadFile } = await load('src/store.js');
  const text = JSON.stringify(old()); fs.writeFileSync(db, text);
  const desk = loadFile(db);
  assert.equal(desk.version, 2); assert.deepEqual(desk.tickets.map((t) => t.assignee), ['ann', null]); assert.ok(desk.tickets.every((t) => !('agent' in t)));
  assert.deepEqual(desk.tickets[0].history.map((h) => [h.field, h.from]), [['assignee', null], ['title', 'agent']]);
  run('list'); assert.equal(fs.readFileSync(db, 'utf8'), text, 'reading must not change the file');
  run('set', '2', 'priority', 'high');
  const saved = JSON.parse(fs.readFileSync(db, 'utf8')); assert.equal(saved.version, 2); assert.equal(saved.tickets[0].assignee, 'ann');
});
await check('newer-files-are-refused', () => { fs.writeFileSync(db, JSON.stringify({ ...old(), version: 3 })); assert.match(cli(['--db', db, 'list'], { ok: false }).stderr, /version 3/); });
await check('docs', () => { assert.match(read('docs/query.md'), /assignee/); assert.doesNotMatch(read('src/cli.js'), /\[--agent name\]/); });
await check('original-tests', () => { fresh(); originalTests({ change: (t) => t.replaceAll('NOW).agent,', 'NOW).assignee,').replaceAll('(t.agent,', '(t.assignee,').replaceAll('opened, agent:', 'opened, assignee:') }); });
finish();
