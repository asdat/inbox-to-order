import type { Env } from '../env';
import { fail } from '../http';

export const BUSY = 'The demo is busy, try again in a minute';

/**
 * Claims one of this minute's agent runs, shared by all visitors. The per-user limits do not add up
 * to a global one (the logins are public), so this slows down anyone draining the daily budget.
 * One statement, so simultaneous starts cannot both take the last slot. Scripted runs are free.
 */
export async function takeRunSlot(env: Env, now = new Date()): Promise<boolean> {
  if (env.LLM_FAKE === '1') return true;
  const limit = Number(env.RUNS_PER_MINUTE || '6');
  if (limit < 1) return false;
  const row = await env.DB.prepare(
    `INSERT INTO run_slots (minute, n) VALUES (?, 1)
     ON CONFLICT(minute) DO UPDATE SET n = n + 1 WHERE n < ? RETURNING n`,
  )
    .bind(now.toISOString().slice(0, 16), limit)
    .first<{ n: number }>();
  return row !== null;
}

/** For the HTTP routes: 429 once the minute is full. */
export async function requireRunSlot(env: Env): Promise<void> {
  if (!(await takeRunSlot(env))) fail(429, BUSY);
}
