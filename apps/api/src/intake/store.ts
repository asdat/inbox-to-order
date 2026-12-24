import type { ProviderId } from '@ito/shared';
import * as messages from '../db/messages';
import { newId, type TenantScope } from '../db/scope';
import type { Env } from '../env';
import type { InboundInput } from './parse';

export type InboundSource = 'email' | 'upload' | 'sample';

export const messageKey = (tenantId: string, messageId: string) => `${tenantId}/${messageId}/message.json`;

/** Stores an inbound message in R2 + D1. Duplicate headers return the existing message id. */
export async function storeInbound(
  env: Env,
  s: TenantScope,
  input: InboundInput,
  source: InboundSource,
  purpose: 'prod' | 'eval' = 'prod',
): Promise<{ messageId: string; duplicate: boolean }> {
  const header =
    input.messageIdHeader ??
    (input.sampleId ? `sample:${input.sampleId}:${Math.floor(Date.now() / 60_000)}` : null);
  if (header) {
    const existing = await messages.findByHeaderId(s, header);
    if (existing) return { messageId: existing.id, duplicate: true };
  }
  const id = newId('msg');
  const prefix = `${s.tenantId}/${id}`;
  for (const a of input.attachments) {
    await env.FILES.put(`${prefix}/${a.filename}`, a.bytes, { httpMetadata: { contentType: a.mediaType } });
  }
  const meta = {
    from: input.from,
    subject: input.subject,
    text: input.text,
    messageIdHeader: header,
    sampleId: input.sampleId,
    attachments: input.attachments.map((a) => ({
      filename: a.filename,
      mediaType: a.mediaType,
      key: `${prefix}/${a.filename}`,
    })),
  };
  await env.FILES.put(messageKey(s.tenantId, id), JSON.stringify(meta), {
    httpMetadata: { contentType: 'application/json' },
  });
  try {
    await messages.insert(s, {
      id,
      source,
      from: input.from,
      subject: input.subject,
      bodyText: input.text,
      r2Key: messageKey(s.tenantId, id),
      messageIdHeader: header,
      sampleId: input.sampleId,
      purpose,
      // Our own samples and operator eval cases are trusted; email only with a DMARC pass; uploads never.
      senderVerified:
        source === 'sample' || purpose === 'eval' || (source === 'email' && input.senderVerified === true),
      attachments: input.attachments.map((a) => ({ filename: a.filename, mediaType: a.mediaType })),
    });
  } catch (e) {
    // Lost a race with an identical delivery: return the winner.
    const winner = header ? await messages.findByHeaderId(s, header) : null;
    if (winner) return { messageId: winner.id, duplicate: true };
    throw e;
  }
  return { messageId: id, duplicate: false };
}

/** Loads the stored input (text + attachments) of a message back from R2. */
export async function loadInbound(env: Env, s: TenantScope, messageId: string): Promise<InboundInput | null> {
  const obj = await env.FILES.get(messageKey(s.tenantId, messageId));
  if (!obj) return null;
  const meta = (await obj.json()) as {
    from: string;
    subject: string;
    text: string;
    messageIdHeader: string | null;
    sampleId: string | null;
    attachments: { filename: string; mediaType: string; key: string }[];
  };
  const attachments = [];
  for (const a of meta.attachments) {
    const f = await env.FILES.get(a.key);
    if (f)
      attachments.push({
        filename: a.filename,
        mediaType: a.mediaType,
        bytes: new Uint8Array(await f.arrayBuffer()),
      });
  }
  return { ...meta, attachments };
}

/**
 * Starts the ProcessOrder workflow for a message. The instance id makes the first run idempotent
 * (`<messageId>-0`); re-runs pass a fresh attempt key.
 */
export async function startProcessing(
  env: Env,
  tenantId: string,
  messageId: string,
  provider?: ProviderId,
  attempt: number | string = 0,
): Promise<void> {
  try {
    await env.PROCESS_ORDER.create({
      id: `${messageId}-${attempt}`,
      params: { tenantId, messageId, ...(provider ? { provider } : {}) },
    });
  } catch (e) {
    if (!/already exists/i.test(String(e))) throw e;
  }
}
