#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { ConfigError, analyze, formatReport, ledgerTotal, loadExperiment, loadTask, readJsonl, runExperiment, verifyTask } from '../src/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const HELP = `abbench - does a way of working with Claude Code save tokens without making results worse?

Usage:
  abbench run <experiment.json> --budget <usd> [options]   run it (or continue it), then print the report
  abbench report <experiment.json> [--results <file>] [--json]
  abbench verify [task folder ...]                          test the hidden checkers: untouched repo, solution, planted mistakes
  abbench plan <experiment.json>                            show what would run, without running it

Options:
  --budget <usd>     stop before the total in --out passes this list price (required for run)
  --out <dir>        results, raw logs and the spending ledger (default ./out)
  --work <dir>       where the temporary copies live (default: a folder in the system temp dir)
  --parallel <n>     1 to 3 runs at a time (default 3)
  --reps <n>         use another number of repetitions than the file says
  --minutes <n>      start no new call after this time; running ones finish
  --max-5h <pct>     stop when the 5-hour usage limit is this full (default 90)
  --max-week <pct>   stop when the weekly usage limit is this full (default 60)
  --json             print the analysis as JSON
  -h, --help / -v, --version

"run" uses your logged-in claude command and consumes your subscription or API credit.
Exit codes: 0 ok, 1 stopped early or a checker is wrong, 2 bad usage.`;

const OPTIONS = {
  budget: { type: 'string' }, out: { type: 'string', default: 'out' }, work: { type: 'string' }, parallel: { type: 'string', default: '3' },
  reps: { type: 'string' }, minutes: { type: 'string' }, 'max-5h': { type: 'string', default: '90' }, 'max-week': { type: 'string', default: '60' },
  results: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
};

function number(values, name, { min, max }) {
  const n = Number(values[name]);
  if (!Number.isFinite(n) || n < min || n > max) throw new ConfigError(`--${name} must be a number from ${min} to ${max}`);
  return n;
}

function printReport(exp, file, json) {
  const rows = readJsonl(file);
  if (!rows.length) throw new ConfigError(`no results in ${file}`);
  const analysis = analyze(rows, exp);
  console.log(json ? JSON.stringify(analysis, null, 2) : formatReport(analysis, `${exp.name}: ${exp.question ?? ''} (${exp.model}, effort ${exp.effort ?? 'default'})`));
}

async function run(exp, values) {
  if (values.budget === undefined) throw new ConfigError('run needs --budget <usd>: it spends real usage');
  const outDir = path.resolve(values.out);
  const result = await runExperiment(exp, {
    outDir,
    workDir: path.resolve(values.work ?? path.join(os.tmpdir(), 'projects-ab')),
    budgetUsd: number(values, 'budget', { min: 0, max: 10_000 }),
    parallel: number(values, 'parallel', { min: 1, max: 3 }),
    maxFiveHour: number(values, 'max-5h', { min: 1, max: 100 }) / 100,
    maxSevenDay: number(values, 'max-week', { min: 1, max: 100 }) / 100,
    minutes: values.minutes === undefined ? Infinity : number(values, 'minutes', { min: 0, max: 100_000 }),
    log: (line) => console.error(line),
  });
  console.error(result.stopped ? `Stopped early: ${result.stopped}. Run the same command again to continue.` : 'All runs done.');
  console.error(`Spent in ${outDir}: $${result.spent.toFixed(2)} at list price.\n`);
  if (fs.existsSync(result.resultsFile)) printReport(exp, result.resultsFile, values.json);
  return result.stopped ? 1 : 0;
}

async function verify(dirs) {
  const all = dirs.length ? dirs : fs.readdirSync(path.join(ROOT, 'tasks')).map((d) => path.join(ROOT, 'tasks', d));
  let bad = 0;
  for (const dir of all) {
    const r = await verifyTask(loadTask(path.resolve(dir)));
    if (!r.ok) bad++;
    console.log(r.ok ? `ok    ${r.id}: ${r.checks} checks, untouched repo ${Math.round(r.beforeScore * 100)}%, solution 100%, ${r.mutants} planted mistakes noticed` : `WRONG ${r.id}: ${r.problem}`);
  }
  return bad ? 1 : 0;
}

function plan(exp, values) {
  const calls = exp.tasks.reduce((n, t) => n + (exp.sharedStart
    ? t.splitAfter + exp.arms.reduce((m, a) => m + t.prompts.length - t.splitAfter + (a.session.kind === 'handoff' ? 1 : 0), 0)
    : exp.arms.length * t.prompts.length), 0) * exp.reps;
  console.log(`${exp.name}: ${exp.tasks.length} tasks x ${exp.arms.length} arms x ${exp.reps} repetitions = ${calls} claude calls on ${exp.model}`);
  console.log(`arms: ${exp.arms.map((a) => a.name).join(', ')} (baseline ${exp.baseline})`);
  console.log(`spent so far in ${path.resolve(values.out)}: $${ledgerTotal(path.resolve(values.out)).toFixed(2)}`);
  return 0;
}

async function main() {
  let parsed;
  try {
    parsed = parseArgs({ options: OPTIONS, allowPositionals: true });
  } catch (e) {
    console.error(`${e.message}\n\n${HELP}`);
    return 2;
  }
  const { values, positionals: [command, ...rest] } = parsed;
  if (values.version) { console.log(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version); return 0; }
  if (values.help) { console.log(HELP); return 0; }
  if (!['run', 'report', 'verify', 'plan'].includes(command)) { console.error(HELP); return 2; }
  if (command === 'verify') return verify(rest);
  if (rest.length !== 1) throw new ConfigError(`${command} needs one experiment file`);
  const exp = loadExperiment(path.resolve(rest[0]));
  if (values.reps !== undefined) exp.reps = number(values, 'reps', { min: 1, max: 1000 });
  if (command === 'plan') return plan(exp, values);
  if (command === 'run') return run(exp, values);
  printReport(exp, path.resolve(values.results ?? path.join(values.out, exp.name, 'results.jsonl')), values.json);
  return 0;
}

main().then((code) => { process.exitCode = code; }, (e) => {
  console.error(e instanceof ConfigError ? `abbench: ${e.message}` : e);
  process.exitCode = 2;
});
