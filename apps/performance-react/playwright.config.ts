import {basePlaywrightConfig, createPlaywrightConfig} from '@repo/e2e'

export default createPlaywrightConfig({
  testDir: './perf',
  globalSetup: './perf/recordRun.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  reporter: 'list',
  outputDir: './perf/test-results',
  ...(process.env['CI']
    ? {}
    : {
        webServer: {
          command: 'pnpm dev',
          url: 'http://localhost:3333',
          reuseExistingServer: false,
          stdout: 'pipe',
          env: {
            SANITY_APP_E2E_ORGANIZATION_ID: process.env['SANITY_APP_E2E_ORGANIZATION_ID'] || '',
          },
        },
      }),
  use: {
    ...basePlaywrightConfig.use,
    trace: 'off',
    video: 'off',
  },
  projects: basePlaywrightConfig.projects?.filter((project) =>
    ['setup', 'cleanup', 'chromium'].includes(project.name ?? ''),
  ),
})
