// Global LLM spend per UTC day (not tenant-scoped): the demo budget is shared.

export const today = () => new Date().toISOString().slice(0, 10);

export async function add(db: D1Database, day: string, usd: number): Promise<void> {
  if (usd <= 0) return;
  await db
    .prepare(
      'INSERT INTO llm_spend (day, cost_usd) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET cost_usd = cost_usd + excluded.cost_usd',
    )
    .bind(day, usd)
    .run();
}
export async function get(db: D1Database, day: string): Promise<number> {
  const r = await db
    .prepare('SELECT cost_usd AS c FROM llm_spend WHERE day = ?')
    .bind(day)
    .first<{ c: number }>();
  return r?.c ?? 0;
}
