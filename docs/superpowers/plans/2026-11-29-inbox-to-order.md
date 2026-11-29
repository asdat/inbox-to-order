# Inbox-to-Order Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A public TypeScript repo and live demo where an LLM tool-use agent turns B2B order emails and PDFs into validated draft orders. A human approves each one, and the repo shows multi-tenancy, a Claude ↔ OpenAI switch, evals in CI and cost tracking.

**Architecture:** There is one Cloudflare Worker (Hono). It serves the JSON API, the `email()` intake, a `ProcessOrder` Workflow, a nightly cron and the Vue 3 SPA as static assets. The agent loop and the `LlmProvider` layer are our own code over the official SDKs. The model only ever gets read and propose tools; write tools run only behind the approval gate. Every row is tenant-scoped through a `TenantScope` that only the server builds.

**Tech Stack:** pnpm workspaces, TypeScript (strict), Cloudflare Workers + D1 (FTS5) + R2 + Vectorize + Workers AI + Workflows + Email Routing + Rate Limiting, Hono 4, zod 4 (`z.toJSONSchema`), `@anthropic-ai/sdk`, `openai` (Responses API), `postal-mime`, `pdf-lib`, Vue 3.5 + Vite + vue-router, Vitest + `@cloudflare/vitest-pool-workers`, Pact (`@pact-foundation/pact`), Playwright, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-11-28-inbox-to-order-design.md`. The clickable prototype `prototype/index.html` is the visual and behavioural reference for the dashboard.

## Global Constraints

- Runtime is Cloudflare Workers only: no Node subprocesses, no native modules. `compatibility_flags: ["nodejs_compat"]`; set `compatibility_date` to the date of Task 1.
- TypeScript `strict: true` plus `noUncheckedIndexedAccess: true` in every package.
- No secrets in the repo. Keys go in via `wrangler secret put` and GitHub Actions secrets: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `SESSION_SECRET`, `EVALS_TOKEN`, `CLOUDFLARE_API_TOKEN`.
- All sample data is synthetic: fake companies, people and addresses.
  - Customer email domains use the reserved `.example` TLD (e.g. `kovac-gradnja.example`).
  - No employer or client names and no code from past work, anywhere (repo, data, README, video).
- Two tenants with fixed ids, plus SKU prefixes that make isolation checks easy:
  - `office` "Officeline Supplies", SKUs start with `OF-`.
  - `build` "NordBuild Materials", SKUs start with `BM-`.
- Currency is EUR, and money is stored as integer cents (`*_cents`). Units are metric. Dates are ISO in storage and API, and shown in the user's locale.
- Agent limits, from tenant settings: `maxSteps = 12`, `maxCostUsd = 0.10` per run.
- Demo global daily LLM budget is `DAILY_BUDGET_USD = 2` (an env var).
- Intake rejects any PDF over 5 MB or over 20 pages, with a clear message.
- Default models live in tenant settings, and every model id must have an entry in `pricing.ts`. Verify ids and prices against the provider docs at build time; read the `claude-api` skill for Claude.
  - Claude: extract `claude-haiku-5-5`, resolve `claude-sonnet-5-5`.
  - OpenAI: extract `gpt-5-mini`, resolve `gpt-5` (or their current equivalents).
- Branding: "Built by ASDAT" with a link in the footer and the README only.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **An email that is not an order** (a "thanks!", a newsletter, a question). Extraction returns `isOrder: false`; the message becomes `not_an_order`; there is no resolve loop, no draft, and the cost is one cheap call. Test it in Task 15.
2. **The same message processed twice** (an email redelivered with the same `Message-ID`, a double-clicked "Try it", a Workflow step retry). There must be one inbound message and one live draft. Dedupe on `(tenant_id, message_id_header)`, and use the message id as the Workflow instance id. Test it in Tasks 6 and 15.
3. **Approve clicked twice, or a token reused or used from another tab.** Exactly one order; the second call returns `409`. Test it in Task 17.
4. **A rep edits a draft line** (changes the SKU or qty, picks a customer). Prices, totals and flags are recomputed on the server by the same rules as the agent's draft, so an edit can never clear a `block` flag without fixing its cause. Test it in Task 18.
5. **The provider fails mid-run** (429, 5xx, timeout, malformed tool call). The run is `failed` with the error in the trace, the message is `failed` with a "Re-run" path, spend already incurred is still counted, and a malformed tool input becomes an error tool result instead of crashing. Test it in Tasks 14 and 15.

---

## File Structure

```
package.json  pnpm-workspace.yaml  tsconfig.base.json  eslint.config.js  .prettierrc
.github/workflows/ci.yml
packages/shared/src/
  schemas.ts        ExtractedOrder, ProposedDraft, DraftOrder, Flag, FlagCode, RunStep, DTOs
  index.ts
