import fs from 'node:fs';
import { emptyDesk } from './desk.js';
import { UserError } from './errors.js';

/** Version 1 called the assignee of a ticket "agent". */
function fromVersion1(data) {
  const tickets = data.tickets.map(({ agent, history, ...ticket }) => ({
    ...ticket,
    assignee: agent,
    history: history.map((h) => (h.field === 'agent' ? { ...h, field: 'assignee' } : h)),
  }));
  return { ...data, version: 2, tickets };
}

export function load(file) {
  if (!fs.existsSync(file)) return emptyDesk();
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new UserError(`${file} is not a ticketbox file`);
  }
  if (data.version === 1) return fromVersion1(data);
  if (data.version !== 2) throw new UserError(`${file} has version ${data.version}, this program reads versions 1 and 2`);
  return data;
}

export function save(file, desk) {
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(desk, null, 1));
  fs.renameSync(temp, file);
}
