// Secrets and test-only bindings that `wrangler types` cannot see in wrangler.jsonc.
declare namespace Cloudflare {
  interface Env {
    SESSION_SECRET: string;
    EVALS_TOKEN: string;
    ANTHROPIC_API_KEY?: string;
    OPENAI_API_KEY?: string;
    /** Remote-only bindings, absent in local dev and tests. */
    CATALOG?: VectorizeIndex;
    AI?: Ai;
    TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
  }
}
