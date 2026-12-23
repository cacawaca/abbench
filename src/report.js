import { START } from './run.js';
import { bootstrapEffect, difference, logRatio, mean, passDifference } from './stats.js';

const MIN_RUNS = 3; // per task and arm; below this an interval says nothing
const WIDE = Math.log(1.15); // an interval reaching further than 15% either way is called "not enough data", not "no difference"

/** The last usable row of every task, arm and repetition. Runs lost to API errors or limits are counted, not judged. */
export function usableRows(rows) {
  const byKey = new Map();
  const dropped = {};
  for (const r of rows) {
    const broken = r.error ? 'checker error' : r.status === 'infra' || r.status === 'limit' ? r.status : null;
    if (broken) { (dropped[r.arm] ??= []).push(broken); continue; }
    byKey.set(`${r.task}|${r.arm}|${r.rep}`, r);
  }
  return { rows: [...byKey.values()], dropped };
}

/** Cost as if every run had found an empty cache; otherwise the arm that happened to run second would look cheaper. */
export const coldCost = (r) => r.cost + (r.coldPenalty ?? 0);

function cellsFor(rows, armA, armB, value, paired) {
  const tasks = [...new Set(rows.map((r) => r.task))].sort();
  return tasks.flatMap((task) => {
    const pick = (arm) => rows.filter((r) => r.task === task && r.arm === arm && value(r) != null).sort((x, y) => x.rep - y.rep);
    let a = pick(armA);
    let b = pick(armB);
    if (paired) {
      const common = new Set(a.map((r) => r.rep).filter((rep) => b.some((r) => r.rep === rep)));
      a = a.filter((r) => common.has(r.rep));
      b = b.filter((r) => common.has(r.rep));
    }
    return a.length && b.length ? [{ task, paired, a: a.map(value), b: b.map(value) }] : [];
  });
}

// Equal differences in every resample give an interval without width. That is ignorance, not certainty.
const isFlat = (i) => !i || i.high - i.low < 1e-9;

function qualityOf(rows, armA, armB, { paired, quality, level }) {
  const count = (arm) => {
    const list = rows.filter((r) => r.arm === arm);
    return [list.filter((r) => r.pass).length, list.length];
  };
  const [kA, nA] = count(armA);
  const [kB, nB] = count(armB);
  const pass = passDifference(kA, nA, kB, nB, level);
  const cells = cellsFor(rows, armA, armB, (r) => r.score ?? 0, paired);
  const score = bootstrapEffect(cells, difference, { level });
  const scoreInterval = score.general ?? score.here;
  const useScore = quality === 'score' && !isFlat(scoreInterval);
  return { pass, score, kA, nA, kB, nB, scoreKnown: !isFlat(scoreInterval), deciding: useScore ? scoreInterval : pass, measure: useScore ? 'share of checks' : 'pass rate' };
}

export function verdict({ cost, quality, runs, margin }) {
  if (runs < MIN_RUNS || !cost) return { code: 'no-data', text: `not enough data (${runs} run${runs === 1 ? '' : 's'} per task, at least ${MIN_RUNS} needed)` };
  if (cost.low > 0) return { code: 'costs-more', text: 'costs more' };
  if (cost.high >= 0) {
    if (Math.max(-cost.low, cost.high) > WIDE) return { code: 'no-data', text: 'not enough data (the cost interval includes both a saving and a loss, and is wide)' };
    return { code: 'no-difference', text: 'no cost difference beyond 15% either way' };
  }
  if (!quality || quality.high < 0) return { code: 'worse', text: 'cheaper, but the results are worse' };
  if (quality.low > -margin) return { code: 'helps', text: 'cheaper, and results are not worse beyond the margin' };
  return { code: 'quality-unproven', text: 'cheaper, but not enough data to rule out worse results' };
}

const asRatio = (i) => i && { estimate: Math.expm1(i.estimate), low: Math.expm1(i.low), high: Math.expm1(i.high) };

/** Share of passed checks per kind, e.g. features against decisions that were only spoken about. */
function kindShares(list) {
  const counts = {};
  for (const c of list.flatMap((r) => r.checks ?? [])) {
    const k = (counts[c.kind ?? 'feature'] ??= { ok: 0, all: 0 });
    k.all++;
    if (c.ok) k.ok++;
  }
  return counts;
}

