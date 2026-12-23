const quote = (value) => {
  const text = value == null ? '' : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export function toCsv(head, rows) {
  return [head, ...rows].map((r) => r.map(quote).join(',')).join('\r\n') + '\r\n';
}

export const EXPORT_COLUMNS = ['id', 'title', 'status', 'priority', 'assignee', 'from', 'tags', 'created', 'answered'];

export function ticketsToCsv(tickets) {
  return toCsv(EXPORT_COLUMNS, tickets.map((t) => EXPORT_COLUMNS.map((c) => (c === 'tags' ? t.tags.join(' ') : t[c]))));
}
