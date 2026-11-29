import { Hono } from 'hono';
import type { AppEnv } from '../app';
import { requireSession, requireSuperAdmin } from '../auth/middleware';
import * as tenants from '../db/tenants';
import { indexCatalog } from '../search/index-catalog';

export const adminRoutes = new Hono<AppEnv>().post(
  '/admin/reindex',
  requireSession(),
  requireSuperAdmin(),
  async (c) => {
    const indexed: Record<string, number> = {};
    for (const t of await tenants.list(c.env.DB)) indexed[t.id] = await indexCatalog(c.env, t.id);
    return c.json({ indexed });
  },
);
