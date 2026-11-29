import type { Env } from '../env';
import { createAnthropicProvider } from './anthropic';
import { createOpenAIProvider } from './openai';
import { LlmError, type LlmProvider, type ProviderId } from './types';

let fake: ((id: ProviderId) => LlmProvider) | null = null;

/** Registers the provider used when LLM_FAKE=1 (tests, e2e, Pact). */
export function setFakeProvider(factory: ((id: ProviderId) => LlmProvider) | null): void {
  fake = factory;
}

export function providerFor(env: Env, id: ProviderId): LlmProvider {
  if (env.LLM_FAKE === '1') {
    if (!fake) throw new Error('LLM_FAKE=1 but no fake provider is registered');
    return fake(id);
  }
  if (id === 'anthropic') {
    if (!env.ANTHROPIC_API_KEY) throw new LlmError('bad_request', 'ANTHROPIC_API_KEY is not set', false);
    return createAnthropicProvider(env.ANTHROPIC_API_KEY);
  }
  if (!env.OPENAI_API_KEY) throw new LlmError('bad_request', 'OPENAI_API_KEY is not set', false);
  return createOpenAIProvider(env.OPENAI_API_KEY);
}
