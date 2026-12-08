import { defineConfig, devices } from '@playwright/test';
import { E2E_BASE_URL } from './support/env';

/**
 * Browser tests against the running stack: the production web image on E2E_BASE_URL, the API and compose (see
 * README.md and stack-up.sh). One worker, in order: the specs share one Keycloak realm, one database and Mailpit.
 */
export default defineConfig({
  testDir: '.',
  // Distinct suffix: the unit-test runner (Vitest, *.spec.ts under src/) never picks these up
  testMatch: '**/*.e2e.ts',
  outputDir: './results',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  // Per test; a slow spec raises its own with test.setTimeout() or test.slow() (e.g. waiting out a hold)
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { outputFolder: './report', open: 'never' }]],
  use: {
    baseURL: E2E_BASE_URL,
    // The app's default language; Keycloak follows it (ui_locales)
    locale: 'fr-FR',
    timezoneId: 'Africa/Casablanca',
    // Traces record typed passwords and Bearer headers: kept for failures only. Videos show neither (the password
    // field is masked) and serve as CI artifacts and release recordings.
    trace: 'retain-on-failure',
    video: 'on',
    screenshot: 'only-on-failure',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
