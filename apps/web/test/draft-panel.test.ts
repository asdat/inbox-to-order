import type { DraftDTO, Flag } from '@ito/shared';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DraftPanel from '../src/components/DraftPanel.vue';

vi.mock('../src/api/client', () => ({
  api: {
    patchDraft: vi.fn(),
    customers: vi.fn(async () => [{ id: 'cus_ll-0019', name: 'Lumen Legal LLP', customerNumber: 'LL-0019' }]),
    products: vi.fn(async () => []),
    requestApproval: vi.fn(),
    approve: vi.fn(),
    reject: vi.fn(),
  },
  ApiError: class extends Error {},
}));
const { api } = await import('../src/api/client');

const flag = (code: Flag['code'], lineIndex: number | null, severity: Flag['severity']): Flag => ({
  id: `${code}:${lineIndex ?? 'order'}`,
  code,
  severity,
  lineIndex,
  reason: `${code} reason`,
  source: 'rules',
  acknowledged: false,
});

const draft = (flags: Flag[], customer: DraftDTO['customer'] = null): DraftDTO => ({
  id: 'drf_1',
  tenantId: 'office',
  messageId: 'msg_1',
  runId: 'run_1',
  customerId: customer?.id ?? null,
  customer,
  lines: [0, 1].map((i) => ({
    raw: `line ${i}`,
    productId: `prd_${i}`,
    sku: `SKU-${i}`,
    name: `Product ${i}`,
    qty: 2,
    unit: 'box',
    unitPriceCents: 1000,
    lineTotalCents: 2000,
    confidence: i === 1 ? 0.6 : 0.95,
    stockAvailable: 10,
  })),
  flags,
  totalCents: 4000,
  currency: 'EUR',
  status: 'awaiting_approval',
  failureReason: null,
  extracted: null,
  createdAt: '2026-11-29T10:00:00Z',
});
const lumen = { id: 'cus_ll-0019', name: 'Lumen Legal LLP', customerNumber: 'LL-0019' };
const approveButton = (w: ReturnType<typeof mount>) => w.find('[data-test="approve"]');

beforeEach(() => vi.clearAllMocks());

describe('DraftPanel', () => {
  it('disables Approve with "Pick a customer" while unknown_customer is open', () => {
    const w = mount(DraftPanel, {
      props: { draft: draft([flag('unknown_customer', null, 'block')]), canWrite: true },
    });
    expect(approveButton(w).attributes('disabled')).toBeDefined();
    expect(w.text()).toContain('Pick a customer');
  });

  it('shows the doubts above the order lines, where they are hard to skip', () => {
    const w = mount(DraftPanel, {
      props: { draft: draft([flag('low_match', 1, 'warn')], lumen), canWrite: true },
    });
    const html = w.html();
    expect(html.indexOf('data-test="flag-low_match:1"')).toBeGreaterThan(-1);
    expect(html.indexOf('data-test="flag-low_match:1"')).toBeLessThan(html.indexOf('<table'));
  });

  it('enables Approve for a rep when only warn flags remain', () => {
    const w = mount(DraftPanel, {
      props: { draft: draft([flag('stock_short', 0, 'warn')], lumen), canWrite: true },
    });
    expect(approveButton(w).attributes('disabled')).toBeUndefined();
  });

  it('Keep on low_match:1 acknowledges exactly that flag and shows the server result', async () => {
    const updated = { ...draft([{ ...flag('low_match', 1, 'warn'), acknowledged: true }], lumen) };
    vi.mocked(api.patchDraft).mockResolvedValue(updated);
    const w = mount(DraftPanel, {
      props: { draft: draft([flag('low_match', 1, 'warn')], lumen), canWrite: true },
    });
    await w.find('[data-test="flag-low_match:1"] button').trigger('click');
    await flushPromises();
    expect(api.patchDraft).toHaveBeenCalledWith('drf_1', { acknowledge: ['low_match:1'] });
    expect(w.emitted('update')?.[0]).toEqual([updated]);
  });

  it('Confirm on unit_assumed acknowledges it', async () => {
    vi.mocked(api.patchDraft).mockResolvedValue(draft([], lumen));
    const w = mount(DraftPanel, {
      props: { draft: draft([flag('unit_assumed', 0, 'warn')], lumen), canWrite: true },
    });
    const btn = w.find('[data-test="flag-unit_assumed:0"] button');
    expect(btn.text()).toBe('Confirm');
    await btn.trigger('click');
    expect(api.patchDraft).toHaveBeenCalledWith('drf_1', { acknowledge: ['unit_assumed:0'] });
  });

  it('a viewer never sees an enabled Approve or flag actions', () => {
    const w = mount(DraftPanel, {
      props: { draft: draft([flag('low_match', 1, 'warn')], lumen), canWrite: false },
    });
    const btn = approveButton(w);
    expect(btn.exists() ? btn.attributes('disabled') : 'absent').toBeDefined();
    expect(w.find('[data-test="flag-low_match:1"] button').exists()).toBe(false);
    expect(w.findAll('input').every((i) => i.attributes('disabled') !== undefined)).toBe(true);
  });

  it('locks quantities while the approve dialog is open and caps them at 100,000', async () => {
    vi.mocked(api.requestApproval).mockResolvedValue({ token: 't', expiresAt: '2026-11-29T10:10:00Z' });
    const w = mount(DraftPanel, { props: { draft: draft([], lumen), canWrite: true } });
    const qty = () => w.find('[data-test="qty-0"]');
    expect(qty().attributes('max')).toBe('100000');
    expect(qty().attributes('disabled')).toBeUndefined();
    await approveButton(w).trigger('click');
    await flushPromises();
    expect(qty().attributes('disabled')).toBeDefined();
  });

  it('changing a quantity sends every line back with the new qty', async () => {
    vi.mocked(api.patchDraft).mockResolvedValue(draft([], lumen));
    const w = mount(DraftPanel, { props: { draft: draft([], lumen), canWrite: true } });
    await w.find('[data-test="qty-1"]').setValue('5');
    await w.find('[data-test="qty-1"]').trigger('change');
    expect(api.patchDraft).toHaveBeenCalledWith('drf_1', {
      lines: [
        { raw: 'line 0', productId: 'prd_0', qty: 2, unit: 'box' },
        { raw: 'line 1', productId: 'prd_1', qty: 5, unit: 'box' },
      ],
    });
  });
});
