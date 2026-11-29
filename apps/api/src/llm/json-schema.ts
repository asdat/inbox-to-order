import { z } from 'zod';

/** JSON Schema for a zod schema, in the shape both providers accept for tools and structured output. */
export function toToolSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _s, ...rest } = z.toJSONSchema(schema, { target: 'draft-7' }) as Record<string, unknown>;
  return rest;
}

/**
 * Makes a JSON Schema strict-mode compatible for both providers: every object lists all of its
 * properties as required and forbids extra keys. Optional fields must be modelled as nullable.
 */
export function strictify(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strictify);
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) out[k] = strictify(v);
  if (out.type === 'object' || out.properties) {
    const props = (out.properties ?? {}) as Record<string, unknown>;
    out.properties = props;
    out.required = Object.keys(props);
    out.additionalProperties = false;
  }
  return out;
}
