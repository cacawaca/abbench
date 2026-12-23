import { spawn, spawnSync } from 'node:child_process';

/** Ends a process and everything it started. Agents start test runs and servers, so killing only the parent leaks them. */
export function killTree(pid) {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL'); // the child leads its own group, see `detached`
  } catch {
    try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ }
  }
}

/** Runs a command to the end or to the timeout. Never throws; a command that cannot start is reported in `error`. */
export function runProcess(command, args, { cwd, env, input = '', timeoutMs, onStart, onLine } = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(command, args, {
      cwd, env, windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'],
    });
    const out = [];
    const err = [];
    let timedOut = false;
    let settled = false;
    let pending = '';
    const timer = timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          killTree(child.pid);
          setTimeout(() => finish(null), 5000).unref(); // a grandchild may hold the pipes open
        }, timeoutMs)
      : null;
    const finish = (code, error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (onLine && pending) onLine(pending);
      resolve({
        code, timedOut, error,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
        ms: Date.now() - started,
      });
    };
    child.stdout.on('data', (chunk) => {
      out.push(chunk);
      if (!onLine) return;
      const lines = (pending + chunk.toString('utf8')).split('\n');
      pending = lines.pop();
      lines.forEach(onLine);
    });
    child.stderr.on('data', (chunk) => err.push(chunk));
    child.stdin.on('error', () => {}); // the command may exit before reading its input
    child.on('error', (e) => finish(null, e));
    child.on('close', (code) => finish(code));
    onStart?.(child);
    child.stdin.end(input);
  });
}
