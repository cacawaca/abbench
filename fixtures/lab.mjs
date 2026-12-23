import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadExperiment, readJsonl, runExperiment } from '../src/index.js';

const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-claude.mjs');

// Passes when every step so far left its line in log.txt and nothing is broken.
const CHECKER = `import fs from 'node:fs'; import path from 'node:path';
const dir = process.argv[2]; const upTo = Number(process.env.ABBENCH_UPTO);
if (fs.existsSync(path.join(dir, 'crash-checker'))) throw new Error('boom');
const log = fs.existsSync(path.join(dir, 'log.txt')) ? fs.readFileSync(path.join(dir, 'log.txt'), 'utf8') : '';
const checks = Array.from({ length: Number(process.env.STEPS ?? 4) }, (_, i) => ({ id: 's' + (i + 1), step: i + 1, ok: i + 1 > upTo || (log.includes('do ' + (i + 1)) && !fs.existsSync(path.join(dir, 'broken'))) }));
console.log(JSON.stringify({ checks }));`;

export function makeLab(t, { prompts = ['do 1'], arms, experiment = {}, tasks = 1, repoFiles = {} }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ablab-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const write = (name, data) => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
    return file;
  };
  const taskDirs = Array.from({ length: tasks }, (_, i) => `task${i + 1}`);
  for (const d of taskDirs) {
    write(`${d}/repo/a.txt`, 'a');
    for (const [name, text] of Object.entries(repoFiles)) write(`${d}/repo/${name}`, text);
    prompts.forEach((p, i) => write(`${d}/p${i + 1}.md`, p));
    write(`${d}/check.mjs`, CHECKER.replace('process.env.STEPS ?? 4', String(prompts.length)));
    write(`${d}/task.json`, { title: d, repo: ['repo'], prompts: prompts.map((_, i) => `p${i + 1}.md`), checker: 'check.mjs', timeoutSec: experiment.timeoutSec ?? 60 });
  }
  write('note.md', 'NOTE please');
  for (const arm of arms) write(`${arm.name}.json`, arm);
  const { timeoutSec, ...rest } = experiment;
  const file = write('exp.json', { name: 'exp', model: 'haiku', tasks: taskDirs, arms: arms.map((a) => `${a.name}.json`), baseline: arms[0].name, reps: 1, maxUsdPerCall: 0.01, ...rest });
  const state = path.join(root, 'state');
  fs.mkdirSync(state);
  const outDir = path.join(root, 'out');
  return {
    root, state, outDir,
    load: () => loadExperiment(file),
    run: (options = {}) => runExperiment(loadExperiment(file), {
      outDir, workDir: path.join(root, 'work'), budgetUsd: 1, command: [process.execPath, FAKE], ...options,
      env: { FAKE_STATE: state, ...options.env },
    }),
    rows: () => readJsonl(path.join(outDir, 'exp', 'results.jsonl')),
    calls: () => readJsonl(path.join(state, 'calls.log')),
  };
}
