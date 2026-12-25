// Runs before every request (assets.run_worker_first is true): HTTPS redirect and security headers
// for the dashboard and the API alike.

import type { Env } from './env';

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

const SECURITY_HEADERS: Record<string, string> = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'content-security-policy': CSP,
  'x-frame-options': 'SAMEORIGIN',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
};

/** wrangler dev and the test pool talk plain HTTP to hosts like localhost or a bare name. */
function isLocal(hostname: string): boolean {
  return (
    !hostname.includes('.') ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname.endsWith('.localhost')
  );
}

export function httpsRedirect(req: Request): Response | null {
  const url = new URL(req.url);
  if (url.protocol !== 'http:' || isLocal(url.hostname)) return null;
  url.protocol = 'https:';
  return Response.redirect(url.toString(), 301);
}

/**
 * `bun run demo` sets SESSION_SECRET and EVALS_TOKEN to values published in package.json. On a public
 * host they would let anyone forge a session or call the operator routes, so nothing is served.
 */
export function devSecretsOnPublicHost(req: Request, env: Env): Response | null {
  if (isLocal(new URL(req.url).hostname)) return null;
  const dev = [env.SESSION_SECRET, env.EVALS_TOKEN].some((v) => v?.startsWith('local-dev-only'));
  return dev ? new Response('This deployment uses local development secrets.', { status: 500 }) : null;
}

export function withSecurityHeaders(res: Response): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!out.headers.has(k)) out.headers.set(k, v);
  return out;
}
