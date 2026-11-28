import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/browser',
  use: { baseURL: 'http://localhost:3104', channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' },
  projects: [
    { name: 'laptop', use: { viewport: { width: 1440, height: 960 } } },
    { name: 'hp', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: { command: 'npm run dev', url: 'http://localhost:3104', env: { PORT: '3104' }, timeout: 90000, reuseExistingServer: false },
});
