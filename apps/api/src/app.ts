import { Hono } from 'hono';
import type { Env } from './env';

export type AppVars = Record<string, unknown>;
export type AppEnv = { Bindings: Env; Variables: AppVars };

export function createApp() {
  const app = new Hono<AppEnv>().basePath('/api');
  app.get('/health', (c) => c.json({ ok: true }));
  return app;
}
