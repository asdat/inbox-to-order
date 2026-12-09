# 0005. Evals gate releases

Status: accepted · 2026-11-28

## Context

Prompt or model changes can quietly make the agent worse. Unit tests with a fake model cannot catch that; only running the real models on labelled emails can.

## Decision

`evals/datasets` holds 44 labelled emails, 22 per tenant: clean orders, fuzzy names, unit conversion, unknown senders, stock and credit problems, Croatian and German, PDF-only orders, non-orders, past dates and minimum quantities. Each case has the expected customer, lines and flags, and a test checks that every expected answer agrees with the rule engine.

The runner sends each case to `/api/admin/evals/case` on staging (real Vectorize, real models), scores customer match, SKU accuracy, quantity and unit accuracy, flag precision and recall, cost and latency, and writes a report.

- On every PR, 5 cases per tenant run against staging; CI fails below `evals/thresholds.json`.
- On `main` and on demand, the full matrix runs on both providers and the results table in the README is updated.

## Consequences

- Each PR costs a few cents in model calls.
- Thresholds are set from a measured baseline minus 0.05, so normal model variance does not block merges.
- The dashboard's Evals page shows the same published numbers.
