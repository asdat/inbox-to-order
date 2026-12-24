# Patch guidelines

- Keep the fix narrow: change the code that has the bug, not its neighbours. No dependency major
  upgrades, no refactors, no behaviour changes beyond what the fix needs.
- Fail closed: when in doubt, raise a flag or return 401/403/404/409 rather than allow.
- Add a regression test that fails before the fix and passes after it:
  API in `apps/api/test/` (vitest on the Workers runtime), dashboard in `apps/web/test/`,
  shared schemas in `packages/shared/test/`.
- A schema change needs a new migration in `apps/api/migrations/` (never edit an applied one).
- Run before sending:

      bun install --frozen-lockfile
      bun run format      # Prettier
      bun run lint        # ESLint + Prettier check
      bun run typecheck
      bun run test

  In the offline container: `sh .oss-scanner/test.sh` (same checks, one package at a time).

- Commit messages and comments in English; one commit per finding.
