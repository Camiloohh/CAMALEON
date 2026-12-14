import fs from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const preinstalledChromium = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';
const envExecutable = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const executablePath =
  envExecutable && fs.existsSync(envExecutable)
    ? envExecutable
    : fs.existsSync(preinstalledChromium)
      ? preinstalledChromium
      : undefined;

const baseURL = process.env.CAMALEON_E2E_URL || 'http://localhost:3000';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 30_000,
  reporter: [['list']],
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: executablePath ? { executablePath } : undefined,
      },
    },
  ],
  webServer: process.env.CAMALEON_E2E_URL
    ? undefined
    : {
        command: 'npm run preview -- --port 3000 --host 127.0.0.1',
        url: 'http://localhost:3000',
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
      },
});
