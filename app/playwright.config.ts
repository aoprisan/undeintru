import { defineConfig, devices } from '@playwright/test';

// The suite drives the production build through `vite preview`, on this
// machine only: the app makes no third-party requests, so neither do the tests.
const base = process.env['BASE_PATH'] ?? '/undeintru/';
const port = 4173;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${port}${base}`,
    locale: 'ro-RO',
    trace: 'off',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: `npm run preview -- --port ${port} --strictPort`,
    url: `http://localhost:${port}${base}`,
    reuseExistingServer: !process.env['CI'],
  },
});
