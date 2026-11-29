import { describe, expect, it } from 'vitest';
import { createAnthropicProvider } from '../../src/llm/anthropic';
import { LlmError, type GenerateRequest } from '../../src/llm/types';

type Captured = { body: Record<string, unknown> };

function stubFetch(status: number, body: unknown, captured?: Captured): typeof fetch {
  return (async (_url: RequestInfo | URL, init?: RequestInit) => {
    if (captured) captured.body = JSON.parse(String(init?.body));
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', 'request-id': 'req_1' },
    });
  }) as typeof fetch;
}

const msg = (content: unknown[], stop_reason = 'end_turn', usage: Record<string, number> = {}) => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'claude-sonnet-5-5',
  content,
  stop_reason,
  usage: {
    input_tokens: 100,
    output_tokens: 50,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
    ...usage,
  },
});

const req: GenerateRequest = {
  model: 'claude-sonnet-5-5',
  system: 'You process orders.',
  maxTokens: 1000,
  messages: [
    {
      role: 'user',
      content: [
        { type: 'document', mediaType: 'application/pdf', data: 'JVBERi0=', filename: 'po.pdf' },
        { type: 'text', text: 'Order attached' },
      ],
    },
  ],
  tools: [
    { name: 'a', description: 'A', inputSchema: { type: 'object', properties: {} } },
    { name: 'b', description: 'B', inputSchema: { type: 'object', properties: {} } },
  ],
  toolChoice: 'required',
};

describe('Anthropic adapter', () => {
  it('serialises a PDF document block and caches system + last tool', async () => {
    const cap: Captured = { body: {} };
    await createAnthropicProvider('k', stubFetch(200, msg([{ type: 'text', text: 'ok' }]), cap)).generate(
      req,
    );
    const user = (
      cap.body.messages as { content: { type: string; source?: { media_type: string } }[] }[]
    )[0]!;
    expect(user.content.filter((c) => c.type === 'document')).toHaveLength(1);
    expect(user.content[0]!.source!.media_type).toBe('application/pdf');
    const system = cap.body.system as { cache_control?: unknown }[];
    expect(system[0]!.cache_control).toEqual({ type: 'ephemeral' });
    const tools = cap.body.tools as { cache_control?: unknown; strict?: boolean }[];
    expect(tools[1]!.cache_control).toEqual({ type: 'ephemeral' });
    expect(tools[0]!.cache_control).toBeUndefined();
    expect(tools.every((t) => t.strict === true)).toBe(true);
    // Forced tool use 400s on the 5.5 models, so 'required' is sent as auto.
    expect(cap.body.tool_choice).toEqual({ type: 'auto' });
  });

  it('maps tool_use to a tool_call part and keeps thinking blocks raw', async () => {
    const res = await createAnthropicProvider(
      'k',
      stubFetch(
        200,
        msg(
          [
            { type: 'thinking', thinking: '', signature: 'sig' },
            { type: 'tool_use', id: 'tu_1', name: 'a', input: { q: 'x' } },
          ],
          'tool_use',
        ),
      ),
    ).generate(req);
    expect(res.stopReason).toBe('tool_calls');
    expect(res.parts[0]).toEqual({
      type: 'provider_raw',
      provider: 'anthropic',
      block: { type: 'thinking', thinking: '', signature: 'sig' },
    });
    expect(res.parts[1]).toEqual({ type: 'tool_call', id: 'tu_1', name: 'a', input: { q: 'x' } });
  });

  it('replays raw blocks and tool results in the next request', async () => {
    const cap: Captured = { body: {} };
    await createAnthropicProvider('k', stubFetch(200, msg([{ type: 'text', text: 'ok' }]), cap)).generate({
      ...req,
      messages: [
        ...req.messages,
        {
          role: 'assistant',
          content: [
            {
              type: 'provider_raw',
              provider: 'anthropic',
              block: { type: 'thinking', thinking: '', signature: 'sig' },
            },
            { type: 'provider_raw', provider: 'openai', block: { type: 'reasoning' } },
            { type: 'tool_call', id: 'tu_1', name: 'a', input: {} },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'tool_result', callId: 'tu_1', output: { error: 'nope' }, isError: true }],
        },
      ],
    });
    const msgs = cap.body.messages as { role: string; content: { type: string; is_error?: boolean }[] }[];
    expect(msgs[1]!.content.map((c) => c.type)).toEqual(['thinking', 'tool_use']);
    expect(msgs[2]!.content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'tu_1', is_error: true });
  });

  it('normalises usage so inputTokens includes cache reads and writes', async () => {
    const res = await createAnthropicProvider(
      'k',
      stubFetch(
        200,
        msg([{ type: 'text', text: 'ok' }], 'end_turn', {
          input_tokens: 100,
          cache_read_input_tokens: 900,
          cache_creation_input_tokens: 50,
        }),
      ),
    ).generate(req);
    expect(res.usage).toEqual({
      inputTokens: 1050,
      cachedInputTokens: 900,
      cacheWriteTokens: 50,
      outputTokens: 50,
    });
  });

  it('uses output_config.format for structured output and parses it', async () => {
    const cap: Captured = { body: {} };
    const res = await createAnthropicProvider(
      'k',
      stubFetch(200, msg([{ type: 'text', text: '{"isOrder":true}' }]), cap),
    ).generate({
      ...req,
      tools: undefined,
      toolChoice: undefined,
      output: {
        name: 'extracted_order',
        schema: { type: 'object', properties: { isOrder: { type: 'boolean' } } },
      },
    });
    expect((cap.body.output_config as { format: { type: string } }).format.type).toBe('json_schema');
    expect(res.structured).toEqual({ isOrder: true });
  });

  it('returns unparseable or truncated structured output as null, keeping the billed usage', async () => {
    const p = createAnthropicProvider(
      'k',
      stubFetch(200, msg([{ type: 'text', text: '{"isOrder": tr' }], 'max_tokens', { output_tokens: 4000 })),
    );
    const res = await p.generate({ ...req, tools: undefined, output: { name: 'x', schema: {} } });
    expect(res.structured).toBeNull();
    expect(res.stopReason).toBe('max_tokens');
    expect(res.usage.outputTokens).toBe(4000);
  });

  it('maps refusal', async () => {
    const res = await createAnthropicProvider('k', stubFetch(200, msg([], 'refusal'))).generate(req);
    expect(res.stopReason).toBe('refusal');
  });

  it('maps 529 overloaded to a retryable server error', async () => {
    const p = createAnthropicProvider(
      'k',
      stubFetch(529, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }),
    );
    const err = await p.generate(req).catch((e) => e);
    expect(err).toBeInstanceOf(LlmError);
    expect(err).toMatchObject({ kind: 'server', retryable: true });
  });

  it('maps 429 to rate_limited and 400 to bad_request', async () => {
    await expect(
      createAnthropicProvider(
        'k',
        stubFetch(429, { type: 'error', error: { type: 'rate_limit_error', message: 'slow' } }),
      ).generate(req),
    ).rejects.toMatchObject({ kind: 'rate_limited', retryable: true });
    await expect(
      createAnthropicProvider(
        'k',
        stubFetch(400, { type: 'error', error: { type: 'invalid_request_error', message: 'bad' } }),
      ).generate(req),
    ).rejects.toMatchObject({ kind: 'bad_request', retryable: false });
  });
});
