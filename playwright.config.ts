import { defineConfig, devices } from '@playwright/test';

/** Drives a published Squawk with the installed plugin. `npm run test:browser` builds the plugin first. */
export default defineConfig({
  testDir: 'test/browser',
  outputDir: '.test-output',
  // The tests share one cockpit and run in order.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  timeout: 60_000,
  expect: { timeout: 15_000 },
  // Squawk opens the task list beside a thread by itself from 1404 px. The mark of a task is in that list.
  use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 800 }, screenshot: 'only-on-failure', trace: 'retain-on-failure' },
});
