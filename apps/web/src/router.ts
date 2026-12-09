import { createRouter, createWebHistory } from 'vue-router';
import { unauthorized } from './api/client';
import { useMe } from './composables/useMe';
import Login from './views/Login.vue';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: '/inbox' },
    { path: '/login', component: Login, meta: { public: true } },
    { path: '/inbox/:messageId?', component: () => import('./views/Inbox.vue') },
    { path: '/orders/:orderId?', component: () => import('./views/Orders.vue') },
    { path: '/runs/:runId?', component: () => import('./views/Runs.vue') },
    { path: '/evals', component: () => import('./views/Evals.vue') },
    { path: '/costs', component: () => import('./views/Costs.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/inbox' },
  ],
});

router.beforeEach(async (to) => {
  if (to.meta.public) return true;
  const me = await useMe().load();
  return me ? true : { path: '/login', query: { next: to.fullPath } };
});

unauthorized.addEventListener('401', () => {
  useMe().clear();
  if (router.currentRoute.value.path !== '/login')
    void router.push({ path: '/login', query: { next: router.currentRoute.value.fullPath } });
});
