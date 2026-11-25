import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: 'ats-fixtures.spec.ts',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 30000,
  expect: { timeout: 7000 },
  use: {
    ...devices['Desktop Chrome'],
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  }
});
