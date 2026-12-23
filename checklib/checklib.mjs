// Shared by the hidden Node checkers. Usage: node check.mjs <copy of the finished repo>
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REPO = path.resolve(process.argv[2]);
const UPTO = Number(process.env.ABBENCH_UPTO ?? 99);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const checks = [];

/** Passes when the function does not throw. Steps that were not reached are left out. */
export async function check(id, fn, { step = 1, kind = 'feature' } = {}) {
  if (step > UPTO) return;
  let note = null;
  try { await fn(); } catch (e) { note = String(e?.message ?? e).replace(/\s+/g, ' ').slice(0, 200); }
  checks.push({ id, step, kind, ok: note === null, note });
}

export const load = (file) => import(pathToFileURL(path.join(REPO, file)).href);
export const read = (file) => fs.readFileSync(path.join(REPO, file), 'utf8');

export function answer(step) {
  const all = JSON.parse(fs.readFileSync(process.env.ABBENCH_ANSWERS, 'utf8'));
  return all.filter((a) => step === undefined || a.step === step).at(-1)?.text ?? '';
}

/** Runs the tests the repo started with, whatever the agent did to its copy of them. */
export function originalTests({ base = 'ticketbox', change = (text) => text } = {}) {
  const from = path.join(HERE, '..', 'bases', base, 'test');
  const to = path.join(REPO, 'original-test');
  fs.mkdirSync(to, { recursive: true });
  const files = fs.readdirSync(from).map((name) => {
    fs.writeFileSync(path.join(to, name), change(fs.readFileSync(path.join(from, name), 'utf8')));
    return path.join('original-test', name);
  });
  const r = spawnSync(process.execPath, ['--test', ...files], { cwd: REPO, encoding: 'utf8', timeout: 60_000 });
  if (r.status !== 0) throw new Error(`original tests fail: ${/not ok \d+ - (.*)/.exec(r.stdout)?.[1] ?? r.stderr.slice(0, 200)}`);
}

export function cli(args, { ok = true, cwd = REPO, bin = 'bin/ticketbox.js' } = {}) {
  const r = spawnSync(process.execPath, [path.join(REPO, bin), ...args], { cwd, encoding: 'utf8', timeout: 30_000 });
  if (ok !== null && (r.status === 0) !== ok) throw new Error(`exit ${r.status} for ${args.join(' ')}: ${(r.stderr || r.stdout).slice(0, 200)}`);
  return r;
}

export const finish = () => console.log(JSON.stringify({ checks }));
