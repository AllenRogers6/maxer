import { defineConfig, devices } from '@playwright/test';
import { resolve } from 'node:path';

const baseURL = 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 1,
  reporter: 'list',
  timeout: 60000,
  expect: { timeout: 7000 },
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  },
  webServer: {
    command: 'node scripts/start-playwright.mjs',
    url: baseURL,
    reuseExistingServer: false,
    timeout: 30000,
    env: {
      HOST: '127.0.0.1',
      PORT: '4173',
      ORIGIN: baseURL,
      COOKIE_SECURE: 'false',
      MAXER_DATA_DIR: process.env.PLAYWRIGHT_DATA_DIR ?? resolve('.playwright-data'),
      MAXER_TEST_COMPONENT_HARNESS: '1'
    }
  }
});
