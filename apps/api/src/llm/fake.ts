import {
  ZERO_USAGE,
  type GenerateRequest,
  type GenerateResult,
  type LlmProvider,
  type ProviderId,
} from './types';

type Script = GenerateResult[] | ((req: GenerateRequest, call: number) => GenerateResult);

/** Deterministic provider for tests, e2e and Pact. */
export class FakeProvider implements LlmProvider {
  readonly calls: GenerateRequest[] = [];
  constructor(
    private readonly script: Script,
    readonly id: ProviderId = 'anthropic',
  ) {}

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    this.calls.push(structuredClone(req));
    const n = this.calls.length - 1;
    if (typeof this.script === 'function') return this.script(req, n);
    const next = this.script[n];
    if (!next) throw new Error('FakeProvider: script exhausted');
    if (next instanceof Error) throw next;
    return next;
  }
}

const usage = { ...ZERO_USAGE, inputTokens: 1000, outputTokens: 100 };

export const textResult = (text: string): GenerateResult => ({
  parts: [{ type: 'text', text }],
  structured: null,
  stopReason: 'end',
  usage,
  latencyMs: 5,
  rawId: 'fake',
});

export const structuredResult = (value: unknown): GenerateResult => ({
  parts: [],
  structured: value,
  stopReason: 'end',
  usage,
  latencyMs: 5,
  rawId: 'fake',
});

let seq = 0;
export const toolCallResult = (...calls: { name: string; input: unknown }[]): GenerateResult => ({
  parts: calls.map((c) => ({
    type: 'tool_call' as const,
    id: `call_${++seq}`,
    name: c.name,
    input: c.input,
  })),
  structured: null,
  stopReason: 'tool_calls',
  usage,
  latencyMs: 5,
  rawId: 'fake',
});
