import { businessMinutesBetween } from './calendar.js';
import { findCustomer, normalizeAddress, sameAddress } from './customers.js';
import { UserError } from './errors.js';
import { renderTemplate } from './templates.js';
import { addComment, changeTicket } from './tickets.js';
import { openTicket, resolveMerged } from './desk.js';

/** A closed ticket takes the customer's answer again up to this long after it was closed (inclusive). */
export const REOPEN_MS = 14 * 24 * 60 * 60 * 1000;

const NO_SUBJECT = '(no subject)';
const TICKET_MARK = /\[#(\d+)\]/;

/** A new ticket from a mail: the sender gets the "received" message. */
function openAndConfirm(desk, fields, now) {
  const ticket = openTicket(desk, fields, now);
  queueTemplate(desk, 'received', ticket, now);
  return ticket;
}

/** When the ticket was closed the last time. */
function closedAt(ticket) {
  const event = ticket.history.findLast((h) => h.field === 'status' && h.to === 'closed');
  return new Date(event ? event.at : ticket.updated);
}

/**
 * Puts an automatic message built from a template into the outbox. Every automatic message goes through
 * here, because of the rule that vip customers never get one: a person writes to them.
 * Nothing is queued for a vip customer or for a ticket without a sender. Returns the message or null.
 */
export function queueTemplate(desk, templateName, ticket, now) {
  const to = normalizeAddress(ticket.from);
  if (!to) return null;
  const customer = findCustomer(desk, to);
  if (customer?.plan === 'vip') return null;
  const name = customer?.name || 'customer';
  const { subject, text } = renderTemplate(templateName, { id: ticket.id, title: ticket.title, name });
  const message = { to, subject, text, at: now.toISOString() };
  desk.outbox.push(message);
  return message;
}

/** 3 business days with the default calendar (3 x 9 hours). A fixed number of minutes, whatever the calendar says. */
export const REMINDER_MINUTES = 1620;

/** The waiting period the ticket is in: where it started (index of the history entry) and when. Null if it is not waiting. */
function waitingPeriod(ticket) {
  if (ticket.status !== 'waiting') return null;
  const index = ticket.history.findLastIndex((h) => h.field === 'status' && h.to === 'waiting');
  return { index, since: new Date(index >= 0 ? ticket.history[index].at : ticket.updated) }; // fallback: file edited by hand
}

/**
 * Queues the "reminder" message for every ticket that has been waiting for the customer for at least
 * REMINDER_MINUTES business minutes without a break. A waiting period gets one reminder; a ticket that is
 * opened and set to waiting again starts a new period. Tickets without a sender, and vip customers
 * (see queueTemplate), get nothing. Returns the numbers of the tickets that got a reminder, ascending.
 */
export function sendReminders(desk, now) {
  const reminded = [];
  for (const ticket of desk.tickets) {
    const period = waitingPeriod(ticket);
    if (!period || ticket.reminded?.period === period.index) continue;
    if (businessMinutesBetween(period.since, now, desk.calendar) < REMINDER_MINUTES) continue;
    if (!queueTemplate(desk, 'reminder', ticket, now)) continue;
    ticket.reminded = { period: period.index, at: now.toISOString() }; // only tickets with a reminder have this field
    reminded.push(ticket.id);
  }
  return reminded.sort((a, b) => a - b);
}

/** Returns all queued messages and empties the outbox. */
export function takeOutbox(desk) {
  return desk.outbox.splice(0);
}

/**
 * A mail either continues the ticket named in its subject ("[#12]") or opens a new one. Returns the ticket.
 * Only the sender of a ticket may continue it. A ticket closed for more than 14 days is not reopened:
 * the mail opens a new ticket that says which one it `follows`.
 */
export function receiveMail(desk, { from, subject = '', text = '' }, now) {
  const mark = TICKET_MARK.exec(subject);
  const named = mark && desk.tickets.find((t) => t.id === Number(mark[1]));
  const ticket = named && resolveMerged(desk, named); // a merged ticket: the mail belongs to the one it went into

  if (!ticket || !normalizeAddress(from) || !sameAddress(from, ticket.from)) {
    return openAndConfirm(desk, { title: subject.trim() || NO_SUBJECT, body: text, from }, now);
  }

  if (ticket.status === 'closed' && now - closedAt(ticket) > REOPEN_MS) {
    const title = subject.replace(TICKET_MARK, '').replace(/\s+/g, ' ').trim() || NO_SUBJECT;
    return openAndConfirm(desk, { title, body: text, from, follows: ticket.id }, now);
  }

  if (!text.trim()) throw new UserError('a comment needs a text');
  if (ticket.status === 'closed') changeTicket(ticket, 'status', 'open', now, from);
  addComment(ticket, { by: from, text }, now);
  return ticket;
}
