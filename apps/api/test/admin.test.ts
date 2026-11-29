import { env } from 'cloudflare:workers';
import { beforeAll, expect, it } from 'vitest';
import { applySeed } from '../src/seed/apply';
import { call, login } from './helpers';

// admin@demo is a public demo login, so operations need the operator token, not a session.
const ops = { authorization: 'Bearer test-evals' };

beforeAll(async () => {
  await applySeed(env.DB);
});

it('reindex needs the operator token, even for the demo admin', async () => {
  const admin = await login('admin@demo');
  expect((await call('/api/admin/reindex', { method: 'POST', body: '{}', cookie: admin })).status).toBe(401);
  const res = await call('/api/admin/reindex', { method: 'POST', body: '{}', headers: ops });
  expect(res.status).toBe(200);
  // No Vectorize locally, so nothing is embedded.
  expect(await res.json()).toEqual({ indexed: { build: 0, office: 0 } });
});

it('reset needs the operator token and restores the demo', async () => {
  const admin = await login('admin@demo');
  expect((await call('/api/admin/reset', { method: 'POST', body: '{}', cookie: admin })).status).toBe(401);
  const res = await call('/api/admin/reset', { method: 'POST', body: '{}', headers: ops });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
  const n = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM inbound_messages WHERE tenant_id = 'office'",
  ).first<{
    n: number;
  }>();
  expect(n!.n).toBe(2);
});
