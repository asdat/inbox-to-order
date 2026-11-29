import { expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../../src/auth/password';

it('hashes with pbkdf2 100000 and verifies', async () => {
  const h = await hashPassword('s3cret');
  expect(h).toMatch(/^pbkdf2\$100000\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
  expect(await verifyPassword('s3cret', h)).toBe(true);
  expect(await verifyPassword('wrong', h)).toBe(false);
});
it('two hashes of the same password differ (random salt)', async () => {
  expect(await hashPassword('x')).not.toBe(await hashPassword('x'));
});
it('rejects malformed stored hashes', async () => {
  expect(await verifyPassword('x', 'garbage')).toBe(false);
});
