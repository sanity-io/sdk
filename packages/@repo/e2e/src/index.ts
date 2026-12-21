import path from 'node:path'
import {fileURLToPath} from 'node:url'

import {defineConfig, devices, type PlaywrightTestConfig} from '@playwright/test'

import {getE2EEnv} from './helpers/getE2EEnv'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SETUP_DIR = path.join(path.dirname(__dirname), 'src', 'setup')
const STANDALONE_SETUP_DIR = path.join(path.dirname(__dirname), 'src', 'setup-standalone')
const DASHBOARD_SETUP_DIR = path.join(path.dirname(__dirname), 'src', 'setup-dashboard')
const TEARDOWN_DIR = path.join(path.dirname(__dirname), 'src', 'teardown')
const AUTH_FILE = path.join(path.dirname(__dirname), '.auth', 'user.json')
const STANDALONE_AUTH_FILE = path.join(path.dirname(__dirname), '.auth', 'standalone.json')
const DASHBOARD_AUTH_FILE = path.join(path.dirname(__dirname), '.auth', 'dashboard.json')

const {CI, SANITY_APP_E2E_ORGANIZATION_ID, VERCEL_AUTOMATION_BYPASS_SECRET} = getE2EEnv()
const BASE_URL = `https://www.sanity.work/@${SANITY_APP_E2E_ORGANIZATION_ID}/application/__dev/`

/**
 * @internal
 * Base Playwright configuration
 */
export const basePlaywrightConfig: PlaywrightTestConfig = {
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!CI,
  /* Retry on CI only */
  retries: CI ? 2 : 0,
  /* Opt out of parallel tests on CI. */
  ...(CI ? {workers: 1} : {}),
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: [['html', {outputFolder: './e2e/test-report'}], ['list']],
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    baseURL: BASE_URL,
    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',
    actionTimeout: 15000,
    navigationTimeout: 15000,
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    extraHTTPHeaders: {
      // bypass deployment protection on sanity.work
      'x-vercel-protection-bypass': VERCEL_AUTOMATION_BYPASS_SECRET,
      // we're running Chromium and Firefox tests in an iframe
      'x-vercel-set-bypass-cookie': 'samesitenone',
    },
  },
  /* Increase expect timeout for async operations like mutations and subscriptions */
  expect: {
    timeout: 10000, // 10 seconds for expect assertions (increased from default 5000ms)
  },
  /* Configure output directory for test results */
  outputDir: './e2e/test-results',
  /* Projects configuration */
  projects: [
    {
      name: 'setup',
      testDir: SETUP_DIR,
      testMatch: /.*\.setup\.ts/,
      teardown: 'cleanup',
    },
    {
      name: 'setup-standalone',
      testDir: STANDALONE_SETUP_DIR,
      testMatch: /.*\.setup\.ts/,
      teardown: 'cleanup',
    },
    {
      name: 'cleanup',
      testDir: TEARDOWN_DIR,
      testMatch: /.*\.teardown\.ts/,
    },
    {
      name: 'chromium',
      use: {...devices['Desktop Chrome'], storageState: AUTH_FILE, baseURL: BASE_URL},
      dependencies: ['setup'],
    },
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        storageState: AUTH_FILE,
        baseURL: BASE_URL,
        launchOptions: {
          // The Dashboard's localhost iframe does not yet delegate Firefox's
          // loopback-network permission, so Firefox blocks the development app.
          firefoxUserPrefs: {'network.lna.enabled': false},
        },
      },
      dependencies: ['setup'],
    },
    {
      name: 'webkit',
      use: {
        ...devices['Desktop Safari'],
        storageState: STANDALONE_AUTH_FILE,
        // Webkit cannot execute JavaScript in sandboxed iframes without 'allow-scripts'
        // The dashboard creates sandboxed iframes for localhost apps that webkit cannot use
        // So webkit runs as standalone (localhost) instead of in the dashboard
        baseURL: 'http://localhost:3333/',
      },
      dependencies: ['setup', 'setup-standalone'],
    },
  ],
}

/**
 * @internal
 * Create a Playwright configuration
 * @param config - The configuration to merge with the base configuration
 * @returns The Playwright configuration
 */
export const createPlaywrightConfig = (
  config: Partial<PlaywrightTestConfig> = {},
): PlaywrightTestConfig => {
  return defineConfig({
    ...basePlaywrightConfig,
    ...config,
  })
}

/** @internal */
export const createDashboardPlaywrightConfig = (
  baseURL: string,
  config: Partial<PlaywrightTestConfig> = {},
): PlaywrightTestConfig => {
  return defineConfig({
    ...basePlaywrightConfig,
    use: {...basePlaywrightConfig.use, baseURL, extraHTTPHeaders: {}},
    projects: [
      {
        name: 'setup',
        testDir: DASHBOARD_SETUP_DIR,
        testMatch: /.*\.setup\.ts/,
        teardown: 'cleanup',
      },
      {name: 'cleanup', testDir: TEARDOWN_DIR, testMatch: /.*\.teardown\.ts/},
      {
        name: 'chromium',
        use: {...devices['Desktop Chrome'], storageState: DASHBOARD_AUTH_FILE},
        dependencies: ['setup'],
      },
    ],
    ...config,
  })
}

// Export test fixtures
export {test} from './fixtures'
export {benchmark} from './helpers/benchmark'
export {benchmarkWithBrowserTiming, measureBrowserTiming} from './helpers/browserTiming'
export {waitForCommentsApi} from './helpers/comments'
export {type PageContext} from './helpers/pageContext'
export {isStagingApiUrl, withRateLimitBypass} from './helpers/rateLimitBypass'
export {expect} from '@playwright/test'
