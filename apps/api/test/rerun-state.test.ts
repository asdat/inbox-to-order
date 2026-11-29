import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import * as messages from '../src/db/messages';
import { newId, scopeFor } from '../src/db/scope';
import { applySeed } from '../src/seed/apply';
import { call, login } from './helpers';

const s = () => scopeFor(env.DB, 'build');
let rep: string;
beforeAll(async () => {
  await applySeed(env.DB);
  rep = await login('rep@build.demo');
});
async function messageWith(
  status: Parameters<typeof messages.setStatus>[2],
  purpose: 'prod' | 'eval' = 'prod',
) {
  const id = newId('msg');
  await messages.insert(s(), {
    id,
    source: 'upload',
    from: 'a@b.example',
    subject: 's',
    bodyText: 't',
    r2Key: 'k',
    messageIdHeader: null,
    sampleId: null,
    purpose,
  });
  await messages.setStatus(s(), id, status);
  return id;
}
const rerun = (id: string) =>
  call(`/api/messages/${id}/rerun`, {
    method: 'POST',
    body: JSON.stringify({ provider: 'openai' }),
    cookie: rep,
  });

describe('re-run state checks', () => {
  for (const status of ['approved', 'processing', 'received'] as const) {
    it(`refuses a ${status} message with 409`, async () => {
      const id = await messageWith(status);
      expect((await rerun(id)).status).toBe(409);
      expect((await messages.get(s(), id))!.status).toBe(status);
    });
  }
  it('refuses an eval message with 404', async () => {
    expect((await rerun(await messageWith('failed', 'eval'))).status).toBe(404);
  });
  for (const status of [
    'failed',
    'not_an_order',
    'awaiting_approval',
    'budget_reached',
    'rejected',
  ] as const) {
    it(`allows a ${status} message`, async () => {
      expect((await rerun(await messageWith(status))).status).toBe(202);
    });
  }
});
