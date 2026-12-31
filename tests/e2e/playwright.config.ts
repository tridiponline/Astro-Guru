import { defineConfig, devices } from '@playwright/test';

const PORT = 3100;
const EXPO_PORT = 3200;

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
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'off',
    acceptDownloads: true,
  },
  projects: [
    { name: 'desktop', testIgnore: /expo\//, use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', testIgnore: /expo\//, use: { ...devices['Pixel 7'] }, grep: /@mobile/ },
    // The Expo app (apps/mobile) exported for web.
    { name: 'expo-web', testMatch: /expo\/.*\.spec\.ts/, use: { ...devices['Pixel 7'], baseURL: `http://localhost:${EXPO_PORT}` } },
  ],
  webServer: [
    {
      command: `npm run build && npx next start -p ${PORT}`,
      cwd: '../../apps/web',
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 240_000,
    },
    {
      command: `npx expo export --platform web --output-dir dist && node ../../tests/e2e/serve-spa.cjs dist ${EXPO_PORT}`,
      cwd: '../../apps/mobile',
      url: `http://localhost:${EXPO_PORT}`,
      env: { CI: '1' },
      reuseExistingServer: !process.env.CI,
      timeout: 300_000,
    },
  ],
});
