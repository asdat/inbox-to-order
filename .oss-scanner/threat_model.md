# Threat model: Inbox-to-Order

An AI agent that turns B2B order emails and PDFs into draft orders. A model extracts the order and
resolves it with read-only tools; deterministic rules (`validateDraft`) raise flags; a sales rep
approves in the dashboard, and only that approval can write (create the order, record the reply).
Runtime: one Cloudflare Worker (Hono API + Vue dashboard assets), D1, R2, Workflows, Vectorize.

## In scope

| Path                                                              | What                                                                                        |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `apps/api/src/intake/`                                            | Email Routing handler, `.eml`/PDF/text parsing, size and page limits, sender authentication |
| `apps/api/src/agent/`, `apps/api/src/llm/`, `apps/api/src/tools/` | Extraction, agent loop, tool registry (read / propose / write levels), provider adapters    |
| `apps/api/src/rules/`                                             | `validateDraft` flags, unit conversion, reply template                                      |
| `apps/api/src/gate/`, `apps/api/src/db/approvals.ts`              | Approval tokens and the only path to write tools                                            |
| `apps/api/src/routes/`, `apps/api/src/auth/`                      | HTTP API, sessions (HS256 JWT cookie), roles, tenant scoping, file download                 |
| `apps/api/src/db/`                                                | Tenant-scoped D1 queries                                                                    |
| `apps/api/src/edge.ts`                                            | HTTPS redirect, CSP and security headers                                                    |
| `apps/web/src/`                                                   | Dashboard that renders email bodies, PDFs, model output and traces                          |
| `.github/workflows/ci.yml`                                        | CI and deploys                                                                              |

## Adversarial inputs

- **Inbound email** (anyone can mail `office@` / `build@`): headers, From, Message-ID, subject, text
  and HTML body, attachments (PDF, text, anything else). Assume full prompt injection.
- **PDF content**: parsed by `pdf-lib` for page counts and sent to the model.
- **Model output**: tool calls, tool arguments, proposed drafts and flags. Treat it as attacker
  controlled, because the email steers it.
- **Dashboard users** with the public demo logins: rep, viewer and the super-admin `admin@demo`
  are all public, so role checks and tenant isolation are the boundary, not secrecy of the login.
- Requests from other sites (CSRF) and other tenants' users.

## Trusted

- The Cloudflare platform and bindings, the topmost `Authentication-Results` header that Cloudflare
  Email Routing writes (`mx.cloudflare.net`), worker secrets (`SESSION_SECRET`, `EVALS_TOKEN`, model
  API keys), the seed data and the repository's own samples and eval cases.
- Model providers (Anthropic, OpenAI) as services; their output is not trusted.

## Accepted deployment risks

- **Writing to `main` deploys production.** `main` blocks force pushes and deletion but does not require
  a pull request, because the playtest bot and the `evals-publish` job commit reports to it directly.
  Anyone who can push to `main`, the bot included, therefore starts `deploy-prod`. Accepted while only
  the owner and the owner's automation have write access; moving the bot to a reports branch would
  remove its part of this risk.
- **The staging Cloudflare token can reach production.** Cloudflare cannot limit a token to one Worker,
  so a workflow on any branch of this repository could change the production Worker with it. Pull
  requests from forks get no secrets.

## Out of scope

- The public demo passwords (they are published on purpose) and the nightly reset.
- Spending the daily model budget ($2), the per-user rate limits or the shared limit of 6 agent runs a
  minute through normal use.
- Email deliverability: replies are recorded, never sent.
- `prototype/index.html` (a static mock-up with fake data) and `scripts/*.sh` (owner-run setup).
- Findings that need a compromised Cloudflare account, worker secret or CI environment.

## Security properties to break

1. No write (order, balance change, reply) happens without a rep or admin approving that draft
   with a fresh single-use token, in the same tenant, after the last edit.
2. The model never sees or calls write tools, and never chooses the tenant.
3. A tenant-bound user never reads or changes another tenant's data (messages, files, drafts, runs).
4. A viewer cannot change anything.
5. Block flags (`unknown_customer`, `line_unmatched`, `price_missing`, `qty_invalid`) cannot be
   cleared except by fixing their cause; an order that names a customer but did not come from that
   customer's authenticated domain carries `sender_unverified`.
6. Email or model content never runs as script in the dashboard.

## Severity rubric

- **Critical**: an email or PDF alone causes a write without approval (order created, balance
  changed, reply marked sent); cross-tenant write; forging a session or approval token; remote code
  execution in the Worker.
- **High**: approval bypass that needs a signed-in rep to click something normal (e.g. approving a
  different draft or version than shown); stored XSS in the dashboard from email or model content;
  cross-tenant read of messages, files or orders; a viewer or anonymous user performing a write;
  reading worker secrets.
- **Medium**: a block flag cleared without fixing its cause; impersonating a customer so a draft
  looks clean (no `sender_unverified`); CSRF on a state-changing endpoint; SSRF from content in an
  email; leaking another user's data inside the same tenant beyond what the role allows.
- **Low**: denial of service of a single message or run by a crafted email or PDF (CPU, memory,
  model steps) beyond the documented limits; information leaks in error messages; missing hardening
  headers.

## Useful PoC types

- A `.eml` file or a PDF plus the expected wrong draft or write, run through
  `apps/api/test/pipeline/` helpers with the fake LLM provider (`LLM_FAKE`), or a scripted model in
  `apps/api/src/llm/fake.ts` that emits the tool calls an injected model would.
- A vitest in `apps/api/test/` against the Hono app (`SELF.fetch`) with seeded sessions from
  `test/helpers.ts`, showing a request that should be 401/403/404/409 succeed.
- For the dashboard: a message body or model output that executes script in `apps/web` (component
  test in `apps/web/test/`).
