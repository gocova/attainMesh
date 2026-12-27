import { defineConfig } from '@playwright/test';

const url = 'http://127.0.0.1:4185';

export default defineConfig({
  testDir: './tests',
  workers: 1, // Tests use the system clipboard.
  use: { baseURL: url, launchOptions: { executablePath: process.env.CHROME_BIN } },
  webServer: { command: 'npm run preview', url },
});
