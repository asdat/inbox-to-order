import { describe, expect, it } from 'vitest';
import { costUsd, PRICES } from '../../src/llm/pricing';
import { DEFAULT_MODELS } from '../../src/seed/types';

describe('costUsd', () => {
  const table = {
    'test-model': {
      provider: 'anthropic' as const,
      inPerMTok: 1,
      outPerMTok: 2,
      cachedInPerMTok: 0.1,
      cacheWritePerMTok: 1.25,
    },
  };
  it('prices uncached, cached and output tokens separately', () => {
    const usd = costUsd(
      'test-model',
      { inputTokens: 1_000_000, cachedInputTokens: 400_000, cacheWriteTokens: 0, outputTokens: 500_000 },
      table,
    );
    expect(usd).toBeCloseTo(0.6 + 0.04 + 1.0, 10);
  });
  it('prices cache writes and does not double count them as plain input', () => {
    const usd = costUsd(
      'test-model',
      { inputTokens: 1_000_000, cachedInputTokens: 0, cacheWriteTokens: 1_000_000, outputTokens: 0 },
      table,
    );
    expect(usd).toBeCloseTo(1.25, 10);
  });
  it('throws for an unknown model', () => {
    expect(() =>
      costUsd('nope', { inputTokens: 1, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 1 }),
    ).toThrow(/Unknown model nope/);
  });
  it('has a price for every default model', () => {
    for (const p of Object.values(DEFAULT_MODELS))
      for (const m of Object.values(p)) expect(PRICES[m]).toBeDefined();
  });
});
