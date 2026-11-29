import type { ExtractedOrder, ProposedDraft } from '@ito/shared';
import * as drafts from '../src/db/drafts';
import * as messages from '../src/db/messages';
import * as runs from '../src/db/runs';
import { newId, type TenantScope } from '../src/db/scope';
import { validateDraft } from '../src/rules/validate-draft';

export const extractedFor = (
  language: ExtractedOrder['language'],
  email = 'ivana.kovac@kovac-gradnja.example',
): ExtractedOrder => ({
  isOrder: true,
  language,
  customerHints: { name: null, email, customerNumber: null },
  lines: [],
  requestedDelivery: null,
  deliveryAddress: null,
  notes: null,
});

/** Inserts a message, a run and a validated draft awaiting approval. */
export async function makeDraft(
  s: TenantScope,
  proposal: ProposedDraft,
  language: ExtractedOrder['language'] = 'en',
) {
  const messageId = newId('msg');
  await messages.insert(s, {
    id: messageId,
    source: 'upload',
    from: 'buyer@x.example',
    subject: 'PO',
    bodyText: 'x',
    r2Key: 'k',
    messageIdHeader: null,
    sampleId: null,
  });
  const runId = newId('run');
  await runs.insert(s, { id: runId, messageId, purpose: 'prod', provider: 'openai', model: 'gpt-5' });
  const extracted = extractedFor(language);
  const v = await validateDraft(s, proposal, { extracted, today: '2026-11-29' });
  const id = newId('drf');
  await drafts.insert(s, {
    id,
    messageId,
    runId,
    ...v,
    status: 'awaiting_approval',
    failureReason: null,
    extracted,
  });
  return { id, messageId, runId };
}

export const cementFor = (customerId: string | null, qty = 10): ProposedDraft => ({
  customerId,
  lines: [
    { raw: 'cement', productId: 'prd_bm-cem-ii-am-25', qty, unit: 'bag', confidence: 0.95, note: null },
  ],
  agentFlags: [],
});
