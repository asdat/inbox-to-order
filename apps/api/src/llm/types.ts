import type { ProviderId } from '@ito/shared';

export type { ProviderId };

/** Provider-neutral content parts. `provider_raw` carries a block a provider must get back verbatim (e.g. thinking). */
export type Part =
  | { type: 'text'; text: string }
  | { type: 'document'; mediaType: 'application/pdf'; data: string; filename: string }
  | { type: 'tool_call'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; callId: string; output: unknown; isError: boolean }
  | { type: 'provider_raw'; provider: ProviderId; block: unknown };

export type Message = { role: 'user' | 'assistant'; content: Part[] };
export type ToolDefinition = { name: string; description: string; inputSchema: Record<string, unknown> };
export type Usage = {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
};

export type GenerateRequest = {
  model: string;
  system: string;
  messages: Message[];
  maxTokens: number;
  tools?: ToolDefinition[];
  /** 'required' asks the model to call a tool; providers that reject forced tool use treat it as 'auto'. */
  toolChoice?: 'auto' | 'required';
  /** Structured final output: the provider must return JSON matching `schema`. */
  output?: { name: string; schema: Record<string, unknown> };
};

export type GenerateResult = {
  parts: Part[];
  structured: unknown | null;
  stopReason: 'end' | 'tool_calls' | 'max_tokens' | 'refusal';
  usage: Usage;
  latencyMs: number;
  rawId: string;
};

export interface LlmProvider {
  readonly id: ProviderId;
  generate(req: GenerateRequest): Promise<GenerateResult>;
}

export type LlmErrorKind = 'rate_limited' | 'server' | 'timeout' | 'bad_request' | 'malformed' | 'budget';

export class LlmError extends Error {
  constructor(
    readonly kind: LlmErrorKind,
    message: string,
    readonly retryable = kind === 'rate_limited' || kind === 'server' || kind === 'timeout',
  ) {
    super(message);
    this.name = 'LlmError';
  }
}

export const ZERO_USAGE: Usage = {
  inputTokens: 0,
  outputTokens: 0,
  cachedInputTokens: 0,
  cacheWriteTokens: 0,
};
