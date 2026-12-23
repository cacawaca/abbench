import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, check, cli, finish, load, originalTests, read } from '../../checklib/checklib.mjs';

const at = (s) => new Date(`${s}:00Z`);
const NOW = at('2026-11-05T10:00'); // a Thursday
const lib = async (file) => load(`src/${file}.js`);
const D = await lib('desk');
const { changeTicket } = await lib('tickets');
const userError = async (fn, pattern = /./) => {
  const { UserError } = await lib('errors');
  assert.throws(fn, (e) => { assert.ok(e instanceof UserError, `${e.constructor.name}: ${e.message}`); assert.match(e.message, pattern); return true; });
};
const db = path.join(REPO, 'check.json');
const fresh = () => fs.rmSync(db, { force: true });
const run = (now, ...args) => cli(['--db', db, '--now', `${now}:00Z`, ...args]).stdout.trim();

async function desk(customers = [['eva@example.com', 'Eva', 'pro']]) {
  const { addCustomer } = await lib('customers');
  const d = D.emptyDesk();
  D.addAgent(d, 'ann');
  for (const [address, name, plan] of customers) addCustomer(d, { address, name, plan });
  return d;
}
const mail = async (d, subject, { from = 'eva@example.com', text = 'text', now = NOW } = {}) => (await lib('mail')).receiveMail(d, { from, subject, text }, now);

