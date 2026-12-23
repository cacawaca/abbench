import fs from 'node:fs';
import path from 'node:path';
import { callClaude } from './claude.js';
import { killTree } from './proc.js';
import { removeDir } from './workspace.js';
import { rng, seedFrom, shortHash, shuffle } from './random.js';
import { StopRun, transcriptPath, repoPath, tempPath, runFromShared, runIndependent, runSharedStart } from './session.js';

export function readJsonl(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((line) => {
    try { return [JSON.parse(line)]; } catch { return []; } // the last line may be cut by a crash
  });
}

const appendJsonl = (file, row) => fs.appendFileSync(file, `${JSON.stringify(row)}\n`);

// These say something about the way of working. A usage limit or an API failure does not, so it is run again.
const FINAL = new Set(['ok', 'timeout', 'overbudget']);
export const START = '(shared start)';
const rowKey = (task, arm, rep) => `${task}|${arm}|${rep}`;

export const ledgerTotal = (outDir) => readJsonl(path.join(outDir, 'ledger.jsonl')).reduce((n, r) => n + (r.cost ?? 0), 0);

/**
 * Decides before every call whether it may start. Calls in flight are counted at their cap,
 * so parallel runs cannot pass the budget together.
 */
class Guard {
  constructor({ outDir, budgetUsd, maxFiveHour, maxSevenDay, minutes = Infinity }) {
    Object.assign(this, { outDir, budgetUsd, maxFiveHour, maxSevenDay, reserved: 0, stopped: null, until: Date.now() + minutes * 60_000 });
    this.ledger = path.join(outDir, 'ledger.jsonl');
    this.spent = ledgerTotal(outDir);
  }
  stop(reason) { this.stopped ??= reason; }
  before(cap) {
    if (Date.now() >= this.until) this.stop('the time given with --minutes is over');
    if (!this.stopped && this.spent + this.reserved + cap > this.budgetUsd) {
      this.stop(`budget: $${this.spent.toFixed(2)} spent, the next call may cost up to $${cap.toFixed(2)}, limit $${this.budgetUsd}`);
    }
    if (this.stopped) throw new StopRun(this.stopped);
    this.reserved += cap;
  }
  after(cap, call, info) {
    this.reserved -= cap;
    this.spent += call.cost ?? 0;
    appendJsonl(this.ledger, { at: new Date().toISOString(), ...info, status: call.status, cost: call.cost, costKnown: call.costKnown });
    const { fiveHour, sevenDay } = call.limits;
    this.usage = { fiveHour: fiveHour ?? this.usage?.fiveHour, sevenDay: sevenDay ?? this.usage?.sevenDay };
    if (call.status === 'limit') this.stop('the subscription usage limit was reached');
    if (fiveHour >= this.maxFiveHour) this.stop(`5-hour usage is at ${Math.round(fiveHour * 100)}%`);
    if (sevenDay >= this.maxSevenDay) this.stop(`weekly usage is at ${Math.round(sevenDay * 100)}%`);
  }
}

function planJobs(exp) {
  const random = rng(seedFrom(`${exp.name}/${exp.seed}`));
  const jobs = [];
  // Whole repetitions one after another: a run that stops early still has comparable data for every arm.
  for (let rep = 1; rep <= exp.reps; rep++) {
    const round = exp.tasks.flatMap((task) => (exp.sharedStart
      ? [{ task, rep, arms: shuffle(exp.arms, random) }]
      : exp.arms.map((arm) => ({ task, rep, arms: [arm] }))));
    jobs.push(...shuffle(round, random));
  }
  return jobs;
}

