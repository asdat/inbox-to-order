import { createApp } from './app';
import type { Env } from './env';

export { ProcessOrderWorkflow } from './pipeline/workflow';

const app = createApp();

export default {
  fetch: app.fetch,
  async email(_message: ForwardableEmailMessage, _env: Env, _ctx: ExecutionContext) {},
  async scheduled(_c: ScheduledController, _env: Env, _ctx: ExecutionContext) {},
} satisfies ExportedHandler<Env>;
