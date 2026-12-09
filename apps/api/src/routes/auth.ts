import { Hono, type Context } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import type { AppEnv } from '../app';
import { requireSession, requireSuperAdmin } from '../auth/middleware';
import { verifyPassword } from '../auth/password';
import { issue, SESSION_COOKIE, SESSION_TTL_S, type SessionClaims } from '../auth/session';
import * as tenants from '../db/tenants';
import * as users from '../db/users';
import { fail } from '../http';

/** The super-admin starts where the samples and the README start; the switcher reaches the rest. */
const ADMIN_START_TENANT = 'office';
const SIGNED_IN_COOKIE = 'signed_in';

const Login = z.object({ email: z.string().min(1), password: z.string().min(1) });

async function setSession(c: Context<AppEnv>, claims: Omit<SessionClaims, 'exp'>) {
  const token = await issue(c.env.SESSION_SECRET, claims);
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_S,
  });
  // Not a credential: lets the dashboard skip the /api/me probe (and its 401) for visitors.
  setCookie(c, SIGNED_IN_COOKIE, '1', { secure: true, sameSite: 'Lax', path: '/', maxAge: SESSION_TTL_S });
}

export const authRoutes = new Hono<AppEnv>()
  .post('/auth/login', async (c) => {
    const body = Login.safeParse(await c.req.json().catch(() => null));
    if (!body.success) fail(400, 'Email and password are required');
    const user = await users.byEmail(c.env.DB, body.data.email);
    if (!user || !(await verifyPassword(body.data.password, user.passwordHash)))
      fail(401, 'Wrong email or password');
    const all = user.tenantId ? [] : await tenants.list(c.env.DB);
    const act = user.tenantId ?? (all.find((t) => t.id === ADMIN_START_TENANT) ?? all[0])?.id;
    if (!act) fail(500, 'No tenants configured');
    await setSession(c, { sub: user.id, name: user.name, role: user.role, tid: user.tenantId, act });
    return c.json({ ok: true });
  })
  .post('/auth/logout', (c) => {
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
    deleteCookie(c, SIGNED_IN_COOKIE, { path: '/', secure: true });
    return c.json({ ok: true });
  })
  .get('/me', requireSession(), async (c) => {
    const s = c.var.session;
    const all = await tenants.list(c.env.DB);
    const visible = s.tid ? all.filter((t) => t.id === s.tid) : all;
    return c.json({
      user: { id: s.sub, name: s.name },
      role: s.role,
      activeTenant: s.act,
      tenants: visible.map((t) => ({
        id: t.id,
        name: t.name,
        niche: t.niche,
        provider: t.settings.provider,
        models: t.settings.models,
        inboxAddress: t.settings.inboxAddress,
      })),
    });
  })
  .post('/session/tenant', requireSession(), requireSuperAdmin(), async (c) => {
    const body = z.object({ tenantId: z.string() }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) fail(400, 'tenantId is required');
    if (!(await tenants.get(c.env.DB, body.data.tenantId))) fail(404, 'Unknown tenant');
    const { exp: _exp, ...rest } = c.var.session;
    await setSession(c, { ...rest, act: body.data.tenantId });
    return c.json({ ok: true, activeTenant: body.data.tenantId });
  });
