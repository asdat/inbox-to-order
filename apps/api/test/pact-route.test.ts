import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { applySeed } from '../src/seed/apply';

const app = createApp();
const state = (e: Cloudflare.Env, s: string, params: Record<string, unknown> = {}) =>
  app.request(
    'https://orders.test/api/__pact/state',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ state: s, params }),
    },
    e,
  );
const pactEnv = { ...env, PACT_MODE: '1' } as Cloudflare.Env;

beforeAll(async () => {
  await applySeed(env.DB);
});

describe('POST /api/__pact/state', () => {
  it('does not exist without PACT_MODE', async () => {
    expect((await state(env, 'no messages')).status).toBe(404);
  });

  it('with PACT_MODE seeds the draft state, a session and an approval token', async () => {
    const res = await state(pactEnv, 'office rep with a draft awaiting approval', { withToken: true });
    expect(res.status).toBe(200);
    const out = (await res.json()) as { cookie: string; token: string };
    expect(out.token).toBeTruthy();
    const msg = await app.request(
      'https://orders.test/api/messages/msg_pact',
      { headers: { cookie: out.cookie } },
      pactEnv,
    );
    expect(msg.status).toBe(200);
    const body = (await msg.json()) as { drafts: { id: string; status: string }[] };
    expect(body.drafts[0]).toMatchObject({ id: 'drf_pact', status: 'awaiting_approval' });
  });

  it('"draft already approved" leaves an order and an approved draft', async () => {
    const out = (await (await state(pactEnv, 'draft already approved')).json()) as { cookie: string };
    const orders = (await (
      await app.request('https://orders.test/api/orders', { headers: { cookie: out.cookie } }, pactEnv)
    ).json()) as unknown[];
    expect(orders).toHaveLength(1);
  });
});
