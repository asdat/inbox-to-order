import { env } from 'cloudflare:workers';
import { beforeAll, expect, it } from 'vitest';
import { applySeed } from '../src/seed/apply';
import { call, login } from './helpers';

beforeAll(async () => {
  await applySeed(env.DB);
});

it('reindex is super-admin only and reports per-tenant counts', async () => {
  const rep = await login('rep@office.demo');
  expect((await call('/api/admin/reindex', { method: 'POST', body: '{}', cookie: rep })).status).toBe(403);
  const admin = await login('admin@demo');
  const res = await call('/api/admin/reindex', { method: 'POST', body: '{}', cookie: admin });
  expect(res.status).toBe(200);
  // No Vectorize locally, so nothing is embedded.
  expect(await res.json()).toEqual({ indexed: { build: 0, office: 0 } });
});
