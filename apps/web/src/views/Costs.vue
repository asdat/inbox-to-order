<script setup lang="ts">
import type { CostSummary } from '@ito/shared';
import { computed, onMounted, ref, watch } from 'vue';
import { api } from '../api/client';
import { useMe } from '../composables/useMe';
import { fmtSec, fmtUsd, providerName } from '../format';

const { me, tenant } = useMe();
const costs = ref<CostSummary | null>(null);
const load = async () => (costs.value = await api.costs());
onMounted(load);
watch(() => me.value?.activeTenant, load);

const used = computed(() => {
  const t = costs.value?.today;
  return t && t.budgetUsd > 0 ? Math.min(1, t.spentUsd / t.budgetUsd) : 0;
});
</script>

<template>
  <template v-if="costs">
    <section class="panel">
      <div class="ph">
        <h2>Costs · {{ tenant?.name }}</h2>
      </div>
      <div class="tiles">
        <div class="tile">
          <div class="v">{{ costs.orders }}</div>
          <div class="l">Approved orders</div>
        </div>
        <div class="tile">
          <div class="v">{{ costs.costPerOrderUsd === null ? '—' : fmtUsd(costs.costPerOrderUsd) }}</div>
          <div class="l">Model cost per approved order</div>
        </div>
        <div class="tile">
          <div class="v">{{ fmtUsd(costs.today.spentUsd) }}</div>
          <div class="l">Spent today of {{ fmtUsd(costs.today.budgetUsd) }} demo budget (all tenants)</div>
          <div
            class="bar-h"
            role="meter"
            :aria-valuenow="Math.round(used * 100)"
            aria-valuemin="0"
            aria-valuemax="100"
            aria-label="Daily budget used"
          >
            <i :style="{ width: used * 100 + '%', background: used > 0.8 ? 'var(--bad)' : 'var(--ok)' }"></i>
          </div>
        </div>
      </div>
    </section>
    <section class="panel">
      <div class="ph"><h2>By model</h2></div>
      <div class="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Provider</th>
              <th>Model</th>
              <th class="num">Runs</th>
              <th class="num">Total</th>
              <th class="num">Avg per run</th>
              <th class="num">Time p50</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in costs.byProvider" :key="p.provider + p.model">
              <td>
                <b>{{ providerName(p.provider) }}</b>
              </td>
              <td class="mono">{{ p.model }}</td>
              <td class="num">{{ p.runs }}</td>
              <td class="num">{{ fmtUsd(p.costUsd) }}</td>
              <td class="num">{{ fmtUsd(p.avgCostPerRunUsd) }}</td>
              <td class="num">{{ fmtSec(p.p50LatencyMs) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="!costs.byProvider.length" class="empty">No runs yet.</div>
    </section>
  </template>
</template>
