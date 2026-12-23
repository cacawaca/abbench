// Use cases. The CLI calls these and prints the result; nothing here prints.
import { addAgent, getAgent, pickAgent } from './agents.js';
import { DEFAULT_CALENDAR } from './calendar.js';
import { addCustomer, findCustomer, normalizeAddress, sameAddress } from './customers.js';
import { UserError } from './errors.js';
import { compileQuery } from './query.js';
import { dueAt, slaState, ticketPlan } from './sla.js';
import { PRIORITIES, addComment, changeTicket, createTicket, normalizeTags } from './tickets.js';

export const emptyDesk = () => ({ version: 1, nextId: 1, calendar: { ...DEFAULT_CALENDAR, holidays: [] }, agents: [], customers: [], outbox: [], tickets: [] });

export function getTicket(desk, id) {
  const ticket = desk.tickets.find((t) => t.id === Number(id));
  if (!ticket) throw new UserError(`no such ticket: ${id}`);
  return ticket;
}

export function openTicket(desk, fields, now) {
  const ticket = createTicket({ ...fields, id: desk.nextId }, now);
  if (ticket.agent) getAgent(desk, ticket.agent);
  else ticket.agent = pickAgent(desk, ticket);
  desk.nextId += 1;
  desk.tickets.push(ticket);
  return ticket;
}

export function assign(desk, id, name, now, by) {
  const ticket = getTicket(desk, id);
  if (name !== null && getAgent(desk, name).away) throw new UserError(`agent ${name} is away`);
  changeTicket(ticket, 'agent', name, now, by);
  return ticket;
}

/** Marks an agent as away and hands their open tickets to the others. Returns the moved tickets. */
export function setAway(desk, name, now) {
  getAgent(desk, name).away = true;
  const moved = desk.tickets.filter((t) => t.agent === name && t.status !== 'closed');
  for (const ticket of moved) changeTicket(ticket, 'agent', pickAgent(desk, ticket), now);
  return moved;
}

export function setBack(desk, name) {
  getAgent(desk, name).away = false;
}

/** The ticket a merged ticket went into, over several merges. A ticket that was not merged is its own result. */
export function resolveMerged(desk, ticket) {
  const seen = new Set();
  let current = ticket;
  while (current.mergedInto != null && !seen.has(current.id)) {
    seen.add(current.id);
    current = getTicket(desk, current.mergedInto);
  }
  return current;
}

const time = (iso) => new Date(iso).getTime();

/**
 * Two tickets of the same customer about the same thing: `otherId` goes into `keepId` and is closed.
 * Everything is checked before anything is changed. Returns the kept ticket.
 */
export function mergeTickets(desk, keepId, otherId, now, by) {
  const keep = getTicket(desk, keepId);
  const other = getTicket(desk, otherId);
  if (keep === other) throw new UserError(`cannot merge ticket ${keep.id} with itself`);
  for (const t of [keep, other]) {
    if (t.mergedInto != null) throw new UserError(`ticket ${t.id} was merged into #${t.mergedInto} already`);
  }
  // Without a sender we cannot know that it is the same customer.
  if (!normalizeAddress(keep.from) || !sameAddress(keep.from, other.from)) {
    throw new UserError(`tickets ${keep.id} and ${other.id} are not from the same customer`);
  }

  const moved = other.comments.slice();
  if (other.body.trim()) moved.unshift({ at: other.created, by: other.from, text: other.body.trim(), internal: false });
  const comments = [...keep.comments, ...moved];
  // Array.prototype.sort is stable: comments with the same time keep their order.
  keep.comments = comments.sort((a, b) => time(a.at) - time(b.at));
  keep.tags = normalizeTags([...keep.tags, ...other.tags]);
  const answered = [keep.answered, other.answered].filter(Boolean);
  if (answered.length) keep.answered = answered.reduce((a, b) => (time(b) < time(a) ? b : a));
  if (keep.status === 'closed' && other.status !== 'closed') changeTicket(keep, 'status', 'open', now, by); // the work is not over
  keep.updated = now.toISOString();

  other.comments = [];
  other.mergedInto = keep.id; // only merged tickets have this field
  changeTicket(other, 'status', 'closed', now, by);
  return keep;
}

export function reply(desk, id, comment, now) {
  const ticket = getTicket(desk, id);
  addComment(ticket, comment, now);
  return ticket;
}

const byUrgency = (a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || a.created.localeCompare(b.created) || a.id - b.id;

export function findTickets(desk, query) {
  return desk.tickets.filter(compileQuery(query)).sort(byUrgency);
}

/** Unanswered tickets with their deadline, the most pressing first. */
export function dueList(desk, now) {
  return desk.tickets
    .map((ticket) => {
      const plan = ticketPlan(desk, ticket);
      return { ticket, state: slaState(ticket, desk.calendar, now, plan), due: dueAt(ticket, desk.calendar, now, plan) };
    })
    .filter((row) => row.state !== 'none')
    .sort((a, b) => a.due - b.due || a.ticket.id - b.ticket.id);
}

export { addAgent, addCustomer, findCustomer };
