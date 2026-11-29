import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { requireJson } from './auth/middleware';
import type { SessionClaims } from './auth/session';
import type { TenantScope } from './db/scope';
import type { Env } from './env';
import { adminRoutes } from './routes/admin';
import { authRoutes } from './routes/auth';
import { dashboardRoutes } from './routes/dashboard';
import { draftRoutes } from './routes/drafts';
import { intakeRoutes } from './routes/intake';
import { messageRoutes } from './routes/messages';
import { pactRoutes } from './routes/pact';

export type AppVars = { session: SessionClaims; scope: TenantScope };
export type AppEnv = { Bindings: Env; Variables: AppVars };

export function createApp() {
  const app = new Hono<AppEnv>().basePath('/api');
  app.onError((err, c) => {
    if (err instanceof HTTPException) return err.getResponse();
    console.error(err);
    return c.json({ reason: 'Internal error' }, 500);
  });
  app.use('*', requireJson());
  app.get('/health', (c) => c.json({ ok: true }));
  app.route('/', authRoutes);
  app.route('/', intakeRoutes);
  app.route('/', adminRoutes);
  app.route('/', messageRoutes);
  app.route('/', draftRoutes);
  app.route('/', pactRoutes);
  // Catch-all session guard: keep last.
  app.route('/', dashboardRoutes);
  return app;
}
