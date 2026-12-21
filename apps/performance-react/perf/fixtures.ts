import {writeFile} from 'node:fs/promises'

import {type Page, type Request, type Route, type TestInfo} from '@playwright/test'
import {
  isStagingApiUrl,
  measureBrowserTiming,
  type PageContext,
  test as base,
  withRateLimitBypass,
} from '@repo/e2e'

import {type PerformanceOptions} from '../src/PerformanceScreen'

interface NetworkEvent {
  operation: string
  startMs: number
  responseMs?: number
  endMs?: number
}

/**
 * Persists diagnostics even when the suite uses only Playwright's list reporter.
 * @internal
 */
export async function writeDiagnostic(info: TestInfo, name: string, data: unknown): Promise<void> {
  const path = info.outputPath(`${name}.json`)
  await writeFile(path, JSON.stringify(data, null, 2))
  await info.attach(name, {path, contentType: 'application/json'})
}

/*
 * captures a string to identify the request, which can be used
 * in the network diagnostic file. should look like:
 * {
 *   "operation": "sanity.sdk.projects.get",
 *   "startMs": 832.1414159999995,
 *   "responseMs": 1032.2695829999993,
 *   "endMs": 1032.2838749999992
 * },
 */
function identifySDKOperation(request: Request): string | undefined {
  const url = new URL(request.url())
  const tag = url.searchParams.get('tag')
  if (isStatusQuery(request)) return `${tag ?? 'projection'}.status`
  if (tag?.startsWith('sanity.sdk.')) return tag
  if (/\/data\/(listen|doc)\//.test(url.pathname))
    return url.pathname.split('/').slice(2, 4).join('/')
  return undefined
}

/**
 * Identifies the projection store's metadata query, including POST queries.
 * Called out especially since breaking up these multi-query returns is
 * something we can improve
 * @internal
 */
export function isStatusQuery(request: Request): boolean {
  const url = new URL(request.url())
  if (!url.pathname.includes('/data/query/')) return false
  const body: unknown = request.method() === 'POST' ? request.postDataJSON() : undefined
  const query =
    url.searchParams.get('query') ??
    (body && typeof body === 'object' && 'query' in body ? String(body.query) : '')
  return query.includes('$statusIds')
}

/**
 * Identifies the two organization discovery requests without matching asset queries.
 * Called out especially since we can improve performance by not waiting for these
 * before mounting
 * @internal
 */
export function isDiscoveryRequest(request: Request): boolean {
  return /\/(media-libraries|canvases)$/.test(new URL(request.url()).pathname)
}

/**
 * Delays real responses for a controlled waterfall baseline; drains before the next sample.
 * Used to simulate where the SDK can be more responsive, even if network conditions
 * are bad.
 * @internal
 */
export async function delayResponses(
  page: Page,
  matches: (request: Request) => boolean,
  milliseconds: number,
): Promise<{drain: () => Promise<void>; count: () => number}> {
  const pending = new Set<Promise<void>>()
  let count = 0
  const respond = async (route: Route) => {
    const request = route.request()
    const headers = request.headers()
    const response = await route.fetch({
      headers:
        !request.isNavigationRequest() && isStagingApiUrl(new URL(request.url()))
          ? withRateLimitBypass(headers)
          : headers,
    })
    if (milliseconds > 0) await new Promise((resolve) => setTimeout(resolve, milliseconds))
    await route.fulfill({response})
  }
  await page.route('**/*', async (route) => {
    if (!matches(route.request())) return route.fallback()
    count++
    const work = respond(route)
    pending.add(work)
    try {
      await work
    } finally {
      pending.delete(work)
    }
  })
  return {
    drain: async () => {
      await Promise.all(pending)
    },
    count: () => count,
  }
}

interface PerformanceFixtures {
  /** Startup options for this app's performance harness. */
  openPerformance: (options: PerformanceOptions) => Promise<PageContext>
  mountPerformance: (app: PageContext, target: string, expectedText: string) => Promise<number>
}

/**
 * Performance fixtures keep clocks in the app frame and attach token-free request diagnostics.
 * @internal
 */
export const test: ReturnType<typeof base.extend<PerformanceFixtures>> =
  base.extend<PerformanceFixtures>({
    openPerformance: async ({page, getPageContext}, provide) => {
      let configuration: string | undefined
      await provide(async (options) => {
        const serialized = JSON.stringify(options)
        if (configuration !== undefined && configuration !== serialized) {
          throw new Error('Use a separate test for each performance startup configuration')
        }
        if (configuration === undefined) {
          await page.addInitScript((value) => {
            Object.assign(window, {__SDK_PERFORMANCE__: value})
          }, options)
          configuration = serialized
        }
        // Full navigation gives each cold sample fresh SDK stores and closes old listeners.
        await page.goto('./')
        const app = await getPageContext(page)
        await app.getByTestId('perf-mount').waitFor()
        return app
      })
    },
    mountPerformance: async ({page}, provide, testInfo) => {
      let sample = 0
      await provide(async (app, target, expectedText) => {
        const requests = new Map<Request, NetworkEvent>()
        const startedAt = performance.now()
        const onRequest = (request: Request) => {
          const name = identifySDKOperation(request)
          if (name) requests.set(request, {operation: name, startMs: performance.now() - startedAt})
        }
        const onResponse = (response: {request: () => Request}) => {
          const event = requests.get(response.request())
          if (event) event.responseMs = performance.now() - startedAt
        }
        const onFinished = (request: Request) => {
          const event = requests.get(request)
          if (event) event.endMs = performance.now() - startedAt
        }
        page.on('request', onRequest)
        page.on('response', onResponse)
        page.on('requestfinished', onFinished)
        let durationMs: number | undefined
        try {
          durationMs = await measureBrowserTiming({
            scope: app.locator('html'),
            target,
            expectedText,
            startOn: '[data-testid="perf-mount"]',
            action: () => app.getByTestId('perf-mount').click(),
          })
          return durationMs
        } finally {
          page.off('request', onRequest)
          page.off('response', onResponse)
          page.off('requestfinished', onFinished)
          await writeDiagnostic(testInfo, `startup-network-${sample++}`, {
            durationMs,
            requests: [...requests.values()],
          })
        }
      })
    },
  })
