<script setup lang="ts">
import type { DraftDTO } from '@ito/shared';
import { computed, onMounted, ref } from 'vue';
import { api, ApiError } from '../api/client';
import { FLAG_NAMES, fmtEur } from '../format';

const props = defineProps<{ draft: DraftDTO }>();
const emit = defineEmits<{ done: [r: { orderId: string; number: string }]; cancel: [] }>();

const token = ref<string | null>(null);
const error = ref('');
const busy = ref(false);
const warns = computed(() => props.draft.flags.filter((f) => f.severity === 'warn' && !f.acknowledged));

onMounted(async () => {
  try {
    token.value = (await api.requestApproval(props.draft.id)).token;
  } catch (e) {
    error.value = e instanceof ApiError ? e.reason : 'Could not start the approval';
  }
});

async function confirm() {
  if (!token.value || busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    // Stays busy after a success: the order page is about to replace this dialog.
    emit('done', await api.approve(props.draft.id, token.value));
  } catch (e) {
    error.value = e instanceof ApiError ? e.reason : 'Approval failed';
    busy.value = false;
  }
}
</script>

<template>
  <div class="confirm" role="dialog" aria-label="Approve draft">
    <div>
      <b>Approve this draft?</b> It creates an order for {{ draft.customer?.name }} ({{
        fmtEur(draft.totalCents)
      }}
      excl. VAT) and drafts a confirmation email. Only this step can write; the agent never could.
    </div>
    <div v-if="warns.length">
      <div class="label" style="margin-bottom: 4px">Still open</div>
      <ul style="margin: 0; padding-left: 18px">
        <li v-for="f in warns" :key="f.id">
          <b>{{ FLAG_NAMES[f.code] ?? f.code }}</b>
          <span v-if="f.lineIndex !== null"> (line {{ f.lineIndex + 1 }})</span>: {{ f.reason }}
        </li>
      </ul>
    </div>
    <div v-if="error" class="err" role="alert">{{ error }}</div>
    <div class="actions">
      <button class="btn" :disabled="busy" @click="emit('cancel')">Cancel</button>
      <button
        class="btn pr"
        :class="{ busy }"
        data-test="confirm-approve"
        :disabled="busy || !token"
        :aria-busy="busy"
        @click="confirm"
      >
        <span v-if="busy" class="spin"></span>{{ busy ? 'Creating the order…' : 'Approve and create order' }}
      </button>
    </div>
  </div>
</template>
