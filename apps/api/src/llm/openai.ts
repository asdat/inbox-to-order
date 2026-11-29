import OpenAI from 'openai';
import { strictify } from './json-schema';
import {
  LlmError,
  type GenerateRequest,
  type GenerateResult,
  type LlmProvider,
  type Message,
  type Part,
} from './types';

type InputItem = OpenAI.Responses.ResponseInputItem;

function toItems(m: Message): InputItem[] {
  const items: InputItem[] = [];
  const content: OpenAI.Responses.ResponseInputContent[] = [];
  const flush = () => {
    if (content.length === 0) return;
    if (m.role === 'user') items.push({ type: 'message', role: 'user', content: [...content] });
    else
      items.push({
        type: 'message',
        role: 'assistant',
        content: content.map((c) => (c.type === 'input_text' ? c.text : '')).join(''),
      } as InputItem);
    content.length = 0;
  };
  for (const p of m.content) {
    switch (p.type) {
      case 'text':
        content.push({ type: 'input_text', text: p.text });
        break;
      case 'document':
        content.push({
          type: 'input_file',
          filename: p.filename,
          file_data: `data:${p.mediaType};base64,${p.data}`,
        });
        break;
      case 'tool_call':
        flush();
        items.push({
          type: 'function_call',
          call_id: p.id,
          name: p.name,
          arguments: typeof p.input === 'string' ? p.input : JSON.stringify(p.input),
        });
        break;
      case 'tool_result':
        flush();
        items.push({
          type: 'function_call_output',
          call_id: p.callId,
          output: JSON.stringify(p.isError ? { error: p.output } : p.output),
        });
        break;
      case 'provider_raw':
        flush();
        if (p.provider === 'openai') items.push(p.block as InputItem);
        break;
    }
  }
  flush();
  return items;
}

function mapError(e: unknown): LlmError {
  if (e instanceof LlmError) return e;
  if (e instanceof OpenAI.APIConnectionTimeoutError) return new LlmError('timeout', e.message);
  if (e instanceof OpenAI.APIConnectionError) return new LlmError('server', e.message);
  if (e instanceof OpenAI.APIError) {
    const status = e.status ?? 0;
    if (status === 429) return new LlmError('rate_limited', e.message);
    if (status >= 500) return new LlmError('server', e.message);
    return new LlmError('bad_request', e.message);
  }
  return new LlmError('server', e instanceof Error ? e.message : String(e));
}

export function createOpenAIProvider(apiKey: string, fetchImpl?: typeof fetch): LlmProvider {
  const client = new OpenAI({
    apiKey,
    maxRetries: 0,
    timeout: 90_000,
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  });
  return {
    id: 'openai',
    async generate(req: GenerateRequest): Promise<GenerateResult> {
      const tools = req.tools?.map((t): OpenAI.Responses.FunctionTool => ({
        type: 'function',
        name: t.name,
        description: t.description,
        parameters: strictify(t.inputSchema) as Record<string, unknown>,
        strict: true,
      }));
      const started = Date.now();
      let res: OpenAI.Responses.Response;
      try {
        res = await client.responses.create({
          model: req.model,
          instructions: req.system,
          input: req.messages.flatMap(toItems),
          max_output_tokens: req.maxTokens,
          store: false,
          include: ['reasoning.encrypted_content'],
          ...(tools?.length
            ? { tools, tool_choice: req.toolChoice === 'required' ? 'required' : 'auto' }
            : {}),
          ...(req.output
            ? {
                text: {
                  format: {
                    type: 'json_schema',
                    name: req.output.name,
                    schema: strictify(req.output.schema) as Record<string, unknown>,
                    strict: true,
                  },
                },
              }
            : {}),
        });
      } catch (e) {
        throw mapError(e);
      }
      const parts: Part[] = [];
      let refused = false;
      for (const item of res.output) {
        if (item.type === 'message') {
          for (const c of item.content) {
            if (c.type === 'output_text') parts.push({ type: 'text', text: c.text });
            else if (c.type === 'refusal') refused = true;
          }
        } else if (item.type === 'function_call') {
          let input: unknown;
          try {
            input = JSON.parse(item.arguments);
          } catch {
            input = item.arguments; // the tool registry rejects it and tells the model
          }
          parts.push({ type: 'tool_call', id: item.call_id, name: item.name, input });
        } else {
          parts.push({ type: 'provider_raw', provider: 'openai', block: item });
        }
      }
      const hasCalls = parts.some((p) => p.type === 'tool_call');
      const stopReason: GenerateResult['stopReason'] = refused
        ? 'refusal'
        : res.status === 'incomplete' && res.incomplete_details?.reason === 'max_output_tokens'
          ? 'max_tokens'
          : hasCalls
            ? 'tool_calls'
            : 'end';
      let structured: unknown = null;
      if (req.output && stopReason === 'end') {
        const text = parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('');
        try {
          structured = JSON.parse(text);
        } catch {
          // The call was billed: return null with usage so the caller records the cost and retries.
          structured = null;
        }
      }
      const u = res.usage;
      return {
        parts,
        structured,
        stopReason,
        usage: {
          inputTokens: u?.input_tokens ?? 0,
          cachedInputTokens: u?.input_tokens_details?.cached_tokens ?? 0,
          cacheWriteTokens: 0,
          outputTokens: u?.output_tokens ?? 0,
        },
        latencyMs: Date.now() - started,
        rawId: res.id,
      };
    },
  };
}
