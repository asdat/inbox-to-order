import { exports } from 'cloudflare:workers';
import { expect, it } from 'vitest';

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
