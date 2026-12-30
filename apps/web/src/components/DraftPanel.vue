<script setup lang="ts">
import type { DraftDTO, Flag } from '@ito/shared';
import { computed, onMounted, ref, watch } from 'vue';
import { api, ApiError, type CustomerHit, type DraftPatch, type ProductHit } from '../api/client';
import { fmtEur } from '../format';
import ApproveDialog from './ApproveDialog.vue';
import FlagList from './FlagList.vue';
import LinePicker from './LinePicker.vue';

const props = defineProps<{ draft: DraftDTO; canWrite: boolean }>();
const emit = defineEmits<{
  update: [d: DraftDTO];
  approved: [r: { orderId: string; number: string }];
  rejected: [];
  openRun: [runId: string];
}>();

const busy = ref(false);
const error = ref('');
const approving = ref(false);
const rejecting = ref(false);
const reason = ref('');
const customers = ref<CustomerHit[]>([]);
const qty = ref<number[]>(props.draft.lines.map((l) => l.qty));
watch(
  () => props.draft,
  (d) => (qty.value = d.lines.map((l) => l.qty)),
);

const editable = computed(() => props.canWrite && props.draft.status === 'awaiting_approval');
const blocks = computed(() => props.draft.flags.filter((f) => f.severity === 'block'));
const openWarns = computed(() => props.draft.flags.filter((f) => f.severity === 'warn' && !f.acknowledged));
const needsCustomer = computed(() => !props.draft.customer);

const BLOCK_HINT: Partial<Record<Flag['code'], string>> = {
  unknown_customer: 'Pick a customer to approve.',
  line_unmatched: 'Match every line to a product to approve.',
  price_missing: 'A line has no price for this customer. Change the product to approve.',
  qty_invalid: 'Fix the quantities to approve.',
};
const approveHint = computed(() => {
  if (props.draft.status !== 'awaiting_approval') return '';
  if (!props.canWrite) return 'Viewers can look, not approve. Sign in as a sales rep to approve.';
  const b = blocks.value[0];
  return b ? (BLOCK_HINT[b.code] ?? b.reason) : '';
});
const canApprove = computed(() => editable.value && !blocks.value.length && !busy.value);
const lineFlagged = (i: number) => props.draft.flags.some((f) => f.lineIndex === i && !f.acknowledged);

onMounted(async () => {
  if (editable.value && needsCustomer.value) customers.value = await api.customers('').catch(() => []);
});

async function patch(p: DraftPatch) {
  busy.value = true;
  error.value = '';
  try {
    emit('update', await api.patchDraft(props.draft.id, p));
  } catch (e) {
    error.value = e instanceof ApiError ? e.reason : 'Could not save the change';
  } finally {
    busy.value = false;
  }
}
const linesWith = (i: number, change: { productId?: string; qty?: number; unit?: string }) =>
  props.draft.lines.map((l, j) => ({
    raw: l.raw,
    productId: j === i && change.productId !== undefined ? change.productId : l.productId,
    qty: j === i && change.qty !== undefined ? change.qty : l.qty,
    unit: j === i && change.unit !== undefined ? change.unit : l.unit,
  }));

const acknowledge = (id: string) => patch({ acknowledge: [id] });
const pickCustomer = (e: Event) => {
  const v = (e.target as HTMLSelectElement).value;
  if (v) void patch({ customerId: v });
};
const pickProduct = (i: number, p: ProductHit) =>
  patch({ lines: linesWith(i, { productId: p.id, unit: p.unit }) });
