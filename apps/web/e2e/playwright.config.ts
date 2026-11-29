import { defineConfig, devices } from '@playwright/test';

const PORT = 8791;
// Builds the dashboard, reseeds the local D1 and serves both from wrangler dev with the scripted
// demo provider (LLM_FAKE=1), so the flow is deterministic and needs no API keys.
export default defineConfig({
  testDir: '.',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `cd .. && bunx vite build && cd ../api && bun run seed:local && bunx wrangler dev --port ${PORT} --var LLM_FAKE:1 --var SESSION_SECRET:e2e-only-secret`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
