import { sameAddress } from './customers.js';
import { UserError } from './errors.js';

export const STATUSES = ['open', 'waiting', 'closed'];
export const PRIORITIES = ['urgent', 'high', 'normal', 'low'];

const EDITABLE = ['status', 'priority', 'agent', 'title'];

export function createTicket({ id, title, body = '', from = '', priority = 'normal', tags = [], agent = null, follows = null }, now) {
  if (!title.trim()) throw new UserError('a ticket needs a title');
  checkPriority(priority);
  const at = now.toISOString();
  const ticket = { id, title: title.trim(), body, from, priority, status: 'open', agent, tags: normalizeTags(tags), created: at, updated: at, answered: null, comments: [], history: [] };
  if (follows !== null) ticket.follows = follows; // the closed ticket this one continues
  return ticket;
}

export function normalizeTags(tags) {
  return [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))].sort();
}

function checkPriority(priority) {
  if (!PRIORITIES.includes(priority)) throw new UserError(`unknown priority "${priority}", use one of ${PRIORITIES.join(', ')}`);
}

/** Every change goes through here, so that the history is complete. */
export function changeTicket(ticket, field, value, now, by = 'system') {
  if (!EDITABLE.includes(field)) throw new UserError(`"${field}" cannot be changed`);
  if (field === 'priority') checkPriority(value);
  if (field === 'status' && !STATUSES.includes(value)) throw new UserError(`unknown status "${value}", use one of ${STATUSES.join(', ')}`);
  if (ticket[field] === value) return false;
  ticket.history.push({ at: now.toISOString(), by, field, from: ticket[field], to: value });
  ticket[field] = value;
  ticket.updated = now.toISOString();
  return true;
}

export function addComment(ticket, { by, text, internal = false }, now) {
  if (!text.trim()) throw new UserError('a comment needs a text');
  if (ticket.status === 'closed') throw new UserError(`ticket ${ticket.id} is closed`);
  const at = now.toISOString();
  ticket.comments.push({ at, by, text: text.trim(), internal });
  ticket.updated = at;
  const fromCustomer = sameAddress(by, ticket.from);
  if (!fromCustomer && !internal && !ticket.answered) ticket.answered = at;
  if (fromCustomer && ticket.status === 'waiting') changeTicket(ticket, 'status', 'open', now, by);
}
