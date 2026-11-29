import type { DraftLine } from '@ito/shared';
import { z } from 'zod';
import * as customers from '../db/customers';
import * as drafts from '../db/drafts';
import * as messages from '../db/messages';
import * as orders from '../db/orders';
import * as outbound from '../db/outbound';
import { newId, nowIso } from '../db/scope';
import * as tenants from '../db/tenants';
import { renderReply } from '../rules/reply-template';
import { defineTool } from './define';

/**
 * Write tools. Level 'write' keeps them out of every model tool list; only the approval gate
 * (gate/approvals.ts) calls them, after checking the user, the draft and a single-use token.
 */
export const createOrder = defineTool({
  name: 'createOrder',
  description: 'Turn an approved draft into an order and store the confirmation reply draft.',
  level: 'write',
  input: z.strictObject({ draftId: z.string(), approvedBy: z.string() }),
  output: z.object({ orderId: z.string(), number: z.string(), replyId: z.string() }),
  async handler({ draftId, approvedBy }, { scope, env }) {
    const draft = await drafts.get(scope, draftId);
    if (!draft || !draft.customerId) throw new Error('Draft cannot become an order');
    const customer = await customers.get(scope, draft.customerId);
    const tenant = await tenants.get(env.DB, scope.tenantId);
    if (!customer || !tenant) throw new Error('Customer or tenant missing');
    const number = `${tenant.settings.orderPrefix}-${1001 + (await orders.count(scope))}`;
    const orderId = newId('ord');
    const replyId = newId('out');
    const lines: DraftLine[] = draft.lines;
    const reply = renderReply(
      draft.extracted?.language ?? 'en',
      { number, totalCents: draft.totalCents },
      customer,
      lines,
      tenant.name,
    );
    const res = await env.DB.batch([
      drafts.setStatusStmt(scope, draftId, 'approved', 'awaiting_approval'),
      orders.insertStmt(scope, {
        id: orderId,
        number,
        draftId,
        customerId: customer.id,
        approvedBy,
        approvedAt: nowIso(),
        lines,
        totalCents: draft.totalCents,
      }),
      outbound.insertStmt(scope, {
        id: replyId,
        orderId,
        to: customer.contactEmail ?? '',
        subject: reply.subject,
        body: reply.body,
      }),
      customers.addBalanceStmt(scope, customer.id, draft.totalCents, orderId),
      messages.approveIfOrderStmt(scope, draft.messageId, orderId),
    ]);
    // Every statement after the first is guarded on its effect, so a draft that changed between
    // the gate check and this batch leaves no order, reply or balance behind.
    if (res[1]!.meta.changes !== 1) throw new Error('Draft is no longer awaiting approval');
    return { orderId, number, replyId };
  },
});

export const sendReply = defineTool({
  name: 'sendReply',
  description:
    'Mark the confirmation reply as sent. The demo records it and never delivers to external addresses.',
  level: 'write',
  input: z.strictObject({ outboundId: z.string() }),
  output: z.object({ status: z.literal('sent'), delivered: z.literal(false) }),
  async handler({ outboundId }, { scope }) {
    if (!(await outbound.markSent(scope, outboundId))) throw new Error('Reply already sent or not found');
    return { status: 'sent' as const, delivered: false as const };
  },
});
