import { describe, expect, it } from 'vitest';
import { createOpenAIProvider } from '../../src/llm/openai';
import { LlmError, type GenerateRequest } from '../../src/llm/types';

type Captured = { body: Record<string, unknown> };
function stubFetch(status: number, body: unknown, captured?: Captured): typeof fetch {
  return (async (_u: RequestInfo | URL, init?: RequestInit) => {
    if (captured) captured.body = JSON.parse(String(init?.body));
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}
const resp = (output: unknown[], extra: Record<string, unknown> = {}) => ({
  id: 'resp_1',
  object: 'response',
  status: 'completed',
  model: 'gpt-5',
  output,
  usage: {
    input_tokens: 1000,
    output_tokens: 50,
    total_tokens: 1050,
    input_tokens_details: { cached_tokens: 900 },
    output_tokens_details: { reasoning_tokens: 0 },
  },
  ...extra,
});
const text = (t: string) => ({
  type: 'message',
  id: 'm1',
  role: 'assistant',
  status: 'completed',
  content: [{ type: 'output_text', text: t, annotations: [] }],
});

const req: GenerateRequest = {
  model: 'gpt-5',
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
    { name: 'a', description: 'A', inputSchema: { type: 'object', properties: { q: { type: 'string' } } } },
  ],
  toolChoice: 'required',
};

describe('OpenAI adapter', () => {
  it('serialises instructions, a PDF input_file and strict function tools', async () => {
    const cap: Captured = { body: {} };
    await createOpenAIProvider('k', stubFetch(200, resp([text('ok')]), cap)).generate(req);
    expect(cap.body.instructions).toBe('You process orders.');
    expect(cap.body.store).toBe(false);
    const input = cap.body.input as {
      role: string;
      content: { type: string; file_data?: string; filename?: string }[];
    }[];
    const file = input[0]!.content.find((c) => c.type === 'input_file')!;
    expect(file.file_data).toBe('data:application/pdf;base64,JVBERi0=');
    expect(file.filename).toBe('po.pdf');
    const tools = cap.body.tools as {
      type: string;
      strict: boolean;
      parameters: { additionalProperties: boolean };
    }[];
    expect(tools[0]).toMatchObject({ type: 'function', strict: true });
    expect(tools[0]!.parameters.additionalProperties).toBe(false);
    expect(cap.body.tool_choice).toBe('required');
  });

  it('maps function_call items and keeps reasoning raw', async () => {
    const res = await createOpenAIProvider(
      'k',
      stubFetch(
        200,
        resp([
          { type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'enc' },
          {
            type: 'function_call',
            id: 'fc_1',
            call_id: 'call_1',
            name: 'a',
            arguments: '{"q":"x"}',
            status: 'completed',
          },
        ]),
      ),
    ).generate(req);
    expect(res.stopReason).toBe('tool_calls');
    expect(res.parts[0]).toMatchObject({ type: 'provider_raw', provider: 'openai' });
    expect(res.parts[1]).toEqual({ type: 'tool_call', id: 'call_1', name: 'a', input: { q: 'x' } });
  });

  it('replays reasoning, function calls and outputs as input items', async () => {
    const cap: Captured = { body: {} };
    await createOpenAIProvider('k', stubFetch(200, resp([text('ok')]), cap)).generate({
      ...req,
      messages: [
        ...req.messages,
        {
          role: 'assistant',
          content: [
            {
              type: 'provider_raw',
              provider: 'openai',
              block: { type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'enc' },
            },
            { type: 'provider_raw', provider: 'anthropic', block: { type: 'thinking' } },
            { type: 'tool_call', id: 'call_1', name: 'a', input: { q: 'x' } },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'tool_result', callId: 'call_1', output: { ok: 1 }, isError: false }],
        },
      ],
    });
    const input = cap.body.input as {
      type?: string;
      role?: string;
      call_id?: string;
      arguments?: string;
      output?: string;
    }[];
    expect(input.map((i) => i.type ?? i.role)).toEqual([
      'message',
      'reasoning',
      'function_call',
      'function_call_output',
    ]);
    expect(input[2]).toMatchObject({ call_id: 'call_1', arguments: '{"q":"x"}' });
    expect(input[3]).toMatchObject({ call_id: 'call_1', output: '{"ok":1}' });
    expect(cap.body.include).toEqual(['reasoning.encrypted_content']);
  });

  it('normalises usage with cached tokens', async () => {
    const res = await createOpenAIProvider('k', stubFetch(200, resp([text('ok')]))).generate(req);
    expect(res.usage).toEqual({
      inputTokens: 1000,
      cachedInputTokens: 900,
      cacheWriteTokens: 0,
      outputTokens: 50,
    });
  });

  it('uses strict json_schema text format for structured output', async () => {
    const cap: Captured = { body: {} };
    const res = await createOpenAIProvider(
      'k',
      stubFetch(200, resp([text('{"isOrder":false}')]), cap),
    ).generate({
      ...req,
      tools: undefined,
      toolChoice: undefined,
      output: {
        name: 'extracted_order',
        schema: { type: 'object', properties: { isOrder: { type: 'boolean' } } },
      },
    });
    expect((cap.body.text as { format: Record<string, unknown> }).format).toMatchObject({
      type: 'json_schema',
      name: 'extracted_order',
      strict: true,
    });
    expect(res.structured).toEqual({ isOrder: false });
  });

  it('returns unparseable structured output as null, keeping the billed usage', async () => {
    const res = await createOpenAIProvider('k', stubFetch(200, resp([text('not json')]))).generate({
      ...req,
      tools: undefined,
      output: { name: 'x', schema: {} },
    });
    expect(res.structured).toBeNull();
    expect(res.usage.outputTokens).toBe(50);
  });

  it('maps incomplete max_output_tokens and refusals', async () => {
    const inc = await createOpenAIProvider(
      'k',
      stubFetch(200, resp([], { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } })),
    ).generate(req);
    expect(inc.stopReason).toBe('max_tokens');
    const ref = await createOpenAIProvider(
      'k',
      stubFetch(
        200,
        resp([
          {
            type: 'message',
            id: 'm',
            role: 'assistant',
            status: 'completed',
            content: [{ type: 'refusal', refusal: 'no' }],
          },
        ]),
      ),
    ).generate(req);
    expect(ref.stopReason).toBe('refusal');
  });

  it('maps 500 to a retryable server error', async () => {
    const err = await createOpenAIProvider(
      'k',
      stubFetch(500, { error: { message: 'boom', type: 'server_error' } }),
    )
      .generate(req)
      .catch((e) => e);
    expect(err).toBeInstanceOf(LlmError);
    expect(err).toMatchObject({ kind: 'server', retryable: true });
  });

  it('passes unparseable function arguments through as a raw string for the registry to reject', async () => {
    const p = createOpenAIProvider(
      'k',
      stubFetch(
        200,
        resp([
          {
            type: 'function_call',
            id: 'f',
            call_id: 'c',
            name: 'a',
            arguments: '{oops',
            status: 'completed',
          },
        ]),
      ),
    );
    const res = await p.generate(req);
    expect(res.parts[0]).toEqual({ type: 'tool_call', id: 'c', name: 'a', input: '{oops' });
  });
});
