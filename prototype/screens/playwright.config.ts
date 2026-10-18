import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  timeout: 90000,
  testDir: '.',
  testMatch: '*.spec.ts',
  workers: 1,
  outputDir: '../../artifacts/stage-11/browser',
  use: { baseURL: 'http://127.0.0.1:5173', launchOptions: { channel: 'chrome' } },
  webServer: {
    command: 'node apps/web/node_modules/vite/bin/vite.js apps/web --host 127.0.0.1',
    cwd: fileURLToPath(new URL('../../', import.meta.url)),
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: false,
  },
});
