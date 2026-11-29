import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import { scopeFor } from '../../src/db/scope';

it('scopeFor rejects an empty tenant id', () => {
  expect(() => scopeFor(env.DB, '')).toThrow();
});
it('scope is frozen', () => {
  const s = scopeFor(env.DB, 'office');
  expect(Object.isFrozen(s)).toBe(true);
});
