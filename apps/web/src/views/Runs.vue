<script setup lang="ts">
import type { ProviderId, RunDTO } from '@ito/shared';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, ApiError } from '../api/client';
import StepRow from '../components/StepRow.vue';
import { useMe } from '../composables/useMe';
import { fmtInt, fmtSec, fmtUsd, providerName } from '../format';

const route = useRoute();
const router = useRouter();
const { me, tenant, canWrite } = useMe();
const runs = ref<RunDTO[]>([]);
const run = ref<RunDTO | null>(null);
const rerunWith = ref<ProviderId>('openai');
const note = ref('');

const TOOLS = [
  ['findCustomer', 'read'],
  ['searchCatalog', 'read'],
  ['getProduct', 'read'],
  ['checkStock', 'read'],
  ['getPrice', 'read'],
  ['checkCredit', 'read'],
  ['convertUnits', 'read'],
  ['proposeDraftOrder', 'propose'],
  ['createOrder', 'write'],
  ['sendReply', 'write'],
] as const;
const PILL = { running: 'p-acc', succeeded: 'p-ok', failed: 'p-bad' } as const;

const selectedId = computed(() => (typeof route.params.runId === 'string' ? route.params.runId : null));
const totals = computed(() => ({
  cost: runs.value.reduce((a, r) => a + r.costUsd, 0),
  n: runs.value.length,
}));

let timer: ReturnType<typeof setTimeout> | undefined;
async function loadRun() {
  clearTimeout(timer);
  if (!selectedId.value) return (run.value = null);
  try {
    run.value = await api.run(selectedId.value);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return void router.replace('/runs');
    throw e;
  }
  if (run.value.status === 'running') timer = setTimeout(loadRun, 1500);
}
const load = async () => (runs.value = await api.runs());
onMounted(async () => {
  rerunWith.value = tenant.value?.provider === 'anthropic' ? 'openai' : 'anthropic';
  await Promise.all([load(), loadRun()]);
});
onBeforeUnmount(() => clearTimeout(timer));
watch(selectedId, loadRun);
watch(
  () => me.value?.activeTenant,
  () => router.replace('/runs').then(load),
);

async function rerun() {
  if (!run.value) return;
  try {
    await api.rerun(run.value.messageId, rerunWith.value);
    await router.push(`/inbox/${run.value.messageId}`);
  } catch (e) {
    note.value = e instanceof ApiError ? e.reason : 'Could not re-run';
  }
}
</script>

<template>
  <section class="panel">
    <div class="tiles">
      <div class="tile">
        <div class="v">{{ totals.n }}</div>
        <div class="l">Agent runs · {{ tenant?.name }}</div>
      </div>
      <div class="tile">
        <div class="v">{{ fmtUsd(totals.cost) }}</div>
        <div class="l">Total model cost</div>
      </div>
      <div class="tile">
        <div class="v">{{ fmtUsd(totals.n ? totals.cost / totals.n : 0) }}</div>
        <div class="l">Average per run</div>
      </div>
    </div>
  </section>
  <div class="split">
    <section class="panel">
      <div class="ph"><h2>Runs</h2></div>
      <div class="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Run</th>
              <th>Model</th>
              <th class="num">Cost</th>
              <th class="num">Time</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="r in runs"
              :key="r.id"
              class="click"
              :class="{ sel: r.id === selectedId }"
              @click="router.push(`/runs/${r.id}`)"
            >
              <td>
                <b class="mono">{{ r.id.slice(0, 12) }}</b>
                <div>
                  <span :class="'pill ' + PILL[r.status]">{{ r.status }}</span>
                </div>
              </td>
              <td>
                {{ providerName(r.provider) }}
                <div class="mute mono" style="font-size: 12px">{{ r.model }}</div>
              </td>
              <td class="num">{{ fmtUsd(r.costUsd) }}</td>
              <td class="num">{{ fmtSec(r.latencyMs) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="!runs.length" class="empty">No runs yet for this tenant.</div>
    </section>

    <section v-if="run" class="panel">
      <div class="ph">
        <h2>Run {{ run.id.slice(0, 12) }}</h2>
        <span :class="'pill ' + PILL[run.status]">{{ run.status }}</span>
        <span class="spacer"></span>
        <RouterLink :to="`/inbox/${run.messageId}`" style="font-size: 12.5px">Open email</RouterLink>
      </div>
      <div class="tiles" style="border-bottom: 1px solid var(--line)">
        <div class="tile">
          <div class="v">{{ fmtSec(run.latencyMs) }}</div>
          <div class="l">Time</div>
        </div>
        <div class="tile">
          <div class="v">{{ fmtUsd(run.costUsd) }}</div>
          <div class="l">
            {{ fmtInt(run.tokensIn) }} in ({{ fmtInt(run.tokensCached) }} cached) ·
            {{ fmtInt(run.tokensOut) }} out
          </div>
        </div>
        <div class="tile">
          <div class="v">{{ run.steps?.length ?? 0 }}</div>
          <div class="l">Steps · {{ providerName(run.provider) }} {{ run.model }}</div>
        </div>
      </div>
      <div class="pb" style="display: grid; gap: 12px; border-bottom: 1px solid var(--line)">
        <div class="label">Tools this agent can call</div>
        <div style="display: flex; flex-wrap: wrap; gap: 6px">
          <span
            v-for="[name, level] in TOOLS"
            :key="name"
            :class="'pill ' + (level === 'read' ? 'p-n' : level === 'propose' ? 'p-acc' : 'p-bad')"
            ><span class="mono">{{ name }}</span> ·
            {{ level === 'write' ? 'write, human only' : level }}</span
          >
        </div>
        <div class="mute" style="font-size: 12.5px">
          Write tools are never given to the model. They run only after a person approves, and show up here as
          gate steps.
        </div>
        <div v-if="run.error" class="flag bad">
          <span class="t">{{ run.error }}</span>
        </div>
        <div v-if="canWrite && run.status !== 'running'" class="rerun" style="border: 0">
          <label class="mute" for="rerun">Run this email again with</label>
          <select id="rerun" v-model="rerunWith">
            <option value="anthropic">Claude</option>
            <option value="openai">OpenAI</option>
          </select>
          <button class="btn sm pr" @click="rerun">Re-run</button>
          <span v-if="note" class="err">{{ note }}</span>
        </div>
      </div>
      <ol class="steps">
        <StepRow v-for="s in run.steps ?? []" :key="s.seq" :step="s" />
      </ol>
      <div v-if="run.status === 'running'" class="working"><span class="spin"></span>Running…</div>
    </section>
    <section v-else class="panel">
      <div class="empty">Choose a run to see each step, tool call, token count and cost.</div>
    </section>
  </div>
</template>
