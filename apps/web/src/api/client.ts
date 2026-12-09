import type {
  CostSummary,
  DraftDTO,
  MeDTO,
  MessageDetail,
  MessageListItem,
  OrderDTO,
  ProviderId,
  RunDTO,
  SampleDTO,
} from '@ito/shared';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
  ) {
    super(reason);
    this.name = 'ApiError';
  }
}

let base = '';
/** Absolute origin for the API (contract tests); the app itself calls same-origin. */
export const setApiBase = (origin: string) => (base = origin);

/** Fired on every 401 so the router can send the user to /login. */
export const unauthorized = new EventTarget();

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, credentials: 'same-origin', headers: {} };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined || method !== 'GET') {
    init.headers = { 'content-type': 'application/json' };
    init.body = JSON.stringify(body ?? {});
  }
  const res = await fetch(base + '/api' + path, init);
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) unauthorized.dispatchEvent(new Event('401'));
    const reason =
      data && typeof data === 'object' && 'reason' in data && typeof data.reason === 'string'
        ? data.reason
        : `Request failed (${res.status})`;
    throw new ApiError(res.status, reason);
  }
  return data as T;
}

const id = encodeURIComponent;
const q = (s: string) => '?q=' + encodeURIComponent(s);

export interface DraftPatch {
  customerId?: string | null;
  lines?: { raw: string; productId: string | null; qty: number; unit: string }[];
  acknowledge?: string[];
}
export interface ProductHit {
  id: string;
  sku: string;
  name: string;
  unit: string;
  listPriceCents: number | null;
}
export interface CustomerHit {
  id: string;
  name: string;
  customerNumber: string;
}

export const api = {
  login: (email: string, password: string) =>
    request<{ ok: true }>('POST', '/auth/login', { email, password }),
  logout: () => request<{ ok: true }>('POST', '/auth/logout'),
  me: () => request<MeDTO>('GET', '/me'),
  switchTenant: (tenantId: string) =>
    request<{ ok: true; activeTenant: string }>('POST', '/session/tenant', { tenantId }),

  messages: () => request<MessageListItem[]>('GET', '/messages'),
  message: (messageId: string) => request<MessageDetail>('GET', `/messages/${id(messageId)}`),
  rerun: (messageId: string, provider: ProviderId) =>
    request<{ messageId: string }>('POST', `/messages/${id(messageId)}/rerun`, { provider }),
  samples: () => request<SampleDTO[]>('GET', '/samples'),
  sendSample: (sampleId: string) =>
    request<{ messageId: string; duplicate: boolean }>('POST', `/samples/${id(sampleId)}/send`),
  upload: (form: FormData) => request<{ messageId: string; duplicate: boolean }>('POST', '/intake', form),

  patchDraft: (draftId: string, patch: DraftPatch) =>
    request<DraftDTO>('PATCH', `/drafts/${id(draftId)}`, patch),
  requestApproval: (draftId: string) =>
    request<{ token: string; expiresAt: string }>('POST', `/drafts/${id(draftId)}/approval`),
  approve: (draftId: string, token: string) =>
    request<{ orderId: string; number: string; replyId: string }>('POST', `/drafts/${id(draftId)}/approve`, {
      token,
    }),
  reject: (draftId: string, reason: string) =>
    request<{ ok: true }>('POST', `/drafts/${id(draftId)}/reject`, { reason }),
  sendReply: (outboundId: string) =>
    request<{ status: 'sent'; delivered: false }>('POST', `/outbound/${id(outboundId)}/send`),

  orders: () => request<OrderDTO[]>('GET', '/orders'),
  runs: (messageId?: string) =>
    request<RunDTO[]>('GET', '/runs' + (messageId ? `?messageId=${id(messageId)}` : '')),
  run: (runId: string) => request<RunDTO>('GET', `/runs/${id(runId)}`),
  costs: () => request<CostSummary>('GET', '/costs'),
  customers: (search: string) => request<CustomerHit[]>('GET', '/customers' + q(search)),
  products: (search: string) => request<ProductHit[]>('GET', '/products' + q(search)),
};
