import * as spend from '../db/spend';
import type { Env } from '../env';

/** True while today's LLM spend is below the demo's daily budget. */
export async function canSpend(env: Env, day = spend.today()): Promise<boolean> {
  return (await spend.get(env.DB, day)) < Number(env.DAILY_BUDGET_USD || '2');
}

export const recordSpend = (env: Env, usd: number, day = spend.today()) => spend.add(env.DB, day, usd);
