import { seedRows, wipeSql } from './apply';

const lit = (v: string | number | null) =>
  v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replace(/'/g, "''")}'`;

/** The same seed as applySeed, as a SQL script for `wrangler d1 execute --file`. */
export async function seedSql(): Promise<string> {
  const lines = wipeSql();
  for (const r of await seedRows()) {
    const cols = Object.keys(r.values);
    lines.push(
      `INSERT INTO ${r.table} (${cols.join(', ')}) VALUES (${Object.values(r.values).map(lit).join(', ')});`,
    );
  }
  return lines.join('\n') + '\n';
}
