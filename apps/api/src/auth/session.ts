import { sign, verify } from 'hono/jwt';

export type Role = 'admin' | 'rep' | 'viewer';
export interface SessionClaims {
  sub: string;
  name: string;
  role: Role;
  tid: string | null; // home tenant; null for the super-admin
  act: string; // active tenant
  exp: number;
  [k: string]: unknown;
}

export const SESSION_COOKIE = 'session';
export const SESSION_TTL_S = 8 * 60 * 60;

export function issue(secret: string, c: Omit<SessionClaims, 'exp'>): Promise<string> {
  if (!secret) throw new Error('SESSION_SECRET is not set. For a local demo run `bun run demo`.');
  return sign({ ...c, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_S }, secret, 'HS256');
}

export async function read(secret: string, token: string): Promise<SessionClaims | null> {
  try {
    return (await verify(token, secret, 'HS256')) as SessionClaims;
  } catch {
    return null;
  }
}
