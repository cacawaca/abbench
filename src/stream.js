import path from 'node:path';
import { addTokens, emptyTokens, promptSize, costOf } from './price.js';

const EDIT_TOOLS = new Set(['Edit', 'Write', 'NotebookEdit']);

function parseLines(text) {
  const events = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { events.push(JSON.parse(line)); } catch { /* a line cut by a kill */ }
  }
  return events;
}

function requestTokens(usage) {
  const detail = usage.cache_creation;
  const written = usage.cache_creation_input_tokens ?? 0;
  const write1h = detail?.ephemeral_1h_input_tokens ?? 0;
  return {
    input: usage.input_tokens ?? 0,
    write1h,
    write5m: detail ? detail.ephemeral_5m_input_tokens ?? 0 : written,
    read: usage.cache_read_input_tokens ?? 0,
    output: 0,
  };
}

function modelTokens(m) {
  const write1h = m.cacheCreationEphemeral1hInputTokens ?? 0;
  return {
    input: m.inputTokens ?? 0,
    write1h,
    write5m: m.cacheCreationEphemeral5mInputTokens ?? (m.cacheCreationInputTokens ?? 0) - write1h,
    read: m.cacheReadInputTokens ?? 0,
    output: m.outputTokens ?? 0,
    cost: m.costUSD ?? 0,
    thinking: m.thinkingTokens ?? 0,
  };
}

const TOTAL_FIELDS = ['input', 'write5m', 'write1h', 'read', 'output', 'cost', 'thinking'];

/**
 * `modelUsage` counts the whole conversation, earlier `claude -p` calls included, once a session is resumed.
 * What this call used is therefore the difference to the totals the resumed session already had.
 */
export function usageDelta(now, before = {}) {
  const total = Object.fromEntries(TOTAL_FIELDS.map((k) => [k, 0]));
  for (const [model, usage] of Object.entries(now)) {
    const a = modelTokens(usage);
    const b = before[model] ? modelTokens(before[model]) : null;
    for (const k of TOTAL_FIELDS) total[k] += a[k] - (b ? b[k] : 0);
  }
  return total;
}

function collectRequests(events) {
  const requests = new Map(); // one API response arrives as several events with the same id
  for (const e of events) {
    if (e.type !== 'assistant' || !e.message?.usage || e.message.model === '<synthetic>') continue;
    if (requests.has(e.message.id)) continue;
    requests.set(e.message.id, { model: e.message.model, sub: Boolean(e.parent_tool_use_id), ...requestTokens(e.message.usage) });
  }
  return [...requests.values()];
}

function collectTools(events) {
  const seen = new Set();
  const tools = [];
  for (const e of events) {
    if (e.type !== 'assistant') continue;
    for (const block of e.message?.content ?? []) {
      if (block.type !== 'tool_use' || seen.has(block.id)) continue;
      seen.add(block.id);
      tools.push({ name: block.name, input: block.input ?? {}, request: e.message.id });
    }
  }
  return tools;
}

