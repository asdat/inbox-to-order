# Inbox-to-Order agent — design

Date: 2026-11-28 · Status: draft, awaiting approval
Source: the planning doc "AI demo project: Inbox-to-Order agent" (Claude Docs) plus decisions made in the build session.

## 1. Intent

A public TypeScript repo that proves, in code, senior AI-agent engineering: an LLM agent that turns B2B order emails and PDFs into validated draft orders, with tool permissions, human approval, multi-tenancy, evals, and cost tracking.

It serves three purposes at once:

- Portfolio piece for the job search (pinned GitHub repo, LinkedIn post, 3-minute video).
- Pitch for the ASDAT B2B automation service ("we stop your team retyping orders").
- Sample for agencies and clients of what a production-grade agent looks like.

Success: a reviewer opens the README, sees a GIF of email → approved order, clicks the live demo at a subdomain of `asdat.dev`, and finds the agent loop, permission gate, evals and cost tracking clearly visible in code.

## 2. Goals, non-goals, anti-goals

**Goals**

- End-to-end flow: email or upload in → structured extraction → customer + SKU matching → stock/price/credit checks → draft order → human approval → confirmation reply draft.
- Two demo tenants, switchable in the UI (see §4.1).
- Two LLM providers (Anthropic Claude, OpenAI), switchable per tenant and per run (see §4.2).
- Evals with per-tenant, per-provider accuracy, cost and latency; CI gate on accuracy.
- Visible senior signals: permission levels on tools, tenant isolation tests, structured outputs, per-run trace, cost per order, ADRs.

**Non-goals**

- Real ERP integration (only described in README as "what production would need").
- Sending real emails to customers automatically; the reply is a draft the rep sends (in the demo, "send" records the email, it does not deliver to external addresses).
- Full auth system, billing, or self-serve tenant sign-up.
- Mobile-optimised dashboard (must not break on mobile, but desktop is the target).

**Anti-goals (would make it a failure even if it works)**

- Looks like "glued libraries": the agent loop or permission check hidden inside a framework.
- The agent can write data (create order, send email) without a human approval.
- One tenant can see another tenant's data, through any path (tools, search, UI, API).
- A public demo anyone can burn money on (unbounded LLM spend from the public inbox or UI).
- Any employer/client names or NDA code from past work in the repo, README, data or video.

## 3. Constraints

- Runtime: Cloudflare Workers (no Node subprocesses, no native modules). Must fit free/low paid tier.
- Language: TypeScript end to end, strict mode.
- Public repo: no secrets committed; keys via `wrangler secret` and GitHub Actions secrets.
- Domain: a subdomain of `asdat.dev` (working choice `orders.asdat.dev`), served as a Worker custom domain; requires the `asdat.dev` zone on Cloudflare (to be checked at deploy time).
- Sample data is synthetic: fake companies, fake people, fake addresses.

## 4. Decisions made with the user

### 4.1 Niches = tenants

Both niches ship, as two tenants of the same multi-tenant system, switchable by a tenant selector in the dashboard header:

| Tenant | Catalog | What makes it interesting |
| --- | --- | --- |
| **Office supplies distributor** | ~300 SKUs: paper, toner, stationery, furniture | Easy to understand; fuzzy names ("A4 white 80g", "the usual toner for HP M404") |
| **Building materials distributor** | ~300 SKUs: cement, aggregates, rebar, blocks, ready-mix concrete | Units (m³, t, pallet, bag, piece) and unit conversion; delivery date windows; delivery site addresses; minimum order quantities |

Each tenant has its own customers, price lists, stock, credit limits, catalog embeddings and eval set. Switching tenants in the UI doubles as a live demo of tenant isolation.

### 4.2 Provider switch, own thin layer (Approach A)

The agent talks to models only through an internal `LlmProvider` interface with two implementations built on the official SDKs (`@anthropic-ai/sdk`, `openai`). The agent loop is our own code.

