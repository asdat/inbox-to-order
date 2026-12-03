import Anthropic from '@anthropic-ai/sdk';
import { strictify } from './json-schema';
import {
  LlmError,
  type GenerateRequest,
  type GenerateResult,
  type LlmProvider,
  type Message,
  type Part,
} from './types';

type ContentBlockParam = Anthropic.ContentBlockParam;

function toBlocks(m: Message): ContentBlockParam[] {
  const out: ContentBlockParam[] = [];
  for (const p of m.content) {
    switch (p.type) {
      case 'text':
        out.push({ type: 'text', text: p.text });
        break;
      case 'document':
        out.push({
          type: 'document',
          source: { type: 'base64', media_type: 'application/pdf', data: p.data },
          title: p.filename,
        });
        break;
      case 'tool_call':
        out.push({ type: 'tool_use', id: p.id, name: p.name, input: p.input as Record<string, unknown> });
        break;
      case 'tool_result':
        out.push({
          type: 'tool_result',
          tool_use_id: p.callId,
          content: JSON.stringify(p.output),
          is_error: p.isError,
        });
        break;
      case 'provider_raw':
        // Thinking and other blocks go back verbatim, and only to the provider that produced them.
        if (p.provider === 'anthropic') out.push(p.block as ContentBlockParam);
        break;
    }
  }
  return out;
}

function fromBlock(b: Anthropic.ContentBlock): Part {
  if (b.type === 'text') return { type: 'text', text: b.text };
  if (b.type === 'tool_use') return { type: 'tool_call', id: b.id, name: b.name, input: b.input };
  return { type: 'provider_raw', provider: 'anthropic', block: b };
}

function mapError(e: unknown): LlmError {
  if (e instanceof LlmError) return e;
  if (e instanceof Anthropic.APIConnectionTimeoutError) return new LlmError('timeout', e.message);
  if (e instanceof Anthropic.APIConnectionError) return new LlmError('server', e.message);
  if (e instanceof Anthropic.APIError) {
    const status = e.status ?? 0;
    if (status === 429) return new LlmError('rate_limited', e.message);
    if (status >= 500) return new LlmError('server', e.message);
    return new LlmError('bad_request', e.message);
  }
  return new LlmError('server', e instanceof Error ? e.message : String(e));
}

const STOP: Record<string, GenerateResult['stopReason']> = {
  tool_use: 'tool_calls',
  max_tokens: 'max_tokens',
  refusal: 'refusal',
};

export function createAnthropicProvider(apiKey: string, fetchImpl?: typeof fetch): LlmProvider {
  // Retries are owned by the agent loop, so the SDK does not retry on its own.
  const client = new Anthropic({
    apiKey,
    maxRetries: 0,
    timeout: 90_000,
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  });
  return {
    id: 'anthropic',
    async generate(req: GenerateRequest): Promise<GenerateResult> {
      const tools = req.tools?.map((t, i, all): Anthropic.Tool => ({
        name: t.name,
        description: t.description,
        input_schema: strictify(t.inputSchema) as Anthropic.Tool.InputSchema,
        strict: true,
        ...(i === all.length - 1 ? { cache_control: { type: 'ephemeral' as const } } : {}),
      }));
      const started = Date.now();
      let res: Anthropic.Message;
      try {
        res = await client.messages.create({
          model: req.model,
          max_tokens: req.maxTokens,
          system: [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }],
          messages: req.messages.map((m) => ({ role: m.role, content: toBlocks(m) })),
          ...(tools?.length ? { tools, tool_choice: { type: 'auto' as const } } : {}),
          ...(req.output
            ? {
                output_config: {
                  format: {
                    type: 'json_schema' as const,
                    schema: strictify(req.output.schema) as Record<string, unknown>,
                  },
                },
              }
            : {}),
        });
      } catch (e) {
        throw mapError(e);
      }
      const parts = res.content.map(fromBlock);
      let structured: unknown = null;
      if (req.output && res.stop_reason !== 'refusal') {
        const text = parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('');
        try {
          structured = JSON.parse(text);
        } catch {
          // The call was billed: return null with usage so the caller records the cost and retries.
          structured = null;
        }
      }
      const u = res.usage;
      const cacheRead = u.cache_read_input_tokens ?? 0;
      const cacheWrite = u.cache_creation_input_tokens ?? 0;
      return {
        parts,
        structured,
        stopReason: STOP[res.stop_reason ?? ''] ?? 'end',
        usage: {
          inputTokens: u.input_tokens + cacheRead + cacheWrite,
          cachedInputTokens: cacheRead,
          cacheWriteTokens: cacheWrite,
          outputTokens: u.output_tokens,
        },
        latencyMs: Date.now() - started,
        rawId: res.id,
      };
    },
  };
}
