import { addBusinessMinutes, businessMinutesBetween } from './calendar.js';
import { findCustomer } from './customers.js';

export const RESPONSE_MINUTES = { urgent: 60, high: 240, normal: 480, low: 1440 };

/** Business minutes the ticket has spent waiting for the customer. A wait that is not over counts up to `now`. */
export function waitedMinutes(ticket, calendar, now) {
  let since = null;
  let total = 0;
  for (const event of ticket.history) {
    if (event.field !== 'status') continue;
    if (event.to === 'waiting') since = new Date(event.at);
    else if (since) {
      total += businessMinutesBetween(since, new Date(event.at), calendar);
      since = null;
    }
  }
  if (since) total += businessMinutesBetween(since, now, calendar);
  return total;
}

/** vip gets half of the time, free twice as much. */
export const PLAN_FACTOR = { free: 2, pro: 1, vip: 0.5 };

/** The plan decides the deadline; somebody we do not know counts as pro. Looked up on every call, so a changed plan applies at once. */
export function ticketPlan(desk, ticket) {
  return findCustomer(desk, ticket.from)?.plan ?? 'pro';
}

export function dueAt(ticket, calendar, now, plan = 'pro') {
  const minutes = RESPONSE_MINUTES[ticket.priority] * (PLAN_FACTOR[plan] ?? 1) + waitedMinutes(ticket, calendar, now);
  return addBusinessMinutes(new Date(ticket.created), minutes, calendar);
}

/** none: answered or closed; late; soon: less than an hour of business time left; ok */
export function slaState(ticket, calendar, now, plan = 'pro') {
  if (ticket.answered || ticket.status === 'closed') return 'none';
  const due = dueAt(ticket, calendar, now, plan);
  if (now > due) return 'late';
  return businessMinutesBetween(now, due, calendar) < 60 ? 'soon' : 'ok';
}
