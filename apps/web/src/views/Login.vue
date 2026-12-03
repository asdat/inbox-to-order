<script setup lang="ts">
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, ApiError } from '../api/client';
import { useMe } from '../composables/useMe';

// Public demo accounts, seeded nightly. The password is published in the README on purpose.
const DEMO_PASSWORD = 'demo-orders-2026';
const DEMO_USERS = [
  { email: 'rep@office.demo', label: 'Sales rep · office supplies' },
  { email: 'rep@build.demo', label: 'Sales rep · building materials' },
  { email: 'viewer@office.demo', label: 'Viewer · read only' },
  { email: 'admin@demo', label: 'Admin · both companies' },
];

const route = useRoute();
const router = useRouter();
const { load } = useMe();
const email = ref('');
const password = ref('');
const error = ref('');
const busy = ref(false);

async function signIn(e: string, p: string) {
  busy.value = true;
  error.value = '';
  try {
    await api.login(e, p);
    await load(true);
    const next =
      typeof route.query.next === 'string' && route.query.next.startsWith('/') ? route.query.next : '/inbox';
    await router.push(next);
  } catch (err) {
    error.value = err instanceof ApiError ? err.reason : 'Sign-in failed';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="panel login">
    <div class="ph"><h2>Sign in to the demo</h2></div>
    <div class="pb" style="display: grid; gap: 16px">
      <div class="users">
        <div class="label">One click</div>
        <button
          v-for="u in DEMO_USERS"
          :key="u.email"
          :disabled="busy"
          @click="signIn(u.email, DEMO_PASSWORD)"
        >
          <span>{{ u.label }}</span><span class="mono mute">{{ u.email }}</span>
        </button>
      </div>
      <form @submit.prevent="signIn(email, password)">
        <div class="label">Or with an email</div>
        <input
          v-model="email"
          type="email"
          autocomplete="username"
          placeholder="Email"
          aria-label="Email"
          required
        />
        <input
          v-model="password"
          type="password"
          autocomplete="current-password"
          placeholder="Password"
          aria-label="Password"
          required
        />
        <button class="btn pr" type="submit" :disabled="busy">Sign in</button>
        <div v-if="error" class="err" role="alert">{{ error }}</div>
      </form>
    </div>
  </section>
</template>
