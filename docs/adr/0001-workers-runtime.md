# 0001. Cloudflare Workers as the runtime

Status: accepted · 2026-11-28

## Context

The demo must be public, cheap to keep online, and cover the whole flow: email intake, a database, file storage, a long-running agent run, a nightly reset and a dashboard. It must fit the free or low paid tier, and nobody should have to babysit a server.

## Decision

Everything runs on Cloudflare:

- one Worker (Hono) serves the API, the Vue dashboard (static assets) and the `email()` handler for Email Routing;
- D1 (SQLite with FTS5) holds tenants, catalogs, messages, runs, drafts and orders;
- R2 holds the original emails and PDFs;
- Workflows run each message through the agent, so a slow model call never holds a request open;
- Vectorize and Workers AI (`bge-m3`) power semantic catalog search;
- a Cron Trigger resets the demo every night.

## Consequences

- No Node subprocesses or native modules. That rules out frameworks that need them (see ADR 0002).
- Local development and tests run on the same runtime via `wrangler dev` and `@cloudflare/vitest-plugin`. Vectorize and Workers AI only exist remotely, so locally search falls back to FTS5 alone.
- The demo costs only what the model calls cost, capped by a daily budget.
