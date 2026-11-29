// Secrets and test-only bindings that `wrangler types` cannot see in wrangler.jsonc.
declare namespace Cloudflare {
  interface Env {
    SESSION_SECRET: string;
    EVALS_TOKEN: string;
    ANTHROPIC_API_KEY?: string;
    OPENAI_API_KEY?: string;
    TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
  }
}
