// Use cases. The CLI calls these and prints the result; nothing here prints.
import { addAgent, getAgent, pickAgent } from './agents.js';
import { DEFAULT_CALENDAR } from './calendar.js';
import { UserError } from './errors.js';
import { compileQuery } from './query.js';
import { dueAt, slaState } from './sla.js';
import { PRIORITIES, addComment, changeTicket, createTicket } from './tickets.js';

export const emptyDesk = () => ({ version: 2, nextId: 1, calendar: { ...DEFAULT_CALENDAR, holidays: [] }, agents: [], tickets: [] });

export function getTicket(desk, id) {
  const ticket = desk.tickets.find((t) => t.id === Number(id));
  if (!ticket) throw new UserError(`no such ticket: ${id}`);
  return ticket;
}

export function openTicket(desk, fields, now) {
  const ticket = createTicket({ ...fields, id: desk.nextId }, now);
  if (ticket.assignee) getAgent(desk, ticket.assignee);
  else ticket.assignee = pickAgent(desk, ticket);
  desk.nextId += 1;
  desk.tickets.push(ticket);
  return ticket;
}

export function assign(desk, id, name, now, by) {
  const ticket = getTicket(desk, id);
  if (name !== null && getAgent(desk, name).away) throw new UserError(`agent ${name} is away`);
  changeTicket(ticket, 'assignee', name, now, by);
  return ticket;
}

/** Marks an agent as away and hands their open tickets to the others. Returns the moved tickets. */
export function setAway(desk, name, now) {
  getAgent(desk, name).away = true;
  const moved = desk.tickets.filter((t) => t.assignee === name && t.status !== 'closed');
  for (const ticket of moved) changeTicket(ticket, 'assignee', pickAgent(desk, ticket), now);
  return moved;
}

export function setBack(desk, name) {
  getAgent(desk, name).away = false;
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
    .map((ticket) => ({ ticket, state: slaState(ticket, desk.calendar, now), due: dueAt(ticket, desk.calendar, now) }))
    .filter((row) => row.state !== 'none')
    .sort((a, b) => a.due - b.due || a.ticket.id - b.ticket.id);
}

export { addAgent };