function armSummary(rows, arm) {
  const list = rows.filter((r) => r.arm === arm);
  const avg = (f) => { const v = list.map(f).filter((x) => x != null); return v.length ? mean(v) : null; };
  return {
    arm, runs: list.length,
    passed: list.filter((r) => r.pass).length,
    score: avg((r) => r.score ?? 0),
    byKind: kindShares(list),
    broken: list.reduce((n, r) => n + (r.broken?.length ?? 0), 0),
    cost: avg((r) => r.cost),
    tokens: Object.fromEntries(['input', 'write5m', 'write1h', 'read', 'output'].map((k) => [k, avg((r) => r.tokens[k])])),
    requests: avg((r) => r.requests),
    toolCalls: avg((r) => r.toolCalls),
    toolsBeforeEdit: avg((r) => r.toolsBeforeEdit),
    peakContext: avg((r) => r.peakContext),
    seconds: avg((r) => r.ms / 1000),
    denials: avg((r) => r.denials),
    warmStarts: list.filter((r) => r.startRead > 0).length,
    warmShare: avg((r) => (r.startRead == null ? null : r.startRead / (r.startRead + r.startWrite))),
    cutOff: list.filter((r) => r.status !== 'ok').length,
    costUnknown: list.filter((r) => !r.costKnown).length,
    outside: list.filter((r) => r.outsidePaths > 0).length,
  };
}

export function analyze(allRows, { baseline, arms: wanted, sharedStart = false, quality = 'pass', margin = 0.1 }) {
  const names = wanted && new Set([START, ...wanted.map((a) => a.name)]); // rows of arms that left the experiment stay in the file only
  const { rows: usable, dropped } = usableRows(names ? allRows.filter((r) => names.has(r.arm)) : allRows);
  const rows = usable.filter((r) => r.arm !== START);
  const arms = [...new Set(rows.map((r) => r.arm))].sort((a, b) => (b === baseline) - (a === baseline) || a.localeCompare(b));
  const others = arms.filter((a) => a !== baseline);
  const level = 1 - 0.05 / Math.max(1, others.length); // several comparisons, one shared 5% chance of a false alarm
  const paired = sharedStart;
  const costValue = sharedStart ? (r) => r.cost : coldCost;
  const comparisons = !arms.includes(baseline) ? [] : others.map((arm) => {
    const costs = (value) => {
      const cells = cellsFor(rows, baseline, arm, value, paired);
      return cells.length ? { cells, ...bootstrapEffect(cells, logRatio, { level }) } : null;
    };
    const main = costs(costValue);
    const q = qualityOf(rows, baseline, arm, { paired, quality, level });
    const runs = main ? Math.min(...main.cells.map((c) => Math.min(c.a.length, c.b.length))) : 0;
    const interval = main?.general ?? main?.here;
    const cost = asRatio(interval) ?? (main && { estimate: Math.expm1(main.estimate), low: null, high: null });
    const extra = sharedStart ? {
      afterBreak: asRatio((({ general, here }) => general ?? here)(costs(coldCost) ?? {})),
      whole: asRatio((({ general, here }) => general ?? here)(costs((r) => r.cost + (r.startCost ?? 0)) ?? {})),
    } : {};
    return {
      arm, runs, tasks: main?.cells.length ?? 0, cost, general: Boolean(main?.general),
      perTask: main?.cells.map((c, i) => ({ task: c.task, change: Math.expm1(main.perTask[i]), runs: [c.a.length, c.b.length] })) ?? [],
      quality: q, ...extra, verdict: verdict({ cost: interval, quality: q.deciding, runs, margin }),
    };
  });
  return { baseline, level, margin, sharedStart, arms: arms.map((a) => armSummary(rows, a)), starts: armSummary(usable, START), comparisons, dropped };
}

const signed = (x) => (x == null ? '?' : `${x >= 0 ? '+' : '-'}${Math.abs(x * 100).toFixed(1)}%`);
const range = (i) => (i?.low == null ? 'no interval' : `${signed(i.low)} to ${signed(i.high)}`);
const points = (i) => (i ? `${signed(i.estimate).replace('%', '')} points (${signed(i.low).replace('%', '')} to ${signed(i.high).replace('%', '')})` : 'no interval');
const k = (n) => (n == null ? '-' : n >= 1000 ? `${(n / 1000).toFixed(n >= 1e5 ? 0 : 1)}k` : String(Math.round(n)));

