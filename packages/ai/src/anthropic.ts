import Anthropic from '@anthropic-ai/sdk';
import type { ModelInput } from './prompt';
import type { CompanionProvider, CompanionStop } from './provider';

/**
 * Claude behind the companion (server only: import `@astro-guru/ai/anthropic`,
 * never from a client bundle). Credentials come from the environment
 * (ANTHROPIC_API_KEY, or a profile from `ant auth login`).
 *
 * Claude Opus 5.6 needs 30-day data retention on the account; under zero data
 * retention configure `claude-opus-5-5` instead.
 */
export const DEFAULT_COMPANION_MODEL = 'claude-opus-5-6';

export type CompanionEffort = 'low' | 'medium' | 'high';

export interface AnthropicProviderOptions {
  client?: Pick<Anthropic, 'beta'>;
  model?: string;
  /** Explaining given data needs little depth; `medium` is also the model's default. */
  effort?: CompanionEffort;
  /** Caps thinking plus reply text. */
  maxTokens?: number;
}

function stopOf(reason: string | null): CompanionStop {
  if (reason === 'refusal') return 'refusal';
  if (reason === 'max_tokens') return 'length';
  return 'end';
}

export function anthropicProvider(opts: AnthropicProviderOptions = {}): CompanionProvider {
  const client = opts.client ?? new Anthropic();
  const model = opts.model ?? DEFAULT_COMPANION_MODEL;
  return {
    id: `anthropic:${model}`,
    async *stream(input: ModelInput, signal?: AbortSignal) {
      const stream = client.beta.messages.stream(
        {
          model,
          max_tokens: opts.maxTokens ?? 16000,
          output_config: { effort: opts.effort ?? 'medium' },
          // If a safeguard declines, the API retries on a suitable model within the same call.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          // Caches the instructions, app data and earlier turns between messages of a conversation.
          cache_control: { type: 'ephemeral' },
          system: [
            { type: 'text', text: input.system },
            { type: 'text', text: input.context },
          ],
          // Earlier replies are sent back as plain text (the device keeps no thinking blocks).
          messages: input.messages.map((m) => ({ role: m.role, content: m.content })),
        },
        { signal },
      );
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          yield { type: 'text', text: event.delta.text };
        }
      }
      const final = await stream.finalMessage();
      yield { type: 'done', stop: stopOf(final.stop_reason), model: final.model };
    },
  };
}
