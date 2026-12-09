<script setup lang="ts">
import { computed } from 'vue';
import { useMe } from '../composables/useMe';
import { fmtSec, fmtUsd, providerName } from '../format';

interface Agg {
  cases: number;
  customerMatchRate: number;
  skuAccuracy: number;
  qtyUnitAccuracy: number;
  flagPrecision: number;
  flagRecall: number;
  avgCostUsd: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
}
interface PublishedRun {
  provider: string;
  startedAt: string;
  overall: Agg;
  byTenant: Record<string, Agg>;
  belowThreshold: string[];
  misses: { id: string; tenant: string; status: string; failureReason: string | null }[];
}

// Imported at build time; the file appears once `bun run evals --publish` has run.
const files = import.meta.glob<{ runs: PublishedRun[] }>('../../../../evals/reports/published.json', {
  eager: true,
  import: 'default',
});
const published = Object.values(files)[0]?.runs ?? [];

const { tenant } = useMe();
const rows = computed(() =>
  published
    .map((r) => ({ run: r, a: tenant.value ? r.byTenant[tenant.value.id] : undefined }))
    .filter((x): x is { run: PublishedRun; a: Agg } => !!x.a),
);
const misses = computed(() =>
  published.flatMap((r) =>
    r.misses.filter((m) => m.tenant === tenant.value?.id).map((m) => ({ ...m, provider: r.provider })),
  ),
);
const pct = (n: number) => (n * 100).toFixed(1) + '%';
const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
</script>

<template>
  <section class="panel">
    <div class="ph">
      <h2>Evals · {{ tenant?.name }}</h2>
      <span class="spacer"></span>
      <span class="mute" style="font-size: 12.5px"
        >Each model runs the same labelled emails; CI blocks a merge below the thresholds.</span
      >
    </div>
    <div class="tablewrap">
      <table>
        <thead>
          <tr>
            <th>Model</th>
            <th class="num">Cases</th>
            <th>SKU accuracy</th>
            <th class="num">Customer</th>
            <th class="num">Qty + unit</th>
            <th class="num">Flags P / R</th>
            <th class="num">Cost / email</th>
            <th class="num">Time p50 / p95</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="{ run, a } in rows" :key="run.provider">
            <td>
              <b>{{ providerName(run.provider) }}</b>
              <div class="mute" style="font-size: 12px">{{ day(run.startedAt) }}</div>
            </td>
            <td class="num">{{ a.cases }}</td>
            <td>
              {{ pct(a.skuAccuracy) }}
              <div class="bar-h"><i :style="{ width: a.skuAccuracy * 100 + '%' }"></i></div>
            </td>
            <td class="num">{{ pct(a.customerMatchRate) }}</td>
            <td class="num">{{ pct(a.qtyUnitAccuracy) }}</td>
            <td class="num">{{ pct(a.flagPrecision) }} / {{ pct(a.flagRecall) }}</td>
            <td class="num">{{ fmtUsd(a.avgCostUsd) }}</td>
            <td class="num">{{ fmtSec(a.p50LatencyMs) }} / {{ fmtSec(a.p95LatencyMs) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="!rows.length" class="empty">No eval run has been published yet.</div>
  </section>
  <section v-if="misses.length" class="panel">
    <div class="ph"><h2>Cases that missed</h2></div>
    <div class="tablewrap">
      <table>
        <thead>
          <tr>
            <th>Case</th>
            <th>Model</th>
            <th>Status</th>
            <th>Why</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="m in misses" :key="m.provider + m.id">
            <td class="mono">{{ m.id }}</td>
            <td>{{ providerName(m.provider) }}</td>
            <td>{{ m.status }}</td>
            <td>{{ m.failureReason ?? 'Different SKUs, customer or flags than expected' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
