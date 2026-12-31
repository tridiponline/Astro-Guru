/**
 * Model prices and cost arithmetic for the companion's spending caps.
 *
 * Prices are US dollars per million tokens for the standard (non-batch)
 * Claude API, from https://platform.claude.com/docs/en/about-claude/pricing
 * (read 2026-12-31). Cache writes use the 5-minute rate, which is what the
 * provider's automatic caching uses. Re-check this table when changing the
 * model or when Anthropic changes prices; an unknown model needs explicit
 * prices from the server configuration.
 */

export interface ModelPrice {
  inputPerMTok: number;
  outputPerMTok: number;
  cacheWritePerMTok: number;
  cacheReadPerMTok: number;
}

export const PRICES_CHECKED = '2026-12-31';

/** Cache writes cost 1.25× and cache reads 0.1× the input rate on every listed model. */
const price = (input: number, output: number): ModelPrice => ({
  inputPerMTok: input,
  outputPerMTok: output,
  cacheWritePerMTok: input * 1.25,
  cacheReadPerMTok: input / 10,
});

export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = {
  'claude-fable-5-2': price(8, 40),
  'claude-fable-5-1': price(10, 50),
  'claude-fable-5': price(10, 50),
  'claude-opus-5-6': price(4, 20),
  'claude-opus-5-5': price(4, 20),
  'claude-opus-5': price(5, 25),
  'claude-opus-4-8': price(5, 25),
  'claude-opus-4-7': price(5, 25),
  'claude-opus-4-6': price(5, 25),
  'claude-sonnet-5-6': price(2, 10),
  'claude-sonnet-5-5': price(2, 10),
  'claude-sonnet-5': price(2, 10),
  'claude-sonnet-4-6': price(3, 15),
  // Prompts over 100,000 tokens cost more on Haiku 5.5; companion prompts are far below that.
  'claude-haiku-5-5': price(0.1, 0.5),
  'claude-haiku-4-5': price(1, 5),
};

/** Used for a model missing from the table (a server-side fallback, say): the dearest listed rate, so caps never undercount. */
export const UNKNOWN_MODEL_PRICE: ModelPrice = Object.values(MODEL_PRICES).reduce((a, b) => ({
  inputPerMTok: Math.max(a.inputPerMTok, b.inputPerMTok),
  outputPerMTok: Math.max(a.outputPerMTok, b.outputPerMTok),
  cacheWritePerMTok: Math.max(a.cacheWritePerMTok, b.cacheWritePerMTok),
  cacheReadPerMTok: Math.max(a.cacheReadPerMTok, b.cacheReadPerMTok),
}));

/** Token counts as the provider bills them. `inputTokens` excludes cache reads and writes. */
export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
}

export const NO_USAGE: TokenUsage = { inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0 };

/** Usage attributed to the model that produced it (a fallback reply has one entry per model tried). */
export interface BilledUsage extends TokenUsage {
  model: string;
}

export function priceFor(model: string, overrides: Readonly<Record<string, ModelPrice>> = {}): ModelPrice | null {
  return overrides[model] ?? MODEL_PRICES[model] ?? null;
}

/** Cost in micro-dollars (millionths of a US dollar), rounded up so caps never undercount. */
export function costMicroUsd(usage: TokenUsage, price: ModelPrice): number {
  // Tokens × $/MTok = micro-dollars.
  return Math.ceil(
    usage.inputTokens * price.inputPerMTok +
      usage.outputTokens * price.outputPerMTok +
      usage.cacheWriteTokens * price.cacheWritePerMTok +
      usage.cacheReadTokens * price.cacheReadPerMTok,
  );
}

/**
 * An upper estimate of the input tokens for a prompt of `chars` characters.
 * Tokenizers average well above two characters per token for English and
 * Devanagari text; dividing by two errs on the side of reserving too much.
 */
export function estimateInputTokens(chars: number): number {
  return Math.ceil(chars / 2) + 64;
}

/**
 * The most one request can cost: every input token written to the cache (the
 * dearest input rate) and the full output allowance used.
 */
export function worstCaseMicroUsd(inputChars: number, maxOutputTokens: number, price: ModelPrice): number {
  const input = estimateInputTokens(inputChars);
  return costMicroUsd({ inputTokens: 0, cacheWriteTokens: input, cacheReadTokens: 0, outputTokens: maxOutputTokens }, price);
}

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
  };
}

export const totalTokens = (u: TokenUsage) => u.inputTokens + u.outputTokens + u.cacheWriteTokens + u.cacheReadTokens;
