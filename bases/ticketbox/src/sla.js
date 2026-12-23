import { addBusinessMinutes, businessMinutesBetween } from './calendar.js';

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

export function dueAt(ticket, calendar, now) {
  const minutes = RESPONSE_MINUTES[ticket.priority] + waitedMinutes(ticket, calendar, now);
  return addBusinessMinutes(new Date(ticket.created), minutes, calendar);
}

/** none: answered or closed; late; soon: less than an hour of business time left; ok */
export function slaState(ticket, calendar, now) {
  if (ticket.answered || ticket.status === 'closed') return 'none';
  const due = dueAt(ticket, calendar, now);
  if (now > due) return 'late';
  return businessMinutesBetween(now, due, calendar) < 60 ? 'soon' : 'ok';
}
