<script setup lang="ts">
import type { Flag } from '@ito/shared';
import { FLAG_NAMES } from '../format';

defineProps<{ flags: Flag[]; canWrite: boolean; busy?: boolean }>();
defineEmits<{ acknowledge: [id: string] }>();

// Only these two warns are settled by a person on the draft; the rest are listed in the approve dialog.
const ACTION: Partial<Record<Flag['code'], string>> = { low_match: 'Keep', unit_assumed: 'Confirm' };
const lineLabel = (f: Flag) => (f.lineIndex === null ? '' : `Line ${f.lineIndex + 1}: `);
const cls = (f: Flag) => (f.acknowledged ? 'ok' : f.severity === 'block' ? 'bad' : 'warn');
</script>

<template>
  <div v-if="flags.length" class="flags">
    <div v-for="f in flags" :key="f.id" :class="'flag ' + cls(f)" :data-test="'flag-' + f.id">
      <span class="k">{{ FLAG_NAMES[f.code] ?? f.code }}</span>
      <span class="t"
        >{{ lineLabel(f) }}{{ f.reason }}<span v-if="f.acknowledged" class="mute"> · checked</span></span
      >
      <button
        v-if="canWrite && !f.acknowledged && ACTION[f.code]"
        class="btn sm"
        :disabled="busy"
        @click="$emit('acknowledge', f.id)"
      >
        {{ ACTION[f.code] }}
      </button>
    </div>
  </div>
  <div v-else class="flags">
    <div class="flag ok"><span class="k">Checks</span><span class="t">All rules passed.</span></div>
  </div>
</template>
