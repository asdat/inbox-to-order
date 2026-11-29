<script setup lang="ts">
import type { RunStep } from '@ito/shared';
import { computed } from 'vue';
import { fmtInt, fmtSec, fmtUsd } from '../format';

const props = defineProps<{ step: RunStep }>();
const KIND: Record<RunStep['kind'], { dot: string; icon: string; label: string }> = {
  model_call: { dot: 'd-model', icon: 'M', label: 'Model call' },
  tool_call: { dot: 'd-tool', icon: 'T', label: 'Tool call' },
  validation: { dot: 'd-validate', icon: 'V', label: 'Rules' },
  gate: { dot: 'd-gate', icon: 'G', label: 'Human gate' },
};
const k = computed(() => KIND[props.step.kind]);
const json = (v: unknown) => JSON.stringify(v, null, 2);
const hasTokens = computed(() => props.step.tokensIn + props.step.tokensOut > 0);
</script>

<template>
  <li class="step" :class="{ err: step.error }">
    <span class="dot" :class="k.dot" :title="k.label">{{ k.icon }}</span>
    <div style="min-width: 0">
      <div>
        <b class="name mono">{{ step.name }}</b>
        <span class="mute" style="font-size: 12.5px">{{ k.label }}</span>
      </div>
      <pre v-if="step.error" class="io e mono">{{ step.error }}</pre>
      <details v-if="step.input !== null && step.input !== undefined">
        <summary>Input</summary>
        <pre class="io mono">{{ json(step.input) }}</pre>
      </details>
      <details v-if="step.output !== null && step.output !== undefined">
        <summary>Output</summary>
        <pre class="io mono">{{ json(step.output) }}</pre>
      </details>
    </div>
    <div class="meta">
      <div v-if="hasTokens || step.costUsd > 0">{{ fmtUsd(step.costUsd) }}</div>
      <div v-if="hasTokens">
        {{ fmtInt(step.tokensIn) }} in<span v-if="step.tokensCached">
          ({{ fmtInt(step.tokensCached) }} cached)</span
        >
        · {{ fmtInt(step.tokensOut) }} out
      </div>
      <div>{{ fmtSec(step.latencyMs) }}</div>
    </div>
  </li>
</template>
