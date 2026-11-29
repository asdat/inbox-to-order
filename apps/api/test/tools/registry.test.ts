import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { scopeFor } from '../../src/db/scope';
import { defineTool } from '../../src/tools/define';
import { createRegistry } from '../../src/tools/registry';

const echo = defineTool({
  name: 'echo',
  description: 'Echo',
  level: 'read',
  input: z.strictObject({ text: z.string() }),
  output: z.object({ text: z.string(), tenant: z.string() }),
  handler: async (i, ctx) => ({ text: i.text, tenant: ctx.scope.tenantId }),
});
const boom = defineTool({
  name: 'boom',
  description: 'Throws',
  level: 'read',
  input: z.strictObject({}),
  output: z.object({}),
  handler: async () => {
    throw new Error('boom');
  },
});
const propose = defineTool({
  name: 'proposeX',
  description: 'P',
  level: 'propose',
  input: z.strictObject({}),
  output: z.object({}),
  handler: async () => ({}),
});
const write = defineTool({
  name: 'createOrder',
  description: 'W',
  level: 'write',
  input: z.strictObject({}),
  output: z.object({}),
  handler: async () => ({}),
});

const reg = createRegistry([echo, boom, propose, write]);
const ctx = { scope: scopeFor(env.DB, 'office'), env, runId: 'r', userId: null };

describe('tool registry', () => {
  it('exposes only read and propose tools to the agent', () => {
    const names = reg.agentToolDefinitions().map((t) => t.name);
    expect(names).toEqual(['echo', 'boom', 'proposeX']);
    expect(reg.agentToolDefinitions()[0]!.inputSchema).toMatchObject({ type: 'object' });
  });
  it('refuses write tools to the agent', async () => {
    expect(await reg.executeAgentTool('createOrder', {}, ctx)).toEqual({
      ok: false,
      error: 'Tool createOrder is not available to the agent',
    });
  });
  it('refuses unknown tools', async () => {
    expect(await reg.executeAgentTool('nope', {}, ctx)).toMatchObject({
      ok: false,
      error: expect.stringContaining('Unknown tool'),
    });
  });
  it('rejects a model-supplied tenantId', async () => {
    const r = await reg.executeAgentTool('echo', { text: 'hi', tenantId: 'build' }, ctx);
    expect(r.ok).toBe(false);
  });
  it('rejects non-object input such as a raw string', async () => {
    expect((await reg.executeAgentTool('echo', '{oops', ctx)).ok).toBe(false);
  });
  it('turns a handler throw into an error result', async () => {
    expect(await reg.executeAgentTool('boom', {}, ctx)).toEqual({ ok: false, error: 'boom' });
  });
  it('runs with the server-side scope', async () => {
    expect(await reg.executeAgentTool('echo', { text: 'hi' }, ctx)).toEqual({
      ok: true,
      output: { text: 'hi', tenant: 'office' },
    });
  });
  it('hands write tools only to the gate', () => {
    expect(reg.getWriteTool('createOrder').name).toBe('createOrder');
    expect(() => reg.getWriteTool('echo' as 'createOrder')).toThrow();
  });
});
