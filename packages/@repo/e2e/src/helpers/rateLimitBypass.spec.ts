import {expect, test} from '@playwright/test'

import {routeRateLimitBypass, withRateLimitBypass} from './rateLimitBypass'

test('scopes browser headers to staging API calls and preserves existing headers', async ({
  context,
  page,
}) => {
  await context.route('**/*', (route) =>
    route.fulfill({
      contentType: 'application/json',
      headers: {'access-control-allow-origin': '*'},
      body: JSON.stringify(route.request().headers()),
    }),
  )
  await routeRateLimitBypass(context, 'test-bypass-token')

  await page.goto('https://api.sanity.work/navigation')
  expect(await page.locator('body').textContent()).not.toContain('x-sanity-ratelimit-bypass')

  for (const host of [
    'api.sanity.work',
    'apicdn.sanity.work',
    'project.api.sanity.work',
    'project.apicdn.sanity.work',
    'api.sanity.io',
    'sanity-cdn.work',
    'api.sanity.work.example.com',
  ]) {
    const headers = await page.evaluate(async (hostname) => {
      const response = await fetch(`https://${hostname}/data`, {
        headers: {'x-existing': 'retained'},
      })
      return response.json()
    }, host)
    expect(headers['x-existing']).toBe('retained')
    expect(headers['x-sanity-ratelimit-bypass']).toBe(
      host.endsWith('.sanity.work') ? 'test-bypass-token' : undefined,
    )
  }
})

test('omits the browser header when the token is empty', async ({context, page}) => {
  await context.route('**/*', (route) =>
    route.fulfill({body: JSON.stringify(route.request().headers())}),
  )
  await routeRateLimitBypass(context, '')
  await page.goto('https://api.sanity.work/')
  const headers = await page.evaluate(async () => (await fetch('/data')).json())
  expect(headers['x-sanity-ratelimit-bypass']).toBeUndefined()
})

test('adds API headers only with a token and preserves authorization', () => {
  const headers = {Authorization: 'Bearer test-token'}
  expect(withRateLimitBypass(headers, 'test-bypass-token')).toEqual({
    ...headers,
    'x-sanity-ratelimit-bypass': 'test-bypass-token',
  })
  expect(withRateLimitBypass(headers, '')).toEqual(headers)
})
