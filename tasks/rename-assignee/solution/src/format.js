export function table(head, rows) {
  const cells = [head, ...rows].map((r) => r.map((c) => (c == null ? '-' : String(c))));
  const widths = head.map((_, i) => Math.max(...cells.map((r) => r[i].length)));
  return cells.map((r) => r.map((c, i) => c.padEnd(widths[i])).join('  ').trimEnd()).join('\n');
}

export const shortTime = (iso) => (iso instanceof Date ? iso.toISOString() : iso).slice(0, 16).replace('T', ' ');

export function ticketRow(t) {
  return [`#${t.id}`, t.priority, t.status, t.assignee, shortTime(t.created), t.title];
}

export function ticketText(t) {
  const lines = [`#${t.id} ${t.title}`, `${t.status}, ${t.priority}, assignee: ${t.assignee ?? 'none'}, from: ${t.from || '-'}`];
  if (t.tags.length) lines.push(`tags: ${t.tags.join(', ')}`);
  if (t.body) lines.push('', t.body);
  for (const c of t.comments) lines.push('', `${shortTime(c.at)} ${c.by}${c.internal ? ' (internal)' : ''}:`, c.text);
  return lines.join('\n');
}
