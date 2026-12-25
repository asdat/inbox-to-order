import { createApp } from './app';
import type { Env } from './env';
import { resetDemo } from './demo/reset';
import { devSecretsOnPublicHost, httpsRedirect, withSecurityHeaders } from './edge';
import { handleEmail } from './intake/email-handler';

export { ProcessOrderWorkflow } from './pipeline/workflow';

const app = createApp();

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext) {
    const redirect = httpsRedirect(req);
    if (redirect) return redirect;
    const refused = devSecretsOnPublicHost(req, env);
    if (refused) return withSecurityHeaders(refused);
    const { pathname } = new URL(req.url);
    const res = pathname.startsWith('/api/') ? await app.fetch(req, env, ctx) : await env.ASSETS.fetch(req);
    return withSecurityHeaders(res);
  },
  email: handleEmail,
  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(resetDemo(env));
  },
} satisfies ExportedHandler<Env>;
