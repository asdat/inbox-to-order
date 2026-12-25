import { env, exports } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import worker from '../src/index';

it('GET /api/health returns ok', async () => {
  const res = await exports.default.fetch('http://x/api/health');
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
});

it('plain HTTP on a public host redirects to HTTPS', async () => {
  const res = await exports.default.fetch('http://orders.asdat.dev/login?next=/inbox', {
    redirect: 'manual',
  });
  expect(res.status).toBe(301);
  expect(res.headers.get('location')).toBe('https://orders.asdat.dev/login?next=/inbox');
});

it('plain HTTP on localhost is served, for wrangler dev', async () => {
  const res = await exports.default.fetch('http://localhost:8787/api/health');
  expect(res.status).toBe(200);
});

it('responses carry the security headers', async () => {
  const res = await exports.default.fetch('https://orders.asdat.dev/api/health');
  expect(res.headers.get('strict-transport-security')).toContain('max-age=');
  expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'self'");
  expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
  expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
});

it('refuses to serve a public host with the local development secrets', async () => {
  const ctx = {} as ExecutionContext;
  for (const dev of [{ SESSION_SECRET: 'local-dev-only-never-deploy' }, { EVALS_TOKEN: 'local-dev-only' }]) {
    const e = { ...env, ...dev } as Cloudflare.Env;
    const pub = await worker.fetch(new Request('https://orders.asdat.dev/api/health'), e, ctx);
    expect(pub.status).toBe(500);
    const local = await worker.fetch(new Request('http://localhost:8787/api/health'), e, ctx);
    expect(local.status).toBe(200);
  }
});
