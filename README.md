# Inbox-to-Order

**An AI agent that turns B2B order emails and PDFs into validated draft orders, and never writes anything without a person's approval.**

Sales teams at distributors still retype orders from email into their systems. This agent reads the email (and the PDF, in English, Croatian or German), finds the customer, matches every line to the catalog, checks stock, price and credit, converts units, and hands the rep a draft with every doubt flagged. The rep approves; only then is an order created and a confirmation drafted.

<!-- The GIF is recorded against the live demo: docs/media/flow.gif -->

## Live demo

**https://orders.asdat.dev** (resets every night)

| Login                | Role              | Sees                                     |
| -------------------- | ----------------- | ---------------------------------------- |
| `rep@office.demo`    | sales rep         | Officeline Supplies (office supplies)    |
| `rep@build.demo`     | sales rep         | NordBuild Materials (building materials) |
| `viewer@office.demo` | viewer, read only | Officeline Supplies                      |
| `admin@demo`         | admin             | both companies, with a tenant switch     |

Password for all: `demo-orders-2026`. The login page also has one-click buttons. Use **+ Send a sample email** in the inbox to watch the agent work.

Everything is made up: companies, people, addresses and products. Replies are recorded, never delivered. Model spend is capped at $2 a day.

## How it works

```mermaid
flowchart LR
  E[Email Routing<br/>office@ / build@] --> W
  U[Dashboard upload<br/>or sample] --> W
  W[Worker: Hono API] --> R2[(R2: emails, PDFs)]
  W --> WF[Workflow: process order]
  WF --> X[1. Extract<br/>structured output]
  X --> L[2. Agent loop<br/>read tools + propose]
  L --> T[Tools: customer, catalog,<br/>stock, price, credit, units]
  T --> D1[(D1 + FTS5)]
  T --> V[(Vectorize + Workers AI)]
  L --> V2[3. Rules: validateDraft<br/>flags]
  V2 --> DR[Draft awaiting approval]
  DR --> H{Rep approves<br/>single-use token}
  H --> C[createOrder + sendReply<br/>write tools]
```

1. **Extract.** One model call turns the email and PDF into a typed `ExtractedOrder` (zod-validated, retried once on bad output).
2. **Resolve.** The agent loop calls read tools until it proposes a draft. It is capped at 12 steps and $0.10 per run, and every call lands in the run trace with tokens, cost and time.
3. **Validate.** Deterministic rules re-check the proposal and raise flags: unknown customer, unmatched line, missing price, stock short, credit exceeded, below minimum quantity, unit assumed, date in the past.
4. **Approve.** A rep reviews the draft beside the original email, fixes what is flagged, and approves. Only this step can write.

### Tools and permission levels

| Tool                | Level     | What it does                                       |
| ------------------- | --------- | -------------------------------------------------- |
| `findCustomer`      | read      | By sender domain, name or customer number          |
| `searchCatalog`     | read      | FTS5 + Vectorize, merged by reciprocal rank fusion |
| `getProduct`        | read      | Unit, pack size, minimum quantity                  |
| `checkStock`        | read      | Available quantity                                 |
| `getPrice`          | read      | The customer's price list price                    |
| `checkCredit`       | read      | Order total against limit and open balance         |
| `convertUnits`      | read      | m³ ↔ t, pallets ↔ pieces, bags ↔ kg                |
| `proposeDraftOrder` | propose   | Ends the loop with the draft                       |
| `createOrder`       | **write** | Human only: runs after approval                    |
| `sendReply`         | **write** | Human only: records the confirmation               |

Write tools are never given to the model. The tenant comes from the run context, never from the model.

## Evals

44 labelled emails (22 per company) run on both providers against staging. PRs run a 10-case subset and fail below the thresholds in `evals/thresholds.json`.

<!-- evals:start -->

No eval run published yet.
<!-- evals:end -->

## Run locally in 2 commands

Needs [Bun](https://bun.sh).

```bash
bun install
```

```bash
bun run demo
```

Then open http://localhost:8787. `bun run demo` builds the dashboard, seeds a local D1 and starts the Worker with `LLM_FAKE=1`, which replays each sample's expected answer through the real agent loop, so no API keys are needed. It also sets a local `SESSION_SECRET` and `EVALS_TOKEN` that only work on your machine. For real models, put `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `SESSION_SECRET` and `EVALS_TOKEN` in `apps/api/.dev.vars` and run `bun run dev`.

| Command                                                   | What it runs                                 |
| --------------------------------------------------------- | -------------------------------------------- |
| `bun run test`                                            | Unit and integration tests (Workers runtime) |
| `bun run pact:consumer && bun run pact:verify`            | Contract tests between dashboard and API     |
| `bun run --filter web e2e`                                | Playwright: sample → draft → approve → order |
| `cd evals && EVALS_TOKEN=… bun src/run.ts --target <url>` | The eval matrix                              |

## Design decisions

- [0001 Cloudflare Workers as the runtime](docs/adr/0001-workers-runtime.md)
- [0002 Our own provider layer and agent loop](docs/adr/0002-own-provider-layer.md)
- [0003 Writes only after human approval](docs/adr/0003-human-approval-for-writes.md)
- [0004 Hybrid catalog search](docs/adr/0004-hybrid-search.md)
- [0005 Evals gate releases](docs/adr/0005-evals-gate-releases.md)
- [0006 Two niches as two tenants](docs/adr/0006-tenants-as-niches.md)

## What production would need

- **ERP integration**: read customers, prices and stock from the ERP, and write approved orders back through its API instead of the demo tables.
- **Real outbound email** with the company's domain, SPF/DKIM and a review step for replies.
- **SSO** (SAML or OIDC) and per-company user management instead of demo logins.
- **Per-customer learning**: order history as a tool, so "the usual toner" resolves from past orders.
- **Monitoring**: alerts on failed runs, cost per order and eval drift.

## Repository

| Path              | What                                               |
| ----------------- | -------------------------------------------------- |
| `apps/api`        | Worker: API, agent, tools, rules, intake, workflow |
| `apps/web`        | Vue 3 dashboard                                    |
| `packages/shared` | Shared zod schemas and DTOs                        |
| `evals`           | Dataset, runner, scorer, report                    |
| `docs/adr`        | Architecture decision records                      |

Built by [ASDAT](https://asdat.info). MIT licence.
