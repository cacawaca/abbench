import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runProcess } from './proc.js';
import { cleanEnv } from './claude.js';
import { createRepo, commitAll, copyDir, restoreInto } from './workspace.js';
import { runChecker } from './check.js';
import { addTokens, coldPenalty, emptyTokens } from './price.js';

export class StopRun extends Error {
  constructor(reason) { super(reason); this.reason = reason; }
}

const CONTINUED = 'You are taking over work in this repository. The earlier steps are finished and committed.';

const stepTitle = (prompt) => prompt.split('\n')[0].replace(/^#+\s*/, '').slice(0, 72);

const slim = ({ text, modelUsage, sessionId, limits, stderr, ...call }) => call;

/** Runs steps [from, to) in one line of conversation; `opening` is put in front of the first prompt. */
async function runSteps(ctx, { from, to, session, fork, opening }) {
  const calls = [];
  const answers = [];
  for (let i = from; i < to; i++) {
    const prompt = [i === from ? opening : null, ctx.task.prompts[i]].filter(Boolean).join('\n\n---\n\n');
    const call = await ctx.call({ prompt, session, fork: fork && i === from, label: `step${i + 1}` });
    calls.push({ step: i + 1, role: 'step', ...slim(call) });
    answers.push({ step: i + 1, text: call.text });
    if (call.status !== 'ok') return { calls, answers, session, status: call.status };
    session = { id: call.sessionId, modelUsage: call.modelUsage };
    commitAll(ctx.repo, stepTitle(ctx.task.prompts[i]));
  }
  return { calls, answers, session, status: 'ok' };
}

/** Where Claude Code keeps the transcript of a session: a folder named after the working directory. */
export function transcriptPath(cwd, sessionId, home = path.join(os.homedir(), '.claude')) {
  return path.join(home, 'projects', path.resolve(cwd).replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`);
}

/** A note made by a program from the transcript, without a model. It costs time but no tokens. */
async function scriptNote(ctx, session) {
  const fill = { '{repo}': ctx.repo, '{transcript}': ctx.transcriptOf(session.id) };
  const [command, ...args] = ctx.arm.session.command.map((c) => fill[c] ?? c);
  const r = await runProcess(command, args, { cwd: ctx.repo, env: cleanEnv(process.env, ctx.arm.env), timeoutMs: 60_000 });
  if (r.code !== 0 || !r.stdout.trim()) throw new Error(`the note command of "${ctx.arm.name}" failed: ${(r.stderr || r.error?.message || 'no output').trim().slice(0, 300)}`);
  ctx.saveNote?.(r.stdout);
  return { text: r.stdout.trim(), ms: r.ms };
}

const withNote = (text) => `${CONTINUED} This is the hand-off note:\n\n${text.trim()}`;

/** The part after the split: how it begins is exactly what the session strategies differ in. */
async function runSecondPart(ctx, session, shared) {
  const { kind, noteText } = ctx.arm.session;
  const range = { from: ctx.task.splitAfter, to: ctx.task.prompts.length };
  if (kind === 'continue') return runSteps(ctx, { ...range, session, fork: shared });
  if (kind === 'fresh') return runSteps(ctx, { ...range, opening: CONTINUED });
  if (kind === 'script') {
    const { text, ms } = await scriptNote(ctx, session);
    const rest = await runSteps(ctx, { ...range, opening: withNote(text) });
    return { ...rest, note: { chars: text.length, ms } };
  }
  const note = await ctx.call({ prompt: noteText, session, fork: true, label: 'note' });
  const noteCall = { step: ctx.task.splitAfter, role: 'note', noteChars: note.text.length, ...slim(note) };
  if (note.status !== 'ok') return { calls: [noteCall], answers: [], status: note.status };
  const rest = await runSteps(ctx, { ...range, opening: withNote(note.text) });
  return { ...rest, note: { chars: note.text.trim().length, ms: note.ms }, calls: [noteCall, ...rest.calls] };
}

function summarize(calls) {
  const sum = (f) => calls.reduce((n, c) => n + (f(c) ?? 0), 0);
  const steps = calls.filter((c) => c.role === 'step');
  const first = steps[0]?.firstRequest;
  return {
    cost: sum((c) => c.cost),
    costKnown: calls.every((c) => c.costKnown),
    tokens: calls.map((c) => c.tokens).reduce(addTokens, emptyTokens()),
    thinking: sum((c) => c.thinking),
    requests: sum((c) => c.requests),
    toolCalls: sum((c) => c.toolCalls),
    denials: sum((c) => c.denials),
    outsidePaths: sum((c) => c.outsidePaths),
    ms: sum((c) => c.ms),
    peakContext: Math.max(0, ...calls.map((c) => c.peakContext)),
    startRead: first?.read ?? null,
    startWrite: first ? first.write5m + first.write1h + first.input : null,
    coldPenalty: first ? coldPenalty(steps[0].model, first) : null,
    toolsBeforeEdit: steps[0]?.toolsBeforeEdit ?? null,
    requestsBeforeEdit: steps[0]?.requestsBeforeEdit ?? null,
  };
}

async function grade(ctx, part, extraAnswers = []) {
  if (part.status === 'infra' || part.status === 'limit') return {};
  const check = await runChecker(ctx.task, ctx.repo, { answers: [...extraAnswers, ...part.answers] });
  // A run that was cut off counts as failed even if the files happen to satisfy the checker.
  return { ...check, pass: check.error ? null : check.pass && part.status === 'ok' };
}

function finishRow(ctx, part, check) {
  return { status: part.status, ...summarize(part.calls), ...(part.note && { note: part.note }), ...check, calls: part.calls };
}

/** One independent run: own repo, own sessions. */
export async function runIndependent(ctx) {
  createRepo(ctx.repo, ctx.task.layers);
  const isPlain = ctx.arm.session.kind === 'continue' || ctx.task.prompts.length < 2;
  let part = await runSteps(ctx, { from: 0, to: isPlain ? ctx.task.prompts.length : ctx.task.splitAfter });
  if (!isPlain && part.status === 'ok') {
    const second = await runSecondPart(ctx, part.session, false);
    part = { ...second, calls: [...part.calls, ...second.calls], answers: [...part.answers, ...second.answers] };
  }
  return finishRow(ctx, part, await grade(ctx, part));
}

/** The shared first half of a sequence. All arms continue from this very state, so its luck cancels out. */
export async function runSharedStart(ctx, snapshot) {
  createRepo(ctx.repo, ctx.task.layers);
  const part = await runSteps(ctx, { from: 0, to: ctx.task.splitAfter });
  if (part.status === 'infra' || part.status === 'limit') return { row: finishRow(ctx, part, {}) };
  const check = await runChecker(ctx.task, ctx.repo, { answers: part.answers, upTo: ctx.task.splitAfter });
  copyDir(ctx.repo, snapshot);
  return { row: finishRow(ctx, part, check), session: part.session, answers: part.answers };
}

/**
 * Judges the second half alone: its own checks, plus checks of the first half that were fine at the split and are not any more.
 * What went wrong before the split is the same for every arm and would only water down the differences.
 */
export function secondHalf(check, splitAfter, failedAtSplit) {
  if (!check.checks?.length) return check;
  const known = new Set(failedAtSplit);
  const checks = check.checks.filter((c) => c.step > splitAfter);
  const broken = check.checks.filter((c) => c.step <= splitAfter && !c.ok && !known.has(c.id)).map((c) => c.id);
  return { checks, broken, pass: checks.every((c) => c.ok) && !broken.length, score: checks.filter((c) => c.ok).length / (checks.length + broken.length) };
}

export async function runFromShared(ctx, start, snapshot) {
  restoreInto(ctx.repo, snapshot);
  const part = await runSecondPart(ctx, start.session, true);
  const check = secondHalf(await grade(ctx, part, start.answers), ctx.task.splitAfter, start.failed);
  return finishRow(ctx, part, { ...check, pass: check.pass && part.status === 'ok' });
}

export const repoPath = (workDir, id) => path.join(workDir, id, 'r');
export const tempPath = (workDir, id) => path.join(workDir, id, 't');
