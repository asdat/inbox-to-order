import type { z } from 'zod';
import type { TenantScope } from '../db/scope';
import type { Env } from '../env';

export type ToolLevel = 'read' | 'propose' | 'write';
export type ToolContext = { scope: TenantScope; env: Env; runId: string | null; userId: string | null };

export interface Tool<I = unknown, O = unknown> {
  name: string;
  description: string;
  level: ToolLevel;
  input: z.ZodType<I>;
  output: z.ZodType<O>;
  handler(input: I, ctx: ToolContext): Promise<O>;
}

export function defineTool<I, O>(t: Tool<I, O>): Tool<I, O> {
  return t;
}
