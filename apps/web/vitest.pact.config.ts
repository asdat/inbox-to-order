import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['pact/**/*.pact.test.ts'], environment: 'node', fileParallelism: false },
});
