import { expect, it } from 'vitest';
import { rrf } from '../../src/search/rrf';

it('scores an id ranked first in every list as 1.0', () => {
  const r = rrf([
    [{ id: 'a' }, { id: 'b' }],
    [{ id: 'a' }, { id: 'c' }],
  ]);
  expect(r[0]).toEqual({ id: 'a', score: 1 });
});
it('ranks an id in both lists above one in a single list', () => {
  const r = rrf([
    [{ id: 'x' }, { id: 'both' }],
    [{ id: 'y' }, { id: 'both' }],
  ]);
  expect(r[0]!.id).toBe('both');
});
it('handles a single list', () => {
  expect(rrf([[{ id: 'a' }]])).toEqual([{ id: 'a', score: 1 }]);
});
it('returns nothing for empty lists', () => {
  expect(rrf([[], []])).toEqual([]);
});
