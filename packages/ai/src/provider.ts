import type { BilledUsage } from './pricing';
import type { ModelInput } from './prompt';

/** Why a reply ended: finished, cut off by the length limit, or declined by the model's safeguards. */
export type CompanionStop = 'end' | 'length' | 'refusal';

/**
 * `usage` is what the provider billed for the whole reply, per model (null
 * when it reported nothing); spending caps are settled from it.
 */
export type CompanionEvent =
  | { type: 'text'; text: string }
  | { type: 'done'; stop: CompanionStop; model: string; usage: BilledUsage[] | null };

/** A model behind the companion. Implementations stream text and end with exactly one `done`. */
export interface CompanionProvider {
  readonly id: string;
  stream(input: ModelInput, signal?: AbortSignal): AsyncIterable<CompanionEvent>;
}

/**
 * Offline provider for development and tests: no network, no model. It
 * answers with lines copied verbatim from the grounding, so it also shows
 * the shape of what a real model receives. It costs nothing (usage zero).
 */
export function offlineProvider(opts: { chunkSize?: number } = {}): CompanionProvider {
  const chunkSize = opts.chunkSize ?? 24;
  return {
    id: 'offline',
    async *stream(input, signal) {
      const facts = input.context
        .split('\n')
        .filter((l) => /^- (Tithi|Nakshatra|Weekday)/.test(l) || /^- Current:/.test(l))
        .map((l) => l.slice(2));
      const text = ['Offline demo: no AI model is configured on this server. From the app data:', ...facts.map((f) => `- ${f}`)].join('\n');
      for (let i = 0; i < text.length; i += chunkSize) {
        if (signal?.aborted) return;
        yield { type: 'text', text: text.slice(i, i + chunkSize) };
      }
      yield { type: 'done', stop: 'end', model: 'offline', usage: [{ model: 'offline', inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0 }] };
    },
  };
}
