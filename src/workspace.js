import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const RM = { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }; // Windows keeps files locked for a moment

function git(cwd, ...args) {
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(cwd, '.git', 'none') };
  const r = spawnSync('git', ['-c', 'user.name=dev', '-c', 'user.email=dev@example.invalid', '-c', 'core.autocrlf=false',
    '-c', 'commit.gpgsign=false', ...args], { cwd, env, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(`git ${args[0]} failed: ${(r.stderr || r.error?.message || '').trim().slice(0, 300)}`);
  return r.stdout;
}

/** Copies the layers of a starting repo on top of each other and commits them, so an agent sees an ordinary project. */
export function createRepo(dir, layers) {
  fs.rmSync(dir, RM);
  fs.mkdirSync(dir, { recursive: true });
  for (const layer of layers) fs.cpSync(layer, dir, { recursive: true, filter: (f) => path.basename(f) !== '__pycache__' });
  git(dir, 'init', '-q', '-b', 'main');
  // An agent that commits needs an identity, and it must not be that of the person running the benchmark.
  fs.appendFileSync(path.join(dir, '.git', 'config'), '[core]\n\tautocrlf = false\n[user]\n\tname = dev\n\temail = dev@example.invalid\n');
  commitAll(dir, 'Initial state');
}

export function commitAll(dir, message) {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '--allow-empty', '--no-verify', '-m', message);
}

export function copyDir(from, to) {
  fs.rmSync(to, RM);
  fs.cpSync(from, to, { recursive: true });
}

export function removeDir(dir) {
  fs.rmSync(dir, RM);
}

/** Puts a saved state back at the same path: Claude Code finds sessions and cached prompts by folder. */
export function restoreInto(dir, snapshot) {
  fs.mkdirSync(dir, { recursive: true });
  for (const name of fs.readdirSync(dir)) fs.rmSync(path.join(dir, name), RM);
  fs.cpSync(snapshot, dir, { recursive: true });
}
