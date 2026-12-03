# 0002. Our own provider layer and agent loop, not a framework

Status: accepted · 2026-11-28

## Context

The repo exists to show how an agent is built: how tools are exposed, how permissions are enforced, how cost is tracked, and how two model providers are handled. It must switch between Anthropic Claude and OpenAI per tenant and per run, and it runs on Workers.

Options considered:

| Option                                                            | Trade-off                                                                                                                                              |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Own `LlmProvider` interface and agent loop over the official SDKs | About a day more to normalise tool calls and usage; full control over permissions, caching and cost; the important code is visible                     |
| Vercel AI SDK                                                     | Faster to start, provider switch built in; but the loop and tool execution live inside the library, and provider-specific features are harder to reach |
| Claude Agent SDK                                                  | Needs a Node runtime with subprocesses and only speaks to Claude                                                                                       |

## Decision

A thin `LlmProvider` interface (`apps/api/src/llm`) with two adapters on `@anthropic-ai/sdk` and `openai`, and our own loop (`apps/api/src/agent/loop.ts`). Tools are defined once with zod schemas and converted to each provider's format. Prompt caching is used on Claude; strict JSON schemas and the Responses API on OpenAI. Prices live in `pricing.ts`, so every run has a cost from reported token usage.

## Consequences

- The permission gate, step and cost limits, retries and trace are plain code a reviewer can read.
- Each provider adapter is tested with recorded fixtures; the loop is tested with a scripted fake provider.
- Adding a provider means one adapter and one price table entry.
