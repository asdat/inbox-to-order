# 0004. Hybrid catalog search

Status: accepted · 2026-11-28

## Context

Customers write "the usual toner for our HP M404", "blue biros" or "šljunak 0-32". Exact SKU codes are rare. Keyword search finds codes and numbers ("80g", "Q188"); semantic search finds meaning across languages. Neither is enough alone.

## Decision

`searchCatalog` runs SQLite FTS5 (with tokens like "80g" split into "80" and "g") and a Vectorize query over `bge-m3` embeddings filtered by `tenant_id`, then merges the two lists with reciprocal rank fusion and returns the top results with scores. The agent sees scores, so a weak match leads to a `low_match` flag instead of a silent guess.

## Consequences

- Multilingual emails (Croatian, German) match an English catalog.
- Every search is scoped to the tenant on both sides; the isolation tests cover it.
- Without Vectorize (local dev, tests) search degrades to FTS5 rather than failing.
