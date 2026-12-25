import { scopeFor } from '../db/scope';
import * as tenants from '../db/tenants';
import type { Env } from '../env';
import { BUSY, releaseRunSlot, takeRunSlot } from '../pipeline/run-limit';
import { checkLimits } from './limits';
import { parseEmlWithHeaders } from './parse';
import { dmarcAligned, senderDomain } from './sender';
import { startProcessing, storeInbound } from './store';

const localPart = (addr: string) => addr.trim().toLowerCase().split('@')[0] ?? '';

/** `INTAKE_ALLOWLIST`: comma-separated addresses or `*@domain`. Empty means open (rate limit only). */
export function senderAllowed(allowlist: string, sender: string): boolean {
  const rules = allowlist
    .split(',')
    .map((r) => r.trim().toLowerCase())
    .filter(Boolean);
  if (!rules.length) return true;
  const from = sender.trim().toLowerCase();
  return rules.some((r) => (r.startsWith('*@') ? from.endsWith(r.slice(1)) : from === r));
}

/** Cloudflare Email Routing entry point: office@… and build@… go to their tenant's inbox. */
export async function handleEmail(message: ForwardableEmailMessage, env: Env, _ctx: ExecutionContext) {
  const to = localPart(message.to);
  const tenant = (await tenants.list(env.DB)).find((t) => localPart(t.settings.inboxAddress) === to);
  if (!tenant) return message.setReject('Unknown inbox');
  if (!senderAllowed(env.INTAKE_ALLOWLIST ?? '', message.from))
    return message.setReject('Sender not allowed');
  const { success } = await env.INTAKE_LIMIT.limit({ key: `email:${message.from.toLowerCase()}` });
  if (!success) return message.setReject('Rate limited');

  const { input, headers } = await parseEmlWithHeaders(await new Response(message.raw).arrayBuffer());
  // The envelope sender must be a plain address too (no quotes, ';', spaces or comments).
  const senderVerified = senderDomain(message.from) !== null && dmarcAligned(headers, input.from);
  const checked = await checkLimits({ ...input, senderVerified });
  if (!checked.ok) return message.setReject(checked.reason);

  const slot = await takeRunSlot(env);
  if (slot === null) return message.setReject(BUSY);
  const s = scopeFor(env.DB, tenant.id);
  const res = await storeInbound(env, s, checked.input, 'email');
  if (res.duplicate) await releaseRunSlot(env, slot);
  else await startProcessing(env, tenant.id, res.messageId);
}
