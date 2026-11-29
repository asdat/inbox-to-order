<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '../api/client';
import { useMe } from '../composables/useMe';

const router = useRouter();
const { me, tenant, load, clear } = useMe();
const PROVIDER_NAMES: Record<string, string> = { anthropic: 'Claude', openai: 'OpenAI' };
const model = computed(() => {
  const t = tenant.value;
  if (!t) return '';
  return `${PROVIDER_NAMES[t.provider] ?? t.provider} · ${t.models[t.provider].resolve}`;
});
const ROLE: Record<string, string> = { admin: 'admin', rep: 'sales rep', viewer: 'viewer' };

async function switchTenant(e: Event) {
  await api.switchTenant((e.target as HTMLSelectElement).value);
  await load(true);
  await router.push('/inbox');
}
async function logout() {
  await api.logout().catch(() => undefined);
  clear();
  await router.push('/login');
}
</script>

<template>
  <header v-if="me">
    <div class="bar wrap">
      <div class="brand"><i></i>Inbox-to-Order</div>
      <nav class="tabs" aria-label="Sections">
        <RouterLink to="/inbox">Inbox</RouterLink>
        <RouterLink to="/orders">Orders</RouterLink>
        <RouterLink to="/runs">Runs</RouterLink>
        <RouterLink to="/evals">Evals</RouterLink>
        <RouterLink to="/costs">Costs</RouterLink>
      </nav>
      <span class="spacer"></span>
      <label v-if="me.role === 'admin'" class="ctl" for="tenant"
        >Tenant
        <select id="tenant" :value="me.activeTenant" @change="switchTenant">
          <option v-for="t in me.tenants" :key="t.id" :value="t.id">{{ t.name }}</option>
        </select>
      </label>
      <span v-else class="ctl"
        >Tenant <b style="color: var(--bar-fg)">{{ tenant?.name }}</b></span
      >
      <span class="ctl" title="The tenant's default model. A run can be repeated with the other provider."
        >Model <span class="pill p-acc">{{ model }}</span></span
      >
      <span class="who"
        ><b>{{ me.user.name }}</b> · {{ ROLE[me.role] }}</span
      >
      <button class="btn sm" @click="logout">Log out</button>
    </div>
  </header>
</template>
