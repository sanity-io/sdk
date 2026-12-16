import {defineConfig} from '@playwright/test'

// Backend-free verification of performance helpers; no SDK E2E credentials.
export default defineConfig({
  testDir: './src/helpers',
  testMatch: ['browserTiming.spec.ts', 'benchmark.spec.ts', 'rateLimitBypass.spec.ts'],
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {browserName: 'chromium'},
})
