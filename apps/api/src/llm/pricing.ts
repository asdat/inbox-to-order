import type { ProviderId, Usage } from './types';

export interface Price {
  provider: ProviderId;
  inPerMTok: number;
  outPerMTok: number;
  cachedInPerMTok: number;
  cacheWritePerMTok: number;
}

// USD per million tokens. Verified 2026-11-29: Anthropic from the claude-api skill's model table
// (cache read 0.1×, cache write 1.25× of input; Sonnet 5.5 cache read $0.10). OpenAI values: last known list prices,
// re-check against openai.com/api/pricing before deploy. Every model a tenant can select must be listed here.
export const PRICES: Record<string, Price> = {
  'claude-sonnet-5-5': {
    provider: 'anthropic',
    inPerMTok: 2,
    outPerMTok: 10,
    cachedInPerMTok: 0.1,
    cacheWritePerMTok: 2.5,
  },
  'claude-haiku-5-5': {
    provider: 'anthropic',
    inPerMTok: 0.1,
    outPerMTok: 0.5,
    cachedInPerMTok: 0.01,
    cacheWritePerMTok: 0.125,
  },
  'claude-opus-5-5': {
    provider: 'anthropic',
    inPerMTok: 4,
    outPerMTok: 20,
    cachedInPerMTok: 0.2,
    cacheWritePerMTok: 5,
  },
  'gpt-5': {
    provider: 'openai',
    inPerMTok: 1.25,
    outPerMTok: 10,
    cachedInPerMTok: 0.125,
    cacheWritePerMTok: 0,
  },
  'gpt-5-mini': {
    provider: 'openai',
    inPerMTok: 0.25,
    outPerMTok: 2,
    cachedInPerMTok: 0.025,
    cacheWritePerMTok: 0,
  },
};

/**
 * Cost of one call. `inputTokens` is the total prompt size including cached reads and cache writes;
 * the uncached remainder is billed at the plain input rate.
 */
export function costUsd(model: string, u: Usage, table: Record<string, Price> = PRICES): number {
  const p = table[model];
  if (!p) throw new Error(`Unknown model ${model}: add it to pricing.ts`);
  const plain = Math.max(0, u.inputTokens - u.cachedInputTokens - u.cacheWriteTokens);
  return (
    (plain * p.inPerMTok +
      u.cachedInputTokens * p.cachedInPerMTok +
      u.cacheWriteTokens * p.cacheWritePerMTok +
      u.outputTokens * p.outPerMTok) /
    1e6
  );
}
