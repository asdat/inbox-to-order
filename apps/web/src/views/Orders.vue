<script setup lang="ts">
import type { OrderDTO } from '@ito/shared';
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, ApiError } from '../api/client';
import { useMe } from '../composables/useMe';
import { fmtEur } from '../format';

const route = useRoute();
const router = useRouter();
const { me, canWrite } = useMe();
const orders = ref<OrderDTO[]>([]);
const sending = ref(false);
const error = ref('');

const selectedId = computed(() => (typeof route.params.orderId === 'string' ? route.params.orderId : null));
const order = computed(() => orders.value.find((o) => o.id === selectedId.value) ?? null);
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

const load = async () => (orders.value = await api.orders());
onMounted(load);
watch(
  () => me.value?.activeTenant,
  () => router.replace('/orders').then(load),
);

async function send(o: OrderDTO) {
  if (!o.reply) return;
  sending.value = true;
  error.value = '';
  try {
    await api.sendReply(o.reply.id);
    await load();
  } catch (e) {
    error.value = e instanceof ApiError ? e.reason : 'Could not send';
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <div class="split">
    <section class="panel">
      <div class="ph"><h2>Orders</h2></div>
      <div class="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Order</th>
              <th>Customer</th>
              <th class="num">Total</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="o in orders"
              :key="o.id"
              class="click"
              :class="{ sel: o.id === selectedId }"
              @click="router.push(`/orders/${o.id}`)"
            >
              <td>
                <b>{{ o.number }}</b>
                <div>
                  <span :class="'pill ' + (o.reply?.status === 'sent' ? 'p-ok' : 'p-warn')">{{
                    o.reply?.status === 'sent' ? 'Reply sent' : 'Reply draft'
                  }}</span>
                </div>
              </td>
              <td>{{ o.customer?.name ?? '—' }}</td>
              <td class="num">{{ fmtEur(o.totalCents) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="!orders.length" class="empty">
        No orders yet. Approve a draft in the inbox and it appears here.
      </div>
    </section>

    <section v-if="order" class="panel">
      <div class="ph">
        <h2>Order {{ order.number }}</h2>
        <span class="spacer"></span>
        <span class="mute" style="font-size: 12.5px"
          >Approved by {{ order.approvedByName ?? order.approvedBy }} · {{ fmtDate(order.approvedAt) }}</span
        >
      </div>
      <div class="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Product</th>
              <th class="num">Qty</th>
              <th>Unit</th>
              <th class="num">Total</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(l, i) in order.lines" :key="i">
              <td>
                <b class="mono">{{ l.sku }}</b>
                <div class="mute" style="font-size: 12.5px">{{ l.name }}</div>
              </td>
              <td class="num">{{ l.qty }}</td>
              <td>{{ l.unit }}</td>
              <td class="num">{{ fmtEur(l.lineTotalCents) }}</td>
            </tr>
            <tr>
              <td colspan="3" class="num"><b>Total excl. VAT</b></td>
              <td class="num">
                <b>{{ fmtEur(order.totalCents) }}</b>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="order.reply" class="pb" style="display: grid; gap: 10px">
        <div class="label">Confirmation email drafted from the approved order</div>
        <div class="kv">
          <div>To</div>
          <div>{{ order.reply.to }}</div>
          <div>Subject</div>
          <div>{{ order.reply.subject }}</div>
        </div>
        <textarea readonly aria-label="Reply body" :value="order.reply.body"></textarea>
        <div v-if="error" class="err" role="alert">{{ error }}</div>
        <div class="actions">
          <span v-if="order.reply.status === 'sent'" class="pill p-ok">Recorded, not delivered (demo)</span>
          <button v-else class="btn pr" :disabled="!canWrite || sending" @click="send(order)">
            Send reply
          </button>
        </div>
      </div>
    </section>
    <section v-else class="panel"><div class="empty">Choose an order to see it and its reply.</div></section>
  </div>
</template>
