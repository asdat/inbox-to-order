import { flushPromises, mount } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
import { computed, ref } from 'vue';

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: {} }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('../src/composables/useMe', () => ({
  useMe: () => ({
    me: ref({ activeTenant: 'office' }),
    tenant: ref({ inboxAddress: 'office@orders.asdat.dev', provider: 'anthropic' }),
    canWrite: computed(() => true),
  }),
}));
vi.mock('../src/api/client', () => ({
  ApiError: class extends Error {},
  api: { messages: async () => [], samples: async () => [] },
}));
import Inbox from '../src/views/Inbox.vue';

it('warns next to the inbox address and in the upload form that everyone sees what is sent', async () => {
  const w = mount(Inbox);
  await flushPromises();
  const byAddress = w.get('[data-test="public-notice"]');
  expect(byAddress.text()).toContain('office@orders.asdat.dev');
  expect(byAddress.text()).toContain('Anyone can read');
  expect(byAddress.text()).toContain('03:00 UTC');

  await w
    .findAll('button')
    .find((b) => b.text() === 'Upload')!
    .trigger('click');
  expect(w.get('form.upload [role="note"]').text()).toContain('Do not upload real orders');
});