export async function runExperiment(exp, options) {
  const { outDir, workDir, parallel = 3, command, log = () => {}, keepRaw = true, env } = options;
  const expDir = path.join(outDir, exp.name);
  fs.mkdirSync(expDir, { recursive: true });
  fs.mkdirSync(workDir, { recursive: true });
  const resultsFile = path.join(expDir, 'results.jsonl');
  const done = new Map(readJsonl(resultsFile).filter((r) => FINAL.has(r.status)).map((r) => [rowKey(r.task, r.arm, r.rep), r]));
  const guard = new Guard({ outDir, budgetUsd: options.budgetUsd, minutes: options.minutes, maxFiveHour: options.maxFiveHour ?? 0.9, maxSevenDay: options.maxSevenDay ?? 0.6 });
  const children = new Set();
  const jobs = planJobs(exp);
  const total = jobs.length * (exp.sharedStart ? exp.arms.length + 1 : 1);
  let finished = 0;

  const context = (task, arm, rep, id) => ({
    task, arm, repo: repoPath(workDir, id),
    transcriptOf: options.transcriptOf ?? ((sessionId) => transcriptPath(repoPath(workDir, id), sessionId)),
    saveNote: (text) => {
      fs.mkdirSync(path.join(expDir, 'raw'), { recursive: true });
      fs.writeFileSync(path.join(expDir, 'raw', `${task.id}.${arm.name}.${rep}.note.txt`), text);
    },
    call: async ({ prompt, session, fork, label }) => {
      const cap = exp.maxUsdPerCall;
      guard.before(cap);
      let child;
      const rawFile = keepRaw ? path.join(expDir, 'raw', `${task.id}.${arm.name}.${rep}.${label}.jsonl`) : null;
      const call = await callClaude({
        command, cwd: repoPath(workDir, id), tempDir: tempPath(workDir, id), prompt, session, fork, arm, model: exp.model, effort: exp.effort, env,
        maxUsd: cap, timeoutMs: task.timeoutMs, rawFile, onStart: (c) => { child = c; children.add(c); },
      });
      children.delete(child);
      guard.after(cap, call, { experiment: exp.name, task: task.id, arm: arm.name, rep, label });
      return call;
    },
  });

  const record = (task, armName, rep, row, extra = {}) => {
    const full = { experiment: exp.name, task: task.id, arm: armName, rep, model: exp.model, effort: exp.effort, at: new Date().toISOString(), ...extra, ...row };
    appendJsonl(resultsFile, full);
    if (FINAL.has(row.status)) done.set(rowKey(task.id, armName, rep), full);
    finished++;
    const verdict = row.error ? 'CHECKER ERROR' : row.pass === undefined ? row.status : row.pass ? 'pass' : `fail ${Math.round((row.score ?? 0) * 100)}%`;
    const usage = guard.usage ? `, 5h ${pct(guard.usage.fiveHour)}, week ${pct(guard.usage.sevenDay)}` : '';
    log(`[${finished}/${total}] ${task.id} ${armName} #${rep}: ${verdict}, $${row.cost.toFixed(3)}, ${Math.round(row.ms / 1000)}s | total $${guard.spent.toFixed(2)} of $${options.budgetUsd}${usage}`);
  };

  // The finished files are kept next to the raw logs: a surprising result has to be looked at, not believed.
  const keep = (task, arm, rep, id) => {
    if (!keepRaw) return;
    fs.cpSync(repoPath(workDir, id), path.join(expDir, 'repos', `${task.id}.${arm.name}.${rep}`), {
      recursive: true, filter: (f) => !['.git', '__pycache__', 'logs'].includes(path.basename(f)),
    });
  };

  const independent = async ({ task, rep, arms: [arm] }) => {
    if (done.has(rowKey(task.id, arm.name, rep))) { finished++; return; }
    const id = shortHash(`${exp.name}/${rowKey(task.id, arm.name, rep)}`); // the path must not tell the agent which arm it is
    record(task, arm.name, rep, await runIndependent(context(task, arm, rep, id)));
    keep(task, arm, rep, id);
    removeDir(path.join(workDir, id));
  };

  const sharedBlock = async ({ task, rep, arms }) => {
    const open = arms.filter((a) => !done.has(rowKey(task.id, a.name, rep)));
    finished += arms.length - open.length;
    if (!open.length) { finished++; return; }
    const id = shortHash(`${exp.name}/${task.id}/${rep}`);
    const snapshot = path.join(workDir, id, 'start');
    const stateFile = path.join(workDir, id, 'start.json');
    let start = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : null;
    if (!start) {
      if (open.length < arms.length) {
        // The common start is lost. Mixing arms from two different starts would break the pairing.
        log(`${task.id} #${rep}: shared start is gone, block skipped`);
        return;
      }
      const result = await runSharedStart(context(task, arms[0], rep, id), snapshot);
      record(task, START, rep, result.row);
      if (result.row.status !== 'ok') { finished += open.length; return; }
      start = { session: result.session, answers: result.answers, failed: (result.row.checks ?? []).filter((c) => !c.ok).map((c) => c.id), score: result.row.score, cost: result.row.cost };
      fs.writeFileSync(stateFile, JSON.stringify(start));
    }
    for (const arm of open) {
      removeDir(tempPath(workDir, id)); // nothing an earlier arm left there may help this one
      const row = await runFromShared(context(task, arm, rep, id), start, snapshot);
      record(task, arm.name, rep, row, { startScore: start.score, startCost: start.cost, order: arms.indexOf(arm) + 1 });
      keep(task, arm, rep, id);
    }
    if (arms.every((a) => done.has(rowKey(task.id, a.name, rep)))) removeDir(path.join(workDir, id));
  };

  const onSignal = () => {
    if (guard.stopped) children.forEach((c) => killTree(c.pid));
    guard.stop('interrupted');
    log('Stopping: running calls may finish. Press Ctrl+C again to kill them.');
  };
  process.on('SIGINT', onSignal);
  const queue = [...jobs];
  const worker = async () => {
    while (queue.length && !guard.stopped) {
      const job = queue.shift();
      try {
        await (exp.sharedStart ? sharedBlock(job) : independent(job));
      } catch (e) {
        if (!(e instanceof StopRun)) { guard.stop(`error in ${job.task.id}: ${e.message}`); throw e; }
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(parallel, 3) }, worker));
  } finally {
    process.off('SIGINT', onSignal);
  }
  return { stopped: guard.stopped, spent: guard.spent, resultsFile };
}

const pct = (x) => (x == null ? '?' : `${Math.round(x * 100)}%`);
