import type { CostSummary, OrderDTO, ProposedDraft } from '@ito/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../app';
import { requireRole, requireSession } from '../auth/middleware';
import * as approvals from '../db/approvals';
import * as customers from '../db/customers';
import * as drafts from '../db/drafts';
import * as messages from '../db/messages';
import * as orders from '../db/orders';
import * as outbound from '../db/outbound';
import * as products from '../db/products';
import * as prices from '../db/prices';
import * as runs from '../db/runs';
import * as users from '../db/users';
import * as spend from '../db/spend';
import { fail } from '../http';
import { validateDraft } from '../rules/validate-draft';
import { draftDto, messageItem, runDto } from './dto';

const Patch = z.object({
  customerId: z.string().nullable().optional(),
  lines: z
    .array(z.object({ raw: z.string(), productId: z.string().nullable(), qty: z.number(), unit: z.string() }))
    .max(100)
    .optional(),
  acknowledge: z.array(z.string()).max(100).optional(),
});

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)]!;
};

export const dashboardRoutes = new Hono<AppEnv>()
  .use('*', requireSession())
  .get('/messages', async (c) => c.json((await messages.list(c.var.scope)).map(messageItem)))
  .get('/messages/:id', async (c) => {
    const s = c.var.scope;
    const m = await messages.get(s, c.req.param('id'));
    if (!m || m.purpose !== 'prod') fail(404, 'Message not found');
    return c.json({
      message: messageItem(m),
      bodyText: m.bodyText,
      attachments: m.attachments.map((a) => ({
        ...a,
        url: `/api/files/${s.tenantId}/${m.id}/${encodeURIComponent(a.filename)}`,
      })),
      drafts: await Promise.all((await drafts.listByMessage(s, m.id)).map((d) => draftDto(s, d))),
      runs: (await runs.list(s, { messageId: m.id })).map(runDto),
    });
  })
  .get('/files/*', async (c) => {
    const key = decodeURIComponent(c.req.path.replace(/^\/api\/files\//, ''));
    const prefix = `${c.var.scope.tenantId}/`;
    if (
      !key.startsWith(prefix) ||
      key.split('/').some((p) => p === '..' || p === '') ||
      key.endsWith('message.json')
    )
      fail(404, 'File not found');
    const obj = await c.env.FILES.get(key);
    if (!obj) fail(404, 'File not found');
    return new Response(obj.body, {
      headers: {
        'content-type': obj.httpMetadata?.contentType ?? 'application/octet-stream',
        'content-disposition': 'inline',
        'x-content-type-options': 'nosniff',
      },
    });
  })
  .patch('/drafts/:id', requireRole('rep', 'admin'), async (c) => {
    const s = c.var.scope;
    const body = Patch.safeParse(await c.req.json().catch(() => null));
    if (!body.success) fail(400, 'Invalid draft edit');
    const d = await drafts.get(s, c.req.param('id'));
    if (!d) fail(404, 'Draft not found');
    if (d.status !== 'awaiting_approval') fail(409, `Draft is ${d.status}`);
    const changed = new Set<number>();
    const lines: ProposedDraft['lines'] = (body.data.lines ?? d.lines).map((l, i) => {
      const before = d.lines[i];
      const same = before && before.productId === l.productId;
      if (!same) changed.add(i);
      return {
        raw: l.raw,
        productId: l.productId,
        qty: l.qty,
        unit: l.unit,
        confidence: same ? before.confidence : 1,
        note: null,
      };
    });
    const agentFlags = d.flags
      .filter(
        (f) =>
          f.source === 'agent' &&
          (f.lineIndex === null || !changed.has(f.lineIndex)) &&
          (f.lineIndex === null || f.lineIndex < lines.length),
      )
      .map((f) => ({
        code: f.code as 'sku_ambiguous' | 'unit_assumed' | 'other',
        lineIndex: f.lineIndex,
        reason: f.reason,
      }));
    const acknowledged = [
      ...d.flags.filter((f) => f.acknowledged).map((f) => f.id),
      ...(body.data.acknowledge ?? []),
    ];
    const customerId = body.data.customerId === undefined ? d.customerId : body.data.customerId;
    const v = await validateDraft(
      s,
      { customerId, lines, agentFlags },
      {
        extracted: d.extracted,
        today: new Date().toISOString().slice(0, 10),
        acknowledged,
        sender: await messages
          .get(s, d.messageId)
          .then((m) => (m ? { address: m.from, verified: m.senderVerified } : null)),
      },
    );
    await drafts.update(s, d.id, v);
    // ADR 0003: an approval covers the version the person saw, so any saved edit voids it.
    await approvals.revokeForDraft(s, d.id, new Date().toISOString());
    return c.json(await draftDto(s, (await drafts.get(s, d.id))!));
  })
  .get('/orders', async (c) => {
    const s = c.var.scope;
    const out: OrderDTO[] = [];
    for (const o of await orders.list(s)) {
      const [cust, reply, draft, approver] = await Promise.all([
        customers.get(s, o.customerId),
        outbound.byOrder(s, o.id),
        drafts.get(s, o.draftId),
        users.get(c.env.DB, o.approvedBy),
      ]);
      out.push({
        ...o,
        approvedByName: approver?.name ?? null,
        messageId: draft?.messageId ?? null,
        customer: cust ? { id: cust.id, name: cust.name } : null,
        reply: reply
          ? {
              id: reply.id,
              to: reply.to,
              subject: reply.subject,
              body: reply.body,
              status: reply.status,
              sentAt: reply.sentAt,
            }
          : null,
      });
    }
    return c.json(out);
  })
  .get('/runs', async (c) =>
    c.json((await runs.list(c.var.scope, { messageId: c.req.query('messageId') })).map(runDto)),
  )
  .get('/runs/:id', async (c) => {
    const r = await runs.get(c.var.scope, c.req.param('id'));
    if (!r || r.purpose !== 'prod') fail(404, 'Run not found');
    return c.json({ ...runDto(r), steps: await runs.listSteps(c.var.scope, r.id) });
  })
  .get('/costs', async (c) => {
    const s = c.var.scope;
    const all = (await runs.list(s)).filter((r) => r.status !== 'running');
    const groups = new Map<string, typeof all>();
    for (const r of all)
      groups.set(`${r.provider}|${r.model}`, [...(groups.get(`${r.provider}|${r.model}`) ?? []), r]);
    const total = all.reduce((a, r) => a + r.costUsd, 0);
    const n = await orders.count(s);
    const body: CostSummary = {
      byProvider: [...groups].map(([k, rs]) => {
        const [provider, model] = k.split('|') as [string, string];
        const cost = rs.reduce((a, r) => a + r.costUsd, 0);
        return {
          provider,
          model,
          runs: rs.length,
          costUsd: cost,
          avgCostPerRunUsd: cost / rs.length,
          p50LatencyMs: median(rs.map((r) => r.latencyMs)),
        };
      }),
      orders: n,
      costPerOrderUsd: n ? total / n : null,
      today: {
        spentUsd: await spend.get(c.env.DB, spend.today()),
        budgetUsd: Number(c.env.DAILY_BUDGET_USD || '2'),
      },
    };
    return c.json(body);
  })
  .get('/customers', async (c) => {
    const list = await customers.search(c.var.scope, c.req.query('q') ?? '', 20);
    return c.json(list.map((x) => ({ id: x.id, name: x.name, customerNumber: x.customerNumber })));
  })
  .get('/products', async (c) => {
    const s = c.var.scope;
    const hits = await products.fts(s, c.req.query('q') ?? '', 10);
    const found = await products.getMany(
      s,
      hits.map((h) => h.id),
    );
    return c.json(
      await Promise.all(
        found.map(async (p) => ({
          id: p.id,
          sku: p.sku,
          name: p.name,
          unit: p.unit,
          listPriceCents: await prices.listPrice(s, p.id),
        })),
      ),
    );
  });
