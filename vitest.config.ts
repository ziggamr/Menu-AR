import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    maxWorkers: 2, // gentle on 4-core CPU
    testTimeout: 30_000,
  },
});
