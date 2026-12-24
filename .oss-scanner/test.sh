#!/bin/sh
# The checks CI runs (lint, typecheck, tests), one package at a time so they fit a small container:
# `bun run test` starts every package's workerd/vitest pool at once.
set -e
bun run lint
bun run typecheck
(cd packages/shared && bunx vitest run --passWithNoTests)
(cd evals && bunx vitest run)
(cd apps/web && bunx vitest run)
(cd apps/api && bunx vitest run --maxWorkers=2)
