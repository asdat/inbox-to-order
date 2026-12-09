import { describe, expect, it } from 'vitest';
import { fmtSec } from '../src/format';

describe('fmtSec', () => {
  it('shows milliseconds under one second, so a fast run is not 0.0 s', () => {
    expect(fmtSec(6)).toBe('6 ms');
    expect(fmtSec(999)).toBe('999 ms');
  });
  it('shows seconds with one decimal from one second up', () => {
    expect(fmtSec(1000)).toBe('1.0 s');
    expect(fmtSec(12_345)).toBe('12.3 s');
  });
});
