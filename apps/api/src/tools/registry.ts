import { toToolSchema } from '../llm/json-schema';
import type { ToolDefinition } from '../llm/types';
import type { Tool, ToolContext } from './define';

export type ToolOutcome = { ok: true; output: unknown } | { ok: false; error: string };
export type WriteToolName = 'createOrder' | 'sendReply';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyTool = Tool<any, any>;

export function createRegistry(tools: AnyTool[]) {
  const byName = new Map(tools.map((t) => [t.name, t]));
  const agentTools = tools.filter((t) => t.level === 'read' || t.level === 'propose');

  return {
    /** The only tool list a model ever sees: read and propose tools. Write tools are absent. */
    agentToolDefinitions(): ToolDefinition[] {
      return agentTools.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: toToolSchema(t.input),
      }));
    },

    /** Executes a model's tool call. Every failure becomes an error result for the model; nothing throws. */
    async executeAgentTool(name: string, raw: unknown, ctx: ToolContext): Promise<ToolOutcome> {
      const tool = byName.get(name);
      if (!tool) return { ok: false, error: `Unknown tool ${name}` };
      if (tool.level === 'write') return { ok: false, error: `Tool ${name} is not available to the agent` };
      const parsed = tool.input.safeParse(raw);
      if (!parsed.success) {
        return {
          ok: false,
          error: `Invalid input: ${parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'} ${i.message}`).join('; ')}`,
        };
      }
      try {
        return { ok: true, output: await tool.handler(parsed.data, ctx) };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    },

    /** Write tools, for the approval gate only. */
    getWriteTool(name: WriteToolName): AnyTool {
      const tool = byName.get(name);
      if (!tool || tool.level !== 'write') throw new Error(`No write tool ${name}`);
      return tool;
    },
  };
}

export type Registry = ReturnType<typeof createRegistry>;
