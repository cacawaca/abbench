import { parseArgs } from 'node:util';
import { ticketsToCsv } from './csv.js';
import { addAgent, addCustomer, assign, dueList, findTickets, getTicket, mergeTickets, openTicket, reply, setAway, setBack } from './desk.js';
import { digest } from './digest.js';
import { UserError } from './errors.js';
import { shortTime, table, ticketRow, ticketText } from './format.js';
import { sendReminders, takeOutbox } from './mail.js';
import { agentStats, countBy } from './stats.js';
import { load, save } from './store.js';
import { changeTicket } from './tickets.js';

const HELP = `ticketbox [--db file] <command>

  new <title> [--body text] [--from address] [--priority p] [--tags a,b] [--agent name]
  list [query]                 show <id>
  reply <id> <text> --by name [--internal]
  set <id> <status|priority|title> <value>
  assign <id> <agent|none>
  merge <keep> <other> [--by name]   the other ticket goes into the kept one and is closed
  due                          unanswered tickets by deadline
  agent add <name> [--skills a,b]   agent away <name>   agent back <name>   agent list
  customer add <address> [--name n] [--plan free|pro|vip]   customer list
  stats                        export [query]
  digest                       late and soon tickets for the reception screen (no addresses)
  remind                       queue a reminder for tickets waiting 3 business days (once per waiting period)
  outbox                       print the queued messages as JSON, one per line, and empty the outbox`;

const OPTIONS = {
  db: { type: 'string', default: 'tickets.json' }, now: { type: 'string' }, body: { type: 'string' }, from: { type: 'string' },
  priority: { type: 'string' }, tags: { type: 'string' }, agent: { type: 'string' }, by: { type: 'string' }, skills: { type: 'string' },
  name: { type: 'string' }, plan: { type: 'string' }, internal: { type: 'boolean' }, help: { type: 'boolean' },
};

const list = (text) => (text ? text.split(',') : []);
const need = (value, what) => {
  if (value === undefined) throw new UserError(`missing: ${what}`);
  return value;
};

const agentCommands = {
  add: (desk, [name], o) => `added ${addAgent(desk, need(name, 'agent name'), list(o.skills)).name}`,
  away: (desk, [name], o, now) => `${need(name, 'agent name')} is away, ${setAway(desk, name, now).length} tickets moved`,
  back: (desk, [name]) => { setBack(desk, need(name, 'agent name')); return `${name} is back`; },
  list: (desk) => table(['agent', 'skills', 'away'], desk.agents.map((a) => [a.name, a.skills.join(', '), a.away ? 'yes' : 'no'])),
};

const customerCommands = {
  add: (desk, [address], o) => `added ${addCustomer(desk, { address: need(address, 'address'), name: o.name, plan: o.plan }).address}`,
  list: (desk) => table(['address', 'name', 'plan'], desk.customers.map((c) => [c.address, c.name, c.plan])),
};

const commands = {
  new: (desk, [title], o, now) => {
    const t = openTicket(desk, { title: need(title, 'title'), body: o.body, from: o.from, priority: o.priority, tags: list(o.tags), agent: o.agent ?? null }, now);
    return `#${t.id} opened, agent: ${t.agent ?? 'none'}`;
  },
  list: (desk, words) => table(['id', 'priority', 'status', 'agent', 'created', 'title'], findTickets(desk, words.join(' ')).map(ticketRow)),
  show: (desk, [id]) => ticketText(getTicket(desk, need(id, 'ticket id'))),
  reply: (desk, [id, text], o, now) => {
    reply(desk, need(id, 'ticket id'), { by: need(o.by, '--by'), text: need(text, 'text'), internal: o.internal }, now);
    return `#${id} answered`;
  },
  set: (desk, [id, field, value], o, now) => {
    if (field === 'agent') throw new UserError('use "assign" to change the agent');
    changeTicket(getTicket(desk, need(id, 'ticket id')), need(field, 'field'), need(value, 'value'), now, o.by);
    return `#${id} ${field}: ${value}`;
  },
  assign: (desk, [id, name], o, now) => `#${id} agent: ${assign(desk, need(id, 'ticket id'), need(name, 'agent') === 'none' ? null : name, now, o.by).agent ?? 'none'}`,
  merge: (desk, [keep, other], o, now) => {
    const kept = mergeTickets(desk, need(keep, 'ticket to keep'), need(other, 'ticket to merge'), now, o.by);
    return `#${Number(other)} merged into #${kept.id}`;
  },
  due: (desk, _, o, now) => table(['id', 'due', 'state', 'agent', 'title'], dueList(desk, now).map(({ ticket: t, due, state }) => [`#${t.id}`, shortTime(due), state, t.agent, t.title])),
  agent: (desk, [action, ...rest], o, now) => {
    if (!agentCommands[action]) throw new UserError(`unknown agent command: ${action}`);
    return agentCommands[action](desk, rest, o, now);
  },
  customer: (desk, [action, ...rest], o) => {
    if (!customerCommands[action]) throw new UserError(`unknown customer command: ${action}`);
    return customerCommands[action](desk, rest, o);
  },
  stats: (desk, _, o, now) => [
    table(['agent', 'open', 'answered', 'in time', 'median min'], agentStats(desk, now).map((s) => [s.agent, s.open, s.answered, s.inTime == null ? null : `${Math.round(s.inTime * 100)}%`, s.medianMinutes])),
    '', table(['tag', 'tickets'], countBy(desk.tickets, (t) => t.tags)),
  ].join('\n'),
  export: (desk, words) => ticketsToCsv(findTickets(desk, words.join(' '))).trimEnd(),
  digest: (desk, _, o, now) => digest(desk, now),
  remind: (desk, _, o, now) => {
    const n = sendReminders(desk, now).length;
    return `${n} ${n === 1 ? 'reminder' : 'reminders'}`;
  },
  outbox: (desk) => takeOutbox(desk).map((m) => JSON.stringify(m)).join('\n'),
};

const READ_ONLY = new Set(['list', 'show', 'due', 'stats', 'export', 'digest']);

export function main(argv, print = console.log, printError = console.error) {
  try {
    const { values, positionals: [name, ...rest] } = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
    if (values.help || !name) { print(HELP); return 0; }
    if (!commands[name]) throw new UserError(`unknown command: ${name}`);
    const desk = load(values.db);
    const output = commands[name](desk, rest, values, values.now ? new Date(values.now) : new Date());
    if (output !== '') print(output); // an empty outbox prints nothing, not an empty line
    if (!READ_ONLY.has(name)) save(values.db, desk);
    return 0;
  } catch (error) {
    if (!(error instanceof UserError) && !error.code?.startsWith('ERR_PARSE_ARGS')) throw error;
    printError(`error: ${error.message}`);
    return 1;
  }
}
