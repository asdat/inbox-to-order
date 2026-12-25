import { env, exports } from 'cloudflare:workers';
import { beforeEach, expect, it, vi } from 'vitest';
import { handleEmail } from '../src/intake/email-handler';
import { takeRunSlot } from '../src/pipeline/run-limit';
import { applySeed } from '../src/seed/apply';
import orderEml from './fixtures/order.eml?raw';

const live = { ...env, LLM_FAKE: '0', RUNS_PER_MINUTE: '2' } as unknown as Cloudflare.Env;
const at = new Date('2026-12-25T10:00:30Z');

beforeEach(async () => {
  await applySeed(env.DB);
  await env.DB.prepare('DELETE FROM run_slots').run();
});

it('allows the limit per minute across all visitors, then opens again the next minute', async () => {
  expect(await takeRunSlot(live, at)).toBe(true);
  expect(await takeRunSlot(live, at)).toBe(true);
  expect(await takeRunSlot(live, at)).toBe(false);
  expect(await takeRunSlot(live, new Date(at.getTime() + 60_000))).toBe(true);
});

it('counts simultaneous starts atomically', async () => {
  const got = await Promise.all(Array.from({ length: 6 }, () => takeRunSlot(live, at)));
  expect(got.filter(Boolean)).toHaveLength(2);
});

it('does not limit scripted runs, which cost nothing', async () => {
  const fake = { ...live, LLM_FAKE: '1' } as Cloudflare.Env;
  for (let i = 0; i < 5; i++) expect(await takeRunSlot(fake, at)).toBe(true);
});

it('refuses email once the minute is full and stores nothing', async () => {
  const full = { ...live, RUNS_PER_MINUTE: '0' } as unknown as Cloudflare.Env;
  const bytes = new TextEncoder().encode(orderEml.replace('order-1127@', 'slots@'));
  const m = {
    from: 'ivana.kovac@kovac-gradnja.example',
    to: 'build@orders.asdat.dev',
    raw: new Response(bytes).body!,
    rawSize: bytes.length,
    headers: new Headers(),
    setReject: vi.fn(),
  } as unknown as ForwardableEmailMessage;
  await handleEmail(m, full, {} as ExecutionContext);
  expect(m.setReject).toHaveBeenCalledWith('The demo is busy, try again in a minute');
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM inbound_messages WHERE message_id_header LIKE '%slots@%'",
  ).first<{ n: number }>();
  expect(row!.n).toBe(0);
});

const login = async (e: Cloudflare.Env) => {
  const res = await exports.default.fetch('http://x/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'rep@office.demo', password: 'demo-orders-2026' }),
  });
  void e;
  return res.headers.get('set-cookie')!.split(';')[0]!;
};

it('answers 429 on samples and re-runs once the minute is full', async () => {
  const { createApp } = await import('../src/app');
  const app = createApp();
  const full = { ...live, RUNS_PER_MINUTE: '0' } as unknown as Cloudflare.Env;
  const headers = { cookie: await login(full), 'content-type': 'application/json' };
  const post = (path: string, body: unknown) =>
    app.request('http://x' + path, { method: 'POST', headers, body: JSON.stringify(body) }, full);
  expect((await post('/api/samples/of-clean-1/send', {})).status).toBe(429);

  await env.DB.prepare(
    `INSERT INTO inbound_messages (id, tenant_id, source, from_addr, subject, body_text, r2_key, status, received_at)
     VALUES ('msg_slot', 'office', 'upload', 'a@b.example', 's', 't', 'k', 'failed', '2026-12-25T10:00:00Z')`,
  ).run();
  expect((await post('/api/messages/msg_slot/rerun', { provider: 'openai' })).status).toBe(429);
  const msg = await env.DB.prepare("SELECT status FROM inbound_messages WHERE id = 'msg_slot'").first<{
    status: string;
  }>();
  expect(msg!.status).toBe('failed');
});