function changeQty(i: number) {
  const v = Number(qty.value[i]);
  if (Number.isFinite(v) && v !== props.draft.lines[i]?.qty) void patch({ lines: linesWith(i, { qty: v }) });
}
async function reject() {
  if (!reason.value.trim()) return;
  busy.value = true;
  try {
    await api.reject(props.draft.id, reason.value.trim());
    rejecting.value = false;
    emit('rejected');
  } catch (e) {
    error.value = e instanceof ApiError ? e.reason : 'Could not reject';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="ph">
    <h2>Draft order</h2>
    <span v-if="draft.status === 'approved'" class="pill p-ok">Approved</span>
    <span v-else-if="draft.status === 'rejected'" class="pill p-n">Rejected</span>
    <span v-else-if="blocks.length" class="pill p-bad">{{ blocks.length }} to fix</span>
    <span v-else-if="openWarns.length" class="pill p-warn">{{ openWarns.length }} to check</span>
    <span v-else class="pill p-acc">Ready to approve</span>
    <span class="spacer"></span>
    <button class="link" style="font-size: 12.5px" @click="emit('openRun', draft.runId)">
      View run trace
    </button>
  </div>
  <div class="pb" style="display: grid; gap: 14px">
    <div class="kv">
      <div>Customer</div>
      <div>
        <template v-if="draft.customer"
          ><b>{{ draft.customer.name }}</b> · {{ draft.customer.customerNumber }}</template
        >
        <select
          v-else-if="editable"
          aria-label="Pick a customer"
          data-test="pick-customer"
          :disabled="busy"
          style="
            border: 1px solid var(--bad);
            border-radius: 6px;
            padding: 3px 6px;
            background: var(--surface);
          "
          @change="pickCustomer"
        >
          <option value="">Choose a customer…</option>
          <option v-for="c in customers" :key="c.id" :value="c.id">
            {{ c.name }} ({{ c.customerNumber }})
          </option>
        </select>
        <span v-else class="mute">Unknown sender</span>
      </div>
      <template v-if="draft.extracted?.deliveryAddress"
        ><div>Deliver to</div>
        <div>{{ draft.extracted.deliveryAddress }}</div></template
      >
      <template v-if="draft.extracted?.requestedDelivery"
        ><div>Requested</div>
        <div>{{ draft.extracted.requestedDelivery }}</div></template
      >
    </div>
    <!-- Above the lines on purpose: after a run of clean orders people skim, and doubts below get missed. -->
    <FlagList :flags="draft.flags" :can-write="editable" :busy="busy" @acknowledge="acknowledge" />
  </div>
  <div class="tablewrap">
    <table>
      <thead>
        <tr>
          <th>As written</th>
          <th>Matched product</th>
          <th class="num">Qty</th>
          <th>Unit</th>
          <th class="num">Price</th>
          <th class="num">Total</th>
          <th>Match</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(l, i) in draft.lines" :key="i" :class="{ hl: lineFlagged(i) }">
          <td style="min-width: 140px">{{ l.raw }}</td>
          <td style="min-width: 190px">
            <LinePicker
              :sku="l.sku"
              :name="l.name"
              :disabled="!editable || busy || approving"
              :test-id="'sku-' + i"
              @pick="(p) => pickProduct(i, p)"
            />
            <div v-if="l.stockAvailable !== null" class="mute" style="font-size: 12.5px">
              stock {{ l.stockAvailable }} {{ l.unit }}
            </div>
          </td>
          <td class="num">
            <input
              v-model.number="qty[i]"
              class="q"
              type="number"
              min="0"
              max="100000"
              step="any"
              :aria-label="'Quantity, line ' + (i + 1)"
              :data-test="'qty-' + i"
              :disabled="!editable || busy || approving"
              @change="changeQty(i)"
            />
          </td>
          <td>{{ l.unit }}</td>
          <td class="num">{{ fmtEur(l.unitPriceCents) }}</td>
          <td class="num">{{ fmtEur(l.lineTotalCents) }}</td>
          <td>
            <span class="conf"
              ><b
                ><i
                  :style="{
                    width: l.confidence * 100 + '%',
                    background: l.confidence < 0.75 ? 'var(--warn)' : 'var(--ok)',
                  }"
                ></i></b
              >{{ l.confidence.toFixed(2) }}</span
            >
          </td>
        </tr>
        <tr>
          <td colspan="5" class="num"><b>Total excl. VAT</b></td>
          <td class="num">
            <b>{{ fmtEur(draft.totalCents) }}</b>
          </td>
          <td></td>
        </tr>
      </tbody>
    </table>
  </div>
  <div class="pb" style="display: grid; gap: 14px">
    <div v-if="error" class="err" role="alert">{{ error }}</div>

    <!-- The old and the new block share one grid cell while they cross-fade, so nothing waits. -->
    <div class="swap">
      <Transition name="rise">
        <ApproveDialog
          v-if="approving"
          :draft="draft"
          @cancel="approving = false"
          @done="(r) => emit('approved', r)"
        />
        <div v-else-if="rejecting" class="confirm">
          <label for="reject-reason"><b>Why reject this draft?</b> The reason is kept with the draft.</label>
          <input
            id="reject-reason"
            v-model="reason"
            maxlength="500"
            style="
              border: 1px solid var(--line);
              border-radius: 6px;
              padding: 6px 8px;
              background: var(--surface);
            "
          />
          <div class="actions">
            <button class="btn" @click="rejecting = false">Cancel</button>
            <button class="btn dg" :disabled="!reason.trim() || busy" @click="reject">Reject draft</button>
          </div>
        </div>
        <div v-else-if="draft.status === 'awaiting_approval'" style="display: grid; gap: 14px">
          <div class="actions">
            <button v-if="editable" class="btn dg" :disabled="busy" @click="rejecting = true">Reject</button>
            <button
              class="btn pr"
              data-test="approve"
              :disabled="!canApprove"
              :title="approveHint"
              @click="approving = true"
            >
              Approve…
            </button>
          </div>
          <div v-if="approveHint" class="mute" style="text-align: right; font-size: 12.5px">
            {{ approveHint }}
          </div>
        </div>
      </Transition>
    </div>
  </div>
</template>
