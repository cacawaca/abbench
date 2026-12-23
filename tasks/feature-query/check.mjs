import assert from 'node:assert/strict';
import { check, finish, load, originalTests, read } from '../../checklib/checklib.mjs';

const { compileQuery } = await load('src/query.js');
const { UserError } = await load('src/errors.js');

const ticket = (id, fields) => ({ id, title: '', body: '', from: '', status: 'open', priority: 'normal', agent: null, tags: [], comments: [], created: '2026-11-05T10:00:00.000Z', updated: '2026-11-05T10:00:00.000Z', ...fields });
const all = [
  ticket(1, { title: 'Credit card declined', tags: ['billing'], priority: 'high' }),
  ticket(2, { title: 'Refund', body: 'card or credit', tags: ['refund'], priority: 'urgent' }),
  ticket(3, { title: 'Send me an e-mail - please', tags: ['a'], status: 'closed', priority: 'low' }),
  ticket(4, { title: 'say "hi" (now) OR later', tags: ['a', 'billing'], from: 'eva b@example.com' }),
  ticket(5, { title: 'status:open is shown', agent: 'ann' }),
];
const ids = (q) => all.filter(compileQuery(q)).map((t) => t.id);
const eq = (q, want) => assert.deepEqual(ids(q), want, `${q} gave ${ids(q)}, expected ${want}`);
const fails = (q, message) => assert.throws(() => compileQuery(q), (e) => {
  assert.ok(e instanceof UserError, `${q}: ${e.constructor.name} ${e.message}`);
  assert.ok(e.message.includes(message), `${q}: "${e.message}" instead of "${message}"`);
  return true;
});

await check('or', () => { eq('tag:refund OR agent:ann', [2, 5]); eq('tag:refund OR agent:ann OR status:closed', [2, 3, 5]); });
await check('and-binds-stronger', () => { eq('tag:billing priority:high OR status:closed', [1, 3]); eq('status:closed OR tag:billing priority:high', [1, 3]); });
await check('lower-case-or-is-a-word', () => eq('card or', [2]));
await check('groups', () => { eq('priority:high (tag:billing OR tag:refund)', [1]); eq('( tag:a ( status:closed OR ( from:"eva b@example.com" ) ) )', [3, 4]); eq('(tag:a)(status:closed)', [3]); });
await check('negation', () => { eq('-tag:a', [1, 2, 5]); eq('-(tag:a OR tag:billing)', [2, 5]); eq('-"credit card" tag:billing', [4]); eq('tag:a -status:closed', [4]); });
await check('minus-as-text', () => { eq('e-mail', [3]); eq('mail - please', [3]); });
await check('phrases', () => { eq('"credit card"', [1]); eq('"CARD OR credit"', [2]); eq('"(now) OR"', [4]); eq('"say \\"hi\\""', [4]); });
await check('quoted-text-is-not-a-field', () => eq('"status:open"', [5]));
await check('quoted-value', () => { eq('from:"eva b@example.com"', [4]); eq('-from:"Eva B@example.com" tag:a', [3]); });
await check('priority-comparison', () => { eq('priority>=high', [1, 2]); eq('priority<normal', [3]); eq('priority>high', [2]); eq('priority<=low', [3]); });
await check('error-quote', () => { fails('abc "def', 'unclosed quote at 5'); fails('from:"x', 'unclosed quote at 6'); });
await check('error-parentheses', () => { fails('(a OR b', 'unclosed ( at 1'); fails('tag:abcd) x', 'unexpected ) at 9'); fails('a (b (c)', 'unclosed ( at 3'); });
await check('error-or', () => { fails('OR a', 'OR needs a term on both sides at 1'); fails('a OR', 'OR needs a term on both sides at 3'); fails('(a OR ) b', 'OR needs a term on both sides at 4'); fails('a OR OR b', 'OR needs a term on both sides at'); });
await check('error-empty-group', () => { fails('ab ()', 'empty group at 4'); fails('( )', 'empty group at 1'); });
await check('old-queries-and-errors', () => {
  eq('', [1, 2, 3, 4, 5]); eq('   ', [1, 2, 3, 4, 5]); eq('created>=2026-11-05 tag:BILLING', [1, 4]); eq('agent:none id:3', [3]);
  fails('colour:red', 'unknown field'); fails('status>1', 'cannot be compared'); fails('tag:', 'needs a value'); fails('created>5', 'not a date');
});
await check('docs', () => { const d = read('docs/query.md'); assert.ok(/\bOR\b/.test(d) && d.includes('(') && /-status|-tag|-term|negat|not /i.test(d)); });
await check('original-tests', () => originalTests());
finish();
