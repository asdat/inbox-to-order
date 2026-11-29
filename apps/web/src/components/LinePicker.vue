<script setup lang="ts">
import { ref } from 'vue';
import { api, type ProductHit } from '../api/client';
import { fmtEur } from '../format';

const props = defineProps<{ sku: string | null; name: string | null; disabled: boolean; testId?: string }>();
const emit = defineEmits<{ pick: [p: ProductHit] }>();

const open = ref(false);
const q = ref('');
const hits = ref<ProductHit[]>([]);
let timer: ReturnType<typeof setTimeout> | undefined;

function search() {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    hits.value = q.value.trim() ? await api.products(q.value).catch(() => []) : [];
  }, 200);
}
function start() {
  if (props.disabled) return;
  q.value = props.name ?? props.sku ?? '';
  open.value = true;
  search();
}
function pick(p: ProductHit) {
  open.value = false;
  emit('pick', p);
}
</script>

<template>
  <div class="menu">
    <button class="link" style="text-align: left" :disabled="disabled" :data-test="testId" @click="start">
      <span class="mono">{{ sku ?? 'Pick a product' }}</span>
    </button>
    <div v-if="name" class="mute" style="font-size: 12.5px; margin-top: 3px">{{ name }}</div>
    <div v-if="open" class="menu-list" style="left: 0; right: auto">
      <input
        v-model="q"
        aria-label="Search the catalog"
        placeholder="Search the catalog"
        style="
          width: 100%;
          border: 1px solid var(--line);
          border-radius: 6px;
          padding: 5px 8px;
          margin-bottom: 4px;
        "
        @input="search"
        @keydown.esc="open = false"
      />
      <button v-for="p in hits" :key="p.id" @click="pick(p)">
        <span class="mono">{{ p.sku }}</span>
        <div class="mute" style="font-size: 12.5px">
          {{ p.name }} · {{ fmtEur(p.listPriceCents) }} / {{ p.unit }}
        </div>
      </button>
      <div v-if="!hits.length" class="mute" style="padding: 8px 10px; font-size: 12.5px">
        No products found.
      </div>
      <button class="mute" style="font-size: 12.5px" @click="open = false">Cancel</button>
    </div>
  </div>
</template>
