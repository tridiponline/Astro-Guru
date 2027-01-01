import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts', 'src/**/*.test.ts'],
    testTimeout: 30000,
    // FC_SEED=<seed> replays the property tests with one seed (scripts/fast-check-seed.ts).
    setupFiles: ['../../scripts/fast-check-seed.ts'],
  },
});
