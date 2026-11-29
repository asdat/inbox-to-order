import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import type { ProviderId } from '@ito/shared';
import { scopeFor } from '../db/scope';
import type { Env } from '../env';
import { processMessage } from './process-message';

export type ProcessParams = { tenantId: string; messageId: string; provider?: ProviderId };

/** Durable wrapper around processMessage. Retries stay low: every attempt costs model calls. */
export class ProcessOrderWorkflow extends WorkflowEntrypoint<Env, ProcessParams> {
  override async run(event: WorkflowEvent<ProcessParams>, step: WorkflowStep) {
    const { tenantId, messageId, provider } = event.payload;
    return step.do('process', { retries: { limit: 1, delay: '10 seconds' } }, async () => {
      const r = await processMessage(this.env, scopeFor(this.env.DB, tenantId), messageId, {
        purpose: 'prod',
        ...(provider ? { provider } : {}),
      });
      return { ...r };
    });
  }
}