function table(head, body) {
  const width = head.map((h, i) => Math.max(h.length, ...body.map((r) => String(r[i]).length)));
  const line = (r) => r.map((c, i) => (i ? String(c).padStart(width[i]) : String(c).padEnd(width[i]))).join('  ').trimEnd();
  return [line(head), width.map((w) => '-'.repeat(w)).join('  '), ...body.map(line)].join('\n');
}

export function formatReport(a, title) {
  const out = [title, ''];
  out.push(table(
    ['arm', 'runs', 'passed', 'checks', '$/run', 'requests', 'read', 'written', 'output', 'peak ctx', 'before edit', 'sec', 'warm start'],
    a.arms.map((s) => [s.arm, s.runs, `${s.passed}/${s.runs}`, `${((s.score ?? 0) * 100).toFixed(1)}%`, s.cost.toFixed(4), s.requests.toFixed(1), k(s.tokens.read),
      k(s.tokens.write5m + s.tokens.write1h), k(s.tokens.output), k(s.peakContext), s.toolsBeforeEdit?.toFixed(1) ?? '-', s.seconds.toFixed(0),
      `${s.warmStarts}/${s.runs}, ${((s.warmShare ?? 0) * 100).toFixed(0)}%`]),
  ));
  if (a.arms.some((s) => Object.keys(s.byKind).length > 1)) {
    const kinds = [...new Set(a.arms.flatMap((s) => Object.keys(s.byKind)))].sort().reverse();
    out.push('', table(['checks passed', ...kinds, 'broke earlier work'], a.arms.map((s) => [s.arm,
      ...kinds.map((kind) => { const c = s.byKind[kind]; return c ? `${c.ok}/${c.all} ${Math.round((c.ok / c.all) * 100)}%` : '-'; }), s.broken])));
  }
  out.push('', 'Averages per run. "before edit": tool calls before the first edit. "warm start": runs whose first request found a cache, and how much of it.');
  if (a.sharedStart) out.push(`All arms continue from the same first half (${a.starts.runs} of them, $${a.starts.cost?.toFixed(3)} each, ${(a.starts.score * 100).toFixed(1)}% of its checks correct); the table shows the second half only.`);
  else out.push('Comparisons below use cost at an empty cache, so a run is not rewarded for starting after another one.');
  out.push('', `Compared with "${a.baseline}" (${(a.level * 100).toFixed(1)}% intervals${a.comparisons.length > 1 ? `, adjusted for ${a.comparisons.length} comparisons` : ''}):`);
  for (const c of a.comparisons) {
    out.push('', `${c.arm}: ${c.verdict.text.toUpperCase()}`);
    out.push(`  cost      ${signed(c.cost?.estimate)} (${range(c.cost)}), ${c.tasks} tasks, ${c.runs}+ runs each`);
    if (!c.general) out.push('            valid for these tasks only; at least 5 tasks are needed to say something about others');
    if (c.whole) out.push(`  whole     ${signed(c.whole.estimate)} (${range(c.whole)}) with the shared first half included`);
    if (c.afterBreak) out.push(`  cold      ${signed(c.afterBreak.estimate)} (${range(c.afterBreak)}) if the cache had expired before continuing (calculated, not measured)`);
    out.push(`  passed    ${c.quality.kB}/${c.quality.nB} against ${c.quality.kA}/${c.quality.nA}: ${points(c.quality.pass)}`);
    out.push(`  checks    ${c.quality.scoreKnown ? points(c.quality.score.general ?? c.quality.score.here) : 'equal so far, too few differences for an interval'}`);
    out.push(`  per task  ${c.perTask.map((t) => `${t.task} ${signed(t.change)}`).join(', ')}`);
  }
  const notes = a.arms.flatMap((s) => [
    s.cutOff && `${s.arm}: ${s.cutOff} run(s) hit the time or money limit and count as failed`,
    s.costUnknown && `${s.arm}: ${s.costUnknown} run(s) were killed, their output tokens are estimated`,
    s.outside && `${s.arm}: ${s.outside} run(s) used a path outside their folder, look at the raw logs`,
  ].filter(Boolean));
  for (const [arm, list] of Object.entries(a.dropped)) notes.push(`${arm}: ${list.length} run(s) not counted (${[...new Set(list)].join(', ')})`);
  if (notes.length) out.push('', 'Notes:', ...notes.map((n) => `  ${n}`));
  return out.join('\n');
}
