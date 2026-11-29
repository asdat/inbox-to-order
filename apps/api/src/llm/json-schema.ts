import { z } from 'zod';

/** JSON Schema for a zod schema, in the shape both providers accept for tools and structured output. */
export function toToolSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _s, ...rest } = z.toJSONSchema(schema, { target: 'draft-7' }) as Record<string, unknown>;
  return rest;
}
