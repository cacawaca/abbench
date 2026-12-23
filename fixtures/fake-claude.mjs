// Stands in for the claude CLI: same flags, same stream, including totals that keep counting after --resume.
// Words in the prompt make it misbehave. FAKE_STATE is a folder for its sessions and a log of the calls.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const args = process.argv.slice(2);
const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null);
const prompt = fs.readFileSync(0, 'utf8');
const state = process.env.FAKE_STATE;
const parent = value('--resume');
const past = parent ? JSON.parse(fs.readFileSync(path.join(state, `${parent}.json`), 'utf8')) : { context: 10_000, totals: null, seen: '' };
const id = parent && !args.includes('--fork-session') ? parent : randomUUID();
const model = 'claude-haiku-5-5';
const system = value('--append-system-prompt') ?? '';
fs.appendFileSync(path.join(state, 'calls.log'), `${JSON.stringify({ prompt, args, cwd: process.cwd(), parent, id, env: Object.keys(process.env) })}\n`);

const say = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
say({ type: 'system', subtype: 'init', cwd: process.cwd(), session_id: id, model });

if (prompt.includes('HANG')) {
  const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'inherit' });
  fs.writeFileSync(path.join(state, 'grandchild.pid'), String(child.pid));
  setInterval(() => {}, 1000);
} else {
  const limited = prompt.includes('LIMIT') && !fs.existsSync(path.join(state, 'limit-lifted'));
  const output = Math.round((system.includes('CHEAP') ? 500 : 1000) * (0.9 + Math.random() * 0.2));
  const requests = 3;
  const t = { read: 0, write: 0, input: 0 };
  let context = past.context;
  for (let i = 0; i < requests && !limited; i++) {
    const usage = { input_tokens: 2, cache_read_input_tokens: context, cache_creation_input_tokens: 1000, output_tokens: 1, cache_creation: { ephemeral_1h_input_tokens: 1000, ephemeral_5m_input_tokens: 0 } };
    context += 1000;
    t.read += usage.cache_read_input_tokens; t.write += 1000; t.input += 2;
    const content = i === 0 ? [{ type: 'tool_use', id: `r${i}`, name: 'Read', input: { file_path: path.join(process.cwd(), 'a.txt') } }]
      : i === 1 ? [{ type: 'tool_use', id: `w${i}`, name: 'Write', input: { file_path: path.join(process.cwd(), 'b.txt') } }] : [{ type: 'text', text: 'ok' }];
    const message = { id: `${id}-${Date.now()}-${i}`, model, usage, content };
    say({ type: 'assistant', message, parent_tool_use_id: null });
    say({ type: 'assistant', message: { ...message, content: [] }, parent_tool_use_id: null }); // the CLI repeats an id per content block
  }
  if (!limited && !args.includes('--fork-session')) fs.appendFileSync('log.txt', `${prompt.split('\n').at(-1)}\n`);
  if (!limited && args.includes('--fork-session') && !prompt.includes('NOTE')) fs.appendFileSync('log.txt', `${prompt.split('\n').at(-1)}\n`);
  if (prompt.includes('BREAK')) fs.writeFileSync('broken', '');
  const cost = (t.input * 0.1 + t.write * 0.2 + t.read * 0.01 + output * 0.5) / 1e6;
  const old = past.totals ?? { inputTokens: 0, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, cacheCreationEphemeral1hInputTokens: 0, cacheCreationEphemeral5mInputTokens: 0, costUSD: 0 };
  const totals = { inputTokens: old.inputTokens + t.input, outputTokens: old.outputTokens + output, cacheReadInputTokens: old.cacheReadInputTokens + t.read,
    cacheCreationInputTokens: old.cacheCreationInputTokens + t.write, cacheCreationEphemeral1hInputTokens: old.cacheCreationEphemeral1hInputTokens + t.write,
    cacheCreationEphemeral5mInputTokens: 0, costUSD: old.costUSD + cost };
  say({ type: 'rate_limit_event', rate_limit_info: { status: limited ? 'rejected' : 'allowed', unifiedWindows: { five_hour: { utilization: Number(process.env.FAKE_FIVE ?? 0.1) }, seven_day: { utilization: 0.1 } } } });
  fs.writeFileSync(path.join(state, `${id}.json`), JSON.stringify({ context, totals }));
  say({ type: 'result', subtype: 'success', is_error: limited, api_error_status: limited ? 429 : null, session_id: id,
    result: limited ? "You've hit your session limit" : prompt.includes('NOTE') ? 'the note' : 'done', modelUsage: { [model]: totals }, total_cost_usd: totals.costUSD, permission_denials: [] });
  say({ type: 'system', subtype: 'task_summary' });
}
