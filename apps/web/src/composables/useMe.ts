import type { MeDTO } from '@ito/shared';
import { computed, ref } from 'vue';
import { api, ApiError } from '../api/client';

const me = ref<MeDTO | null>(null);
let loading: Promise<MeDTO | null> | null = null;

/** The signed-in user, shared by every component. `load()` resolves null when signed out. */
export function useMe() {
  const load = (force = false): Promise<MeDTO | null> => {
    if (me.value && !force) return Promise.resolve(me.value);
    // The API sets this marker next to the HttpOnly session; without it a visitor is signed out.
    if (!/(?:^|;\s*)signed_in=1(?:;|$)/.test(document.cookie)) return Promise.resolve((me.value = null));
    loading ??= api
      .me()
      .then((m) => (me.value = m))
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 401) return (me.value = null);
        throw e;
      })
      .finally(() => (loading = null));
    return loading;
  };
  const tenant = computed(() => me.value?.tenants.find((t) => t.id === me.value?.activeTenant) ?? null);
  const canWrite = computed(() => me.value?.role === 'rep' || me.value?.role === 'admin');
  const clear = () => (me.value = null);
  return { me, tenant, canWrite, load, clear };
}
