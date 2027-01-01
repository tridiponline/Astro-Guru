import { defineConfig, devices } from '@playwright/test';
import { API_ORIGIN, API_PORT, EXPO_PORT, WEB_PORT as PORT } from './ports';

/**
 * End-to-end tests for the web app against a production build.
 * Run from the repo root: `npm run test:e2e`.
 * Traces are off by default (they cost CPU); use `--trace on` to debug.
 */
export default defineConfig({
  testDir: '.',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  // Visual baselines (visual.spec.ts, expo/visual.spec.ts), one folder per spec file.
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFilePath}/{arg}{ext}',
  expect: {
    // Allows a few anti-aliased pixels; any real layout or colour change exceeds it.
    toHaveScreenshot: { maxDiffPixelRatio: 0.001, animations: 'disabled', caret: 'hide' },
  },
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'off',
    acceptDownloads: true,
  },
  projects: [
    { name: 'desktop', testIgnore: /expo\//, use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', testIgnore: /expo\//, use: { ...devices['Pixel 7'] }, grep: /@mobile/ },
    // The narrowest supported phone (WCAG 1.4.10 reflow at 320 CSS px).
    { name: 'narrow', testIgnore: /expo\//, use: { ...devices['Pixel 7'], viewport: { width: 320, height: 640 } }, grep: /@mobile/ },
    // The Expo app (apps/mobile) exported for web.
    { name: 'expo-web', testMatch: /expo\/.*\.spec\.ts/, use: { ...devices['Pixel 7'], baseURL: `http://localhost:${EXPO_PORT}` } },
  ],
  webServer: [
    {
      command: `npm run build && npx next start -p ${PORT}`,
      cwd: '../../apps/web',
      url: `http://localhost:${PORT}`,
      env: { NEXT_PUBLIC_API_URL: API_ORIGIN },
      reuseExistingServer: !process.env.CI,
      timeout: 240_000,
    },
    {
      command: `npx expo export --platform web --output-dir dist && node ../../tests/e2e/serve-spa.cjs dist ${EXPO_PORT}`,
      cwd: '../../apps/mobile',
      url: `http://localhost:${EXPO_PORT}`,
      env: { CI: '1', EXPO_PUBLIC_API_URL: API_ORIGIN },
      reuseExistingServer: !process.env.CI,
      timeout: 300_000,
    },
    {
      // The real API with the offline companion (no model, no network), in memory.
      command: 'npx tsx src/server.ts',
      cwd: '../../apps/api',
      url: `${API_ORIGIN}/health`,
      env: {
        NODE_ENV: 'test',
        PORT: String(API_PORT),
        PGLITE_DIR: 'memory://',
        BETTER_AUTH_SECRET: 'e2e-only-placeholder-not-a-real-secret-0000',
        CORS_ORIGINS: `http://localhost:${PORT},http://localhost:${EXPO_PORT}`,
        COMPANION_PROVIDER: 'offline',
        COMPANION_ACCESS: 'open',
        COMPANION_PER_MINUTE: '600',
        COMPANION_PER_DAY: '10000',
      },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
