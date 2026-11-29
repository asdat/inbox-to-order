import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { applySeed } from '../src/seed/apply';
import eml from './fixtures/order.eml?raw';
import { call, login } from './helpers';
import { makeBigPdf, makePdf } from './pdf';

let rep: string;
let viewer: string;
let buildRep: string;

beforeAll(async () => {
  await applySeed(env.DB);
  rep = await login('rep@office.demo');
  viewer = await login('viewer@office.demo');
  buildRep = await login('rep@build.demo');
});

function form(fields: Record<string, string | Blob>, cookie: string) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return call('/api/intake', { method: 'POST', body: fd, cookie });
}
const emlBlob = () => new File([eml], 'order.eml', { type: 'message/rfc822' });

describe('POST /api/intake', () => {
  it('stores an uploaded .eml with status received', async () => {
    const res = await form({ eml: emlBlob() }, buildRep);
    expect(res.status).toBe(200);
    const { messageId, duplicate } = (await res.json()) as { messageId: string; duplicate: boolean };
    expect(duplicate).toBe(false);
    const row = await env.DB.prepare('SELECT * FROM inbound_messages WHERE id = ?')
      .bind(messageId)
      .first<Record<string, string>>();
    expect(row?.tenant_id).toBe('build');
    expect(row?.status).toBe('received');
    expect(row?.from_addr).toBe('ivana.kovac@kovac-gradnja.example');
    expect(row?.body_text).toContain('80 vreca cementa');
    const raw = await env.FILES.get(`build/${messageId}/message.json`);
    expect(raw).not.toBeNull();
  });

  it('returns duplicate for the same Message-ID', async () => {
    const first = (await (await form({ eml: emlBlob() }, rep)).json()) as { messageId: string };
    const again = (await (await form({ eml: emlBlob() }, rep)).json()) as {
      messageId: string;
      duplicate: boolean;
    };
    expect(again).toEqual({ messageId: first.messageId, duplicate: true });
  });

  it('stores a PDF with pasted text as one attachment', async () => {
    const pdf = await makePdf(2);
    const res = await form(
      {
        text: 'Please see attached PO',
        from: 'office@lumenlegal.example',
        subject: 'PO 2291',
        pdf: new File([pdf], 'po.pdf', { type: 'application/pdf' }),
      },
      rep,
    );
    expect(res.status).toBe(200);
    const { messageId } = (await res.json()) as { messageId: string };
    expect(await env.FILES.get(`office/${messageId}/po.pdf`)).not.toBeNull();
  });

  it('rejects a PDF over 5 MB with 413', async () => {
    const big = await makeBigPdf(6 * 1024 * 1024);
    const res = await form(
      {
        text: 'x',
        from: 'a@b.example',
        subject: 's',
        pdf: new File([big], 'big.pdf', { type: 'application/pdf' }),
      },
      rep,
    );
    expect(res.status).toBe(413);
    expect(((await res.json()) as { reason: string }).reason).toContain('5 MB');
  });

  it('rejects a PDF over 20 pages with 422', async () => {
    const pdf = await makePdf(21);
    const res = await form(
      {
        text: 'x',
        from: 'a@b.example',
        subject: 's',
        pdf: new File([pdf], 'long.pdf', { type: 'application/pdf' }),
      },
      rep,
    );
    expect(res.status).toBe(422);
    expect(((await res.json()) as { reason: string }).reason).toContain('20 pages');
  });

  it('rejects an empty upload with 400', async () => {
    expect((await form({ subject: 'nothing' }, rep)).status).toBe(400);
  });

  it('forbids a viewer', async () => {
    expect((await form({ eml: emlBlob() }, viewer)).status).toBe(403);
  });
});

describe('samples', () => {
  it('lists only the active tenant samples', async () => {
    const list = (await (await call('/api/samples', { cookie: rep })).json()) as {
      id: string;
      tenantId: string;
    }[];
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((s) => s.tenantId === 'office')).toBe(true);
  });
  it('sends a sample into the inbox', async () => {
    const [s] = (await (await call('/api/samples', { cookie: rep })).json()) as { id: string }[];
    const res = await call(`/api/samples/${s!.id}/send`, { method: 'POST', body: '{}', cookie: rep });
    expect(res.status).toBe(200);
    const { messageId } = (await res.json()) as { messageId: string };
    const row = await env.DB.prepare('SELECT source, sample_id FROM inbound_messages WHERE id = ?')
      .bind(messageId)
      .first<Record<string, string>>();
    expect(row).toEqual({ source: 'sample', sample_id: s!.id });
  });
  it('404s a sample of another tenant', async () => {
    const [b] = (await (await call('/api/samples', { cookie: buildRep })).json()) as { id: string }[];
    expect(
      (await call(`/api/samples/${b!.id}/send`, { method: 'POST', body: '{}', cookie: rep })).status,
    ).toBe(404);
  });
});
