import {randomUUID} from 'node:crypto'

import {benchmarkWithBrowserTiming, expect} from '@repo/e2e'

import {test} from './fixtures'

test('external edit to rendered projection', async ({
  getClient,
  createDocuments,
  openPerformance,
  mountPerformance,
}) => {
  const {
    documentIds: [bookId],
  } = await createDocuments([{_type: 'book', title: 'Perf Book'}], {asDraft: false})

  const name = `Perf Author ${randomUUID()}`
  const {
    documentIds: [authorId],
  } = await createDocuments(
    [{_type: 'author', name, favoriteBooks: [{_type: 'reference', _ref: bookId}]}],
    {asDraft: false},
  )

  const app = await openPerformance({screen: 'projection', search: name})
  await mountPerformance(app, `[data-testid="projection-favorite-books-${authorId}"]`, 'Perf Book')
  const projection = app.getByTestId(`projection-name-${authorId}`)
  await expect(projection).toHaveText(name)

  // Change a projected field that does not affect the list's search or ordering.
  const title = app.getByTestId(`projection-favorite-books-${authorId}`)
  await expect(title).toHaveText('Perf Book')
  const client = getClient()
  await benchmarkWithBrowserTiming('external-edit-to-projection', (index) => {
    const expectedText = `Performance sample ${index}`
    return {
      scope: app.locator('html'),
      target: `[data-testid="projection-favorite-books-${authorId}"]`,
      expectedText,
      // an external edit
      action: () => client.patch(bookId).set({title: expectedText}).commit(),
    }
  })
})
