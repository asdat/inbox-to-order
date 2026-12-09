import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { applySeed } from '../../src/seed/apply';
import { DEMO_PASSWORD } from '../../src/seed/users';
import { call, json, login } from '../helpers';

beforeAll(async () => {
  await applySeed(env.DB);
});

describe('auth', () => {
  it('rejects a bad password with 401', async () => {
    const res = await call('/api/auth/login', json({ email: 'rep@office.demo', password: 'nope' }));
    expect(res.status).toBe(401);
  });

  it('logs the office rep into the office tenant', async () => {
    const cookie = await login('rep@office.demo');
    expect(cookie).toMatch(/^session=/);
    const me = (await (await call('/api/me', { cookie })).json()) as { activeTenant: string; role: string };
    expect(me.activeTenant).toBe('office');
    expect(me.role).toBe('rep');
  });

  it('sets a script-readable signed-in marker on login and clears it on logout', async () => {
    const res = await call('/api/auth/login', json({ email: 'rep@office.demo', password: DEMO_PASSWORD }));
    const marker = res.headers.getSetCookie().find((c) => c.startsWith('signed_in=1'));
    expect(marker).toBeDefined();
    expect(marker).not.toMatch(/HttpOnly/i);
    const out = await call('/api/auth/logout', json({}));
    expect(out.headers.getSetCookie().some((c) => /^signed_in=;.*Max-Age=0/i.test(c))).toBe(true);
  });

  it('forbids a rep from switching tenants', async () => {
    const cookie = await login('rep@office.demo');
    const res = await call('/api/session/tenant', { ...json({ tenantId: 'build' }), cookie });
    expect(res.status).toBe(403);
  });

  it('opens the admin on office, the company the samples and README start with', async () => {
    const cookie = await login('admin@demo');
    const me = (await (await call('/api/me', { cookie })).json()) as { activeTenant: string };
    expect(me.activeTenant).toBe('office');
  });

  it('lets the admin switch tenants', async () => {
    const cookie = await login('admin@demo');
    const res = await call('/api/session/tenant', { ...json({ tenantId: 'build' }), cookie });
    expect(res.status).toBe(200);
    const next = (res.headers.get('set-cookie') ?? '').split(';')[0]!;
    const me = (await (await call('/api/me', { cookie: next })).json()) as {
      activeTenant: string;
      tenants: unknown[];
    };
    expect(me.activeTenant).toBe('build');
    expect(me.tenants).toHaveLength(2);
  });

  it('rejects an unknown tenant for the admin', async () => {
    const cookie = await login('admin@demo');
    const res = await call('/api/session/tenant', { ...json({ tenantId: 'nope' }), cookie });
    expect(res.status).toBe(404);
  });

  it('rejects a tampered cookie with 401', async () => {
    const cookie = await login('rep@office.demo');
    const res = await call('/api/me', { cookie: cookie.slice(0, -3) + 'abc' });
    expect(res.status).toBe(401);
  });

  it('rejects no cookie with 401', async () => {
    expect((await call('/api/me')).status).toBe(401);
  });

  it('rejects a mutating call that is not JSON with 415', async () => {
    const cookie = await login('admin@demo');
    const res = await call('/api/session/tenant', {
      method: 'POST',
      body: 'tenantId=build',
      headers: { 'content-type': 'text/plain' },
      cookie,
    });
    expect(res.status).toBe(415);
  });

  it('logout clears the cookie', async () => {
    const cookie = await login('rep@office.demo');
    const res = await call('/api/auth/logout', {
      method: 'POST',
      cookie,
      headers: { 'content-type': 'application/json' },
    });
    expect(res.headers.get('set-cookie')).toMatch(/session=;|Max-Age=0/);
  });
});

describe('tenant binding hardening', () => {
  it('rejects a session whose active tenant differs from its home tenant', async () => {
    const { issue } = await import('../../src/auth/session');
    const token = await issue(env.SESSION_SECRET, {
      sub: 'usr_office_rep',
      name: 'x',
      role: 'admin',
      tid: 'office',
      act: 'build',
    });
    expect((await call('/api/me', { cookie: `session=${token}` })).status).toBe(401);
  });
  it('forbids a tenant-bound admin from switching tenants', async () => {
    const { issue } = await import('../../src/auth/session');
    const token = await issue(env.SESSION_SECRET, {
      sub: 'x',
      name: 'x',
      role: 'admin',
      tid: 'office',
      act: 'office',
    });
    const res = await call('/api/session/tenant', {
      ...json({ tenantId: 'build' }),
      cookie: `session=${token}`,
    });
    expect(res.status).toBe(403);
  });
});
