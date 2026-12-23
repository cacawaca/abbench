import { businessMinutesBetween } from './calendar.js';
import { dueAt, ticketPlan } from './sla.js';

export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Per agent: open tickets, answered tickets, share answered in time, median business minutes to the first answer. */
export function agentStats(desk, now) {
  return desk.agents.map(({ name }) => {
    const own = desk.tickets.filter((t) => t.agent === name);
    const answered = own.filter((t) => t.answered);
    const inTime = answered.filter((t) => new Date(t.answered) <= dueAt(t, desk.calendar, new Date(t.answered), ticketPlan(desk, t)));
    return {
      agent: name,
      open: own.filter((t) => t.status !== 'closed').length,
      answered: answered.length,
      inTime: answered.length ? inTime.length / answered.length : null,
      medianMinutes: median(answered.map((t) => businessMinutesBetween(new Date(t.created), new Date(t.answered), desk.calendar))),
    };
  });
}

export function countBy(tickets, pick) {
  const counts = new Map();
  for (const t of tickets) for (const key of [pick(t)].flat()) counts.set(key, (counts.get(key) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
}
