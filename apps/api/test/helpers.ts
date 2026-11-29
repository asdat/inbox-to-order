import { exports } from 'cloudflare:workers';
import { DEMO_PASSWORD } from '../src/seed/users';

export const BASE = 'https://orders.test';

export async function call(path: string, init: RequestInit & { cookie?: string } = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set('cookie', init.cookie);
  if (init.body && typeof init.body === 'string' && !headers.has('content-type'))
    headers.set('content-type', 'application/json');
  return exports.default.fetch(new Request(BASE + path, { ...init, headers }));
}

export const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

export function cookieFrom(res: Response): string {
  const set = res.headers.get('set-cookie') ?? '';
  return set.split(';')[0] ?? '';
}

export async function login(email: string, password = DEMO_PASSWORD): Promise<string> {
  const res = await call('/api/auth/login', json({ email, password }));
  if (res.status !== 200) throw new Error(`login ${email} failed: ${res.status}`);
  return cookieFrom(res);
}