apps/api/
  wrangler.jsonc    migrations/0001_init.sql
  src/index.ts      Hono app + email() + scheduled() + Workflow export
  src/env.ts        Env bindings type
  src/db/           scope.ts (TenantScope), one file per entity: customers, products, prices, stock,
                    messages, drafts, orders, runs, outbound, approvals, spend
  src/seed/         office.ts, build.ts (catalog generators), users.ts, apply.ts, gen-sql.ts
  src/auth/         password.ts, session.ts, middleware.ts
  src/intake/       limits.ts, parse.ts (eml/pdf/text → InboundInput), store.ts, email-handler.ts
  src/samples/      generated.ts (built from evals datasets), index.ts
  src/llm/          types.ts, pricing.ts, json-schema.ts, anthropic.ts, openai.ts, fake.ts, select.ts
  src/agent/        prompts.ts, extract.ts, trace.ts, loop.ts
  src/tools/        define.ts, registry.ts, read/*.ts, propose.ts, write.ts
  src/search/       fts.ts, vector.ts, rrf.ts, index-catalog.ts
  src/rules/        units.ts, validate-draft.ts, reply-template.ts
  src/pipeline/     process-message.ts, workflow.ts, budget.ts
  src/gate/         approvals.ts
  src/routes/       auth.ts, intake.ts, messages.ts, drafts.ts, orders.ts, runs.ts, costs.ts, admin.ts, pact.ts
  src/demo/         reset.ts, ratelimit.ts
  test/             mirrors src/, plus isolation.test.ts and fixtures/
apps/web/
  vite.config.ts  index.html
  src/api/client.ts  src/router.ts  src/App.vue
  src/views/        Login, Inbox, Orders, Runs, Evals, Costs
  src/components/   DraftPanel, FlagList, StepRow, ApproveDialog, HeaderBar
  pact/  e2e/
evals/
  datasets/{office,build}/<case-id>/case.json (+ *.pdf)
  src/              score.ts, run.ts, report.ts, readme-table.ts, make-pdfs.ts, gen-samples.ts
  thresholds.json  reports/latest.json
docs/adr/0001…0006
```

---

## Stage 1: Skeleton, data, intake

### Task 1: Monorepo skeleton and CI check job

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `eslint.config.js`, `.prettierrc`, `.gitignore`, `.nvmrc` (`22`), `.github/workflows/ci.yml`
- Create: `apps/api/{package.json,tsconfig.json,wrangler.jsonc,vitest.config.ts,src/index.ts,src/env.ts}`
- Create: `packages/shared/{package.json,tsconfig.json,src/index.ts}`
- Test: `apps/api/test/health.test.ts`

**Interfaces:**
- Produces:
  - Root scripts: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm dev` (runs `wrangler dev` in apps/api).
  - `apps/api/src/index.ts` default-exports `{ fetch, email, scheduled }` and names the Workflow class.
  - `Env` in `src/env.ts`. `app` is a `Hono<{ Bindings: Env; Variables: AppVars }>` under `/api`.

- [ ] **Step 1:** Write `health.test.ts`: `SELF.fetch('http://x/api/health')` returns 200 with `{ ok: true }`.
- [ ] **Step 2:** Run `pnpm --filter api test` and expect FAIL (no app).
- [ ] **Step 3:** Create the workspace and the Hono app with `GET /api/health`.
  - `wrangler.jsonc` declares these bindings so later tasks only fill them: `DB` (D1), `FILES` (R2), `CATALOG` (Vectorize, 1024-dim, cosine), `AI`, `PROCESS_ORDER` (Workflow), `INTAKE_LIMIT` and `RERUN_LIMIT` (rate limits, 10 per 60 s), cron `0 3 * * *`.
  - The `assets` block uses `directory: "../web/dist"`, `not_found_handling: "single-page-application"` and `run_worker_first: ["/api/*"]`.
  - Use the vitest-pool-workers config with `wrangler.configPath`, and pin the vitest version that pool-workers supports.
- [ ] **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test` and expect all three to PASS.
- [ ] **Step 5:** Add the CI `check` job (pnpm cache, then lint, typecheck, test) on `push` and `pull_request`. Commit with the message `chore: monorepo skeleton with health route and CI`.

### Task 2: Shared schemas

**Files:**
- Create: `packages/shared/src/schemas.ts`
- Test: `packages/shared/test/schemas.test.ts`

**Interfaces:**
- Produces the zod schemas and inferred types below. Optional model-facing fields use `.nullable()`, never `.optional()`, because OpenAI strict mode needs every key present.
  - `Language = 'en'|'hr'|'de'|'other'`
  - `ExtractedOrder { isOrder: boolean; language; customerHints: { name: string|null; email: string; customerNumber: string|null }; lines: { raw: string; qty: number|null; unit: string|null }[]; requestedDelivery: string|null /*YYYY-MM-DD*/; deliveryAddress: string|null; notes: string|null }`
  - `ProposedDraft { customerId: string|null; lines: { raw: string; productId: string|null; qty: number; unit: string; confidence: number /*0..1*/; note: string|null }[]; agentFlags: { code: 'sku_ambiguous'|'unit_assumed'|'other'; lineIndex: number|null; reason: string }[] }`
  - `FlagCode = 'unknown_customer'|'line_unmatched'|'price_missing'|'qty_invalid'|'sku_ambiguous'|'low_match'|'stock_short'|'credit_exceeded'|'unit_assumed'|'below_min_qty'|'date_past'|'other'`
  - `Severity = 'block'|'warn'`
  - `BLOCKING: readonly FlagCode[] = ['unknown_customer','line_unmatched','price_missing','qty_invalid']`
  - `Flag { id: string; code; severity; lineIndex: number|null; reason: string; source: 'agent'|'rules'; acknowledged: boolean }`
  - `DraftLine { raw; productId|null; sku|null; name|null; qty; unit; unitPriceCents|null; lineTotalCents|null; confidence; stockAvailable|null }`
  - `DraftStatus = 'awaiting_approval'|'approved'|'rejected'|'failed'|'superseded'`
  - `DraftOrder { id; tenantId; messageId; runId; customerId|null; lines: DraftLine[]; flags: Flag[]; totalCents: number; currency: 'EUR'; status: DraftStatus; failureReason: string|null }`
  - `MessageStatus = 'received'|'processing'|'awaiting_approval'|'approved'|'rejected'|'not_an_order'|'failed'|'budget_reached'`
  - `RunStepKind = 'model_call'|'tool_call'|'validation'|'gate'`
  - `RunStep { seq; kind; name; input: unknown; output: unknown; tokensIn; tokensOut; tokensCached; costUsd; latencyMs; error: string|null }`

- [ ] **Step 1:** Write the tests.
  - `ExtractedOrder.parse` rejects a missing `customerHints.email`.
  - `ProposedDraft` rejects `confidence: 1.2`.
  - `z.toJSONSchema(ExtractedOrder)` has every property listed in `required` (the strict-mode precondition).
- [ ] **Step 2:** Run `pnpm --filter shared test` and expect FAIL.
- [ ] **Step 3:** Implement `schemas.ts` and re-export it from `index.ts`.
- [ ] **Step 4:** Run the tests again and expect PASS.
- [ ] **Step 5:** Commit with the message `feat(shared): order, draft and trace schemas`.

### Task 3: D1 schema and tenant-scoped repositories

**Files:**
- Create: `apps/api/migrations/0001_init.sql`, `apps/api/src/db/scope.ts`, `apps/api/src/db/*.ts` (one per entity)
- Test: `apps/api/test/db/scope.test.ts`, `apps/api/test/db/products.test.ts`

**Interfaces:**
- Produces:
  - `type TenantScope = { readonly db: D1Database; readonly tenantId: string; readonly __brand: 'TenantScope' }`
  - `scopeFor(db: D1Database, tenantId: string): TenantScope`. This is the only constructor, and route handlers call it only with the tenant from the session.
  - Every repo function takes `(s: TenantScope, …)` and puts `tenant_id = ?` in every statement. Names that later tasks use:
    - `customers.get`, `customers.findByEmailDomain(s, domain)`, `customers.search(s, q)`
    - `products.get(s, id)`, `products.getMany(s, ids)`, `products.fts(s, q, limit) → {id, rank}[]`
    - `stock.get`, `prices.get(s, customerId, productId) → cents|null`
    - `messages.insert/get/setStatus/findByHeaderId`
    - `drafts.insert/get/update/listByMessage/supersedeOpen(s, messageId)`
    - `orders.insert/get/list`
    - `runs.insert/finish/get/list`, `runSteps.insert/list`
    - `outbound.insert/get/markSent`
    - `approvals.insert/consume`
    - `spend.add(db, day, usd)` and `spend.get(db, day)`, which are global (not tenant-scoped) and live in `db/spend.ts`.
- Schema: the tables from spec §6.2, with these additions:
  - `inbound_messages.message_id_header` (with `UNIQUE(tenant_id, message_id_header)`), `sample_id`, `body_text`
  - `draft_orders.run_id`, `failure_reason`
  - `users.password_hash`
  - `runs.purpose` (`'prod'|'eval'`)
  - `llm_spend(day TEXT PRIMARY KEY, cost_usd REAL NOT NULL)`
  - `products_fts` as FTS5 over `sku, name, description` with `tenant_id UNINDEXED`, kept in sync by triggers
  - Money columns `*_cents INTEGER`; JSON columns `TEXT`.

- [ ] **Step 1:** Write the tests. Each one applies the migration in the pool-workers setup (`applyD1Migrations`) and inserts two products under each tenant.
  - `products.fts(scopeFor(db,'office'),'paper',10)` returns only `office` ids.
  - `products.get(scopeFor(db,'office'), buildProductId)` is `null`.
  - Inserting the same `message_id_header` twice in one tenant throws a unique-constraint error; doing it in two tenants is fine.
- [ ] **Step 2:** Run `pnpm --filter api test db` and expect FAIL.
- [ ] **Step 3:** Write the migration and the repositories. Use prepared statements only; no string-built SQL. The FTS query escapes the user text into quoted tokens with a prefix `*`.
- [ ] **Step 4:** Run the tests and expect PASS.
- [ ] **Step 5:** Commit with the message `feat(api): D1 schema and tenant-scoped repositories`.

### Task 4: Seed data for both tenants

**Files:**
- Create: `apps/api/src/seed/{office.ts,build.ts,users.ts,apply.ts,gen-sql.ts}`
- Test: `apps/api/test/seed.test.ts`

**Interfaces:**
- Produces:
  - `SeedTenant { tenant; customers; products; priceLists; stock }`
  - `seedData(): SeedTenant[]`, which is deterministic: no `Math.random`, or a fixed-seed PRNG.
  - `seedStatements(db: D1Database): D1PreparedStatement[]`, which deletes all tenant rows and then inserts.
  - `applySeed(db): Promise<void>`, which runs `db.batch` in chunks of ≤ 100 statements.
  - `pnpm --filter api seed:local`, which writes `seed.sql` from the same data and runs `wrangler d1 execute DB --local --file`.
- Data:
  - About 300 products per tenant, generated as combinations:
    - office: paper size × weight × colour × pack, toner models, pens, files, chairs.
    - build: cement types × bag size, blocks × width, mesh, aggregates, sand, rebar Ø, ready-mix classes.
  - Building products carry `attributes` for unit conversion: `kgPerUnit`, `unitsPerPallet`, `tPerM3` where relevant.
  - Start from the prototype's SKUs and customers (`prototype/index.html` lines 412–505), with SKUs re-prefixed `OF-`/`BM-` and domains moved to `.example`.
  - Keep a few edge cases: one product with stock 0 per tenant; customer `KG-0142` with limit 1,000,000 cents and balance 892,000 cents; one product with `min_qty`.
  - Tenant settings JSON: `{ provider, models: { extract, resolve }, maxSteps: 12, maxCostUsd: 0.10, inboxAddress }`. Office defaults to Claude; build defaults to OpenAI, so both providers show up on first view.
  - Demo users:
    - per tenant: `rep@<tenant>.demo` (rep) and `viewer@<tenant>.demo` (viewer)
    - `admin@demo` (admin, `tenant_id` NULL)
    - The password for all of them is the public demo value `DEMO_PASSWORD` from `users.ts`; it is a public demo credential, documented in the README.

- [ ] **Step 1:** Write the tests.
  - `seedData()` has 2 tenants with 250–350 products each.
  - Every SKU starts with its tenant prefix, and SKUs are unique per tenant.
  - Every customer domain ends in `.example`.
  - Running `applySeed` twice gives the same row counts (idempotent).
- [ ] **Step 2:** Run the tests and expect FAIL.
- [ ] **Step 3:** Implement the generators and `applySeed`. Password hashes come from Task 5's `hashPassword`, computed at seed time.
- [ ] **Step 4:** Run the tests, then `pnpm --filter api seed:local`, and expect both to PASS. A local D1 query `select count(*) from products` should give about 600.
- [ ] **Step 5:** Commit with the message `feat(api): deterministic seed for office and build tenants`.

### Task 5: Auth: password, session, roles

**Files:**
- Create: `apps/api/src/auth/{password.ts,session.ts,middleware.ts}`, `apps/api/src/routes/auth.ts`
- Test: `apps/api/test/auth.test.ts`

**Interfaces:**
- Produces:
  - `hashPassword(pw): Promise<string>`, which uses PBKDF2-SHA256 with 100000 iterations (the Workers WebCrypto maximum) and a 16-byte salt. Its format is `pbkdf2$100000$<salt b64>$<hash b64>`.
  - `verifyPassword(pw, stored): Promise<boolean>`, which compares in constant time.
  - `SessionClaims { sub: string; role: 'admin'|'rep'|'viewer'; tid: string|null; act: string /*active tenant*/; exp }`
  - `requireSession()` middleware, which sets `c.var.session` and `c.var.scope = scopeFor(c.env.DB, claims.act)`.
  - `requireRole(...roles)`.
  - `requireJson()`, which rejects mutating requests whose `Content-Type` is not `application/json`, except multipart on `/api/intake`.
- Routes:
  - `POST /api/auth/login {email,password}` sets the `session` cookie: httpOnly, Secure, SameSite=Lax, 8 h, signed with `hono/jwt` HS256 and `SESSION_SECRET`.
  - `POST /api/auth/logout`.
  - `GET /api/me` returns `{ user, role, activeTenant, tenants }`.
  - `POST /api/session/tenant {tenantId}` is admin only; it re-issues the cookie with a new `act`.

- [ ] **Step 1:** Write the tests.
  - A bad password gives 401.
  - The office rep's login gives `/api/me.activeTenant === 'office'`.
  - When the rep calls `POST /api/session/tenant` with `build`, the response is 403.
  - The admin switches to `build`, and `/api/me` then shows `build`.
  - A tampered cookie gives 401.
  - A mutating call with `text/plain` gives 415.
- [ ] **Step 2:** Run the tests and expect FAIL.
- [ ] **Step 3:** Implement the auth module and routes. Tenant comes only from the claims, never from the request body or query.
- [ ] **Step 4:** Run the tests and expect PASS.
- [ ] **Step 5:** Commit with the message `feat(api): demo auth with roles and tenant-bound sessions`.

### Task 6: Upload intake and sample library

**Files:**
- Create: `apps/api/src/intake/{limits.ts,parse.ts,store.ts}`, `apps/api/src/routes/intake.ts`, `apps/api/src/samples/{index.ts,generated.ts}`
- Test: `apps/api/test/intake.test.ts`, `apps/api/test/fixtures/{order.eml,two-pages.pdf,big.pdf}`

**Interfaces:**
- Consumes: `messages.*` (Task 3), and the `requireSession`/`requireRole` middleware (Task 5).
- Produces:
  - `InboundInput { from: string; subject: string; text: string; messageIdHeader: string|null; attachments: { filename: string; mediaType: string; bytes: Uint8Array }[]; sampleId: string|null }`
  - `parseEml(raw: ArrayBuffer): Promise<InboundInput>` uses `postal-mime`.
  - `checkLimits(input): { ok: true } | { ok: false; reason: string }`. It allows 5 MB per PDF, at most 20 pages (via `pdf-lib`, `PDFDocument.load(bytes, { updateMetadata: false }).getPageCount()`), and only these media types: `application/pdf`, `text/plain`.
  - `storeInbound(env, s, input, source: 'email'|'upload'|'sample'): Promise<{ messageId: string; duplicate: boolean }>`.
    - It writes the raw input and each attachment to R2 at `<tenant>/<messageId>/…` and inserts `inbound_messages` with status `received`.
    - If the `message_id_header` already exists, it returns `{ messageId: existingId, duplicate: true }`.
    - For a sample without a header, it uses the synthetic header `sample:<sampleId>:<minute bucket>`.
  - `startProcessing(env, tenantId, messageId, provider?, attempt = 0)` is a no-op stub until Task 16, which wires it to the Workflow.
  - `SAMPLES: Sample[]` (`{ id, tenantId, title, input: InboundInput }`), generated by Task 19; until then, a hand-written single sample per tenant.
- Routes, all rep/admin only:
  - `POST /api/intake` (multipart: an `.eml`, or a `pdf` plus a `text` field) returns `{ messageId, duplicate }`, or 413/422 with `reason`.
  - `GET /api/samples` lists the active tenant's samples.
  - `POST /api/samples/:id/send`.

- [ ] **Step 1:** Write the tests.
  - Uploading `order.eml` stores one R2 object per attachment and gives a row with status `received`.
  - Uploading the same eml again gives `duplicate: true` with the same `messageId`.
  - `big.pdf` (generated in the test: 6 MB) gives 413 with a reason mentioning `5 MB`.
  - A 21-page PDF gives 422 with a reason mentioning `20 pages`.
  - A viewer gets 403.
  - Sending a `build` sample while the active tenant is `office` gives 404.
- [ ] **Step 2:** Run the tests and expect FAIL.
- [ ] **Step 3:** Implement intake as specified above.
- [ ] **Step 4:** Run the tests and expect PASS.
- [ ] **Step 5:** Commit with the message `feat(api): upload intake with limits, dedupe and samples`.

---

## Stage 2: Provider layer and extraction

### Task 7: LLM types, pricing, JSON Schema, fake provider

**Files:**
- Create: `apps/api/src/llm/{types.ts,pricing.ts,json-schema.ts,fake.ts}`
- Test: `apps/api/test/llm/pricing.test.ts`, `apps/api/test/llm/fake.test.ts`

**Interfaces:**
- Produces:

```ts
type ProviderId = 'anthropic' | 'openai';
type Part =
  | { type: 'text'; text: string }
  | { type: 'document'; mediaType: 'application/pdf'; data: string /*base64*/; filename: string }
  | { type: 'tool_call'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; callId: string; output: unknown; isError: boolean };
