import { ProposedDraft } from '@ito/shared';
import { z } from 'zod';
import { defineTool } from './define';

/** Terminal tool: the loop treats a valid call as the agent's final answer. */
export const proposeDraftOrder = defineTool({
  name: 'proposeDraftOrder',
  description:
    'Submit the final draft order for human review: the customer, one line per ordered product with productId, quantity in the product sales unit, unit, and your confidence, plus any flags. Call exactly once, at the end.',
  level: 'propose',
  input: ProposedDraft,
  output: z.object({ accepted: z.literal(true) }),
  async handler() {
    return { accepted: true as const };
  },
});
