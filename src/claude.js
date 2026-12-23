import fs from 'node:fs';
import path from 'node:path';
import { runProcess } from './proc.js';
import { readStream } from './stream.js';

// Read-only commands plus what is needed to edit and run Python or Node code. Everything else is denied and counted.
const BASH = ['python', 'python3', 'node', 'npm test', 'ls', 'cat', 'head', 'tail', 'grep', 'find', 'sed', 'awk', 'wc', 'sort',
  'uniq', 'cut', 'tr', 'diff', 'mkdir', 'mv', 'cp', 'touch', 'echo', 'printf', 'cd', 'pwd', 'test',
  ...['status', 'diff', 'log', 'show', 'blame', 'grep', 'add', 'mv', 'rm', 'commit'].map((c) => `git ${c}`)];

const TOOLS = 'Bash,Read,Edit,Write,Glob,Grep';

const BASE_FLAGS = [
  '--setting-sources', 'project', '--strict-mcp-config', '--no-chrome', '--disable-slash-commands',
  '--tools', TOOLS,
  '--permission-mode', 'dontAsk',
];

/**
 * What a run may do. Edit rules cover every tool that writes files. The path is absolute on purpose: "./**" follows the shell,
 * so after "cd logs" an agent could not write to its own project any more, which looked like a failed task.
 */
export function allowedTools(cwd) {
  const root = path.resolve(cwd).replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`);
  return ['Read', `Edit(/${root}/**)`, 'Glob', 'Grep', ...BASH.map((c) => `Bash(${c}:*)`)].join(',');
}

// The same for every arm. Without it, agents lose turns on commands that are refused when nobody is there to approve them.
const HOUSE_RULES = 'Shell commands here are limited: use plain commands such as "python -m unittest", "node --test", "git diff" or "grep". '
  + 'Loops, here-documents and inline scripts are refused, so create and change files with the Write and Edit tools. Work only inside the project folder.';

/**
 * The environment for a run. Variables of a surrounding Claude Code session would change effort, features and
 * identity of the measured one, and auto memory would carry facts into sessions that are meant to start fresh.
 */
export function cleanEnv(source = process.env, extra = {}) {
  const env = Object.fromEntries(Object.entries(source).filter(([k]) => !/^(CLAUDE|ANTHROPIC|GIT_)/i.test(k)));
  return {
    ...env,
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONIOENCODING: 'utf-8',
    GIT_CONFIG_NOSYSTEM: '1',
    ...extra,
  };
}

export function buildArgs({ arm, model, effort, resume, fork, maxUsd, cwd = '.' }) {
  const drop = new Set(arm.dropFlags ?? []);
  const base = BASE_FLAGS.filter((f) => !drop.has(f)); // for flags without a value, e.g. --disable-slash-commands
  const args = ['-p', '--model', model, '--output-format', 'stream-json', '--verbose', ...base, '--allowedTools', allowedTools(cwd)];
  if (effort) args.push('--effort', effort);
  if (maxUsd) args.push('--max-budget-usd', maxUsd.toFixed(4));
  if (arm.settings) args.push('--settings', JSON.stringify(arm.settings));
  args.push('--append-system-prompt', [HOUSE_RULES, arm.appendSystemPrompt].filter(Boolean).join('\n\n'));
  for (const dir of arm.pluginDirs ?? []) args.push('--plugin-dir', dir);
  args.push(...(arm.flags ?? []));
  if (resume) args.push('--resume', resume);
  if (resume && fork) args.push('--fork-session');
  return args;
}

const LIMIT_TEXT = /hit your (session|weekly|usage|[a-z]+) limit|usage limit reached/i;

/** ok: a normal end (right or wrong). limit: subscription used up. infra: the API or CLI failed, says nothing about the arm. */
export function classify(call, proc) {
  if (proc.error) return 'infra';
  if (proc.timedOut) return 'timeout';
  if (call.subtype === 'error_max_budget_usd') return 'overbudget';
  if (call.isError && (call.apiErrorStatus === 429 || call.limits.rejected || LIMIT_TEXT.test(call.text))) return 'limit';
  if (call.isError) return 'infra';
  return 'ok';
}

/** One `claude -p` call. The prompt goes through stdin, so quoting and length limits of the shell do not matter. */
export async function callClaude({ command = ['claude'], cwd, tempDir, prompt, session, fork, arm, model, effort, maxUsd, timeoutMs, rawFile, onStart, env }) {
  const args = buildArgs({ arm, model, effort, resume: session?.id, fork, maxUsd, cwd });
  // A private temp folder: a script left in a shared one by an earlier run would help a later one.
  const temp = tempDir ? { TEMP: tempDir, TMP: tempDir, TMPDIR: tempDir } : {};
  if (tempDir) fs.mkdirSync(tempDir, { recursive: true });
  const proc = await runProcess(command[0], [...command.slice(1), ...args], {
    cwd, env: cleanEnv(process.env, { ...temp, ...env, ...arm.env }), input: prompt, timeoutMs, onStart,
  });
  if (rawFile) {
    fs.mkdirSync(path.dirname(rawFile), { recursive: true });
    fs.writeFileSync(rawFile, proc.stdout + (proc.stderr ? `\n{"type":"stderr","text":${JSON.stringify(proc.stderr)}}\n` : ''));
  }
  const call = readStream(proc.stdout, { cwd, tempDir, before: session?.modelUsage });
  return { ...call, status: classify(call, proc), ms: proc.ms, stderr: proc.stderr.slice(0, 500) || (proc.error?.message ?? '') };
}
