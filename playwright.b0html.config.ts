import { defineConfig, devices } from '@playwright/test';

// blog0 HTML standalone runtime (pnpm test:e2e:b0html): opens the spec example files straight from
// disk with the runtime URL routed to the built public/b0/v1/runtime.js. No app server, no database.
// Build first: pnpm b0:runtime.

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: 'b0html-standalone.spec.ts',
  outputDir: 'test-results/playwright-b0html',
  fullyParallel: true,
  retries: 0,
  forbidOnly: process.env.CI === 'true',
  reporter: [['list']],
  timeout: 30_000,
  use: { trace: 'retain-on-failure', ...devices['Desktop Chrome'] },
});
