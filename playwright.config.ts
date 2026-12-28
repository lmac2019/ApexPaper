import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
export default defineConfig({
  testMatch: '**/tests/*.spec.ts',
  workers: 1,
  timeout: 40000,
  use: {
    baseURL: 'http://localhost:3100',
    launchOptions: { executablePath: existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined },
  },
  webServer: {
    command:
      'node scripts/dev-secret.mjs && node scripts/local.mjs d1 migrations apply apexpaper --local --persist-to .wrangler/e2e && node scripts/local.mjs dev --port 3100 --persist-to .wrangler/e2e --var DEFAULT_FEED:practice',
    url: 'http://localhost:3100/api/me',
    timeout: 60000,
    reuseExistingServer: false,
  },
})
