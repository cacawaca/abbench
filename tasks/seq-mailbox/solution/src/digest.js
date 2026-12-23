import { publicName } from './customers.js';
import { dueList } from './desk.js';
import { shortTime } from './format.js';

// The text is for a screen that visitors can read: the customer is shown by publicName, never by address.
// Whitespace inside a value is made a single space, so that a ticket stays on one line.
const oneLine = (text) => String(text).replace(/\s+/g, ' ').trim();

/** One line per unanswered ticket that is late or soon, in the order of the due list. */
export function digest(desk, now) {
  const lines = dueList(desk, now)
    .filter(({ state }) => state === 'late' || state === 'soon')
    .map(({ ticket, state, due }) => {
      const who = [ticket.agent ?? 'nobody'];
      const customer = oneLine(publicName(desk, ticket.from));
      if (customer) who.push(`from ${customer}`);
      return `${state}  ${shortTime(due)}  #${ticket.id}  ${oneLine(ticket.title)}  (${oneLine(who.join(', '))})`;
    });
  return lines.length ? lines.join('\n') : 'All good.';
}
