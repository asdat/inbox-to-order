<script setup lang="ts">
import type { DraftDTO, MessageDetail, MessageListItem, ProviderId, RunDTO, SampleDTO } from '@ito/shared';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, ApiError } from '../api/client';
import DraftPanel from '../components/DraftPanel.vue';
import StepRow from '../components/StepRow.vue';
import { useMe } from '../composables/useMe';
import { fmtAgo, fmtSec, fmtUsd, providerName, STATUS } from '../format';

const route = useRoute();
const router = useRouter();
const { me, tenant, canWrite } = useMe();

const list = ref<MessageListItem[]>([]);
const detail = ref<MessageDetail | null>(null);
const liveRun = ref<RunDTO | null>(null);
const samples = ref<SampleDTO[]>([]);
const menu = ref(false);
const uploading = ref(false);
const toast = ref('');
const error = ref('');
const rerunWith = ref<ProviderId>('anthropic');

const selectedId = computed(() =>
  typeof route.params.messageId === 'string' ? route.params.messageId : null,
);
const draft = computed<DraftDTO | null>(
  () => detail.value?.drafts.find((d) => d.status !== 'superseded') ?? detail.value?.drafts[0] ?? null,
);
const status = computed(() => detail.value?.message.status);
const working = computed(() => status.value === 'received' || status.value === 'processing');
const RERUNNABLE = ['failed', 'not_an_order', 'awaiting_approval', 'budget_reached', 'rejected'];
const EXPLAIN: Record<string, string> = {
  not_an_order: 'The agent read this email and decided it is not an order, so it made no draft.',
  failed: 'The agent could not finish this email. The run trace shows the step that failed.',
  budget_reached: "Today's demo budget for model calls is used up. Try again tomorrow, or re-run it then.",
};

let timer: ReturnType<typeof setTimeout> | undefined;
function flash(msg: string) {
  toast.value = msg;
  setTimeout(() => (toast.value = ''), 3500);
}
async function loadList() {
  list.value = await api.messages();
}
async function loadDetail() {
  clearTimeout(timer);
  const id = selectedId.value;
  if (!id) return (detail.value = null);
  try {
    const d = await api.message(id);
    if (id !== selectedId.value) return;
    detail.value = d;
    const latest = d.runs[0];
    liveRun.value = working.value && latest ? await api.run(latest.id).catch(() => null) : null;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return void router.replace('/inbox');
    throw e;
  }
  // Poll while the agent works; refresh the list once when it finishes.
  if (working.value) timer = setTimeout(loadDetail, 1500);
  else void loadList();
}

onMounted(async () => {
  rerunWith.value = tenant.value?.provider === 'anthropic' ? 'openai' : 'anthropic';
  await Promise.all([loadList(), loadDetail(), api.samples().then((s) => (samples.value = s))]);
});
onBeforeUnmount(() => clearTimeout(timer));
watch(selectedId, loadDetail);
watch(
  () => me.value?.activeTenant,
  () => router.replace('/inbox').then(loadList),
);

const open = (id: string) => router.push(`/inbox/${id}`);
async function sendSample(s: SampleDTO) {
  menu.value = false;
  const r = await api.sendSample(s.id);
  await loadList();
  await open(r.messageId);
  if (r.duplicate) flash('That sample was sent a moment ago. Showing it.');
}
async function upload(e: Event) {
  const form = new FormData(e.target as HTMLFormElement);
  error.value = '';
  try {
    const r = await api.upload(form);
    uploading.value = false;
    await loadList();
    await open(r.messageId);
  } catch (err) {
    error.value = err instanceof ApiError ? err.reason : 'Upload failed';
  }
}
async function rerun() {
  if (!detail.value) return;
  try {
    await api.rerun(detail.value.message.id, rerunWith.value);
    flash(`Running again with ${providerName(rerunWith.value)}.`);
    await loadDetail();
  } catch (e) {
    flash(e instanceof ApiError ? e.reason : 'Could not re-run');
  }
}
function onUpdate(d: DraftDTO) {
  if (!detail.value) return;
  detail.value = { ...detail.value, drafts: detail.value.drafts.map((x) => (x.id === d.id ? d : x)) };
}
async function onApproved(r: { orderId: string; number: string }) {
  flash(`Order ${r.number} created.`);
  await router.push(`/orders/${r.orderId}`);
}
</script>

