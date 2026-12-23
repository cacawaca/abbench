import test from 'node:test';
import assert from 'node:assert/strict';
import { addAgent, assign, dueList, emptyDesk, findTickets, openTicket, reply, setAway } from '../src/desk.js';
import { changeTicket } from '../src/tickets.js';
import { agentStats } from '../src/stats.js';
import { ticketsToCsv } from '../src/csv.js';

const at = (s) => new Date(`${s}:00Z`);
const NOW = at('2026-11-05T10:00');

function desk() {
  const d = emptyDesk();
  addAgent(d, 'ann', ['billing']);
  addAgent(d, 'bob', ['network']);
  return d;
}

test('a ticket goes to the agent with the matching skill, then to the least busy one', () => {
  const d = desk();
  assert.equal(openTicket(d, { title: 'Wifi', tags: ['network'] }, NOW).agent, 'bob');
  assert.equal(openTicket(d, { title: 'Hello' }, NOW).agent, 'ann');
  assert.equal(openTicket(d, { title: 'Invoice', tags: ['Billing '] }, NOW).agent, 'ann');
});

test('an agent who leaves hands over the open tickets', () => {
  const d = desk();
  const t = openTicket(d, { title: 'Wifi', tags: ['network'] }, NOW);
  assert.equal(setAway(d, 'bob', NOW).length, 1);
  assert.equal(t.agent, 'ann');
  assert.throws(() => assign(d, t.id, 'bob', NOW), /away/);
});

test('waiting for the customer stops the clock', () => {
  const d = desk();
  const t = openTicket(d, { title: 'Slow', priority: 'urgent', from: 'eva@example.com' }, NOW);
  changeTicket(t, 'status', 'waiting', at('2026-11-05T10:30'));
  reply(d, t.id, { by: 'eva@example.com', text: 'here you are' }, at('2026-11-05T12:30'));
  assert.equal(t.status, 'open');
  assert.deepEqual(dueList(d, at('2026-11-05T12:40'))[0].due, at('2026-11-05T13:00'));
});

test('queries', () => {
  const d = desk();
  openTicket(d, { title: 'Refund please', tags: ['billing'], priority: 'high' }, NOW);
  openTicket(d, { title: 'Wifi', body: 'no REFUND needed', tags: ['network'] }, at('2026-11-06T10:00'));
  const ids = (q) => findTickets(d, q).map((t) => t.id);
  assert.deepEqual(ids(''), [1, 2]);
  assert.deepEqual(ids('refund'), [1, 2]);
  assert.deepEqual(ids('refund tag:billing'), [1]);
  assert.deepEqual(ids('created>=2026-11-06'), [2]);
  assert.deepEqual(ids('agent:none'), []);
  assert.throws(() => ids('colour:red'), /unknown field/);
});

test('statistics and export', () => {
  const d = desk();
  const t = openTicket(d, { title: 'Say "hi"', tags: ['billing'] }, NOW);
  reply(d, t.id, { by: 'ann', text: 'hi' }, at('2026-11-05T10:20'));
  assert.deepEqual(agentStats(d, NOW)[0], { agent: 'ann', open: 1, answered: 1, inTime: 1, medianMinutes: 20 });
  assert.match(ticketsToCsv(d.tickets), /1,"Say ""hi""",open,normal,ann,,billing,/);
});
