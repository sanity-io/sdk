import {type BrowserContext} from '@playwright/test'

import {getE2EEnv} from './getE2EEnv'

const RATE_LIMIT_BYPASS_HEADER = 'x-sanity-ratelimit-bypass'

// The staging API behind the rate limit: the global host, its CDN, and their
// project subdomains (`<projectId>.api.sanity.work`).
const STAGING_API_HOSTNAME = /^([a-z0-9-]+\.)?api(cdn)?\.sanity\.work$/

/**
 * Whether a request goes to the staging Sanity API. The bypass token is only
 * ever sent to these hosts.
 * @internal
 */
export function isStagingApiUrl(url: URL): boolean {
  return url.protocol === 'https:' && STAGING_API_HOSTNAME.test(url.hostname)
}

/**
 * Adds the rate-limit bypass header to every browser request the context makes
 * to the staging API: the remote, the dev apps and their iframes. A route
 * rather than `extraHTTPHeaders`, which would send the token to every origin
 * and make each cross-origin request preflight the custom header.
 *
 * Does nothing without a token. `fallback` keeps routes registered later (spec
 * mocks) in charge of the response.
 *
 * Skips navigations: an overridden header follows redirects, and staging API
 * navigations (the OAuth login) redirect to other origins. API calls made with
 * `fetch` don't redirect off the staging API.
 */
export async function routeRateLimitBypass(
  context: BrowserContext,
  token: string | undefined = getE2EEnv().SDK_E2E_RATELIMIT_BYPASS_TOKEN,
): Promise<void> {
  if (!token) {
    return
  }

  await context.route(isStagingApiUrl, (route) => {
    const request = route.request()

    if (request.isNavigationRequest()) {
      return route.fallback()
    }

    return route.fallback({
      headers: {...request.headers(), [RATE_LIMIT_BYPASS_HEADER]: token},
    })
  })
}

/**
 * Adds the rate-limit bypass header to headers for a Playwright `request` or
 * `page.request` call to the staging API. Browser routes don't apply to those.
 * @internal
 */
export function withRateLimitBypass(
  headers: Record<string, string> = {},
  token: string | undefined = getE2EEnv().SDK_E2E_RATELIMIT_BYPASS_TOKEN,
): Record<string, string> {
  if (!token) {
    return headers
  }

  return {...headers, [RATE_LIMIT_BYPASS_HEADER]: token}
}
