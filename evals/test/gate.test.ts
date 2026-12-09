import { describe, expect, it } from 'vitest';
import { gateFailures } from '../src/gate';

const ok = { id: 'a', status: 'awaiting_approval', failureReason: null };

describe('gateFailures', () => {
  it('fails the gate when a case could not run, even with zero thresholds', () => {
    const out = gateFailures({ skuAccuracy: 0 }, { skuAccuracy: 0 }, [
      ok,
      { id: 'b', status: 'failed', failureReason: 'Unexpected error: ANTHROPIC_API_KEY is not set' },
    ]);
    expect(out).toEqual(['1 case did not run: b (Unexpected error: ANTHROPIC_API_KEY is not set)']);
  });
  it('reports metrics below their threshold', () => {
    expect(gateFailures({ skuAccuracy: 0.8 }, { skuAccuracy: 0.9 }, [ok])).toEqual([
      'skuAccuracy: 0.8 < 0.9',
    ]);
  });
  it('passes when every case ran and metrics meet thresholds', () => {
    expect(gateFailures({ skuAccuracy: 0.95 }, { skuAccuracy: 0.9 }, [ok])).toEqual([]);
  });
});
