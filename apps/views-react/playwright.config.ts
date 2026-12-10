import {createDashboardPlaywrightConfig} from '@repo/e2e'

export default createDashboardPlaywrightConfig('http://localhost:3335/', {
  testDir: './e2e',
  webServer: {
    command: 'pnpm dev',
    url: 'http://localhost:3335/',
    reuseExistingServer: !process.env['CI'],
    stdout: 'pipe',
    env: {SANITY_INTERNAL_ENV: 'staging'},
  },
})
