import type { ExtractedOrder } from '@ito/shared';
import { SAMPLES } from '../samples';
import { productId } from '../seed/types';
import { FakeProvider, structuredResult, toolCallResult } from './fake';
import type { GenerateRequest, LlmProvider, ProviderId } from './types';

const textOf = (req: GenerateRequest) =>
  req.messages.flatMap((m) => m.content.flatMap((p) => (p.type === 'text' ? [p.text] : []))).join('\n');

/**
 * The provider used when LLM_FAKE=1 and nothing else is registered (local demo without keys, e2e).
 * It answers each sample email with that sample's expected draft, through the real agent loop:
 * extract → findCustomer → proposeDraftOrder. Any other email is "not an order". Never used in prod
 * (LLM_FAKE is "0" there).
 */
export function demoProvider(id: ProviderId): LlmProvider {
  return new FakeProvider((req, call) => {
    // Extraction sees the email (subject); the resolve loop sees the extracted order (sender address).
    const text = textOf(req);
    const sample = SAMPLES.find(
      (s) => s.expected && (text.includes(s.input.subject) || (!req.output && text.includes(s.input.from))),
    );
    const exp = sample?.expected;
    if (req.output) {
      const order: ExtractedOrder = {
        isOrder: !!exp?.isOrder,
        language: (sample?.language ?? 'en') as ExtractedOrder['language'],
        customerHints: { name: null, email: sample?.input.from ?? '', customerNumber: null },
        lines: (exp?.isOrder ? exp.lines : []).map((l) => ({
          raw: `${l.qty} ${l.unit} ${l.sku}`,
          qty: l.qty,
          unit: l.unit,
        })),
        requestedDelivery: null,
        deliveryAddress: null,
        notes: null,
      };
      return structuredResult(order);
    }
    if (!sample || !exp) throw new Error('demo provider: no sample matches this email');
    if (call === 1) return toolCallResult({ name: 'findCustomer', input: { email: sample.input.from } });
    return toolCallResult({
      name: 'proposeDraftOrder',
      input: {
        customerId: exp.customerId,
        lines: exp.lines.map((l) => ({
          raw: `${l.qty} ${l.unit} ${l.sku}`,
          productId: productId(l.sku),
          qty: l.qty,
          unit: l.unit,
          confidence: 0.92,
          note: null,
        })),
        agentFlags: [],
      },
    });
  }, id);
}
