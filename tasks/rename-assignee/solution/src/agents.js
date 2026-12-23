import { UserError } from './errors.js';

export function addAgent(desk, name, skills = []) {
  if (!/^[a-z][a-z0-9_-]*$/.test(name)) throw new UserError(`not a valid agent name: "${name}"`);
  if (name === 'none') throw new UserError('"none" is reserved for tickets without an agent');
  if (desk.agents.some((a) => a.name === name)) throw new UserError(`agent exists already: ${name}`);
  const agent = { name, skills: skills.map((s) => s.trim().toLowerCase()).filter(Boolean), away: false };
  desk.agents.push(agent);
  return agent;
}

export function getAgent(desk, name) {
  const agent = desk.agents.find((a) => a.name === name);
  if (!agent) throw new UserError(`no such agent: ${name}`);
  return agent;
}

export const openLoad = (desk, name) => desk.tickets.filter((t) => t.assignee === name && t.status !== 'closed').length;

/** The present agent with the most matching skills; then the one with the fewest open tickets; then by name. */
export function pickAgent(desk, ticket) {
  const present = desk.agents.filter((a) => !a.away);
  const ranked = present
    .map((agent) => ({ agent, match: agent.skills.filter((s) => ticket.tags.includes(s)).length, load: openLoad(desk, agent.name) }))
    .sort((a, b) => b.match - a.match || a.load - b.load || a.agent.name.localeCompare(b.agent.name));
  return ranked[0]?.agent.name ?? null;
}
