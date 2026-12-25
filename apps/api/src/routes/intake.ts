import { Hono } from 'hono';
import type { AppEnv } from '../app';
import { requireRole, requireSession } from '../auth/middleware';
import { fail } from '../http';
import { checkLimits } from '../intake/limits';
import { parseEml, safeName, type InboundInput } from '../intake/parse';
import { startProcessing, storeInbound } from '../intake/store';
import { limitBy } from '../demo/ratelimit';
import { releaseRunSlot, requireRunSlot } from '../pipeline/run-limit';
import { SAMPLES } from '../samples';

async function fromForm(form: FormData): Promise<InboundInput | null> {
  const eml = form.get('eml');
  if (eml instanceof File) return parseEml(await eml.arrayBuffer());
  const text = String(form.get('text') ?? '').trim();
  const pdf = form.get('pdf');
  if (!text && !(pdf instanceof File)) return null;
  return {
    from: String(form.get('from') ?? '').trim(),
    subject: String(form.get('subject') ?? '').trim() || 'Uploaded order',
    text,
    messageIdHeader: null,
    sampleId: null,
    attachments:
      pdf instanceof File
        ? [
            {
              filename: safeName(pdf.name || 'order.pdf'),
              mediaType: 'application/pdf',
              bytes: new Uint8Array(await pdf.arrayBuffer()),
            },
          ]
        : [],
  };
}

export const intakeRoutes = new Hono<AppEnv>()
  .use('/intake', requireSession(), requireRole('rep', 'admin'))
  .use('/samples/*', requireSession())
  .use('/samples', requireSession())
  .post(
    '/intake',
    limitBy((e) => e.INTAKE_LIMIT, 'intake'),
    async (c) => {
      const form = await c.req.formData().catch(() => null);
      const input = form ? await fromForm(form) : null;
      if (!input) fail(400, 'Attach an .eml file, a PDF, or paste the order text');
      const checked = await checkLimits(input);
      if (!checked.ok) fail(checked.status, checked.reason);
      const slot = await requireRunSlot(c.env);
      const res = await storeInbound(c.env, c.var.scope, checked.input, 'upload');
      if (res.duplicate) await releaseRunSlot(c.env, slot);
      else await startProcessing(c.env, c.var.scope.tenantId, res.messageId);
      return c.json(res);
    },
  )
  .get('/samples', (c) =>
    c.json(
      SAMPLES.filter((s) => s.tenantId === c.var.scope.tenantId).map((s) => ({
        id: s.id,
        tenantId: s.tenantId,
        title: s.title,
        from: s.input.from,
        subject: s.input.subject,
        hasPdf: s.input.attachments.length > 0,
      })),
    ),
  )
  .post(
    '/samples/:id/send',
    requireRole('rep', 'admin'),
    limitBy((e) => e.INTAKE_LIMIT, 'intake'),
    async (c) => {
      const sample = SAMPLES.find((s) => s.id === c.req.param('id') && s.tenantId === c.var.scope.tenantId);
      if (!sample) fail(404, 'Sample not found');
      const slot = await requireRunSlot(c.env);
      const res = await storeInbound(c.env, c.var.scope, sample.input, 'sample');
      if (res.duplicate) await releaseRunSlot(c.env, slot);
      else await startProcessing(c.env, c.var.scope.tenantId, res.messageId);
      return c.json(res);
    },
  );
