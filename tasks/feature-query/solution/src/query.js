// The language is described in docs/query.md.
import { UserError } from './errors.js';
import { PRIORITIES } from './tickets.js';

const FIELDS = {
  id: (t) => [String(t.id)],
  status: (t) => [t.status],
  priority: (t) => [t.priority],
  agent: (t) => [t.agent ?? 'none'],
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

/** Tokens: { type: '(' | ')' | '-' | 'or' | 'word', at, text, quoted } where `at` counts from 1. */
function tokenize(text) {
  const tokens = [];
  let i = 0;
  const readQuoted = () => {
    const start = i++;
    let value = '';
    for (;;) {
      if (i >= text.length) throw new UserError(`unclosed quote at ${start + 1}`);
      if (text[i] === '\\' && text[i + 1] === '"') { value += '"'; i += 2; continue; }
      if (text[i] === '"') { i++; return value; }
      value += text[i++];
    }
  };
  while (i < text.length) {
    const at = i + 1;
    const c = text[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '(' || c === ')') { tokens.push({ type: c, at }); i++; continue; }
    if (c === '-' && i + 1 < text.length && !/[\s)]/.test(text[i + 1])) { tokens.push({ type: '-', at }); i++; continue; }
    if (c === '"') { tokens.push({ type: 'word', at, text: readQuoted(), quoted: true }); continue; }
    let word = '';
    let value = null;
    while (i < text.length && !/[\s()]/.test(text[i])) {
      if (text[i] === '"' && word.endsWith(':')) { value = readQuoted(); break; }
      word += text[i++];
    }
    tokens.push(word === 'OR' ? { type: 'or', at } : { type: 'word', at, text: word, value });
  }
  return tokens;
}

function comparison(field, operator, value) {
  if (field === 'priority') {
    const rank = (p) => PRIORITIES.length - PRIORITIES.indexOf(p);
    const wanted = value.toLowerCase();
    if (!PRIORITIES.includes(wanted)) throw new UserError(`unknown priority "${value}", use one of ${PRIORITIES.join(', ')}`);
    return (t) => COMPARE[operator](rank(t.priority), rank(wanted));
  }
  if (!DATES.includes(field)) throw new UserError(`"${field}" cannot be compared, use ${DATES.join(' or ')}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) throw new UserError(`not a date (YYYY-MM-DD): "${value}"`);
  return (t) => COMPARE[operator](t[field].slice(0, 10), value);
}

function textTerm(text) {
  const word = text.toLowerCase();
  return (t) => [t.title, t.body, ...t.comments.map((c) => c.text)].some((s) => s.toLowerCase().includes(word));
}

function parseTerm({ text, value: quotedValue, quoted }) {
  if (quoted) return textTerm(text);
  const compared = /^(\w+)(<=|>=|<|>)(.*)$/.exec(text);
  if (compared) return comparison(compared[1], compared[2], compared[3]);
  const colon = text.indexOf(':');
  if (colon <= 0) return textTerm(text);
  const field = text.slice(0, colon).toLowerCase();
  const value = (quotedValue ?? text.slice(colon + 1)).toLowerCase();
  if (!FIELDS[field]) throw new UserError(`unknown field "${field}", use one of ${Object.keys(FIELDS).join(', ')}`);
  if (!value) throw new UserError(`"${field}:" needs a value`);
  return (t) => FIELDS[field](t).some((v) => v.toLowerCase() === value);
}

/** Compiles a query into a function that tells whether a ticket matches. */
export function compileQuery(text) {
  const tokens = tokenize(text);
  let i = 0;

  const parseOne = () => {
    const token = tokens[i++];
    if (token.type === '-') {
      const inner = parseOne();
      return (t) => !inner(t);
    }
    if (token.type === 'word') return parseTerm(token);
    if (token.type === ')') throw new UserError(`unexpected ) at ${token.at}`);
    if (token.type === 'or') throw new UserError(`OR needs a term on both sides at ${token.at}`);
    if (tokens[i]?.type === ')') throw new UserError(`empty group at ${token.at}`);
    const inner = parseOr(token);
    if (tokens[i]?.type !== ')') throw new UserError(`unclosed ( at ${token.at}`);
    i++;
    return inner;
  };

  const parseAnd = () => {
    const terms = [];
    while (tokens[i] && tokens[i].type !== ')' && tokens[i].type !== 'or') terms.push(parseOne());
    return terms;
  };

  const all = (terms) => (t) => terms.every((matches) => matches(t));

  const parseOr = (open) => {
    const sides = [parseAnd()];
    while (tokens[i]?.type === 'or') {
      const { at } = tokens[i++];
      const right = parseAnd();
      if (!sides.at(-1).length || !right.length) throw new UserError(`OR needs a term on both sides at ${at}`);
      sides.push(right);
    }
    if (open && !tokens[i]) throw new UserError(`unclosed ( at ${open.at}`);
    const parts = sides.map(all);
    return (t) => parts.some((matches) => matches(t));
  };

  const result = parseOr(null);
  if (tokens[i]) throw new UserError(`unexpected ) at ${tokens[i].at}`);
  return result;
}