- Provider + model chosen per tenant (default) and overridable per run (UI dropdown "re-run with…").
- Each provider maps our neutral `ToolDefinition` (zod schema → JSON Schema) and neutral messages to its own format, and normalises tool calls and usage back.
- Provider-specific features used where available: prompt caching on Claude (system prompt + tool definitions), strict structured outputs on OpenAI. PDFs are passed natively to both providers as document input.
- Price table per model lives in code (`pricing.ts`) so cost per run is computed from reported token usage, including cached tokens.
- Evals run the same dataset on both providers and report them side by side.

### 4.3 Languages

Sample emails mostly in English, with a share in Croatian and German, to show multilingual extraction. Embeddings use a multilingual model.

### 4.4 Location and naming

- Repo: `~/Work/inbox-to-order`, public GitHub repo `inbox-to-order` (owner: the user's account).
- Live demo: `orders.asdat.dev` (subdomain name can still change).
- ASDAT branding: footer and README "Built by ASDAT" with link; no other branding in the app.

## 5. Approaches considered

| Approach | Trade-off | Verdict |
| --- | --- | --- |
| **A. Own `LlmProvider` interface + own agent loop over official SDKs** | ~1 extra day to normalise tool calls/usage between providers; full control over permissions, caching, cost; the showpiece code is visible | **Chosen** — the whole point is to show agent design, not library usage |
| B. Vercel AI SDK (`ai`, `@ai-sdk/*`) | 1–2 days faster, provider switch built in; but the loop and tool execution live in the library, permission gate goes through hooks, provider-specific features harder to reach | Rejected: reads as "glued libraries" (anti-goal) |
| C. Claude Agent SDK | Needs a Node runtime with subprocesses, does not run on Workers, Claude-only | Rejected: violates runtime constraint and the provider switch |

## 6. Design

### 6.1 Components

```
Email Routing ──► api Worker (email handler) ─┐
Dashboard upload ─► api Worker (POST /intake) ─┤
                                               ▼
                         R2 (raw .eml, attachments)  +  D1 inbound_messages
                                               │
                                               ▼
                          Cloudflare Workflow: ProcessOrder (per message)
                     step: extract → match → check → draft (agent loop, read/propose tools only)
                                               │
                                               ▼
                         D1 draft_orders (status = awaiting_approval), runs, run_steps
                                               │
                     Vue dashboard: inbox → draft → Approve / Edit / Reject
                                               │  (approval token)
                                               ▼
                        Permission gate executes write tools: createOrder, draftReply/sendReply
```

- `apps/api`: Hono Worker. HTTP API for the dashboard, `email()` handler for Email Routing, the `ProcessOrder` Workflow, agent, tools, providers.
- `apps/web`: Vue 3 + Vite SPA, served as Workers static assets from the same Worker (one deploy, one domain). Two packages, one deployable.
- `packages/shared`: zod schemas and TS types used by api and web (extracted order, draft order, run trace, API DTOs).
- `evals/`: datasets and runner.

### 6.2 Data model (D1)

All tenant-owned tables have `tenant_id` and every query is built through a tenant-scoped repository that requires it.

- `tenants` (id, name, niche, default_provider, default_model, settings JSON — units, delivery rules)
- `users` (id, tenant_id nullable for super-admin, email, role: admin | rep | viewer)
- `customers` (id, tenant_id, name, email domains, billing/shipping addresses, credit_limit, balance, price_list_id)
- `products` (id, tenant_id, sku, name, description, unit, pack_size, min_qty, attributes JSON)
- `products_fts` (FTS5 virtual table over sku, name, description)
- `price_lists`, `price_list_items` (tenant_id, price_list_id, product_id, unit_price, currency)
- `stock` (tenant_id, product_id, qty_available)
- `inbound_messages` (id, tenant_id, source: email | upload, from, subject, r2_key, received_at, status)
- `draft_orders` (id, tenant_id, message_id, customer_id, lines JSON, flags JSON, totals, status: awaiting_approval | approved | rejected | failed)
- `orders` (id, tenant_id, draft_id, approved_by, approved_at, lines, totals)
- `runs` (id, tenant_id, message_id, provider, model, status, tokens_in, tokens_out, tokens_cached, cost_usd, latency_ms, started_at, finished_at)
- `run_steps` (id, run_id, seq, kind: model_call | tool_call | validation | gate, name, input JSON, output JSON, tokens, cost, latency_ms, error)
- `outbound_messages` (id, tenant_id, order_id, to, subject, body, status: draft | sent)
- `approvals` (id, tenant_id, draft_id, user_id, token_hash, expires_at, used_at)

Vectorize: one index of catalog embeddings with `tenant_id` metadata; every query filters by `tenant_id`. Embeddings from Workers AI with a multilingual model (e.g. `@cf/baai/bge-m3`).

### 6.3 Tools and permission levels

Every tool is declared once: name, description, zod input/output schema, level, handler. The registry exposes only allowed tools to the model.

| Tool | Level | Purpose |
| --- | --- | --- |
| `findCustomer` | read | By sender email domain, name or customer number |
| `searchCatalog` | read | Hybrid search: FTS5 + Vectorize, merged with reciprocal rank fusion, top-k with scores |
| `getProduct` | read | Full product incl. unit, pack size, min qty |
| `checkStock` | read | Available qty for a product |
| `getPrice` | read | Customer's price for product and qty |
| `checkCredit` | read | Order total vs credit limit and balance |
| `convertUnits` | read | Building materials: bags ↔ t, pallets ↔ pieces, using product pack data |
| `proposeDraftOrder` | propose | Submit the final draft (customer, lines with SKU, qty, unit, price, per-line confidence, flags with reasons). Ends the loop |
| `createOrder` | write | Turn an approved draft into an order |
| `sendReply` | write | Store/send the confirmation email |

Rules:

- The agent loop only ever receives read and propose tools. Write tools are not in the tool list at all, so the model cannot call them.
- Write tools run only from the approval endpoint, which requires an authenticated rep/admin of the same tenant and a single-use approval token bound to the draft id (stored hashed, short expiry).
- The tool executor injects `tenant_id` from the run context; the model never supplies it.

### 6.4 Agent loop

- Step 1 — Extract: one model call with the email text and PDF; returns `ExtractedOrder` (customer hints, lines as written, quantities, units, requested delivery date, delivery address, notes, language). Validated by zod; invalid output is retried once with the validation error; still invalid → draft marked `failed` with reason, shown for manual handling.
- Step 2 — Resolve: agent loop with read tools and `proposeDraftOrder`. Max iterations (e.g. 12) and max cost per run (e.g. $0.10) enforced by the loop; exceeding either stops the run and flags it.
- Every model call and tool call is written to `run_steps` with tokens, cost and latency.
- Uncertain cases are flagged, never guessed silently: low match score, ambiguous SKU, stock short, price missing, credit exceeded, unknown customer, unit conversion assumed, date in the past.
- Model choice per step is configurable (cheaper model for extraction-light steps); defaults set per tenant.

### 6.5 Intake

- Email Routing: a catch-all address per tenant (e.g. `office@orders.asdat.dev`, `build@orders.asdat.dev` or plus-addressing) to the Worker `email()` handler. The address selects the tenant.
- Upload: dashboard "New order" accepts `.eml`, PDF, or pasted text.
- "Try it" in the demo: a set of prepared sample emails the visitor can send into the pipeline with one click (no need to own an email client).

### 6.6 Public demo protection

- Demo logins (one per role, per tenant) shown in the README; data resets nightly from seed (cron trigger).
- Public email intake accepted only from an allowlist of addresses, or rate-limited per sender, with a global daily LLM budget (e.g. $2/day). Over budget → message queued with a "budget reached" status, no model call.
- Rate limiting on intake and re-run endpoints (Workers rate limiting binding or a D1 counter).

### 6.7 Dashboard (Vue 3)

Screens: tenant switcher in header · Inbox (messages with status) · Draft order (original email/PDF side by side with extracted lines, matched SKUs, flags, confidence; edit line; Approve / Reject) · Run trace (timeline of steps, tool inputs/outputs, tokens, cost, latency; "re-run with provider…") · Orders · Evals (latest results per tenant × provider) · Costs (cost per order, per tenant, per provider).

### 6.8 Evals

- Per tenant 20–25 sample orders (40–50 total), each: source email (+ PDF where relevant), expected `DraftOrder` JSON (customer, SKUs, qty, unit, flags expected).
- Mix: clean orders, fuzzy product names, unit conversions, unknown customer, out-of-stock line, credit limit breach, multilingual (HR/DE), PDF-only, order with irrelevant chatter.
- Metrics: customer match rate, line-level SKU accuracy, qty/unit accuracy, flag precision/recall, cost per order, p50/p95 latency — per tenant × provider.
- Runner (`pnpm evals`) calls the same pipeline functions as production, writes a JSON + Markdown report.
- CI: on PRs a small subset (~10 cases, one provider) runs against the real API and fails below threshold; the full matrix runs on `main` and on manual dispatch, and its Markdown table is committed into the README section by a script.

### 6.9 Tests

- Vitest (with `@cloudflare/vitest-pool-workers`): tools, repositories, permission gate, provider adapters (recorded fixtures, no network), agent loop with a scripted fake provider.
- Tenant isolation test: tenant A's run/tools/API can never return tenant B's catalog, customers, drafts or orders.
- Pact: consumer tests in `apps/web` API client, provider verification in `apps/api`.
- Playwright e2e: "Try it" sample → draft appears → approve → order exists, with a fake provider so it is deterministic.
- CI (GitHub Actions): lint, typecheck, unit, Pact, e2e, eval subset, deploy preview on PR, deploy on `main`.

### 6.10 Docs

- README per the planning doc: pitch + GIF, live demo + logins, architecture diagram, tool table, eval results table, run locally in 3 commands, design decisions, "what production needs".
- ADRs: 0001 Workers as runtime · 0002 own provider layer instead of a framework · 0003 human approval for writes · 0004 hybrid search · 0005 evals gate releases · 0006 tenants as niches.

## 7. Delivery order

Each stage ends with something that runs and can be shown:

1. Repo skeleton, CI, D1 schema, seed for both tenants, upload intake, R2.
2. Provider layer (both providers), extraction with structured output, first eval cases.
3. Tools, hybrid search, permission gate, agent loop, run trace.
4. Dashboard: tenant switch, inbox, draft, approve, run trace, costs.
5. Email Routing intake, reply draft, demo protection.
6. Full evals matrix in CI, Pact, Playwright.
7. Deploy to `asdat.dev` subdomain, README, ADRs, GIF; video and LinkedIn post (outside the repo).

## 8. Left to the builder

- Exact model ids and the per-step model split (use current Claude and OpenAI models at build time; keep in `pricing.ts`/tenant settings).
- Exact catalog contents and sample emails (synthetic, realistic, no real company names).
- Hybrid search tuning (k, fusion constant, thresholds for "low confidence").
- UI styling details (clean, neutral; ASDAT mention only in footer).
- Eval thresholds, set after the first full run (start at the measured baseline minus a small margin).

Calls already made for the builder (from the design review; change if needed):

- Monorepo: pnpm workspaces, no Turborepo/Nx.
- Auth: email + password demo users from seed (hashed), session as an HMAC-signed JWT in an httpOnly cookie (`hono/jwt`); roles checked in middleware; tenant comes from the user, the super-admin demo user can switch tenants.
- Currency EUR, metric units; dates in ISO, displayed in the user's locale.
- PDFs over ~5 MB or more than 20 pages are rejected at intake with a clear message.
- Local dev: `wrangler dev` with local D1/R2; Vectorize and Email Routing are remote-only, so local search falls back to FTS5 only and email intake is simulated through the upload endpoint.

## 9. Open items to settle later (do not block the start)

- Final subdomain name and whether `asdat.dev` is already a Cloudflare zone.
- Whether the public email intake is open to anyone (rate-limited) or allowlisted only.
