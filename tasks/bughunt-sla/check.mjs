import assert from 'node:assert/strict';
import { check, finish, load, originalTests } from '../../checklib/checklib.mjs';

const at = (s) => new Date(`${s}:00Z`);
const { addBusinessMinutes, businessMinutesBetween } = await load('src/calendar.js');
const { emptyDesk, addAgent, openTicket, dueList, reply } = await load('src/desk.js');
const { changeTicket } = await load('src/tickets.js');
const { agentStats } = await load('src/stats.js');

const desk = (holidays = []) => { const d = emptyDesk(); d.calendar.holidays = holidays; addAgent(d, 'ann'); return d; };

/** Minute by minute: slow, but obviously right. */
function slowBetween(from, to, holidays) {
  let n = 0;
  for (let t = from.getTime(); t < to; t += 60_000) {
    const d = new Date(t);
    const m = d.getUTCHours() * 60 + d.getUTCMinutes();
    if (d.getUTCDay() % 6 && !holidays.includes(d.toISOString().slice(0, 10)) && m >= 540 && m < 1080) n++;
  }
  return n;
}

await check('waiting-overnight', () => {
  const d = desk();
  const t = openTicket(d, { title: 'x', from: 'eva@example.com' }, at('2026-11-05T16:00'));
  changeTicket(t, 'status', 'waiting', at('2026-11-05T17:00'));
  reply(d, t.id, { by: 'eva@example.com', text: 'here' }, at('2026-11-06T10:00'));
  assert.deepEqual(dueList(d, at('2026-11-06T10:05'))[0].due, at('2026-11-06T17:00'));
});
await check('deadline-at-closing-time', () => {
  const d = desk();
  openTicket(d, { title: 'x', priority: 'high' }, at('2026-11-05T14:00'));
  assert.deepEqual(dueList(d, at('2026-11-05T14:01'))[0].due, at('2026-11-05T18:00'));
});
await check('median-next-day', () => {
  const d = desk();
  const t = openTicket(d, { title: 'x' }, at('2026-11-05T17:00'));
  reply(d, t.id, { by: 'ann', text: 'hi' }, at('2026-11-06T09:30'));
  assert.equal(agentStats(d, at('2026-11-06T10:00'))[0].medianMinutes, 90);
});
await check('between-agrees-with-counting', () => {
  let seed = 11;
  const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const holidays = ['2026-11-03', '2026-11-13'];
  for (let i = 0; i < 150; i++) {
    const from = new Date(at('2026-11-01T00:00').getTime() + random(9 * 1440) * 60_000);
    const to = new Date(from.getTime() + random(6 * 1440) * 60_000);
    assert.equal(businessMinutesBetween(from, to, { open: '09:00', close: '18:00', holidays }), slowBetween(from, to, holidays), `${from.toISOString()} to ${to.toISOString()}`);
  }
});
await check('add-over-weekend-and-holiday', () => {
  const cal = { open: '09:00', close: '18:00', holidays: ['2026-11-09'] };
  assert.deepEqual(addBusinessMinutes(at('2026-11-06T17:30'), 60, cal), at('2026-11-10T09:30'));
  assert.deepEqual(addBusinessMinutes(at('2026-11-07T12:00'), 540, cal), at('2026-11-10T18:00'));
});
await check('original-tests', () => originalTests());
finish();
