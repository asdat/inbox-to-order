import { ExtractedOrder } from '@ito/shared';
import type { InboundInput } from '../intake/parse';
import { toToolSchema } from '../llm/json-schema';
import { costUsd } from '../llm/pricing';
import type { GenerateResult, LlmProvider, Message, Part } from '../llm/types';
import { extractSystem } from './prompts';
import type { Trace } from './trace';

export type ExtractResult = { ok: true; order: ExtractedOrder } | { ok: false; reason: string };

const SCHEMA = toToolSchema(ExtractedOrder);

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function inputParts(input: InboundInput): Part[] {
  const parts: Part[] = [];
  for (const a of input.attachments) {
    if (a.mediaType === 'application/pdf') {
      parts.push({
        type: 'document',
        mediaType: 'application/pdf',
        data: toBase64(a.bytes),
        filename: a.filename,
      });
    }
  }
  const texts = input.attachments
    .filter((a) => a.mediaType === 'text/plain')
    .map((a) => `\n\n--- Attachment ${a.filename} ---\n${new TextDecoder().decode(a.bytes)}`);
  parts.push({
    type: 'text',
    text: `From: ${input.from}\nSubject: ${input.subject}\n\n${input.text}${texts.join('')}`,
  });
  return parts;
}

/** A compact, byte-free description of the request for the trace. */
function describe(messages: Message[]) {
  return messages.map((m) => ({
    role: m.role,
    content: m.content.map((p) =>
      p.type === 'document'
        ? { type: 'document', filename: p.filename, bytes: Math.floor((p.data.length * 3) / 4) }
        : p,
    ),
  }));
}

export async function recordModelCall(
  trace: Trace,
  name: string,
  model: string,
  messages: Message[],
  res: GenerateResult,
) {
  await trace.record({
    kind: 'model_call',
    name,
    input: { model, messages: describe(messages.slice(-2)) },
    output: {
      stopReason: res.stopReason,
      parts: res.parts.filter((p) => p.type !== 'provider_raw'),
      structured: res.structured,
    },
    tokensIn: res.usage.inputTokens,
    tokensOut: res.usage.outputTokens,
    tokensCached: res.usage.cachedInputTokens,
    costUsd: costUsd(model, res.usage),
    latencyMs: res.latencyMs,
    error: null,
  });
}

export async function extractOrder(
  p: LlmProvider,
  model: string,
  input: InboundInput,
  trace: Trace,
  today = new Date().toISOString().slice(0, 10),
): Promise<ExtractResult> {
  const messages: Message[] = [{ role: 'user', content: inputParts(input) }];
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await p.generate({
      model,
      system: extractSystem(today),
      messages,
      maxTokens: 4000,
      output: { name: 'extracted_order', schema: SCHEMA },
    });
    await recordModelCall(trace, attempt === 0 ? 'extract' : 'extract (retry)', model, messages, res);
    if (res.stopReason === 'refusal')
      return { ok: false, reason: 'The model declined to process this message.' };
    const parsed = ExtractedOrder.safeParse(res.structured);
    await trace.record({
      kind: 'validation',
      name: 'ExtractedOrder',
      input: null,
      output: parsed.success ? { valid: true } : { valid: false, issues: parsed.error.issues.slice(0, 10) },
      tokensIn: 0,
      tokensOut: 0,
      tokensCached: 0,
      costUsd: 0,
      latencyMs: 0,
      error: parsed.success ? null : parsed.error.message.slice(0, 500),
    });
    if (parsed.success) return { ok: true, order: parsed.data };
    lastError = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
    messages.push(
      { role: 'assistant', content: [{ type: 'text', text: JSON.stringify(res.structured) }] },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `Your output did not match the schema: ${lastError}. Return the corrected JSON.`,
          },
        ],
      },
    );
  }
  return { ok: false, reason: `Extraction did not match schema: ${lastError}` };
}
