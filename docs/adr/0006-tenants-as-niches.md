# 0006. Two niches as two tenants

Status: accepted · 2026-11-28

## Context

Two demo niches were attractive: office supplies (easy to follow, fuzzy product names) and building materials (units like m³, t, pallets and bags, minimum quantities, delivery sites). Building two apps would double the work; picking one would lose half the story.

## Decision

Both ship as tenants of one multi-tenant system: "Officeline Supplies" and "NordBuild Materials", each with its own catalog, customers, price lists, stock, credit limits, inbox address, default model and eval set. Every repository function takes a `TenantScope`; tools get the tenant from the run context, never from the model.

## Consequences

- Switching tenant in the header is also a live demo of isolation.
- An isolation test suite checks that no API route, tool or search returns another tenant's data.
- The office tenant defaults to Claude and the build tenant to OpenAI, so both providers are always in use.
