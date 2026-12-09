// Runs before every request (assets.run_worker_first is true): HTTPS redirect and security headers
// for the dashboard and the API alike.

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

export function withSecurityHeaders(res: Response): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!out.headers.has(k)) out.headers.set(k, v);
  return out;
}
