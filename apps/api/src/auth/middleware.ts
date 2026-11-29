import { getCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../app';
import { scopeFor } from '../db/scope';
import { fail } from '../http';
import { read, SESSION_COOKIE, type Role } from './session';

export const requireSession = () =>
  createMiddleware<AppEnv>(async (c, next) => {
    const token = getCookie(c, SESSION_COOKIE);
    const claims = token ? await read(c.env.SESSION_SECRET, token) : null;
    if (!claims) fail(401, 'Sign in required');
    c.set('session', claims);
    c.set('scope', scopeFor(c.env.DB, claims.act));
    await next();
  });

export const requireRole = (...roles: Role[]) =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (!roles.includes(c.var.session.role)) fail(403, 'Your role cannot do this');
    await next();
  });

/** Mutating requests must be JSON (CSRF hardening together with SameSite=Lax); multipart is allowed on intake. */
export const requireJson = () =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
      const ct = c.req.header('content-type') ?? '';
      const multipartOk = c.req.path === '/api/intake' && ct.startsWith('multipart/form-data');
      if (!ct.startsWith('application/json') && !multipartOk) fail(415, 'Send application/json');
    }
    await next();
  });
