// List prices in USD per million tokens, from https://platform.claude.com/docs/en/about-claude/pricing (read 2026-12-22).
// `long` applies to a request whose prompt is over `longFrom` tokens.
const PRICES = {
  'claude-opus-5-6': { input: 4, write5m: 5, write1h: 8, read: 0.2, output: 20 },
  'claude-opus-5-5': { input: 4, write5m: 5, write1h: 8, read: 0.2, output: 20 },
  'claude-sonnet-5-6': { input: 2, write5m: 2.5, write1h: 4, read: 0.1, output: 10 },
  'claude-sonnet-5-5': { input: 2, write5m: 2.5, write1h: 4, read: 0.1, output: 10 },
  'claude-haiku-5-5': {
    input: 0.1, write5m: 0.125, write1h: 0.2, read: 0.01, output: 0.5, longFrom: 100_000,
    long: { input: 0.5, write5m: 0.625, write1h: 1, read: 0.05, output: 2.5 },
  },
};

export const TOKEN_CLASSES = ['input', 'write5m', 'write1h', 'read', 'output'];

export const emptyTokens = () => ({ input: 0, write5m: 0, write1h: 0, read: 0, output: 0 });

export function addTokens(a, b) {
  return Object.fromEntries(TOKEN_CLASSES.map((k) => [k, (a[k] ?? 0) + (b[k] ?? 0)]));
}

export function promptSize(t) {
  return t.input + t.write5m + t.write1h + t.read;
}

export function priceFor(model, promptTokens = 0) {
  const key = Object.keys(PRICES).find((k) => model === k || model?.startsWith(`${k}-`));
  if (!key) return null;
  const p = PRICES[key];
  return p.long && promptTokens > p.longFrom ? p.long : p;
}

/** Cost of one bag of tokens. Returns null for a model without a known price, never a guess. */
export function costOf(model, tokens, promptTokens = 0) {
  const p = priceFor(model, promptTokens);
  if (!p) return null;
  return TOKEN_CLASSES.reduce((sum, k) => sum + (tokens[k] ?? 0) * p[k], 0) / 1e6;
}

/** Extra cost if a request had found no cache: everything it read would have been written instead. */
export function coldPenalty(model, request) {
  const p = priceFor(model, promptSize(request));
  if (!p) return null;
  const writePrice = request.write5m > request.write1h ? p.write5m : p.write1h;
  return (request.read * (writePrice - p.read)) / 1e6;
}
