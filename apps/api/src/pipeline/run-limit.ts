import type { Env } from '../env';
import { fail } from '../http';

export const BUSY = 'The demo is busy, try again in a minute';
const FREE = 'free';

/**
 * Claims one of this minute's agent runs, shared by all visitors. The per-user limits do not add up
 * to a global one (the logins are public), so this slows down anyone draining the daily budget.
 * Returns the claimed slot, or null when the minute is full. Give it back with releaseRunSlot if no
 * run starts after all. One statement, so simultaneous starts cannot both take the last slot. Scripted runs are free.
 */
export async function takeRunSlot(env: Env, now = new Date()): Promise<string | null> {
  if (env.LLM_FAKE === '1') return FREE;
  const limit = Number(env.RUNS_PER_MINUTE || '6');
  if (limit < 1) return null;
  const minute = now.toISOString().slice(0, 16);
  const row = await env.DB.prepare(
    `INSERT INTO run_slots (minute, n) VALUES (?, 1)
     ON CONFLICT(minute) DO UPDATE SET n = n + 1 WHERE n < ? RETURNING n`,
  )
    .bind(minute, limit)
    .first<{ n: number }>();
  return row ? minute : null;
}

/** Hands back a slot that started no run: a duplicate message or a re-run that was refused. */
export async function releaseRunSlot(env: Env, slot: string): Promise<void> {
  if (slot === FREE) return;
  await env.DB.prepare('UPDATE run_slots SET n = n - 1 WHERE minute = ? AND n > 0').bind(slot).run();
}

/** For the HTTP routes: 429 once the minute is full. */
export async function requireRunSlot(env: Env): Promise<string> {
  const slot = await takeRunSlot(env);
  if (slot === null) fail(429, BUSY);
  return slot;
}