<template>
  <div class="split">
    <section class="panel">
      <div class="ph">
        <h2>Inbox</h2>
        <span class="spacer"></span>
        <template v-if="canWrite">
          <div class="menu">
            <button class="btn sm" :disabled="!samples.length" @click="menu = !menu">
              + Send a sample email
            </button>
            <div v-if="menu" class="menu-list">
              <button v-for="s in samples" :key="s.id" @click="sendSample(s)">
                <b>{{ s.title }}</b>
                <div class="mute" style="font-size: 12.5px">
                  {{ s.from }}<span v-if="s.hasPdf"> · PDF</span>
                </div>
              </button>
            </div>
          </div>
          <button class="btn sm" @click="uploading = !uploading">Upload</button>
        </template>
      </div>
      <p class="public-note" role="note" data-test="public-notice">
        <b>Public demo.</b> Anyone can read what is uploaded here or sent to
        <span class="mono">{{ tenant?.inboxAddress }}</span> until the nightly reset at 03:00 UTC. Use made-up
        data only.
      </p>
      <form v-if="uploading" class="pb upload" @submit.prevent="upload">
        <div class="label">Upload an order</div>
        <div class="flag bad" role="note">
          <span class="t"
            >Do not upload real orders, names, addresses or prices. This is an open demo and every visitor
            sees this inbox.</span
          >
        </div>
        <input name="from" type="email" placeholder="From (sender email)" aria-label="From" />
        <input name="subject" placeholder="Subject" aria-label="Subject" />
        <textarea name="text" placeholder="Paste the email text" aria-label="Email text"></textarea>
        <label class="mute">PDF (optional) <input name="pdf" type="file" accept="application/pdf" /></label>
        <label class="mute"
          >or an .eml file <input name="eml" type="file" accept=".eml,message/rfc822"
        /></label>
        <div v-if="error" class="err" role="alert">{{ error }}</div>
        <div class="actions">
          <button type="button" class="btn" @click="uploading = false">Cancel</button>
          <button type="submit" class="btn pr">Send to the agent</button>
        </div>
      </form>
      <ul class="inbox">
        <li v-for="m in list" :key="m.id" :class="{ on: m.id === selectedId }">
          <button @click="open(m.id)">
            <b class="ellipsis">{{ m.from }}</b>
            <span :class="'pill ' + (STATUS[m.status]?.cls ?? 'p-n')">{{
              STATUS[m.status]?.text ?? m.status
            }}</span>
            <span class="sub"
              >{{ m.subject }} · {{ fmtAgo(m.receivedAt) }}<span v-if="m.hasPdf"> · PDF</span></span
            >
          </button>
        </li>
      </ul>
      <div v-if="!list.length" class="empty">
        No emails yet. <template v-if="canWrite">Send a sample email to watch the agent work.</template>
      </div>
    </section>

    <section v-if="detail" class="panel">
      <div class="ph">
        <h2>{{ detail.message.subject }}</h2>
        <span class="spacer"></span>
        <span class="mute" style="font-size: 12.5px"
          >{{ detail.message.from }} · {{ fmtAgo(detail.message.receivedAt) }}</span
        >
      </div>
      <div class="pb" style="border-bottom: 1px solid var(--line)">
        <div class="label">Original email</div>
        <pre class="mail">{{ detail.bodyText }}</pre>
        <a
          v-for="a in detail.attachments"
          :key="a.url"
          class="att"
          :href="a.url"
          target="_blank"
          rel="noopener"
        >
          <span class="pdf">PDF</span>
          <div>
            <b>{{ a.filename }}</b>
            <div class="mute" style="font-size: 12.5px">Open the attachment</div>
          </div>
        </a>
      </div>

      <template v-if="working">
        <div class="working">
          <span class="spin"></span>
          <span v-if="liveRun"
            >Agent is working with {{ providerName(liveRun.provider) }}. Step
            {{ liveRun.steps?.length ?? 0 }}…</span
          >
          <span v-else>Queued. The agent starts in a moment…</span>
        </div>
        <ol v-if="liveRun?.steps" class="steps">
          <StepRow v-for="s in liveRun.steps" :key="s.seq" :step="s" />
        </ol>
      </template>

      <div v-else-if="status && EXPLAIN[status]" class="pb" style="border-bottom: 1px solid var(--line)">
        <div class="flag" :class="status === 'not_an_order' ? 'ok' : 'bad'">
          <span class="t"
            >{{ EXPLAIN[status]
            }}<template v-if="draft?.failureReason"> {{ draft.failureReason }}</template></span
          >
        </div>
      </div>

      <DraftPanel
        v-if="draft && !working && draft.status !== 'failed'"
        :key="draft.id"
        :draft="draft"
        :can-write="canWrite"
        @update="onUpdate"
        @approved="onApproved"
        @rejected="loadDetail"
        @open-run="(id: string) => router.push(`/runs/${id}`)"
      />

      <div v-if="!working && canWrite && status && RERUNNABLE.includes(status)" class="pb rerun">
        <label class="mute" for="rerun">Run this email again with</label>
        <select id="rerun" v-model="rerunWith">
          <option value="anthropic">Claude</option>
          <option value="openai">OpenAI</option>
        </select>
        <button class="btn sm" @click="rerun">Re-run</button>
        <span v-if="detail.runs[0]" class="mute" style="font-size: 12.5px">
          Last run: {{ providerName(detail.runs[0].provider) }} · {{ fmtSec(detail.runs[0].latencyMs) }} ·
          {{ fmtUsd(detail.runs[0].costUsd) }}
        </span>
      </div>
    </section>
    <section v-else class="panel"><div class="empty">Choose an email from the list.</div></section>
  </div>
  <div v-if="toast" class="toast" role="status">{{ toast }}</div>
</template>
