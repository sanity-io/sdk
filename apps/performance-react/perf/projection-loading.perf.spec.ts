import {randomUUID} from 'node:crypto'

import {benchmark, expect, measureBrowserTiming} from '@repo/e2e'

import {delayResponses, isStatusQuery, test, writeDiagnostic} from './fixtures'

/* The status delay part of this test is a bit arbitrary right now.
 *
 * Projections currently wait for a separate status fetch, but they don't have to;
 * we could offer another param to exclude statuses or let them pend and re-hydrate.
 * If those improvements go into place, we should see this test speed up in the 300ms case.
 */
for (const statusDelay of [0, 300]) {
  test(`pages of projections and their cached returns (including status delay ${statusDelay} ms)`, async ({
    page,
    createDocuments,
    openPerformance,
    mountPerformance,
  }, testInfo) => {
    const prefix = `Perf${randomUUID().replaceAll('-', '')}`
    const title = `Book ${prefix}`
    const {
      documentIds: [bookId],
    } = await createDocuments([{_type: 'book', title}], {asDraft: false})
    const names = Array.from({length: 10}, (_, index) => `${prefix} Author ${index}`)
    await createDocuments(
      names.map((name) => ({
        _type: 'author',
        name,
        favoriteBooks: [{_type: 'reference', _ref: bookId}],
      })),
      {asDraft: false},
    )
    const delay = await delayResponses(page, isStatusQuery, statusDelay)

    const expectedPage = (offset: number) =>
      names
        .slice(offset, offset + 5)
        .map((name) => name + title)
        .join('')
    const cachedSamples: number[] = []
    const nextSamples: number[] = []

    // load the first page of projections from mount
    const firstPage = await benchmark(`projection-first-page-status-${statusDelay}ms`, async () => {
      const app = await openPerformance({screen: 'projection', search: prefix})
      const duration = await mountPerformance(
        app,
        '[data-testid="projection-table"] tbody',
        expectedPage(0),
      )
      await expect(app.getByTestId('pagination-status').first()).toHaveText('Page 1 of 2')
      await delay.drain()

      // capture the timings of a "fresh" fetch of the first page of projections
      nextSamples.push(
        await measureBrowserTiming({
          scope: app.locator('html'),
          target: '[data-testid="projection-table"] tbody',
          expectedText: expectedPage(5),
          startOn: '[data-testid="pagination-next"]',
          action: () => app.getByTestId('pagination-next').first().click(),
        }),
      )
      await delay.drain()

      // capture the cached ones
      cachedSamples.push(
        await measureBrowserTiming({
          scope: app.locator('html'),
          target: '[data-testid="projection-table"] tbody',
          expectedText: expectedPage(0),
          startOn: '[data-testid="pagination-previous"]',
          action: () => app.getByTestId('pagination-previous').first().click(),
        }),
      )
      await expect(app.getByTestId('pagination-status').first()).toHaveText('Page 1 of 2')
      await delay.drain()
      return duration
    })
    await benchmark(
      `projection-next-page-status-${statusDelay}ms`,
      async (index) => nextSamples[index],
    )
    await benchmark(
      `projection-cached-return-status-${statusDelay}ms`,
      async (index) => cachedSamples[index],
    )
    expect(delay.count()).toBeGreaterThan(0)
    await writeDiagnostic(testInfo, 'pagination-samples', {
      firstPage: firstPage.samples,
      nextPage: nextSamples,
      cachedReturn: cachedSamples,
      statusRequests: delay.count(),
    })
  })
}
