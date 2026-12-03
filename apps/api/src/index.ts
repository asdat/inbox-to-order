import { createApp } from './app';
import type { Env } from './env';
import { resetDemo } from './demo/reset';
import { handleEmail } from './intake/email-handler';

export { ProcessOrderWorkflow } from './pipeline/workflow';

const app = createApp();

export default {
  fetch: app.fetch,
  email: handleEmail,
  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(resetDemo(env));
  },
} satisfies ExportedHandler<Env>;
