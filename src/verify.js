import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRepo } from './workspace.js';
import { runChecker } from './check.js';

const NOT_FILES = ['answers.json', 'mutants.json'];

/** Lays the reference solution over the repo. */
function applySolution(task, repo) {
  fs.cpSync(task.solution, repo, { recursive: true, filter: (f) => !(NOT_FILES.includes(path.basename(f)) && path.dirname(f) === task.solution) });
}

function readOptional(task, name, fallback) {
  const file = path.join(task.solution, name);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback;
}

const failed = (check) => check.checks.filter((c) => !c.ok);
const list = (checks) => checks.map((c) => `${c.id}${c.note ? ` (${c.note})` : ''}`).join(', ');

/** Puts one deliberate mistake into the solution; exactly the checks named in `breaks` must notice it. */
async function tryMutant(task, repo, answers, mutant) {
  let given = answers;
  const file = mutant.file && path.join(repo, mutant.file);
  const text = file && fs.readFileSync(file, 'utf8');
  if (file) {
    if (!text.includes(mutant.find)) return `mutant "${mutant.name}": the text to replace is not in ${mutant.file}`;
    fs.writeFileSync(file, text.replaceAll(mutant.find, () => mutant.replace));
  }
  if (mutant.answer) given = [{ step: 1, text: mutant.answer }];
  try {
    const result = await runChecker(task, repo, { answers: given });
    if (result.error) return `mutant "${mutant.name}": ${result.error}`;
    const got = failed(result).map((c) => c.id).sort().join(', ');
    const want = [...mutant.breaks].sort().join(', ');
    return got === want ? null : `mutant "${mutant.name}" should fail [${want}] but fails [${got}]`;
  } finally {
    if (file) fs.writeFileSync(file, text);
  }
}

/**
 * A checker is only worth something if it rejects the untouched repo, accepts correct work and notices each planted mistake.
 * In the solution folder, `answers.json` holds the final messages of a correct run for tasks judged by them, `mutants.json` the mistakes.
 */
export async function verifyTask(task) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'abverify-'));
  const repo = path.join(temp, 'r');
  try {
    createRepo(repo, task.layers);
    const before = await runChecker(task, repo);
    if (!task.solution || !fs.existsSync(task.solution)) return { id: task.id, ok: false, problem: 'no reference solution' };
    const answers = readOptional(task, 'answers.json', []);
    const mutants = readOptional(task, 'mutants.json', []);
    applySolution(task, repo);
    const after = await runChecker(task, repo, { answers });
    let problem = before.error ? `untouched repo: ${before.error}`
      : after.error ? `solution: ${after.error}`
        : before.pass ? 'the untouched repo already passes'
          : after.pass ? null : `solution fails: ${list(failed(after))}`;
    for (const mutant of problem ? [] : mutants) problem ??= await tryMutant(task, repo, answers, mutant);
    return { id: task.id, ok: !problem, problem, checks: after.checks.length, beforeScore: before.score, mutants: mutants.length };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
