import * as drafts from '../db/drafts';
import * as messages from '../db/messages';
import * as runs from '../db/runs';
import { newId, scopeFor } from '../db/scope';
import * as tenants from '../db/tenants';
import type { Env } from '../env';
import { storeInbound } from '../intake/store';
import { SAMPLES } from '../samples';
import { indexCatalog } from '../search/index-catalog';
import { applySeed } from '../seed/apply';
import { HISTORY } from './history';

async function wipeFiles(env: Env, tenantIds: string[]) {
  for (const t of tenantIds) {
    let cursor: string | undefined;
    do {
      const page = await env.FILES.list({ prefix: `${t}/`, cursor });
      if (page.objects.length) await env.FILES.delete(page.objects.map((o) => o.key));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
}

/** Re-inserts the recorded history so a fresh demo opens on a populated inbox. */
export async function insertHistory(env: Env): Promise<void> {
  const now = Date.now();
  for (const h of HISTORY) {
    const sample = SAMPLES.find((x) => x.id === h.sampleId && x.tenantId === h.tenantId);
    if (!sample) continue;
    const s = scopeFor(env.DB, h.tenantId);
    const { messageId } = await storeInbound(
      env,
      s,
      { ...sample.input, messageIdHeader: `history:${h.sampleId}`, sampleId: h.sampleId },
      'sample',
    );
    const at = new Date(now - h.minutesAgo * 60_000).toISOString();
    await env.DB.prepare('UPDATE inbound_messages SET received_at = ? WHERE tenant_id = ? AND id = ?')
      .bind(at, h.tenantId, messageId)
      .run();
    await messages.setStatus(s, messageId, h.status);
    const runId = newId('run');
    await runs.insert(s, {
      id: runId,
      messageId,
      purpose: 'prod',
      provider: h.run.provider,
      model: h.run.model,
    });
    for (const step of h.run.steps) await runs.insertStep(s, runId, step);
    await runs.finish(s, runId, h.run);
    await env.DB.prepare('UPDATE runs SET started_at = ?, finished_at = ? WHERE tenant_id = ? AND id = ?')
      .bind(at, at, h.tenantId, runId)
      .run();
    await drafts.insert(s, { id: newId('drf'), messageId, runId, ...h.draft, extracted: h.draft.extracted });
  }
}

/** Nightly: back to the seed plus history. Today's spend is kept so the budget can't be reset by a reset. */
export async function resetDemo(env: Env): Promise<void> {
  const ids = (await tenants.list(env.DB)).map((t) => t.id);
  await applySeed(env.DB);
  await env.DB.prepare("DELETE FROM llm_spend WHERE day < date('now')").run();
  await env.DB.prepare("DELETE FROM run_slots WHERE minute < date('now')").run();
  await wipeFiles(env, [...new Set([...ids, ...(await tenants.list(env.DB)).map((t) => t.id)])]);
  await insertHistory(env);
  for (const t of await tenants.list(env.DB)) await indexCatalog(env, t.id);
}
