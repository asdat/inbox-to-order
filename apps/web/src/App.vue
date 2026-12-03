<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import HeaderBar from './components/HeaderBar.vue';
import { useMe } from './composables/useMe';

const route = useRoute();
const { me } = useMe();
const showHeader = computed(() => !route.meta.public && me.value);
</script>

<template>
  <HeaderBar v-if="showHeader" />
  <div v-if="showHeader" class="notice wrap">
    A live demo with made-up companies. Approving creates an order in the demo database; replies are recorded,
    never delivered. Data resets every night.
  </div>
  <main class="wrap"><RouterView /></main>
  <footer class="wrap">
    Built by <a href="https://asdat.info" target="_blank" rel="noopener">ASDAT</a> · Inbox-to-Order
  </footer>
</template>
