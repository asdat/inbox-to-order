import type { DraftDTO, MeDTO, MessageDetail, OrderDTO } from '@ito/shared';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../src/api/client', () => ({
  api: {
    me: vi.fn(),
    messages: vi.fn(async () => []),
    message: vi.fn(),
    samples: vi.fn(async () => []),
    orders: vi.fn(),
    requestApproval: vi.fn(async () => ({ token: 'tok', expiresAt: '2026-11-29T10:10:00Z' })),
    approve: vi.fn(),
  },
  ApiError: class extends Error {
    constructor(
      readonly status: number,
      readonly reason: string,
    ) {
      super(reason);
    }
  },
  unauthorized: new EventTarget(),
}));
const { api, ApiError } = await import('../src/api/client');
const { router } = await import('../src/router');
const { useToast } = await import('../src/composables/useToast');
const { default: App } = await import('../src/App.vue');

const model = { extract: 'm', resolve: 'm' };
const me: MeDTO = {
  user: { id: 'usr_1', name: 'Rep' },
  role: 'rep',
  activeTenant: 'office',
  tenants: [
    {
      id: 'office',
      name: 'Office',
      niche: 'office',
      provider: 'anthropic',
      models: { anthropic: model, openai: model },
      inboxAddress: 'office@example.com',
    },
  ],
};
const customer = { id: 'cus_1', name: 'Lumen Legal LLP', customerNumber: 'LL-0019' };
const draft: DraftDTO = {
  id: 'drf_1',
  tenantId: 'office',
  messageId: 'msg_1',
  runId: 'run_1',
  customerId: customer.id,
  customer,
  lines: [],
  flags: [],
  totalCents: 4000,
  currency: 'EUR',
  status: 'awaiting_approval',
  failureReason: null,
  extracted: null,
  createdAt: '2026-11-29T10:00:00Z',
};
const detail: MessageDetail = {
  message: {
    id: 'msg_1',
    from: 'office@lumenlegal.example',
    subject: 'Monthly supplies',
    receivedAt: '2026-11-29T10:00:00Z',
    status: 'awaiting_approval',
    source: 'sample',
    hasPdf: false,
  },
  bodyText: 'Two boxes, please.',
  attachments: [],
  drafts: [draft],
  runs: [],
};
const order: OrderDTO = {
  id: 'ord_1',
  number: 'OL-1001',
  draftId: 'drf_1',
  messageId: 'msg_1',
  customer,
  approvedBy: 'usr_1',
  approvedByName: 'Rep',
  approvedAt: '2026-11-29T10:01:00Z',
  lines: [],
  totalCents: 4000,
  currency: 'EUR',
  reply: null,
};
const created = { orderId: 'ord_1', number: 'OL-1001', replyId: 'out_1' };

enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.clearAllMocks();
  useToast().clear();
  document.cookie = 'signed_in=1';
  vi.mocked(api.me).mockResolvedValue(me);
  vi.mocked(api.message).mockResolvedValue(detail);
  vi.mocked(api.orders).mockResolvedValue([order]);
});
afterEach(() => vi.useRealTimers());

async function openApproval() {
  await router.push('/inbox/msg_1');
  const w = mount(App, { global: { plugins: [router] } });
  await vi.waitFor(() => expect(w.find('[data-test="approve"]').exists()).toBe(true));
  await w.get('[data-test="approve"]').trigger('click');
  await flushPromises();
  return w;
}
const confirmButton = '[data-test="confirm-approve"]';

it('shows "Order N created" on the order page after approving', async () => {
  vi.mocked(api.approve).mockResolvedValue(created);
  const w = await openApproval();
  await w.get(confirmButton).trigger('click');
  await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/orders/ord_1'));
  await flushPromises();
  expect(w.text()).toContain('Approved by Rep');
  expect(w.get('.toasts[role="status"]').text()).toBe('Order OL-1001 created.');
});

it('shows progress while the order is being created and sends one request for a double click', async () => {
  let finish!: (r: typeof created) => void;
  vi.mocked(api.approve).mockReturnValue(new Promise((resolve) => (finish = resolve)));
  const w = await openApproval();
  expect(w.get(confirmButton).text()).toBe('Approve and create order');

  // Two native clicks in one task: Vue has not re-rendered the disabled button in between.
  const button = w.get(confirmButton).element as HTMLButtonElement;
  button.click();
  button.click();
  await flushPromises();
  expect(api.approve).toHaveBeenCalledTimes(1);
  expect(w.get(confirmButton).text()).toBe('Creating the order…');
  expect(w.get(confirmButton).attributes('aria-busy')).toBe('true');

  // The button stays locked after the answer, until the order page replaces it.
  finish(created);
  await Promise.resolve();
  button.click();
  await flushPromises();
  expect(api.approve).toHaveBeenCalledTimes(1);
});

it('unlocks the dialog and shows the reason when approving fails', async () => {
  vi.mocked(api.approve).mockRejectedValue(new ApiError(409, 'The draft has changed'));
  const w = await openApproval();
  await w.get(confirmButton).trigger('click');
  await flushPromises();
  expect(w.get('.confirm [role="alert"]').text()).toBe('The draft has changed');
  expect(w.get(confirmButton).attributes('disabled')).toBeUndefined();
  expect(w.get(confirmButton).text()).toBe('Approve and create order');
  expect(w.get('.toasts').text()).toBe('');
});

it('gives a second message its full time instead of clearing it with the first timer', () => {
  vi.useFakeTimers();
  const { toast, flash } = useToast();
  flash('first');
  vi.advanceTimersByTime(4000);
  flash('second');
  vi.advanceTimersByTime(4000);
  expect(toast.value).toBe('second');
  vi.advanceTimersByTime(1000);
  expect(toast.value).toBe('');
});
