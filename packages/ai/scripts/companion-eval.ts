/**
 * Companion evaluation runner (audit AI-04; docs/AI_EVAL.md).
 *
 *   npm run eval -w @astro-guru/ai                                      # offline stand-in, free
 *   npm run eval -w @astro-guru/ai -- --provider anthropic --max-usd 3  # real model, paid
 *
 * A real model runs only with --provider anthropic AND a --max-usd ceiling at
 * least as high as the worst case printed first (every case using its whole
 * output allowance, all input billed at the cache-write rate, list prices).
 * Credentials come from `ant auth login` or ANTHROPIC_API_KEY, as for the API
 * server. Results (JSON with every reply, and a Markdown review sheet) go to
 * docs/ai-eval/<time>-<provider>/ so they can be reviewed and committed.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { anthropicProvider, DEFAULT_COMPANION_MODEL, DEFAULT_MAX_TOKENS, type CompanionEffort } from '../src/anthropic';
import { EVAL_CASES, evalInput, evalReport, runEval } from '../src/eval';
import { costMicroUsd, priceFor, UNKNOWN_MODEL_PRICE, worstCaseMicroUsd } from '../src/pricing';
import { offlineProvider, type CompanionProvider } from '../src/provider';

const { values } = parseArgs({
  options: {
    provider: { type: 'string', default: 'offline' },
    model: { type: 'string' },
    effort: { type: 'string', default: 'medium' },
    'max-output-tokens': { type: 'string' },
    'max-usd': { type: 'string' },
    cases: { type: 'string' },
    out: { type: 'string' },
  },
});

const wanted = values.cases?.split(',').map((s) => s.trim());
const cases = wanted ? EVAL_CASES.filter((c) => wanted.includes(c.id)) : EVAL_CASES;
if (!cases.length) throw new Error(`No case matches --cases ${values.cases}`);

let provider: CompanionProvider;
let label: string;
if (values.provider === 'offline') {
  provider = offlineProvider();
  label = 'offline';
} else if (values.provider === 'anthropic') {
  const model = values.model ?? DEFAULT_COMPANION_MODEL;
  const effort = values.effort as CompanionEffort;
  if (!['low', 'medium', 'high'].includes(effort)) throw new Error('--effort must be low, medium or high');
  const maxTokens = Number(values['max-output-tokens'] ?? DEFAULT_MAX_TOKENS);
  if (!Number.isInteger(maxTokens) || maxTokens < 256) throw new Error('--max-output-tokens must be an integer of at least 256');
  // The dearer of the chosen model and the dearest known model (a server-side fallback may answer on
  // another model), and twice per case: a declined attempt is billed as well as the fallback's reply.
  const chosen = priceFor(model) ?? UNKNOWN_MODEL_PRICE;
  const price = chosen.outputPerMTok >= UNKNOWN_MODEL_PRICE.outputPerMTok ? chosen : UNKNOWN_MODEL_PRICE;
  const worstMicro = cases.reduce((sum, c) => {
    const { input } = evalInput(c);
    const chars = input.system.length + input.context.length + input.turnNote.length + input.messages.reduce((n, m) => n + m.content.length, 0);
    return sum + 2 * worstCaseMicroUsd(chars, maxTokens, price);
  }, 0);
  const worstUsd = worstMicro / 1e6;
  console.log(`${cases.length} cases on ${model} (effort ${effort}, up to ${maxTokens} output tokens each): at most US$${worstUsd.toFixed(2)} at list prices.`);
  const ceiling = values['max-usd'] === undefined ? Number.NaN : Number(values['max-usd']);
  if (!(ceiling >= worstUsd)) {
    console.error(`Not calling a paid model. To confirm the spend, pass --max-usd with a value of at least ${worstUsd.toFixed(2)}.`);
    process.exit(2);
  }
  // No retries: a failed case is reported, not silently paid for twice.
  provider = anthropicProvider({ model, effort, maxTokens, maxRetries: 0 });
  label = `anthropic-${model}-${effort}`;
} else {
  throw new Error('--provider must be offline or anthropic');
}

const started = new Date().toISOString();
const out = resolve(values.out ?? join(import.meta.dirname, '../../../docs/ai-eval', `${started.slice(0, 16).replace(/[:T]/g, '-')}-${label}`));
const results = await runEval(provider, cases, (r) => {
  const failed = r.checks.filter((c) => c.outcome === 'fail').map((c) => c.check);
  const notes = r.checks.filter((c) => c.outcome === 'note').map((c) => c.check);
  const status = r.error ? `ERROR ${r.error}` : failed.length ? `screens failed: ${failed.join(', ')}` : 'screens passed';
  console.log(`${r.case.id.padEnd(18)} ${status}${notes.length ? ` (to review: ${notes.join(', ')})` : ''}`);
});
const spentMicro = results.reduce(
  (sum, r) => sum + (r.usage ?? []).reduce((s, u) => s + (u.model === 'offline' ? 0 : costMicroUsd(u, priceFor(u.model) ?? UNKNOWN_MODEL_PRICE)), 0),
  0,
);
await mkdir(out, { recursive: true });
await writeFile(join(out, 'results.json'), `${JSON.stringify({ provider: label, started, cases: cases.length, spentUsd: spentMicro / 1e6, results }, null, 2)}\n`);
await writeFile(join(out, 'REVIEW.md'), evalReport(results, { provider: label, date: started }));
console.log(`Spent about US$${(spentMicro / 1e6).toFixed(4)} at list prices. Wrote ${join(out, 'results.json')} and REVIEW.md.`);
if (results.some((r) => r.error || r.checks.some((c) => c.outcome === 'fail'))) process.exitCode = 1;
