import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runProcess } from './proc.js';
import { cleanEnv } from './claude.js';

const RUNNERS = { '.py': process.platform === 'win32' ? 'python' : 'python3', '.mjs': process.execPath, '.js': process.execPath };

/**
 * Runs a hidden checker on a copy of the finished repo. The checker prints {"checks":[{id, step, ok, kind?}]} as its last line.
 * A checker that crashes is reported as `error`: it must never look like a failed (or passed) task.
 */
export async function runChecker(task, repoDir, { answers = [], upTo = task.prompts.length, timeoutMs = 120_000 } = {}) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'abcheck-'));
  try {
    const copy = path.join(temp, 'repo');
    fs.cpSync(repoDir, copy, { recursive: true, filter: (f) => path.basename(f) !== '.git' });
    const answerFile = path.join(temp, 'answers.json');
    fs.writeFileSync(answerFile, JSON.stringify(answers));
    const env = cleanEnv(process.env, { ABBENCH_ANSWERS: answerFile, ABBENCH_UPTO: String(upTo) });
    const proc = await runProcess(RUNNERS[path.extname(task.checker)], [task.checker, copy], { cwd: temp, env, timeoutMs });
    if (proc.timedOut) return { error: 'checker timed out', checks: [] };
    const last = proc.stdout.trim().split('\n').at(-1) ?? '';
    try {
      const { checks } = JSON.parse(last);
      if (!Array.isArray(checks) || !checks.length) throw new Error('no checks');
      const inScope = checks.filter((c) => c.step <= upTo);
      return { checks: inScope, pass: inScope.every((c) => c.ok), score: inScope.filter((c) => c.ok).length / inScope.length };
    } catch {
      return { error: `checker failed: ${(proc.stderr || last).trim().split('\n').at(-1)?.slice(0, 200)}`, checks: [] };
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
