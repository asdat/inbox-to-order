import { createApp } from './app';
import type { Env } from './env';
import { handleEmail } from './intake/email-handler';

export { ProcessOrderWorkflow } from './pipeline/workflow';

const app = createApp();

export default {
  fetch: app.fetch,
  email: handleEmail,
  async scheduled(_c: ScheduledController, _env: Env, _ctx: ExecutionContext) {},
} satisfies ExportedHandler<Env>;
