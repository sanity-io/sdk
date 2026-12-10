import {expect, test} from '@playwright/test'

import {measureBrowserTiming} from './browserTiming'

test.beforeEach(async ({page}) => {
  await page.setContent('<button>Next</button><output>Before</output>')
})

test('captures an immediate update from a real click, including replaced elements', async ({
  page,
}) => {
  await page.locator('button').evaluate((button) => {
    button.addEventListener('click', () => {
      document.querySelector('output')!.outerHTML = '<output>After</output>'
    })
  })
  const duration = await measureBrowserTiming({
    scope: page.locator('html'),
    target: 'output',
    expectedText: 'After',
    startOn: 'button',
    action: () => page.getByRole('button').click(),
  })
  expect(duration).toBeGreaterThanOrEqual(0)
  expect(Number.isFinite(duration)).toBe(true)
})

test('uses the target frame clock and records completion before action resolves', async ({
  page,
}) => {
  await page.setContent('<iframe srcdoc="<output>Before</output>"></iframe>')
  const scope = page.frameLocator('iframe').locator('html')
  await scope.evaluate(() => performance.mark('test-start'))
  const duration = await measureBrowserTiming({
    scope,
    target: 'output',
    expectedText: 'After',
    action: async () => {
      await scope.evaluate((root) => {
        root.querySelector('output')!.textContent = 'After'
      })
      // The DOM has completed, but the writer/runner might still be busy.
      await scope.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)))
    },
  })
  expect(duration).toBeGreaterThanOrEqual(0)
  const elapsed = await scope.evaluate(
    () => performance.now() - performance.getEntriesByName('test-start')[0].startTime,
  )
  expect(elapsed - duration).toBeGreaterThanOrEqual(80)
})

test('rejects stale expected content', async ({page}) => {
  let acted = false
  await expect(
    measureBrowserTiming({
      scope: page.locator('html'),
      target: 'output',
      expectedText: 'Before',
      action: async () => {
        acted = true
      },
    }),
  ).rejects.toThrow('already contains')
  expect(acted).toBe(false)
})

test('times out without matching unrelated content', async ({page}) => {
  await expect(
    measureBrowserTiming({
      scope: page.locator('html'),
      target: 'output',
      expectedText: 'After',
      timeout: 100,
      action: () =>
        page.locator('button').evaluate((button) => {
          button.textContent = 'After'
        }),
    }),
  ).rejects.toThrow('timed out')
})

test('preserves action failures and allows a subsequent measurement', async ({page}) => {
  const options = {scope: page.locator('html'), target: 'output', expectedText: 'After'}
  await expect(
    measureBrowserTiming({
      ...options,
      action: async () => {
        throw new Error('Write failed')
      },
    }),
  ).rejects.toThrow('Write failed')
  const duration = await measureBrowserTiming({
    ...options,
    action: () =>
      page.locator('output').evaluate((output) => {
        output.textContent = 'After'
      }),
  })
  expect(Number.isFinite(duration)).toBe(true)
})

for (const matchesDom of [false, true]) {
  test(`times out while the action is pending and DOM match is ${matchesDom}`, async ({page}) => {
    let finishAction = () => {}
    const action = new Promise<void>((resolve) => {
      finishAction = resolve
    })
    try {
      await expect(
        measureBrowserTiming({
          scope: page.locator('html'),
          target: 'output',
          expectedText: 'After',
          timeout: 100,
          action: async () => {
            if (matchesDom) {
              await page.locator('output').evaluate((output) => {
                output.textContent = 'After'
              })
            }
            await action
          },
        }),
      ).rejects.toThrow(matchesDom ? 'timed out waiting for action to settle' : 'timed out')
    } finally {
      finishAction()
    }
  })
}
