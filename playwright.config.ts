import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e', fullyParallel: true, workers: 4, timeout: 45_000, reporter: 'list',
  use: { baseURL: 'http://localhost:4179', channel: process.env.CI ? undefined : 'chrome', locale: 'ar', permissions: ['clipboard-read', 'clipboard-write'], serviceWorkers: 'block' },
  webServer: { command: 'npm run preview', url: 'http://localhost:4179', reuseExistingServer: !process.env.CI },
});
