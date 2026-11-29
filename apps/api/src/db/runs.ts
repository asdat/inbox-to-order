import type { RunStep } from '@ito/shared';
import { json, newId, nowIso, type TenantScope } from './scope';

export interface Run {
  id: string;
  messageId: string;
  purpose: 'prod' | 'eval';
  provider: string;
  model: string;
  status: 'running' | 'succeeded' | 'failed';
  tokensIn: number;
  tokensOut: number;
  tokensCached: number;
  costUsd: number;
  latencyMs: number;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}
type Row = {
  id: string;
  message_id: string;
  purpose: Run['purpose'];
  provider: string;
  model: string;
  status: Run['status'];
  tokens_in: number;
  tokens_out: number;
  tokens_cached: number;
  cost_usd: number;
  latency_ms: number;
  error: string | null;
  started_at: string;
  finished_at: string | null;
};
const map = (r: Row): Run => ({
  id: r.id,
  messageId: r.message_id,
  purpose: r.purpose,
  provider: r.provider,
  model: r.model,
  status: r.status,
  tokensIn: r.tokens_in,
  tokensOut: r.tokens_out,
  tokensCached: r.tokens_cached,
  costUsd: r.cost_usd,
  latencyMs: r.latency_ms,
  error: r.error,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
});

export async function insert(
  s: TenantScope,
  r: { id: string; messageId: string; purpose: Run['purpose']; provider: string; model: string },
): Promise<void> {
  await s.db
    .prepare(
      'INSERT INTO runs (id, tenant_id, message_id, purpose, provider, model, started_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(r.id, s.tenantId, r.messageId, r.purpose, r.provider, r.model, nowIso())
    .run();
}
export async function finish(
  s: TenantScope,
  id: string,
  f: Pick<Run, 'status' | 'tokensIn' | 'tokensOut' | 'tokensCached' | 'costUsd' | 'latencyMs' | 'error'>,
): Promise<void> {
  await s.db
    .prepare(
      `UPDATE runs SET status = ?, tokens_in = ?, tokens_out = ?, tokens_cached = ?, cost_usd = ?, latency_ms = ?, error = ?, finished_at = ?
       WHERE tenant_id = ? AND id = ?`,
    )
    .bind(
      f.status,
      f.tokensIn,
      f.tokensOut,
      f.tokensCached,
      f.costUsd,
      f.latencyMs,
      f.error,
      nowIso(),
      s.tenantId,
      id,
    )
    .run();
}
export async function get(s: TenantScope, id: string): Promise<Run | null> {
  const r = await s.db
    .prepare('SELECT * FROM runs WHERE tenant_id = ? AND id = ?')
    .bind(s.tenantId, id)
    .first<Row>();
  return r ? map(r) : null;
}
export async function list(
  s: TenantScope,
  opts: { messageId?: string; purpose?: Run['purpose'] } = {},
): Promise<Run[]> {
  const { results } = await s.db
    .prepare(
      `SELECT * FROM runs WHERE tenant_id = ? AND (? IS NULL OR message_id = ?) AND purpose = ?
       ORDER BY started_at DESC LIMIT 200`,
    )
    .bind(s.tenantId, opts.messageId ?? null, opts.messageId ?? null, opts.purpose ?? 'prod')
    .all<Row>();
  return results.map(map);
}
export async function countForMessage(s: TenantScope, messageId: string): Promise<number> {
  const r = await s.db
    .prepare('SELECT count(*) AS n FROM runs WHERE tenant_id = ? AND message_id = ?')
    .bind(s.tenantId, messageId)
    .first<{ n: number }>();
  return r?.n ?? 0;
}

type StepRow = {
  seq: number;
  kind: RunStep['kind'];
  name: string;
  input: string | null;
  output: string | null;
  tokens_in: number;
  tokens_out: number;
  tokens_cached: number;
  cost_usd: number;
  latency_ms: number;
  error: string | null;
};

export async function insertStep(s: TenantScope, runId: string, st: RunStep): Promise<void> {
  await s.db
    .prepare(
      `INSERT INTO run_steps (id, tenant_id, run_id, seq, kind, name, input, output, tokens_in, tokens_out, tokens_cached, cost_usd, latency_ms, error)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      newId('st'),
      s.tenantId,
      runId,
      st.seq,
      st.kind,
      st.name,
      JSON.stringify(st.input ?? null),
      JSON.stringify(st.output ?? null),
      st.tokensIn,
      st.tokensOut,
      st.tokensCached,
      st.costUsd,
      st.latencyMs,
      st.error,
    )
    .run();
}
export async function maxSeq(s: TenantScope, runId: string): Promise<number> {
  const r = await s.db
    .prepare('SELECT max(seq) AS m FROM run_steps WHERE tenant_id = ? AND run_id = ?')
    .bind(s.tenantId, runId)
    .first<{ m: number | null }>();
  return r?.m ?? 0;
}
export async function listSteps(s: TenantScope, runId: string): Promise<RunStep[]> {
  const { results } = await s.db
    .prepare('SELECT * FROM run_steps WHERE tenant_id = ? AND run_id = ? ORDER BY seq')
    .bind(s.tenantId, runId)
    .all<StepRow>();
  return results.map((r) => ({
    seq: r.seq,
    kind: r.kind,
    name: r.name,
    input: json(r.input, null),
    output: json(r.output, null),
    tokensIn: r.tokens_in,
    tokensOut: r.tokens_out,
    tokensCached: r.tokens_cached,
    costUsd: r.cost_usd,
    latencyMs: r.latency_ms,
    error: r.error,
  }));
}