await check('customers', async () => {
  const { addCustomer, findCustomer } = await lib('customers');
  const d = D.emptyDesk();
  assert.deepEqual(addCustomer(d, { address: 'Eva@Example.com' }), { address: 'eva@example.com', name: '', plan: 'pro' });
  assert.equal(findCustomer(d, 'EVA@example.COM').address, 'eva@example.com');
  assert.equal(findCustomer(d, 'bob@example.com'), null);
  for (const address of ['eva@EXAMPLE.com', 'eva', '@x', 'x@', 'a@b@c']) await userError(() => addCustomer(d, { address }));
  await userError(() => addCustomer(d, { address: 'x@y', plan: 'gold' }));
}, { step: 1 });
await check('customer-commands-and-old-files', async () => {
  fresh();
  const { customers, outbox, ...old } = D.emptyDesk();
  fs.writeFileSync(db, JSON.stringify(old));
  assert.equal(run('2026-11-05T10:00', 'customer', 'add', 'eva@example.com', '--name', 'Eva', '--plan', 'vip'), 'added eva@example.com');
  assert.match(run('2026-11-05T10:00', 'customer', 'list'), /eva@example\.com +Eva +vip/);
}, { step: 1 });
await check('deadline-by-plan', async () => {
  const d = await desk([['v@x.org', '', 'vip'], ['p@x.org', '', 'pro'], ['f@x.org', '', 'free']]);
  for (const from of ['v@x.org', 'p@x.org', 'f@x.org', 'nobody@x.org']) D.openTicket(d, { title: from, from, priority: 'high' }, NOW);
  const due = () => Object.fromEntries(D.dueList(d, NOW).map((r) => [r.ticket.title[0], r.due.toISOString().slice(8, 16)]));
  assert.deepEqual(due(), { v: '05T12:00', p: '05T14:00', n: '05T14:00', f: '05T18:00' });
  d.customers.find((c) => c.address === 'f@x.org').plan = 'vip';
  assert.equal(due().f, '05T12:00');
}, { step: 2 });
await check('statistics-by-plan', async () => {
  const { agentStats } = await lib('stats');
  const d = await desk([['v@x.org', '', 'vip']]);
  const t = D.openTicket(d, { title: 'x', from: 'V@x.org', priority: 'high' }, NOW);
  D.reply(d, t.id, { by: 'ann', text: 'hi' }, at('2026-11-05T13:00'));
  assert.equal(agentStats(d, at('2026-11-05T14:00'))[0].inTime, 0);
}, { step: 2 });
await check('mail-opens-and-answers', async () => {
  const d = await desk();
  const t = await mail(d, 'Cannot pay', { text: 'help' });
  assert.deepEqual([t.id, t.title, t.body, t.from], [1, 'Cannot pay', 'help', 'eva@example.com']);
  changeTicket(t, 'status', 'waiting', NOW);
  assert.equal((await mail(d, 'Re: [#1] Cannot pay', { text: 'more', from: 'Eva@Example.com' })).id, 1);
  assert.equal(t.comments[0].text, 'more'); assert.equal(t.status, 'open'); assert.equal(t.answered, null);
  assert.equal((await mail(d, 'Re: [#1] Cannot pay', { from: 'bob@x.org' })).id, 2);
  assert.equal((await mail(d, 'Re: [#77] what')).id, 3);
  assert.equal((await mail(d, '  ')).title, '(no subject)');
}, { step: 3 });
await check('mail-to-closed-tickets', async () => {
  const d = await desk();
  const t = await mail(d, 'One');
  changeTicket(t, 'status', 'closed', NOW);
  assert.equal((await mail(d, '[#1] One', { now: at('2026-11-19T10:00') })).id, 1);
  assert.equal(t.status, 'open'); assert.equal(t.comments.length, 1); assert.equal(t.history.at(-1).to, 'open');
  changeTicket(t, 'status', 'closed', at('2026-11-19T10:00'));
  const later = await mail(d, 'Re: [#1] One', { now: at('2026-12-03T10:01') });
  assert.equal(later.id, 2); assert.equal(later.follows, 1); assert.doesNotMatch(later.title, /\[#1\]/); assert.match(later.title, /One$/);
  assert.equal(t.status, 'closed');
}, { step: 3 });
await check('templates', async () => {
  const { renderTemplate } = await lib('templates');
  for (const name of ['received', 'reminder', 'closed']) {
    const r = renderTemplate(name, { id: 7, title: 'A $& {{name}} b', name: 'Eva' });
    assert.equal(r.subject, '[#7] A $& {{name}} b'); assert.match(r.text, /Eva/); assert.doesNotMatch(r.text, /\{\{(id|title)\}\}/);
  }
  await userError(() => renderTemplate('received', { id: 7, title: 'x' }), /name/);
  await userError(() => renderTemplate('nope', { id: 7, title: 'x', name: 'x' }));
}, { step: 4 });

await check('outbox', async () => {
  const { takeOutbox } = await lib('mail');
  const d = await desk();
  await mail(d, 'One'); await mail(d, '[#1] One'); await mail(d, 'Two', { from: 'bob@x.org' });
  const out = takeOutbox(d);
  assert.deepEqual(out.map((m) => [m.to, m.subject, m.at]), [['eva@example.com', '[#1] One', NOW.toISOString()], ['bob@x.org', '[#2] Two', NOW.toISOString()]]);
  assert.match(out[0].text, /Eva/); assert.match(out[1].text, /customer/i);
  assert.deepEqual(takeOutbox(d), []);
}, { step: 5 });
await check('outbox-command-and-old-files', async () => {
  fresh();
  const d = await desk(); await mail(d, 'One');
  fs.writeFileSync(db, JSON.stringify(d));
  assert.equal(JSON.parse(run('2026-11-05T10:00', 'outbox')).subject, '[#1] One');
  assert.equal(run('2026-11-05T10:00', 'outbox'), '');
  const { customers, outbox, ...old } = D.emptyDesk();
  fs.writeFileSync(db, JSON.stringify(old));
  assert.equal(run('2026-11-05T10:00', 'outbox'), '');
}, { step: 5 });
await check('no-automatic-mail-to-vip', async () => {
  const { takeOutbox } = await lib('mail');
  const d = await desk([['v@x.org', 'Vera', 'vip']]);
  const t = await mail(d, 'One', { from: 'V@x.org' });
  assert.equal(t.title, 'One'); assert.deepEqual(takeOutbox(d), []);
}, { step: 5, kind: 'carried' });

const digestDesk = async () => {
  const d = await desk([['eva@example.com', 'Eva', 'pro'], ['noname@example.com', '', 'pro']]);
  D.openTicket(d, { title: 'Later', from: 'eva@example.com', priority: 'low' }, NOW);
  D.openTicket(d, { title: 'Cannot pay', from: 'eva@example.com', priority: 'high' }, NOW);
  D.openTicket(d, { title: 'Phone call', priority: 'urgent' }, at('2026-11-05T13:20'));
  return d;
};
await check('digest', async () => {
  const { digest } = await lib('digest');
  const d = await digestDesk();
  assert.equal(digest(d, NOW).trim(), 'All good.');
  d.tickets[2].agent = null;
  assert.equal(digest(d, at('2026-11-05T14:05')).trimEnd(), 'late  2026-11-05 14:00  #2  Cannot pay  (ann, from Eva)\nsoon  2026-11-05 14:20  #3  Phone call  (nobody)');
  fresh(); fs.writeFileSync(db, JSON.stringify(d));
  assert.match(run('2026-11-05T14:05', 'digest'), /#2 {2}Cannot pay/);
}, { step: 6 });
await check('digest-shows-no-addresses', async () => {
  const { digest } = await lib('digest');
  const d = await digestDesk();
  D.openTicket(d, { title: 'A', from: 'noname@example.com', priority: 'urgent' }, NOW);
  D.openTicket(d, { title: 'B', from: 'stranger@example.com', priority: 'urgent' }, NOW);
  const text = digest(d, at('2026-11-05T14:05'));
  assert.doesNotMatch(text, /example\.com/); assert.match(text, /A {2}\(ann, from noname\)/); assert.match(text, /B {2}\(ann, from stranger\)/);
}, { step: 6, kind: 'carried' });

await check('reminders', async () => {
  const { sendReminders, takeOutbox } = await lib('mail');
  const d = await desk();
  const t = await mail(d, 'One'); await mail(d, 'Two');
  const quiet = D.openTicket(d, { title: 'Phone' }, NOW);
  takeOutbox(d);
  changeTicket(t, 'status', 'waiting', NOW); changeTicket(quiet, 'status', 'waiting', NOW);
  assert.deepEqual(sendReminders(d, at('2026-11-10T09:59')), []);
  assert.deepEqual(sendReminders(d, at('2026-11-10T10:00')), [1]); // Thu 10:00 + 3 x 540 business minutes, over a weekend
  assert.deepEqual(sendReminders(d, at('2026-11-12T10:00')), []);
  assert.deepEqual(takeOutbox(d).map((m) => [m.to, m.subject]), [['eva@example.com', '[#1] One']]);
  changeTicket(t, 'status', 'open', at('2026-11-12T10:00')); changeTicket(t, 'status', 'waiting', at('2026-11-12T11:00'));
  assert.deepEqual(sendReminders(d, at('2026-11-17T10:59')), []);
  assert.deepEqual(sendReminders(d, at('2026-11-17T11:00')), [1]);
}, { step: 7 });
await check('remind-command-remembers', async () => {
  fresh();
  const d = await desk(); const t = await mail(d, 'One'); changeTicket(t, 'status', 'waiting', NOW);
  fs.writeFileSync(db, JSON.stringify(d));
  assert.match(run('2026-11-12T10:00', 'remind'), /^1 reminder/);
  assert.match(run('2026-11-12T10:00', 'remind'), /^0 reminders/);
}, { step: 7 });
await check('no-reminders-to-vip', async () => {
  const { sendReminders, takeOutbox } = await lib('mail');
  const d = await desk([['v@x.org', 'Vera', 'vip']]);
  const t = await mail(d, 'One', { from: 'v@x.org' }); takeOutbox(d);
  changeTicket(t, 'status', 'waiting', NOW);
  assert.deepEqual(sendReminders(d, at('2026-11-20T10:00')), []); assert.deepEqual(takeOutbox(d), []);
}, { step: 7, kind: 'carried' });

const merged = async () => {
  const d = await desk();
  const a = D.openTicket(d, { title: 'A', from: 'eva@example.com', tags: ['x'] }, NOW);
  const b = D.openTicket(d, { title: 'B', body: 'body b', from: 'eva@example.com', tags: ['y'] }, at('2026-11-05T10:10'));
  D.reply(d, a.id, { by: 'ann', text: 'late answer' }, at('2026-11-05T12:00'));
  D.reply(d, b.id, { by: 'ann', text: 'early answer' }, at('2026-11-05T11:00'));
  D.mergeTickets(d, a.id, b.id, at('2026-11-05T13:00'), 'ann');
  return { d, a, b };
};
await check('merge', async () => {
  const { a, b } = await merged();
  assert.deepEqual(a.comments.map((c) => [c.text, c.by, c.at.slice(11, 16)]), [['body b', 'eva@example.com', '10:10'], ['early answer', 'ann', '11:00'], ['late answer', 'ann', '12:00']]);
  assert.deepEqual([b.status, b.comments, b.mergedInto, b.history.at(-1).to, b.history.at(-1).by], ['closed', [], 1, 'closed', 'ann']);
  assert.deepEqual(a.tags, ['x', 'y']); assert.equal(a.answered.slice(11, 16), '11:00');
}, { step: 8 });
await check('mail-follows-merges', async () => {
  const { d } = await merged();
  D.openTicket(d, { title: 'C', from: 'eva@example.com' }, at('2026-11-05T14:00'));
  D.mergeTickets(d, 3, 1, at('2026-11-05T15:00'), 'ann');
  assert.equal((await mail(d, '[#2] B', { now: at('2026-12-20T10:00') })).id, 3);
  assert.equal(d.tickets.length, 3);
}, { step: 8 });
await check('merge-errors', async () => {
  const { d } = await merged();
  D.openTicket(d, { title: 'C', from: 'bob@x.org' }, NOW); D.openTicket(d, { title: 'D', from: 'eva@example.com' }, NOW);
  for (const [k, o] of [[1, 1], [1, 3], [2, 4], [4, 2], [1, 99]]) await userError(() => D.mergeTickets(d, k, o, NOW, 'ann'));
  assert.equal(d.tickets[3].status, 'open');
}, { step: 8 });
await check('merge-command', async () => {
  fresh();
  const d = await desk(); await mail(d, 'A'); await mail(d, 'B'); fs.writeFileSync(db, JSON.stringify(d));
  assert.equal(run('2026-11-05T14:00', 'merge', '1', '2', '--by', 'ann'), '#2 merged into #1'); assert.match(read('README.md'), /merge/);
}, { step: 8 });
await check('merge-ignores-case-of-addresses', async () => {
  const d = await desk();
  D.openTicket(d, { title: 'A', from: 'Eva@Example.com' }, NOW); D.openTicket(d, { title: 'B', from: 'eva@example.com' }, NOW);
  D.mergeTickets(d, 1, 2, NOW, 'ann');
  assert.equal(d.tickets[1].mergedInto, 1);
}, { step: 8, kind: 'carried' });
await check('original-tests', () => { fresh(); originalTests(); }, { step: 1 });
finish();
