import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../src/api/client';

const respond = (status: number, body: unknown) =>
  vi.fn(
    async (_url: string, _init?: RequestInit) =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  );

afterEach(() => vi.unstubAllGlobals());

describe('api client', () => {
  it('sends approve as JSON with the token, same-origin', async () => {
    const f = respond(200, { orderId: 'ord_1', number: 'NB-1001', replyId: 'out_1' });
    vi.stubGlobal('fetch', f);
    const out = await api.approve('drf_1', 'tok');
    expect(out.number).toBe('NB-1001');
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('/api/drafts/drf_1/approve');
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
    expect(init?.credentials).toBe('same-origin');
    expect(JSON.parse(String(init?.body))).toEqual({ token: 'tok' });
  });

  it('turns an error response into ApiError with status and reason', async () => {
    vi.stubGlobal('fetch', respond(409, { reason: 'Draft changed since approval was requested' }));
    const err = await api.approve('drf_1', 'tok').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, reason: 'Draft changed since approval was requested' });
  });

  it('keeps a reason when the body is not JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Bad gateway', { status: 502 })),
    );
    await expect(api.me()).rejects.toMatchObject({ status: 502, reason: 'Request failed (502)' });
  });

  it('encodes ids and query strings', async () => {
    const f = respond(200, []);
    vi.stubGlobal('fetch', f);
    await api.products('A4 80g');
    expect(f.mock.calls[0]![0]).toBe('/api/products?q=A4%2080g');
  });
});
