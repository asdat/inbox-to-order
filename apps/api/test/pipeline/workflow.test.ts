import { introspectWorkflow } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as drafts from '../../src/db/drafts';
import { scopeFor } from '../../src/db/scope';
import { FakeProvider, structuredResult, toolCallResult } from '../../src/llm/fake';
import { setFakeProvider } from '../../src/llm/select';
import { applySeed } from '../../src/seed/apply';
import { call, login } from '../helpers';
import { kovacExtracted, kovacProposal } from './fixtures';

const happy = () =>
  new FakeProvider([
    structuredResult(kovacExtracted),
    toolCallResult({ name: 'proposeDraftOrder', input: kovacProposal }),
  ]);

beforeAll(async () => {
  await applySeed(env.DB);
});
afterEach(() => setFakeProvider(null));

describe('ProcessOrder workflow', () => {
  it('a sample send starts one workflow that produces a draft', async () => {
    await using wf = await introspectWorkflow(env.PROCESS_ORDER);
    setFakeProvider(() => happy());
    const rep = await login('rep@build.demo');
    const res = await call('/api/samples/bm-clean-1/send', { method: 'POST', body: '{}', cookie: rep });
    const { messageId } = (await res.json()) as { messageId: string };
    const instances = await wf.get();
    expect(instances).toHaveLength(1);
    await instances[0]!.waitForStatus('complete');
    const [d] = await drafts.listByMessage(scopeFor(env.DB, 'build'), messageId);
    expect(d).toMatchObject({ status: 'awaiting_approval', customerId: 'cus_kg-0142' });
    expect(await env.PROCESS_ORDER.get(`${messageId}-0`)).toBeTruthy();
  });

  it('re-run starts a new instance with the chosen provider', async () => {
    await using wf = await introspectWorkflow(env.PROCESS_ORDER);
    let asked: string[] = [];
    setFakeProvider((id) => {
      asked.push(id);
      return happy();
    });
    const rep = await login('rep@build.demo');
    const { messageId } = (await (
      await call('/api/samples/bm-clean-1/send', {
        method: 'POST',
        body: '{}',
        cookie: rep,
        headers: { 'x-test': '2' },
      })
    ).json()) as { messageId: string };
    const first = await wf.get();
    await Promise.all(first.map((i) => i.waitForStatus('complete')));
    asked = [];
    const rr = await call(`/api/messages/${messageId}/rerun`, {
      method: 'POST',
      body: JSON.stringify({ provider: 'anthropic' }),
      cookie: rep,
    });
    expect(rr.status).toBe(202);
    const all = await wf.get();
    expect(all.length).toBe(first.length + 1);
    await all.at(-1)!.waitForStatus('complete');
    expect(asked).toEqual(['anthropic']);
    const live = (await drafts.listByMessage(scopeFor(env.DB, 'build'), messageId)).filter(
      (d) => d.status === 'awaiting_approval',
    );
    expect(live).toHaveLength(1);
  });

  it('re-run is forbidden for a viewer and 404s across tenants', async () => {
    const viewer = await login('viewer@build.demo');
    expect(
      (
        await call('/api/messages/msg_x/rerun', {
          method: 'POST',
          body: JSON.stringify({ provider: 'openai' }),
          cookie: viewer,
        })
      ).status,
    ).toBe(403);
    const officeRep = await login('rep@office.demo');
    expect(
      (
        await call('/api/messages/msg_x/rerun', {
          method: 'POST',
          body: JSON.stringify({ provider: 'openai' }),
          cookie: officeRep,
        })
      ).status,
    ).toBe(404);
  });
});
