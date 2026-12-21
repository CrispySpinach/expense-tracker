import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['./tests/setup-db.ts'],
    setupFiles: ['./tests/setup-env.ts'],
    testTimeout: 20000,
    hookTimeout: 30000,
  },
});
