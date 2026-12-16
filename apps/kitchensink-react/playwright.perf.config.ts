import {basePlaywrightConfig, createPlaywrightConfig} from '@repo/e2e'

import e2eConfig from './playwright.config'

export default createPlaywrightConfig({
  ...e2eConfig,
  testDir: './perf',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  reporter: 'list',
  outputDir: './perf/test-results',
  use: {
    ...basePlaywrightConfig.use,
    trace: 'off',
    video: 'off',
  },
  projects: basePlaywrightConfig.projects?.filter((project) =>
    ['setup', 'cleanup', 'chromium'].includes(project.name ?? ''),
  ),
})