const plainPath = (p) => p.replace(/\\+/g, '/').replace(/^\/([a-z])\//i, '$1:/').toLowerCase();
/** Absolute paths in a shell command. Not every one: /dev/null or /usr/bin say nothing about isolation. */
const absolute = (work) => new RegExp(`(?:^|[\\s"'=(])((?:[a-z]:[\\\\/]|/(?:[a-z]|home|users|tmp|var)/|~/|\\$HOME|${work.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/)[^\\s"';|&)<>]*)`, 'gi');

/** Tool calls that name a place outside the run folder and its temp folder: a sign that a run was not isolated. */
export function countOutside(tools, roots) {
  const allowed = roots.filter(Boolean).map((r) => plainPath(path.resolve(r)));
  if (!allowed.length) return 0;
  const within = (p, folder) => p === folder || p.startsWith(`${folder}/`);
  // Files in /tmp are harmless, but on Linux the copies of the other runs can lie there too: <work>/<run>/r.
  const work = path.posix.dirname(path.posix.dirname(allowed[0]));
  const places = absolute(work);
  const inside = (p) => allowed.some((root) => within(plainPath(p), root)) || (/^\/tmp\//i.test(p) && !within(plainPath(p), work));
  return tools.filter(({ input }) => {
    const target = input.file_path ?? input.path;
    if (typeof target === 'string') return !inside(path.resolve(roots[0], target));
    if (typeof input.command !== 'string') return false;
    return [...input.command.matchAll(places)].some((m) => !inside(m[1]));
  }).length;
}

/** Work done before the first edit: what a session spends on finding its way around. */
function orientation(tools, requests) {
  const first = tools.findIndex((t) => EDIT_TOOLS.has(t.name));
  if (first < 0) return { toolsBeforeEdit: null, requestsBeforeEdit: null };
  const ids = new Set(tools.slice(0, first).map((t) => t.request).filter((id) => id !== tools[first].request));
  return { toolsBeforeEdit: first, requestsBeforeEdit: Math.min(ids.size, requests.length) };
}

function limitState(events) {
  const state = { rejected: false, fiveHour: null, sevenDay: null };
  for (const e of events) {
    if (e.type !== 'rate_limit_event') continue;
    const info = e.rate_limit_info ?? {};
    if (info.status === 'rejected') state.rejected = true;
    state.fiveHour = info.unifiedWindows?.five_hour?.utilization ?? state.fiveHour;
    state.sevenDay = info.unifiedWindows?.seven_day?.utilization ?? state.sevenDay;
  }
  return state;
}

function textTokens(events) {
  let chars = 0;
  for (const e of events) {
    if (e.type !== 'assistant') continue;
    for (const b of e.message?.content ?? []) chars += (b.text ?? b.thinking ?? JSON.stringify(b.input ?? '')).length;
  }
  return Math.ceil(chars / 3.5);
}

/** Turns the stream of one `claude -p` call into numbers. `before` is the modelUsage of the session it resumed. */
export function readStream(text, { cwd, tempDir, before } = {}) {
  const events = parseLines(text);
  const init = events.find((e) => e.type === 'system' && e.subtype === 'init');
  const result = events.findLast((e) => e.type === 'result');
  const requests = collectRequests(events);
  const tools = collectTools(events);
  const limits = limitState(events);
  const fromRequests = requests.reduce(addTokens, emptyTokens());

  const call = {
    sessionId: result?.session_id ?? init?.session_id ?? null,
    model: init?.model ?? requests[0]?.model ?? null,
    requests: requests.length,
    toolCalls: tools.length,
    tools: tools.reduce((n, t) => ({ ...n, [t.name]: (n[t.name] ?? 0) + 1 }), {}),
    ...orientation(tools, requests),
    outsidePaths: countOutside(tools, [init?.cwd ?? cwd, tempDir]),
    denials: result?.permission_denials?.length ?? 0,
    apiRetries: events.filter((e) => e.type === 'system' && e.subtype === 'api_retry').length,
    compactions: events.filter((e) => e.type === 'system' && e.subtype === 'compact_boundary').length,
    firstRequest: requests[0] ?? null,
    peakContext: Math.max(0, ...requests.filter((r) => !r.sub).map(promptSize)),
    limits,
    text: result?.result ?? '',
    subtype: result?.subtype ?? null,
    isError: result ? Boolean(result.is_error) : true,
    apiErrorStatus: result?.api_error_status ?? null,
    modelUsage: result?.modelUsage ?? null,
  };

  if (result?.modelUsage) {
    const delta = usageDelta(result.modelUsage, before);
    const { cost, thinking, ...tokens } = delta;
    // Requests seen in the stream must add up to the billed prompt tokens; if not, the accounting is wrong.
    const seen = promptSize(fromRequests);
    const billed = promptSize(tokens);
    return { ...call, tokens, thinking, cost, costKnown: true, mismatch: billed ? Math.abs(billed - seen) / billed : 0 };
  }
  // No result line (killed or crashed): prompt tokens are known, output is estimated from the visible text.
  const tokens = { ...fromRequests, output: textTokens(events) };
  const cost = requests.reduce((sum, r) => sum + (costOf(r.model, r, promptSize(r)) ?? 0), 0)
    + (costOf(call.model, { output: tokens.output }) ?? 0);
  return { ...call, tokens, thinking: null, cost, costKnown: false, mismatch: 0 };
}
