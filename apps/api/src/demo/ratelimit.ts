import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../app';
import type { Env } from '../env';
import { fail } from '../http';

/** 429s once the binding's per-key budget is spent. Key = signed-in user + client IP. */
export const limitBy = (binding: (env: Env) => RateLimit, prefix: string) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const ip = c.req.header('cf-connecting-ip') ?? 'unknown';
    const { success } = await binding(c.env).limit({ key: `${prefix}:${c.var.session.sub}:${ip}` });
    if (!success) fail(429, 'Too many requests, try again in a minute');
    await next();
  });
