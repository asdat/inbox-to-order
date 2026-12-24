import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { handleEmail } from '../src/intake/email-handler';
import { applySeed } from '../src/seed/apply';
import orderEml from './fixtures/order.eml?raw';

function fakeMessage(raw: string, to: string, from = 'ivana.kovac@kovac-gradnja.example') {
  const bytes = new TextEncoder().encode(raw);
  return {
    from,
    to,
    raw: new Response(bytes).body!,
    rawSize: bytes.length,
    headers: new Headers(),
    setReject: vi.fn(),
    forward: vi.fn(),
    reply: vi.fn(),
  } as unknown as ForwardableEmailMessage & { setReject: ReturnType<typeof vi.fn> };
}
const ctx = {
  waitUntil: () => undefined,
  passThroughOnException: () => undefined,
} as unknown as ExecutionContext;
const count = async (tenant: string, header: string) =>
  (await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM inbound_messages WHERE tenant_id = ? AND message_id_header = ? AND source = 'email'",
  )
    .bind(tenant, header)
    .first<{ n: number }>())!.n;
const withId = (id: string) => orderEml.replace('<order-1127@kovac-gradnja.example>', id);

beforeAll(async () => {
  await applySeed(env.DB);
});

describe('handleEmail', () => {
  it('stores mail to build@ in the build tenant', async () => {
    const m = fakeMessage(withId('<e1@kovac-gradnja.example>'), 'build@orders.asdat.dev');
    await handleEmail(m, env, ctx);
    expect(m.setReject).not.toHaveBeenCalled();
    expect(await count('build', '<e1@kovac-gradnja.example>')).toBe(1);
    expect(await count('office', '<e1@kovac-gradnja.example>')).toBe(0);
  });

  it('rejects an unknown inbox', async () => {
    const m = fakeMessage(withId('<e2@kovac-gradnja.example>'), 'sales@orders.asdat.dev');
    await handleEmail(m, env, ctx);
    expect(m.setReject).toHaveBeenCalledWith('Unknown inbox');
  });

  it('rejects a sender outside a non-empty allowlist', async () => {
    const strict = { ...env, INTAKE_ALLOWLIST: 'someone@else.example, *@kovac-gradnja.example' };
    const bad = fakeMessage(
      withId('<e3@x.example>'),
      'build@orders.asdat.dev',
      'stranger@not-allowed.example',
    );
    await handleEmail(bad, strict, ctx);
    expect(bad.setReject).toHaveBeenCalledWith('Sender not allowed');
    const good = fakeMessage(withId('<e4@kovac-gradnja.example>'), 'build@orders.asdat.dev');
    await handleEmail(good, strict, ctx);
    expect(good.setReject).not.toHaveBeenCalled();
  });

  it('stores one row when the same Message-ID is delivered twice', async () => {
    for (let i = 0; i < 2; i++)
      await handleEmail(
        fakeMessage(withId('<dup@kovac-gradnja.example>'), 'BUILD@orders.asdat.dev'),
        env,
        ctx,
      );
    expect(await count('build', '<dup@kovac-gradnja.example>')).toBe(1);
  });

  it('rejects an email over the limits with the reason', async () => {
    const huge = withId('<big@kovac-gradnja.example>').replace('Pozdrav,', 'x'.repeat(60_000));
    const m = fakeMessage(huge, 'build@orders.asdat.dev');
    await handleEmail(m, env, ctx);
    expect(m.setReject).toHaveBeenCalledWith(expect.stringMatching(/too long|text/i));
  });

  describe('sender authentication', () => {
    const verifiedFlag = async (header: string) =>
      (await env.DB.prepare(
        'SELECT sender_verified AS v FROM inbound_messages WHERE tenant_id = ? AND message_id_header = ?',
      )
        .bind('build', header)
        .first<{ v: number }>())!.v;
    const pass =
      'Authentication-Results: mx.cloudflare.net; dmarc=pass header.from=kovac-gradnja.example\r\n';
    it('marks a mail verified when our server reports an aligned dmarc pass', async () => {
      const m = fakeMessage(pass + withId('<a1@kovac-gradnja.example>'), 'build@orders.asdat.dev');
      await handleEmail(m, env, ctx);
      expect(await verifiedFlag('<a1@kovac-gradnja.example>')).toBe(1);
    });
    it('ignores a pass the sender forged below our own header', async () => {
      const m = fakeMessage(
        'Authentication-Results: mx.cloudflare.net; dmarc=fail header.from=kovac-gradnja.example\r\n' +
          pass +
          withId('<a2@kovac-gradnja.example>'),
        'build@orders.asdat.dev',
      );
      await handleEmail(m, env, ctx);
      expect(await verifiedFlag('<a2@kovac-gradnja.example>')).toBe(0);
    });
    it('does not verify a mail without the header', async () => {
      const m = fakeMessage(withId('<a3@kovac-gradnja.example>'), 'build@orders.asdat.dev');
      await handleEmail(m, env, ctx);
      expect(await verifiedFlag('<a3@kovac-gradnja.example>')).toBe(0);
    });
    it('does not verify when the envelope sender is not a plain address', async () => {
      const m = fakeMessage(
        pass + withId('<a4@kovac-gradnja.example>'),
        'build@orders.asdat.dev',
        '"x;y"@kovac-gradnja.example',
      );
      await handleEmail(m, env, ctx);
      expect(await verifiedFlag('<a4@kovac-gradnja.example>')).toBe(0);
    });
  });
});