type Message = { role: 'user' | 'assistant'; content: Part[] };
type ToolDefinition = { name: string; description: string; inputSchema: Record<string, unknown> };
type Usage = { inputTokens: number; outputTokens: number; cachedInputTokens: number; cacheWriteTokens: number };
type GenerateRequest = {
  model: string; system: string; messages: Message[]; maxTokens: number;
  tools?: ToolDefinition[]; toolChoice?: 'auto' | 'required';
  output?: { name: string; schema: Record<string, unknown> };   // structured final output
};
type GenerateResult = {
  parts: Part[];                       // text and tool_call parts only
  structured: unknown | null;          // parsed JSON when request.output was set
  stopReason: 'end' | 'tool_calls' | 'max_tokens';
  usage: Usage; latencyMs: number; rawId: string;
};
interface LlmProvider { readonly id: ProviderId; generate(req: GenerateRequest): Promise<GenerateResult> }
class LlmError extends Error { kind: 'rate_limited' | 'server' | 'timeout' | 'bad_request' | 'malformed'; retryable: boolean }
```

- Also produced:
  - `toToolSchema(zod): Record<string, unknown>` wraps `z.toJSONSchema(schema, { target: 'draft-7' })` and strips `$schema`.
  - `PRICES: Record<string, { inPerMTok; outPerMTok; cachedInPerMTok; cacheWritePerMTok; provider: ProviderId }>`
  - `costUsd(model, usage)`, which throws `Unknown model <id>` for an unlisted id. It computes `(input − cached)·in + cached·cachedIn + cacheWrite·cacheWritePerMTok + output·out`, all divided by 1e6.
  - `FakeProvider(script: GenerateResult[] | ((req) => GenerateResult))`, which records `calls: GenerateRequest[]` and throws once the script runs out.

- [ ] **Step 1:** Write the tests, using a test-only price entry `test-model` at in 1 / out 2 / cachedIn 0.1 / cacheWrite 1.25.
  - 1,000,000 input tokens of which 400,000 are cached, plus 500,000 output tokens, cost `0.6 + 0.04 + 1.0 = 1.64`.
  - An unknown model throws.
  - `FakeProvider` returns its script in order and records the requests.
- [ ] **Step 2:** Run the tests and expect FAIL.
- [ ] **Step 3:** Implement the module. `PRICES` must contain all four default model ids from Global Constraints, with prices taken from the official pricing pages.
- [ ] **Step 4:** Run the tests and expect PASS.
- [ ] **Step 5:** Commit with the message `feat(llm): neutral provider types, pricing, fake provider`.

### Task 8: Anthropic adapter

**Files:**
- Create: `apps/api/src/llm/anthropic.ts`
- Test: `apps/api/test/llm/anthropic.test.ts`, `apps/api/test/fixtures/anthropic/*.json`

**Interfaces:**
- Consumes: the types from Task 7.
- Produces: `createAnthropicProvider(apiKey: string, fetchImpl?: typeof fetch): LlmProvider`.
- Mapping:
  - The `system` text and the last tool definition get `cache_control: { type: 'ephemeral' }`.
  - `document` becomes a `{ type: 'document', source: { type: 'base64', media_type, data } }` block.
  - `tool_call` and `tool_result` map to `tool_use` and `tool_result` (`is_error`).
  - `request.output` is implemented as one extra tool named `output.name`, forced with `tool_choice: { type: 'tool', name }`; its `input` becomes `structured`.
  - `toolChoice: 'required'` maps to `{ type: 'any' }`.
  - Usage: `input_tokens + cache_read_input_tokens + cache_creation_input_tokens` gives `inputTokens`; `cache_read_input_tokens` gives `cachedInputTokens`; `cache_creation_input_tokens` gives `cacheWriteTokens`.
  - `stop_reason` maps `tool_use` to `tool_calls`, `max_tokens` to `max_tokens`, and anything else to `end`.
  - SDK errors map to `LlmError`: 429 is `rate_limited` (retryable), 5xx and 529 are `server` (retryable), a timeout is `timeout` (retryable), and other 4xx are `bad_request`.

- [ ] **Step 1:** Write the tests with recorded fixtures, injecting the SDK's `fetch` (no network).
  - A request carrying a PDF serialises to a body with one `document` block and `cache_control` on the system text.
  - A `tool_use` response maps to a `tool_call` part with parsed input.
  - Fixture usage `{input_tokens: 100, cache_read_input_tokens: 900, cache_creation_input_tokens: 0, output_tokens: 50}` maps to `{ inputTokens: 1000, cachedInputTokens: 900, … }`.
  - Structured output via the forced tool gives a filled `structured`.
  - A 529 fixture throws `LlmError` with kind `server` and `retryable: true`.
- [ ] **Step 2:** Run the tests and expect FAIL.
- [ ] **Step 3:** Implement the adapter as mapped above.
- [ ] **Step 4:** Run the tests and expect PASS.
- [ ] **Step 5:** Commit with the message `feat(llm): Anthropic adapter with prompt caching and PDF input`.

### Task 9: OpenAI adapter

**Files:**
- Create: `apps/api/src/llm/openai.ts`, `apps/api/src/llm/select.ts`
- Test: `apps/api/test/llm/openai.test.ts`, `apps/api/test/fixtures/openai/*.json`

**Interfaces:**
- Produces:
  - `createOpenAIProvider(apiKey, fetchImpl?): LlmProvider`, on the Responses API.
  - `providerFor(env, id: ProviderId): LlmProvider`. When `env.LLM_FAKE === '1'`, it returns the fake provider registered by `setFakeProvider(p)`, which is used for e2e tests and Pact.
- Mapping:
  - `system` maps to `instructions`.
  - `document` maps to `{ type: 'input_file', filename, file_data: 'data:application/pdf;base64,…' }`.
  - A tool call maps to a `function_call` item, and a tool result to `function_call_output` (an error is sent as JSON `{ error }`).
  - Tools are sent with `strict: true`.
  - `request.output` maps to `text.format = { type: 'json_schema', name, schema, strict: true }`, and the JSON text is parsed into `structured`.
  - Usage: `input_tokens` gives `inputTokens`, `input_tokens_details.cached_tokens` gives `cachedInputTokens`, `cacheWriteTokens` is 0, and `output_tokens` gives `outputTokens`.
  - Errors map to `LlmError` the same way as in Task 8.

- [ ] **Step 1:** Write the tests: the same five cases as in Task 8, against OpenAI fixtures. A 500 fixture throws `server`.
- [ ] **Step 2:** Run the tests and expect FAIL.
- [ ] **Step 3:** Implement the adapter as mapped above.
- [ ] **Step 4:** Run the tests and expect PASS.
- [ ] **Step 5:** Commit with the message `feat(llm): OpenAI Responses adapter with strict structured output`.

### Task 10: Extraction step

**Files:**
- Create: `apps/api/src/agent/{prompts.ts,trace.ts,extract.ts}`
- Test: `apps/api/test/agent/extract.test.ts`

**Interfaces:**
- Consumes: `LlmProvider`, `costUsd`, `ExtractedOrder`.
- Produces:
  - `Trace`, with `record(step: Omit<RunStep,'seq'>): Promise<void>`, `totalCostUsd(): number` and `steps(): RunStep[]`.
  - `createTrace(s: TenantScope | null, runId: string)`. It persists to `run_steps` when given a scope, and keeps steps in memory when given `null`.
  - `ExtractResult = { ok: true; order: ExtractedOrder } | { ok: false; reason: string }`
  - `extractOrder(p: LlmProvider, model: string, input: InboundInput, trace: Trace): Promise<ExtractResult>`
- Behaviour:
  - One call with the email text and any PDFs as `document` parts, and `output = { name: 'extracted_order', schema }`.
  - If zod fails, it makes exactly one retry that appends the zod error text as a user message. If that also fails, it returns `{ ok: false, reason: 'Extraction did not match schema: …' }`.
  - Each call is a `model_call` step with tokens and cost; each validation is a `validation` step.
  - The system prompt says: today's date, extract what is written and do not resolve SKUs, and set `isOrder=false` for non-orders.

- [ ] **Step 1:** Write the tests with `FakeProvider`.
  - Valid structured output gives `ok`, 2 steps (model + validation), and `trace.totalCostUsd() > 0`.
  - First invalid then valid gives `ok`, 2 model calls, and the second request contains the zod error text.
  - Invalid twice gives `ok: false` with the reason prefix `Extraction did not match schema`.
  - A PDF attachment produces a `document` part in the request.
- [ ] **Step 2:** Run the tests and expect FAIL.
- [ ] **Step 3:** Implement the extraction step as described.
- [ ] **Step 4:** Run the tests and expect PASS.
- [ ] **Step 5:** Commit with the message `feat(agent): structured extraction with one validated retry`.

---

## Stage 3: Tools, search, loop, gate, evals

### Task 11: Tool definition, registry and executor

**Files:**
- Create: `apps/api/src/tools/{define.ts,registry.ts}`
- Test: `apps/api/test/tools/registry.test.ts`

**Interfaces:**
- Produces:

```ts
type ToolLevel = 'read' | 'propose' | 'write';
type ToolContext = { scope: TenantScope; env: Env; runId: string | null; userId: string | null };
interface Tool<I, O> { name: string; description: string; level: ToolLevel;
  input: z.ZodType<I>; output: z.ZodType<O>; handler(input: I, ctx: ToolContext): Promise<O> }
defineTool<I, O>(t: Tool<I, O>): Tool<I, O>
agentToolDefinitions(): ToolDefinition[]          // read + propose only
executeAgentTool(name: string, raw: unknown, ctx: ToolContext):
  Promise<{ ok: true; output: unknown } | { ok: false; error: string }>
getWriteTool(name: 'createOrder' | 'sendReply'): Tool<any, any>   // used only by the gate (Task 17)
```

- Rules:
  - Tool input schemas are `z.strictObject` and never contain `tenantId`.
  - `executeAgentTool` returns an `ok: false` result in four cases: unknown names, write-level names (`"Tool createOrder is not available to the agent"`), zod failures (the issue text) and handler throws. These results go back to the model; they are not thrown.

- [ ] **Step 1:** Write the tests, registering test tools at all three levels.
  - `agentToolDefinitions()` names include no write tool.
  - Executing `createOrder` gives `ok: false` with "not available".
  - An input carrying an extra `tenantId` key gives `ok: false`.
  - A handler throwing `Error('boom')` gives `ok: false` with error `boom`.
- [ ] **Step 2:** Run the tests and expect FAIL.
- [ ] **Step 3:** Implement the registry as specified.
- [ ] **Step 4:** Run the tests and expect PASS.
- [ ] **Step 5:** Commit with the message `feat(tools): tool registry with permission levels`.

### Task 12: Read tools and unit conversion

**Files:**
- Create: `apps/api/src/tools/read/{find-customer.ts,get-product.ts,check-stock.ts,get-price.ts,check-credit.ts,convert-units.ts}`, `apps/api/src/rules/units.ts`
- Test: `apps/api/test/tools/read.test.ts`, `apps/api/test/rules/units.test.ts`

**Interfaces:**
- Consumes: the repos (Task 3), `defineTool` (Task 11), and the seed (Task 4) as test data.
- Produces these tools (input → output):
  - `findCustomer {email?: string|null, name?: string|null, customerNumber?: string|null} → {matches: {id, name, matchedBy: 'domain'|'number'|'name', score}[]}`
  - `getProduct {productId} → {id, sku, name, unit, packSize, minQty, attributes} | {notFound: true}`
  - `checkStock {productId} → {available: number}`
  - `getPrice {customerId, productId, qty} → {unitPriceCents: number|null}`
  - `checkCredit {customerId, totalCents} → {limitCents, balanceCents, availableCents, exceeded: boolean}`
  - `convertUnits {productId, qty, fromUnit, toUnit} → {qty: number, factor: number} | {error: string}`
- Also produces `convert(product, qty, from, to)` in `rules/units.ts`.
  - Units: `piece, bag, pallet, kg, t, m3, box, ream, pack`.
  - It converts through mass, using `kgPerUnit` and `tPerM3`, or through count, using `unitsPerPallet` and `packSize`.
  - If the product lacks a needed factor, it returns `{ error }`.

- [ ] **Step 1:** Write the tests.
  - `findCustomer({email:'ivana.kovac@kovac-gradnja.example'})` in `build` matches `KG-0142` by domain; the same call in `office` gives no matches.
  - `checkCredit` for `KG-0142` with total 200,000 cents gives `exceeded: true`.
  - `convert(cement25kg, 2, 't', 'bag')` gives `{ qty: 80, factor: 40 }`.
  - `convert(block25, 3, 'pallet', 'piece')` gives `{ qty: 180 }`.
  - `convert(gravel, 10, 'm3', 't')` with `tPerM3 = 1.6` gives `{ qty: 16 }`.
  - `convert(paperReam, 1, 't', 'ream')` gives `{ error }`.
  - `getProduct` with a product id from the other tenant gives `{ notFound: true }`.
- [ ] **Step 2:** Run the tests and expect FAIL.
- [ ] **Step 3:** Implement the tools and the converter.
- [ ] **Step 4:** Run the tests and expect PASS.
- [ ] **Step 5:** Commit with the message `feat(tools): read tools and unit conversion`.

### Task 13: Hybrid catalog search

**Files:**
- Create: `apps/api/src/search/{fts.ts,vector.ts,rrf.ts,index-catalog.ts}`, `apps/api/src/tools/read/search-catalog.ts`, and the `POST /api/admin/reindex` route in `apps/api/src/routes/admin.ts`
- Test: `apps/api/test/search/rrf.test.ts`, `apps/api/test/search/search-catalog.test.ts`

**Interfaces:**
- Produces:
  - `rrf(lists: { id: string }[][], k = 60): { id: string; score: number }[]`. The score is the sum of `1/(k + rank)` with 1-based ranks, normalised by dividing by `lists.length / (k + 1)` so a top-1 hit in every list scores 1.0.
  - `vectorSearch(env, s, query, topK = 20): Promise<{ id; similarity }[] | null>`. It returns `null` when `env.CATALOG` or `env.AI` is unavailable, i.e. in local dev.
  - The tool `searchCatalog {query: string, limit: number /*1..10, default 5*/} → {results: {productId, sku, name, unit, score, similarity: number|null}[], mode: 'hybrid'|'fts'}`. It takes the FTS top 20 and the vector top 20, fuses them with RRF, and hydrates products through `products.getMany`.
  - `indexCatalog(env, tenantId): Promise<number>`.
    - It embeds `"${sku} ${name}. ${description}"` with `@cf/baai/bge-m3` in batches of 50.
    - It upserts with id `${tenantId}:${productId}` and metadata `{ tenant_id }`.
    - Every query passes `filter: { tenant_id: s.tenantId }`.
  - `POST /api/admin/reindex` is admin only, and is also called by the reset cron (Task 25).

- [ ] **Step 1:** Write the tests.
  - Unit tests on `rrf`: an id ranked 1st in both lists scores 1.0; an id only in one list ranks below an id that is in both.
  - In pool-workers, with no Vectorize, `searchCatalog({query:'A4 80g white'})` in `office` returns `mode: 'fts'`, the top result's sku starts with `OF-PAP-A4-80`, and no result starts with `BM-`.
  - A `vectorSearch` test with a stub `CATALOG` binding checks that the query received `filter.tenant_id === 'office'`.
- [ ] **Step 2:** Run the tests and expect FAIL.
- [ ] **Step 3:** Implement the search pieces as specified.
- [ ] **Step 4:** Run the tests and expect PASS.
- [ ] **Step 5:** Commit with the message `feat(search): hybrid FTS5 + Vectorize search with RRF`.

### Task 14: Draft validation rules and `proposeDraftOrder`

**Files:**
- Create: `apps/api/src/rules/validate-draft.ts`, `apps/api/src/tools/propose.ts`
- Test: `apps/api/test/rules/validate-draft.test.ts`

**Interfaces:**
- Consumes: `ProposedDraft`, `ExtractedOrder`, the repos and `Flag`.
- Produces:
  - `validateDraft(s, proposal: ProposedDraft, ctx: { extracted: ExtractedOrder | null; today: string; acknowledged?: string[] }): Promise<Pick<DraftOrder,'customerId'|'lines'|'flags'|'totalCents'>>`. This is a deterministic server rule that both the agent path and rep edits use.
  - Flag ids are `${code}:${lineIndex ?? 'order'}` and are stable across recomputes, so acknowledgements survive. Any acknowledged id that matches a `warn` flag sets `acknowledged: true`; `block` flags ignore acknowledgements.
  - The tool `proposeDraftOrder` has input `ProposedDraft` and level `propose`. Its handler only validates the shape and returns `{ accepted: true }`; the loop (Task 15) treats the call as terminal.
- Rules, all with `source: 'rules'`:

| Condition | Flag | Severity |
| --- | --- | --- |
| `customerId` is null or not found | `unknown_customer` | block |
| `productId` is null or not found in the tenant | `line_unmatched` | block |
| qty ≤ 0, or not an integer for `piece`/`bag`/`pallet`/`box`/`ream`/`pack` | `qty_invalid` | block |
| price is null | `price_missing` | block |
| confidence < 0.75 | `low_match` | warn |
| stock < qty | `stock_short` (reason includes available qty) | warn |
| (balance + total) > limit | `credit_exceeded` | warn |
| qty < `min_qty` | `below_min_qty` | warn |
| `requestedDelivery` < today | `date_past` | warn |

- Agent flags are added as given, with `severity: 'warn'` and `source: 'agent'`.
- `lineTotalCents` is `unitPriceCents × qty`, rounded half-up to whole cents, and `totalCents` is the sum.

- [ ] **Step 1:** Write the tests.
  - One test per row of the table, using the seed data.
  - An acknowledged `low_match:0` is still present with `acknowledged: true`.
  - An acknowledged `unknown_customer:order` stays unacknowledged.
  - Changing line 0 to an in-stock SKU removes `stock_short:0` (this is Review Focus 4).
  - A total of 10 units at 6.90 EUR gives `totalCents = 6900`.
- [ ] **Step 2:** Run the tests and expect FAIL.
- [ ] **Step 3:** Implement the rules exactly as tabled.
- [ ] **Step 4:** Run the tests and expect PASS.
- [ ] **Step 5:** Commit with the message `feat(rules): deterministic draft validation and flags`.

### Task 15: Agent loop and pipeline

**Files:**
- Create: `apps/api/src/agent/loop.ts`, `apps/api/src/pipeline/{process-message.ts,budget.ts}`
- Test: `apps/api/test/agent/loop.test.ts`, `apps/api/test/pipeline/process-message.test.ts`

**Interfaces:**
- Consumes: `extractOrder`, `Trace`, `agentToolDefinitions`, `executeAgentTool`, `validateDraft`, `providerFor`, `spend.*`.
- Produces:
  - `ResolveOutcome = { kind: 'proposed'; proposal: ProposedDraft } | { kind: 'stopped'; reason: 'max_steps' | 'max_cost' | 'no_proposal' | 'provider_error'; detail: string }`
  - `runResolve(p: LlmProvider, model: string, extracted: ExtractedOrder, ctx: ToolContext, trace: Trace, limits: { maxSteps: number; maxCostUsd: number }): Promise<ResolveOutcome>`
    - Each iteration is one `generate` call with `toolChoice: 'required'`, followed by executing every returned tool call in order, each as a `tool_call` step.
    - A valid `proposeDraftOrder` call ends the loop.
    - The loop stops when the steps reach `maxSteps` model calls, or when `trace.totalCostUsd() >= maxCostUsd` after any call.
    - A `stopReason: 'end'` without a proposal means one nudge message ("Call proposeDraftOrder"), then `no_proposal`.
    - An `LlmError` gives `provider_error` with the error kind in `detail`. Retryable errors get one in-loop retry with a 2 s backoff first.
  - `budget.ts`: `canSpend(env, day): Promise<boolean>`, which compares `llm_spend` to `DAILY_BUDGET_USD`, and `recordSpend(env, day, usd)`. `recordSpend` is called after every model call through a `Trace` hook, so failed runs count too.
  - `processMessage(env, s, messageId, opts: { provider?: ProviderId; models?: { extract: string; resolve: string }; purpose: 'prod' | 'eval' }): Promise<{ runId: string; draftId: string | null; status: MessageStatus }>`
    - Load the message and set it `processing`.
    - If `purpose === 'prod'` and the budget is exhausted, set `budget_reached` and stop, with no run.
    - Insert a run, then extract. A failed extraction gives a `failed` draft with `failureReason`.
    - `isOrder=false` sets `not_an_order` with no resolve.
    - Otherwise run `runResolve`. A stop gives a `failed` draft with the reason.
    - A proposal goes through `validateDraft`. Call `drafts.supersedeOpen(messageId)`, insert the new draft as `awaiting_approval`, and set the message to `awaiting_approval`.
    - Finish the run with the summed tokens, cost and latency. Run status is `succeeded | failed`.

- [ ] **Step 1:** Write the loop tests with `FakeProvider` and the seeded `build` tenant.
  - The script findCustomer → searchCatalog → proposeDraftOrder gives `proposed`, and the trace has 3 model calls and 3 tool calls.
  - A script that never proposes stops at exactly 12 model calls with `max_steps`.
  - Usage priced so that call 2 crosses $0.10 gives `max_cost` after 2 calls.
  - A tool call with invalid input gives an error tool result sent back, and the next call still succeeds.
  - `LlmError('rate_limited')` twice gives `provider_error`.
- [ ] **Step 2:** Write the pipeline tests.
  - A non-order sample gives `not_an_order`, exactly 1 model call and no draft (Review Focus 1).
  - Running `processMessage` twice on one message leaves exactly one `awaiting_approval` draft; the first becomes `superseded` (Review Focus 2).
  - With `llm_spend` at 2.00, the result is `budget_reached` with no `generate` calls; the same message with `purpose: 'eval'` proceeds.
  - A provider error leaves the message `failed`, the run `failed` with `run_steps` containing the error, and `llm_spend` increased by the cost of calls already made (Review Focus 5).
- [ ] **Step 3:** Run the tests and expect FAIL.
- [ ] **Step 4:** Implement `loop.ts`, `budget.ts` and `process-message.ts`.
- [ ] **Step 5:** Run the tests and expect PASS.
- [ ] **Step 6:** Commit with the message `feat(agent): tool-use loop with step/cost limits and pipeline`.

### Task 16: ProcessOrder Workflow and re-run

**Files:**
- Create: `apps/api/src/pipeline/workflow.ts`
- Modify: `apps/api/src/intake/store.ts` (`startProcessing`), `apps/api/src/index.ts` (export the class), `apps/api/src/routes/messages.ts` (re-run)
- Test: `apps/api/test/pipeline/workflow.test.ts`

**Interfaces:**
- Consumes: `processMessage`.
- Produces:
  - `class ProcessOrderWorkflow extends WorkflowEntrypoint<Env, { tenantId: string; messageId: string; provider?: ProviderId; attempt: number }>`. Its single step `step.do('process', { retries: { limit: 1, delay: '10 seconds' } }, …)` calls `processMessage`. Retries stay low because every attempt costs money; idempotency comes from `supersedeOpen`.
  - `startProcessing(env, tenantId, messageId, provider?, attempt = 0)` calls `env.PROCESS_ORDER.create({ id: \`${messageId}-${attempt}\`, params })`. A duplicate instance id is caught and ignored.
  - `POST /api/messages/:id/rerun {provider: ProviderId}` is rep/admin only and limited by `RERUN_LIMIT` keyed by user id. It sets `attempt` to the message's run count and returns `202 { messageId }`.

- [ ] **Step 1:** Write the tests.
  - The intake upload calls `startProcessing` once. Assert it via a spy on the binding, or via the Workflows test introspection in pool-workers if it is available in the pinned version.
  - Re-run with `openai` creates instance `<id>-1` with `provider: 'openai'`.
  - A viewer gets 403.
- [ ] **Step 2:** Run the tests and expect FAIL.
- [ ] **Step 3:** Implement the Workflow and the re-run route.
- [ ] **Step 4:** Run the tests, then do a manual `pnpm dev` with `LLM_FAKE=1` and a sample send. Both should PASS: the draft row appears.
- [ ] **Step 5:** Commit with the message `feat(pipeline): ProcessOrder workflow and re-run with provider`.

### Task 17: Permission gate and write tools

**Files:**
- Create: `apps/api/src/gate/approvals.ts`, `apps/api/src/tools/write.ts`, `apps/api/src/rules/reply-template.ts`
- Modify: `apps/api/src/routes/drafts.ts`, `apps/api/src/routes/orders.ts`
- Test: `apps/api/test/gate.test.ts`

**Interfaces:**
- Produces:
  - `issueApproval(s, draftId, userId): Promise<{ token: string; expiresAt: string }>`. The token is 32 random bytes in base64url; the row stores its SHA-256 and expires in 10 minutes.
  - `executeApproved(env, s, draftId, token, user): Promise<{ orderId: string; replyId: string }>`. Its checks, in order:
    1. The role is rep or admin.
    2. The draft exists in the scope and is `awaiting_approval`.
    3. There are no `block` flags.
    4. Consume the token atomically: `UPDATE approvals SET used_at=? WHERE draft_id=? AND token_hash=? AND used_at IS NULL AND expires_at>?`. If `changes = 1`, continue; otherwise throw `GateError('token_invalid')`.
    5. Run `createOrder` and then the reply draft inside one `db.batch`.
    6. Record a `gate` step on the draft's run.
  - Write tools `createOrder {draftId, approvedBy}` and `sendReply {outboundId}` (level `write`). `sendReply` marks the reply `sent` and never delivers externally (a spec non-goal).
  - `renderReply(lang: Language, order, customer, lines): { subject: string; body: string }`, with templates for `en`, `hr` and `de`; `other` falls back to `en`.
  - `GateError` codes map to statuses: `forbidden` is 403, `not_found` is 404, `blocked` is 422, and `token_invalid` and `not_awaiting` are 409.
- Routes:
  - `POST /api/drafts/:id/approval` returns `{ token, expiresAt }`.
  - `POST /api/drafts/:id/approve {token}` returns `{ orderId, replyId }`.
  - `POST /api/drafts/:id/reject {reason}`.
  - `POST /api/outbound/:id/send`.
- Order ids are `<OL|NB>-<1001+n>` per tenant.

- [ ] **Step 1:** Write the tests.
  - The happy path gives one order, one outbound draft whose language matches `extracted.language`, and a draft status of `approved`.
  - Approving twice with the same token gives a 409 on the second call, with exactly 1 order row; so does sending two approve requests in parallel (`Promise.all`) (Review Focus 3).
  - An expired token gives 409.
  - A token for draft A used on draft B gives 409.
  - A viewer gets 403.
  - A draft with `unknown_customer` gives 422.
  - A `build` draft id while the active tenant is `office` gives 404.
  - A grep-style test asserts that `agentToolDefinitions()` contains neither `createOrder` nor `sendReply`.
- [ ] **Step 2:** Run the tests and expect FAIL.
- [ ] **Step 3:** Implement the gate, the write tools and the routes.
- [ ] **Step 4:** Run the tests and expect PASS.
- [ ] **Step 5:** Commit with the message `feat(gate): single-use approval tokens guard write tools`.

### Task 18: Dashboard API routes and draft edits

**Files:**
- Modify: `apps/api/src/routes/{messages.ts,drafts.ts,orders.ts,runs.ts,costs.ts}`
- Test: `apps/api/test/routes.test.ts`

**Interfaces:**
- Produces these JSON routes. All require a session, and their DTOs live in `packages/shared` (`MessageListItem`, `DraftDTO`, `RunDTO`, `OrderDTO`, `CostSummary`).
  - `GET /api/messages` returns `MessageListItem[]` `{ id, from, subject, receivedAt, status, source, hasPdf }`, newest first.
  - `GET /api/messages/:id` returns `{ message, bodyText, attachments: {filename, url}[], drafts: DraftDTO[], runs: RunDTO[] }`.
  - `GET /api/files/*` streams from R2, only under the scope's prefix.
  - `PATCH /api/drafts/:id {customerId?, lines?: {raw, productId, qty, unit}[], acknowledge?: string[]}` is rep/admin only, and only while `awaiting_approval`. It recomputes through `validateDraft`, keeping per-line confidence when the productId is unchanged and setting 1.0 when a rep picked the product.
  - `GET /api/orders` returns `OrderDTO[]` with the reply.
  - `GET /api/runs?messageId=` returns `RunDTO[]`, and `GET /api/runs/:id` returns a `RunDTO` with `steps`.
  - `GET /api/costs` returns `CostSummary { byProvider: {provider, model, runs, costUsd, avgCostPerOrderUsd, p50LatencyMs}[]; today: { spentUsd, budgetUsd } }`.
  - `GET /api/customers?q=` and `GET /api/products?q=` (via FTS) feed the edit pickers.

- [ ] **Step 1:** Write the tests.
  - A PATCH changing the SKU of a `stock_short` line returns a draft without that flag.
  - A PATCH by a viewer gives 403.
  - A PATCH on an `approved` draft gives 409.
  - `GET /api/files/build/...` as the office rep gives 404.
  - `GET /api/costs` sums `cost_usd` of runs with `purpose = 'prod'` in the scope.
- [ ] **Step 2:** Run the tests and expect FAIL.
- [ ] **Step 3:** Implement the routes.
- [ ] **Step 4:** Run the tests and expect PASS.
- [ ] **Step 5:** Commit with the message `feat(api): dashboard routes and server-recomputed draft edits`.

### Task 19: Tenant isolation suite

**Files:**
- Test: `apps/api/test/isolation.test.ts`

**Interfaces:**
- Consumes: everything above. It adds no production code unless a test exposes a leak.

- [ ] **Step 1:** Write a table-driven test against the seed plus one processed message per tenant (fake provider).
  - For every read tool, called in the `office` scope with ids from `build`: the result is `notFound` or empty.
  - `searchCatalog` across 20 build-specific queries ("cement", "rebar", "šljunak") in `office`: no `BM-` results.
  - For every GET and mutating route that takes an id, as the office rep with a build id: 404.
  - Admin with `act = office`: same as the rep.
  - The `runs`, `costs` and `messages` lists contain only `office` rows.
- [ ] **Step 2:** Run `pnpm --filter api test isolation` and expect PASS. Any failure is a bug to fix in the owning task's file before going on.
- [ ] **Step 3:** Commit with the message `test(api): tenant isolation suite`.

### Task 20: Eval harness and first cases

**Files:**
- Create: `evals/{package.json,tsconfig.json,thresholds.json}`, `evals/src/{score.ts,run.ts,report.ts,make-pdfs.ts,gen-samples.ts}`, `evals/datasets/{office,build}/*/case.json`, and the route `POST /api/admin/evals/case` in `apps/api/src/routes/admin.ts`
- Modify: `apps/api/src/samples/generated.ts` (now generated)
- Test: `evals/test/score.test.ts`

**Interfaces:**
- Produces:
  - Case format: `EvalCase { id; tenant: 'office'|'build'; sample: boolean; title: string; tags: string[]; message: { from; subject; text; attachments: { filename; pdfLines: string[] }[] }; expected: { isOrder: boolean; customerId: string|null; lines: { sku; qty; unit }[]; flags: FlagCode[] } }`
  - `make-pdfs.ts` renders `pdfLines` into a PDF with `pdf-lib` at run time; no binaries are committed.
  - `scoreCase(expected, actual: { isOrder; customerId; lines: {sku, qty, unit}[]; flags: FlagCode[] }): CaseScore`, where `CaseScore { customerMatch: boolean; skuAccuracy: number; qtyUnitAccuracy: number; flagTp: number; flagFp: number; flagFn: number }`.
    - `skuAccuracy` is the multiset intersection of SKUs divided by `max(|exp|, |act|)`, and is 1 when both are empty.
    - `qtyUnitAccuracy` is measured over the matched SKUs: the qty is within 1e-6 and the unit is equal.
  - `aggregate(scores, metrics: {costUsd, latencyMs}[]) → { customerMatchRate, skuAccuracy, qtyUnitAccuracy, flagPrecision, flagRecall, avgCostUsd, p50LatencyMs, p95LatencyMs }`
  - `POST /api/admin/evals/case {case, provider}` takes `Authorization: Bearer EVALS_TOKEN`. It stores the case as an inbound message with source `upload` and `purpose: 'eval'`, then runs `processMessage` synchronously and returns `{ actual, costUsd, latencyMs, runId }`.
  - `pnpm evals --target <url> [--tenant t] [--provider p] [--subset pr]` writes `evals/reports/latest.json` and `latest.md`, and exits 1 if any aggregate falls below `thresholds.json`.
  - The `pr` subset is the cases tagged `pr`: 5 per tenant.
  - `gen-samples.ts` writes the cases with `sample: true` into `apps/api/src/samples/generated.ts`.
- First dataset: 6 cases per tenant, covering a clean order, fuzzy names, unit conversion, an unknown customer, a PDF-only order and a non-order. The customer, product and quantity details come from the prototype's messages.
- `thresholds.json` starts at zero for every metric; Task 26 raises it.

- [ ] **Step 1:** Write the scorer tests.
  - Expected `[A×2, B×1]` with actual `[A×2, C×1]` gives `skuAccuracy 0.5` and `qtyUnitAccuracy 1`.
  - Expected flags `{stock_short}` with actual `{stock_short, low_match}` gives `tp 1, fp 1, fn 0`.
  - A non-order with empty lines on both sides gives `skuAccuracy 1`.
  - p95 of 1 to 20 is 19.
- [ ] **Step 2:** Run the tests and expect FAIL.
- [ ] **Step 3:** Implement the scorer, runner, report, PDF maker, samples generator and admin route, plus the 12 cases.
- [ ] **Step 4:** Run `pnpm --filter evals test` and expect PASS. Then run `pnpm dev`, and with real keys in `.dev.vars`, run `pnpm evals --target http://localhost:8787 --provider anthropic`; it should write a report for 12 cases.
- [ ] **Step 5:** Commit with the message `feat(evals): dataset format, scorer, runner and first 12 cases`.

---

## Stage 4: Dashboard

The visual and behavioural reference is `prototype/index.html`: tokens, light and dark themes, layout, flags with Keep/Confirm, the Approve dialog, StepRow, and the mobile stacking under 900 px. Port its look to Vue SFCs against the real API. No new design work.

### Task 21: Web skeleton, login, header

**Files:**
- Create: `apps/web/{package.json,vite.config.ts,index.html,tsconfig.json}`, `apps/web/src/{main.ts,App.vue,router.ts,styles.css,api/client.ts}`, `apps/web/src/views/Login.vue`, `apps/web/src/components/HeaderBar.vue`
- Test: `apps/web/test/client.test.ts` (Vitest + happy-dom)

**Interfaces:**
- Produces:
  - `api` client with typed functions over `fetch('/api/…', { credentials: 'same-origin' })`, one per route in Tasks 5, 6, 16, 17 and 18. It throws `ApiError { status; reason }`.
  - `useMe()` composable.
  - Routes: `/login`, `/inbox/:messageId?`, `/orders`, `/runs/:runId?`, `/evals`, `/costs`.
  - The router guard sends to `/login` on 401.
  - The header shows tenant (a select for admin, text for others), a Model badge for the tenant default, the user and role, and logout.
  - The footer reads "Built by ASDAT" with a link.
  - The login page has one-click buttons for the demo users.
  - The Vite dev server proxies `/api` to `http://localhost:8787`.

- [ ] **Step 1:** Write the tests.
  - The `api.approve` request has `content-type: application/json`.
  - A 409 response gives an `ApiError` with status 409.
- [ ] **Step 2:** Run the tests and expect FAIL.
- [ ] **Step 3:** Implement the skeleton. `pnpm --filter web build` should output to `apps/web/dist`, which the Worker serves.
- [ ] **Step 4:** Run the tests, `pnpm --filter web build`, and a `pnpm dev` smoke check. All should PASS: logging in as the office rep lands on `/inbox`.
- [ ] **Step 5:** Commit with the message `feat(web): Vue skeleton, typed client, login and header`.

### Task 22: Inbox and draft review

**Files:**
- Create: `apps/web/src/views/Inbox.vue`, `apps/web/src/components/{DraftPanel.vue,FlagList.vue,ApproveDialog.vue,LinePicker.vue}`
- Test: `apps/web/test/draft-panel.test.ts`

**Interfaces:**
- Consumes: `api.*` (Task 21) and the DTOs.
- Behaviour:
  - The message list shows status chips, and has "+ Send a sample email" (a menu of `GET /api/samples`) and "Upload".
  - It polls `GET /api/messages/:id` every 1.5 s while the status is `received` or `processing`.
  - The detail view shows the email body and a PDF link side by side with the draft: lines with SKU picker, qty and unit, confidence, flags.
  - Flag actions: Keep (acknowledge `low_match`), Confirm (acknowledge `unit_assumed`), pick customer (for `unknown_customer`). Each sends a PATCH and re-renders the server response.
  - Approve is disabled, with a hint, for a viewer or when any `block` flag exists.
  - Approve opens `ApproveDialog`, which fetches the token, lists the `warn` flags and confirms; then it navigates to `/orders`.
  - Reject asks for a reason.
  - `failed`, `not_an_order` and `budget_reached` messages show an explanation and a Re-run button (rep/admin).

- [ ] **Step 1:** Write the component tests with a mocked client.
  - A draft with an `unknown_customer` flag renders Approve disabled with the hint "Pick a customer".
  - Clicking Keep on `low_match:1` calls `api.patchDraft` with `acknowledge: ['low_match:1']`.
  - A viewer never sees an enabled Approve.
- [ ] **Step 2:** Run the tests and expect FAIL.
- [ ] **Step 3:** Implement the inbox, the draft panel and the dialogs.
- [ ] **Step 4:** Run the tests, then a manual `pnpm dev` run with `LLM_FAKE=1`. Both should PASS: sample → draft → approve → the order shows up.
- [ ] **Step 5:** Commit with the message `feat(web): inbox and draft review with approval dialog`.

### Task 23: Orders, runs and cost, evals, costs

**Files:**
- Create: `apps/web/src/views/{Orders.vue,Runs.vue,Evals.vue,Costs.vue}`, `apps/web/src/components/StepRow.vue`
- Test: `apps/web/test/step-row.test.ts`

**Interfaces:**
- Behaviour:
  - **Orders:** a list, plus order detail with the reply draft and "Send" (`POST /api/outbound/:id/send`, which shows "Recorded, not delivered (demo)").
  - **Runs:** a timeline of `StepRow`s with kind icon, name, collapsible input and output JSON, tokens, cost (`$0.0000`) and latency. It shows run totals and "Re-run with Claude/OpenAI". Write-level steps appear only as `gate` steps after approval.
  - **Evals:** a tenant × provider table read from `evals/reports/latest.json`, which is imported at build time.
  - **Costs:** `GET /api/costs`, plus a bar of today's budget use.

- [ ] **Step 1:** Write the test: `StepRow` with a `tool_call` step whose error is `"Tool createOrder is not available to the agent"` renders in the error style and shows the error text.
- [ ] **Step 2:** Run the test and expect FAIL.
- [ ] **Step 3:** Implement the four views and `StepRow`.
- [ ] **Step 4:** Run the tests and a manual check at 375 px width. Both should PASS: no horizontal scroll (`scrollWidth === innerWidth`).
- [ ] **Step 5:** Commit with the message `feat(web): orders, run trace, evals and costs views`.

---

## Stage 5: Email intake and demo protection

### Task 24: Email Routing intake

**Files:**
- Create: `apps/api/src/intake/email-handler.ts`
- Modify: `apps/api/src/index.ts`
- Test: `apps/api/test/email.test.ts`

**Interfaces:**
- Produces `handleEmail(message: ForwardableEmailMessage, env, ctx)`.
  - The tenant comes from the local part of `message.to`, either `office@…` or `build@…`. Anything else gets `setReject('Unknown inbox')`.
  - Allowlist: `INTAKE_ALLOWLIST` is a comma-separated list of addresses or `*@domain`. If it is non-empty, a sender not on it gets `setReject('Sender not allowed')`.
  - A per-sender limit via `INTAKE_LIMIT` (key: sender address) rejects with "Rate limited".
  - Then `parseEml` → `checkLimits` → `storeInbound(…, 'email')` → `startProcessing`. If the limits fail, the email is rejected with the reason.
- The open-vs-allowlist question in spec §9 becomes the env var. The default in `wrangler.jsonc` is an empty allowlist, i.e. open but rate-limited.

- [ ] **Step 1:** Write the tests with a fake `ForwardableEmailMessage` built from `order.eml`.
  - `build@orders.asdat.dev` stores a message in `build`.
  - `sales@…` is rejected with "Unknown inbox".
  - With an allowlist of `*@kovac-gradnja.example`, a gmail sender is rejected.
  - Delivering the same Message-ID twice stores one row.
- [ ] **Step 2:** Run the tests and expect FAIL.
- [ ] **Step 3:** Implement the handler.
- [ ] **Step 4:** Run the tests and expect PASS.
- [ ] **Step 5:** Commit with the message `feat(intake): Email Routing handler with allowlist and rate limit`.

### Task 25: Demo protection and nightly reset

**Files:**
- Create: `apps/api/src/demo/{reset.ts,ratelimit.ts,history.ts}`
- Modify: `apps/api/src/index.ts` (`scheduled`), `apps/api/src/routes/intake.ts`, `apps/api/src/routes/messages.ts`
- Test: `apps/api/test/demo.test.ts`

**Interfaces:**
- Produces:
  - `limitBy(binding, key): MiddlewareHandler`, which returns 429 `{ reason: 'Too many requests, try again in a minute' }`. It is applied to `/api/intake` and `/api/samples/:id/send` (key: user id plus IP); re-run is already limited in Task 16.
  - `resetDemo(env): Promise<void>` does the following:
    - It deletes all runtime rows: messages, drafts, orders, runs, run_steps, outbound, approvals and `llm_spend` older than today.
    - It deletes the R2 objects under each tenant prefix.
    - It calls `applySeed`, then inserts `HISTORY` (two processed messages per tenant with their recorded runs and drafts, taken from fixtures), then calls `indexCatalog` for each tenant.
  - `scheduled` calls `resetDemo`.
  - `pnpm --filter api capture-history` runs both history samples per tenant through local dev with real keys and writes `history.ts`.

- [ ] **Step 1:** Write the tests.
  - After `resetDemo`, each tenant has exactly 2 messages and the products count matches the seed.
  - The 11th intake call within a minute gets 429.
  - With the budget exhausted, the sample send gives a message with status `budget_reached`, and `GET /api/messages/:id` explains it.
- [ ] **Step 2:** Run the tests and expect FAIL.
- [ ] **Step 3:** Implement the module and capture the history fixtures.
- [ ] **Step 4:** Run the tests and expect PASS.
- [ ] **Step 5:** Commit with the message `feat(demo): rate limits, daily budget and nightly reset`.

---

## Stage 6: Full evals, contracts, e2e, CI

### Task 26: Full eval matrix and CI gate

**Files:**
- Modify: `evals/datasets/**` (grow to 22 cases per tenant), `evals/thresholds.json`, `.github/workflows/ci.yml`
- Create: `evals/src/readme-table.ts`

**Interfaces:**
- Produces:
  - Datasets covering spec §6.8: clean, fuzzy, unit conversion, unknown customer, out of stock, credit breach, HR/DE (at least 4 per tenant), PDF only, irrelevant chatter, non-order, past delivery date, below min qty. 5 cases per tenant are tagged `pr`.
  - `readme-table.ts` replaces the text between `<!-- evals:start -->` and `<!-- evals:end -->` in `README.md` with the tenant × provider table.
  - CI jobs:
    - `evals-pr`, on PRs after `deploy-staging`: `pnpm evals --target $STAGING_URL --subset pr --provider anthropic`.
    - `evals-full`, on `main` and `workflow_dispatch`: all cases × both providers, then `readme-table`, then it commits `README.md` and `evals/reports/latest.*` with `[skip ci]`.

- [ ] **Step 1:** Write the remaining cases and run the full matrix locally against staging. The output should be a report for 44 cases × 2 providers.
- [ ] **Step 2:** Set each `thresholds.json` metric to the measured baseline minus 0.05, using the worse provider. Re-running `pnpm evals --subset pr` should exit 0.
- [ ] **Step 3:** Add the CI jobs and `readme-table.ts`.
- [ ] **Step 4:** Commit with the message `feat(evals): full dataset, thresholds and CI gate`.

### Task 27: Pact contracts

**Files:**
- Create: `apps/web/pact/client.pact.test.ts`, `apps/api/test-pact/verify.ts`, `apps/api/src/routes/pact.ts`

**Interfaces:**
- Produces:
  - Consumer tests (PactV4) for `me`, `listMessages`, `getMessage`, `patchDraft`, `issueApproval`, `approve` (200 and 409) and `listOrders`. They write `pacts/web-api.json`.
  - `POST /__pact/state {state}` is mounted only when `env.PACT_MODE === '1'`. It seeds the states `"office rep with a draft awaiting approval"`, `"draft already approved"` and `"no messages"`, and sets a session.
  - `verify.ts` starts `wrangler dev --var PACT_MODE:1 --var LLM_FAKE:1` and runs the Pact `Verifier` against it.
  - New scripts `pnpm pact:consumer` and `pnpm pact:verify`, plus a CI job `pact`.

- [ ] **Step 1:** Write the consumer tests and run `pnpm pact:consumer`. They should PASS and write the pact file.
- [ ] **Step 2:** Run `pnpm pact:verify` and expect FAIL (no state route).
- [ ] **Step 3:** Implement the state route, gated by `PACT_MODE`. A test asserts it gives 404 without the flag.
- [ ] **Step 4:** Run `pnpm pact:verify` and expect PASS.
- [ ] **Step 5:** Commit with the message `test: Pact consumer and provider verification`.

### Task 28: Playwright e2e

**Files:**
- Create: `apps/web/e2e/{playwright.config.ts,order-flow.spec.ts}`, `apps/api/src/llm/fake-scripts.ts`

**Interfaces:**
- Produces:
  - `fakeScriptFor(sampleId): GenerateResult[]`, registered when `LLM_FAKE === '1'`, so each sample gets a deterministic extraction and resolve script.
  - The Playwright `webServer` builds the web app and runs `wrangler dev --var LLM_FAKE:1` on a seeded local D1.

- [ ] **Step 1:** Write `order-flow.spec.ts`.
  - The office rep logs in, sends sample `of-clean-1`, sees the draft with status "Ready to approve", approves, and sees order `OL-1001` with a reply.
  - The viewer sees the same draft with Approve disabled.
  - The admin switches to `build` and does not see the office message.
- [ ] **Step 2:** Run `pnpm --filter web e2e` and expect FAIL (no fake scripts).
- [ ] **Step 3:** Implement `fake-scripts.ts`.
- [ ] **Step 4:** Run `pnpm --filter web e2e` and expect PASS. Add the CI job `e2e` and upload the trace on failure.
- [ ] **Step 5:** Commit with the message `test(web): Playwright order flow with fake provider`.

### Task 29: Staging and production deploy in CI

**Files:**
- Modify: `apps/api/wrangler.jsonc` (an `env.staging` block with its own D1, R2 and Vectorize names), `.github/workflows/ci.yml`

**Interfaces:**
- Produces these CI jobs:
  - `deploy-staging`, on PRs after `check`, `pact` and `e2e`, with `concurrency: staging`. It runs `wrangler d1 migrations apply --env staging --remote`, then `wrangler deploy --env staging`, and outputs `STAGING_URL`.
  - `deploy-prod`, on `main` after the same jobs. It runs the migrations, then `wrangler deploy`.
  - `evals-*` always target staging and never production (Task 26).

- [ ] **Step 1:** Create the staging resources once with `wrangler d1 create`, `r2 bucket create`, `vectorize create --dimensions 1024 --metric cosine`, and `vectorize create-metadata-index --property-name tenant_id --type string`. Record the ids in `wrangler.jsonc`.
- [ ] **Step 2:** Add the jobs and push a PR. The PR shows `deploy-staging` green and `evals-pr` green.
- [ ] **Step 3:** Commit with the message `ci: staging deploy with eval gate and production deploy`.

---

## Stage 7: Launch

### Task 30: Production resources and custom domain

**Files:**
- Modify: `apps/api/wrangler.jsonc` (production ids, `routes: [{ pattern: "orders.asdat.dev", custom_domain: true }]`, `email` handler)

- [ ] **Step 1:** Confirm with the user that `asdat.dev` is a Cloudflare zone and that `orders` is the final subdomain (spec §9). Do not continue without that answer.
- [ ] **Step 2:** Create the production D1, R2 and Vectorize resources and the metadata index, and set the secrets with `wrangler secret put`.
- [ ] **Step 3:** Set up Email Routing rules `office@` and `build@orders.asdat.dev` pointing to the Worker. This step changes the user's DNS and email settings, so ask for an explicit yes first.
- [ ] **Step 4:** Deploy, then call `resetDemo` once via `POST /api/admin/reset` (admin only; add the route in this task). Opening `https://orders.asdat.dev` should show the login, and a sample should flow end to end on real models.
- [ ] **Step 5:** Commit with the message `chore: production config for orders.asdat.dev`.

### Task 31: README, ADRs, GIF

**Files:**
- Create: `README.md`, `docs/adr/0001-workers-runtime.md` … `0006-tenants-as-niches.md`, `docs/media/flow.gif`, `LICENSE` (MIT)

- [ ] **Step 1:** Write the ADRs, each with Context / Decision / Consequences, taking the reasons from spec §4 and §5.
- [ ] **Step 2:** Write the README. Its sections follow spec §6.10:
  - pitch and GIF
  - live demo and the demo logins
  - Mermaid architecture diagram
  - tool table with levels
  - an `<!-- evals:start/end -->` block
  - "Run locally in 3 commands" (`pnpm i`, `pnpm --filter api seed:local`, `pnpm dev`)
  - design decisions linking the ADRs
  - "What production would need" (ERP integration, real outbound email, SSO)
- [ ] **Step 3:** Record the GIF of sample → draft → approve → order, at most 15 s.
- [ ] **Step 4:** Check the repo text for names: run `git grep -niE` on the employer and client names listed as forbidden in the user's profile PDF (ask the user for the list; never commit the list itself). There should be no matches.
- [ ] **Step 5:** Commit with the message `docs: README, ADRs and demo GIF`.

---

## Notes on deviations from the spec's delivery order

- The eval harness lands at the end of Stage 3 (Task 20), not in Stage 2, because its scoring needs `DraftOrder`.
- Dashboard API routes (Task 18) sit in Stage 3 so the isolation suite (Task 19) can cover them.
- Builder calls made in this plan:
  - Evals run against staging over HTTP rather than in-process, so that Vectorize and Workers AI are real.
  - Anthropic structured output is done with a forced tool.
  - Flags have `block`/`warn` severities, and stable flag ids carry the acknowledgements.
  - Approval tokens last 10 minutes.
  - `superseded` drafts on re-run.
  - The `llm_spend` table holds the daily budget.
  - The office tenant defaults to Claude and the build tenant to OpenAI.
