import fs from 'node:fs';
import path from 'node:path';

export class ConfigError extends Error {}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new ConfigError(`${file}: ${e.code === 'ENOENT' ? 'file not found' : e.message}`);
  }
}

function onlyKeys(obj, allowed, where) {
  const extra = Object.keys(obj).filter((k) => !allowed.includes(k));
  if (extra.length) throw new ConfigError(`${where}: unknown field ${extra.join(', ')} (a typo here would silently change the experiment)`);
}

const SESSION_KINDS = ['continue', 'handoff', 'script', 'fresh'];

export function loadArm(file) {
  const arm = readJson(file);
  onlyKeys(arm, ['name', 'description', 'flags', 'dropFlags', 'settings', 'pluginDirs', 'appendSystemPrompt', 'env', 'session'], file);
  if (!/^[\w-]+$/.test(arm.name ?? '')) throw new ConfigError(`${file}: "name" must be letters, digits, - or _`);
  const dir = path.dirname(file);
  const session = { kind: 'continue', ...arm.session };
  onlyKeys(session, ['kind', 'notePrompt', 'command'], `${file} session`);
  if (!SESSION_KINDS.includes(session.kind)) throw new ConfigError(`${file}: session.kind must be one of ${SESSION_KINDS.join(', ')}`);
  if (session.kind === 'handoff') {
    if (!session.notePrompt) throw new ConfigError(`${file}: a handoff needs session.notePrompt (a file)`);
    session.noteText = fs.readFileSync(path.resolve(dir, session.notePrompt), 'utf8');
  }
  if (session.kind === 'script') {
    if (!Array.isArray(session.command)) throw new ConfigError(`${file}: a script needs session.command, a list; {repo} and {transcript} are filled in`);
    // Parts that name a file next to the arm become absolute, because the command runs in the repo.
    session.command = session.command.map((c) => (/^\.\.?\//.test(c) ? path.resolve(dir, c) : c));
    for (const c of session.command.filter((x) => path.isAbsolute(x))) if (!fs.existsSync(c)) throw new ConfigError(`${file}: not found: ${c}`);
  }
  const pluginDirs = (arm.pluginDirs ?? []).map((p) => path.resolve(dir, p));
  for (const p of pluginDirs) if (!fs.existsSync(p)) throw new ConfigError(`${file}: plugin folder not found: ${p}`);
  return { ...arm, session, pluginDirs };
}

export function loadTask(dir) {
  const file = path.join(dir, 'task.json');
  const task = readJson(file);
  onlyKeys(task, ['title', 'repo', 'prompts', 'checker', 'solution', 'timeoutSec', 'splitAfter'], file);
  const at = (p) => path.resolve(dir, p);
  const prompts = task.prompts.map((p) => fs.readFileSync(at(p), 'utf8').replace(/\r\n/g, '\n').trim());
  const loaded = {
    id: path.basename(dir),
    title: task.title,
    layers: task.repo.map(at),
    prompts,
    checker: at(task.checker),
    solution: task.solution ? at(task.solution) : null,
    timeoutMs: (task.timeoutSec ?? 600) * 1000,
    splitAfter: task.splitAfter ?? Math.floor(prompts.length / 2),
  };
  for (const p of [...loaded.layers, loaded.checker]) if (!fs.existsSync(p)) throw new ConfigError(`${file}: not found: ${p}`);
  return loaded;
}

const sessionOnly = ({ name, description, session, ...rest }) => JSON.stringify(rest);

export function loadExperiment(file) {
  const exp = readJson(file);
  onlyKeys(exp, ['name', 'question', 'model', 'effort', 'tasks', 'arms', 'baseline', 'reps', 'seed', 'sharedStart', 'quality', 'margin', 'maxUsdPerCall'], file);
  const dir = path.dirname(file);
  const arms = exp.arms.map((a) => loadArm(path.resolve(dir, a)));
  const names = arms.map((a) => a.name);
  if (new Set(names).size !== names.length) throw new ConfigError(`${file}: two arms share a name`);
  if (!names.includes(exp.baseline)) throw new ConfigError(`${file}: baseline "${exp.baseline}" is not one of the arms: ${names.join(', ')}`);
  if (exp.sharedStart && new Set(arms.map(sessionOnly)).size > 1) {
    throw new ConfigError(`${file}: with sharedStart the arms may differ only in "session"; other differences would already matter in the shared part`);
  }
  const tasks = exp.tasks.map((t) => loadTask(path.resolve(dir, t)));
  if (exp.sharedStart && tasks.some((t) => t.prompts.length < 2)) throw new ConfigError(`${file}: sharedStart needs tasks with several steps`);
  return {
    reps: 3, seed: 1, sharedStart: false, quality: 'pass', margin: 0.1, maxUsdPerCall: 1.5, effort: null,
    ...exp, arms, tasks,
  };
}
