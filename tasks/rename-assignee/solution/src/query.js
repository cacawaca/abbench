// The language is described in docs/query.md.
import { UserError } from './errors.js';

const FIELDS = {
  id: (t) => [String(t.id)],
  status: (t) => [t.status],
  priority: (t) => [t.priority],
  assignee: (t) => [t.assignee ?? 'none'],
  agent: (t) => [t.assignee ?? 'none'], // old name, kept for saved queries
  from: (t) => [t.from],
  tag: (t) => t.tags,
};

const DATES = ['created', 'updated'];

const COMPARE = {
  '<': (a, b) => a < b,
  '<=': (a, b) => a <= b,
  '>': (a, b) => a > b,
  '>=': (a, b) => a >= b,
};

function parseTerm(text) {
  const date = /^(\w+)(<=|>=|<|>)(.*)$/.exec(text);
  if (date) {
    const [, field, operator, value] = date;
    if (!DATES.includes(field)) throw new UserError(`"${field}" cannot be compared, use ${DATES.join(' or ')}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) throw new UserError(`not a date (YYYY-MM-DD): "${value}"`);
    return (t) => COMPARE[operator](t[field].slice(0, 10), value);
  }
  const colon = text.indexOf(':');
  if (colon > 0) {
    const field = text.slice(0, colon).toLowerCase();
    const value = text.slice(colon + 1).toLowerCase();
    if (!FIELDS[field]) throw new UserError(`unknown field "${field}", use one of ${Object.keys(FIELDS).join(', ')}`);
    if (!value) throw new UserError(`"${field}:" needs a value`);
    return (t) => FIELDS[field](t).some((v) => v.toLowerCase() === value);
  }
  const word = text.toLowerCase();
  return (t) => [t.title, t.body, ...t.comments.map((c) => c.text)].some((s) => s.toLowerCase().includes(word));
}

/** Compiles a query into a function that tells whether a ticket matches. */
export function compileQuery(text) {
  const terms = text.split(/\s+/).filter(Boolean).map(parseTerm);
  return (ticket) => terms.every((matches) => matches(ticket));
}
