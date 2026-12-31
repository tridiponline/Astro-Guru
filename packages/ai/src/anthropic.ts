import Anthropic from '@anthropic-ai/sdk';
import type { BilledUsage } from './pricing';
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
  /** Caps thinking plus reply text, and so the most one reply can cost. */
  maxTokens?: number;
  /** SDK retries for connection errors, 429 and 5xx (the SDK default is 2). */
  maxRetries?: number;
  /** SDK request timeout in milliseconds (the SDK default is 10 minutes). */
  timeoutMs?: number;
}

export const DEFAULT_MAX_TOKENS = 6000;

function stopOf(reason: string | null): CompanionStop {
  if (reason === 'refusal') return 'refusal';
  if (reason === 'max_tokens') return 'length';
  return 'end';
}

interface UsageLike {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

const billed = (model: string, u: UsageLike): BilledUsage => ({
  model,
  inputTokens: u.input_tokens ?? 0,
  outputTokens: u.output_tokens ?? 0,
  cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
  cacheReadTokens: u.cache_read_input_tokens ?? 0,
});

/**
 * The final usage, one entry per model: a server-side fallback reports each
 * attempt (the declined one and the fallback's) as an iteration with its model.
 */
export function usageOf(final: { model: string; usage: UsageLike & { iterations?: ReadonlyArray<UsageLike & { type: string; model?: string | null }> | null } }): BilledUsage[] {
  const iterations = (final.usage.iterations ?? []).filter((i) => i.type === 'message' || i.type === 'fallback_message');
  if (iterations.length > 0) return iterations.map((i) => billed(i.model ?? final.model, i));
  return [billed(final.model, final.usage)];
}

/** Thrown with the usage seen so far when a reply fails or is cut off mid-stream. */
export class CompanionStreamError extends Error {
  constructor(
    readonly partialUsage: BilledUsage[] | null,
    options: { cause: unknown },
  ) {
    super('Companion stream failed', options);
    this.name = 'CompanionStreamError';
  }
  get status(): number | undefined {
    const cause = this.cause as { status?: unknown } | undefined;
    return typeof cause?.status === 'number' ? cause.status : undefined;
  }
}

const unsupportedSystemRole = (err: unknown) =>
  err instanceof Anthropic.BadRequestError && /role\s*'?system'?\s*is not supported/i.test(err.message);

export function anthropicProvider(opts: AnthropicProviderOptions = {}): CompanionProvider {
  const client = opts.client ?? new Anthropic({ maxRetries: opts.maxRetries ?? 1, timeout: opts.timeoutMs ?? 150_000 });
  const model = opts.model ?? DEFAULT_COMPANION_MODEL;

  function request(input: ModelInput, systemRole: boolean, signal?: AbortSignal) {
    const conversation = input.messages.map((m) => ({ role: m.role, content: m.content }));
    if (input.turnNote && !systemRole) {
      // Older models: the note goes in front of the question instead.
      const last = conversation[conversation.length - 1]!;
      conversation[conversation.length - 1] = { role: 'user', content: `(${input.turnNote})\n\n${last.content}` };
    }
    return client.beta.messages.stream(
      {
        model,
        max_tokens: opts.maxTokens ?? DEFAULT_MAX_TOKENS,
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
        // The current time follows the question as an operator note, outside the cached prefix.
        messages: [...conversation, ...(input.turnNote && systemRole ? [{ role: 'system' as const, content: input.turnNote }] : [])],
        ...(input.userRef ? { metadata: { user_id: input.userRef } } : {}),
      },
      { signal },
    );
  }

  return {
    id: `anthropic:${model}`,
    async *stream(input: ModelInput, signal?: AbortSignal) {
      let systemRole = true;
      for (;;) {
        let started = false;
        // Output tokens arrive with message_delta at the end of each message; until then
        // a cut-off reply is assumed to have used its whole output allowance.
        const maxTokens = opts.maxTokens ?? DEFAULT_MAX_TOKENS;
        // Mutable holder: TypeScript does not track `let` reassignments across loop iterations here.
        const state: { current: BilledUsage | null; hasOutput: boolean } = { current: null, hasOutput: false };
        const seen: BilledUsage[] = [];
        const settled = (u: BilledUsage, hasOutput: boolean): BilledUsage => (hasOutput ? u : { ...u, outputTokens: maxTokens });
        try {
          const stream = request(input, systemRole, signal);
          for await (const event of stream) {
            if (event.type === 'message_start') {
              started = true;
              if (state.current) seen.push(settled(state.current, state.hasOutput));
              state.current = billed(event.message.model ?? model, event.message.usage);
              state.hasOutput = false;
            } else if (event.type === 'message_delta' && state.current) {
              state.current = { ...state.current, outputTokens: event.usage.output_tokens ?? state.current.outputTokens };
              state.hasOutput = event.usage.output_tokens != null;
            } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
              started = true;
              yield { type: 'text', text: event.delta.text };
            }
          }
          const final = await stream.finalMessage();
          yield { type: 'done', stop: stopOf(final.stop_reason), model: final.model, usage: usageOf(final) };
          return;
        } catch (err) {
          if (!started && systemRole && unsupportedSystemRole(err)) {
            systemRole = false;
            continue;
          }
          const partial = state.current ? [...seen, settled(state.current, state.hasOutput)] : seen;
          throw new CompanionStreamError(partial.length ? partial : null, { cause: err });
        }
      }
    },
  };
}
