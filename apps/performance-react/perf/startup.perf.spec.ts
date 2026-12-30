import {benchmark, expect} from '@repo/e2e'

import {delayResponses, isDiscoveryRequest, test, writeDiagnostic} from './fixtures'

/*
 * As with the projection loading
 */
for (const scenario of [
  {name: 'inference-off', inferResources: false, explicitOrgResources: false, delay: 0},
  {name: 'inference-on', inferResources: true, explicitOrgResources: false, delay: 0}, // infer media library, canvas, other dash resources
  {name: 'inference-slow', inferResources: true, explicitOrgResources: false, delay: 300}, // sh
  {name: 'inference-explicit-slow', inferResources: true, explicitOrgResources: true, delay: 300},
]) {
  test(`dataset-only startup: ${scenario.name}`, async ({
    page,
    getClient,
    openPerformance,
    mountPerformance,
  }, testInfo) => {
    const {projectId, dataset} = getClient().config()
    const expected = JSON.stringify({auth: 'logged-in', resource: {projectId, dataset}, projectId})
    const delay = await delayResponses(page, isDiscoveryRequest, scenario.delay)
    await benchmark(`dataset-startup-${scenario.name}`, async () => {
      const app = await openPerformance({screen: 'dataset', ...scenario})
      const duration = await mountPerformance(app, '[data-testid="perf-dataset"]', expected)
      await delay.drain()
      return duration
    })
    // Discovery may disappear after lazy inference/explicit-resource optimizations.
    await writeDiagnostic(testInfo, 'discovery-requests-intercepted', {count: delay.count()})
  })
}

for (const screen of ['media-library', 'canvas'] as const) {
  test(`inferred resource startup: ${screen}`, async ({
    page,
    getMediaLibraryClient,
    getCanvasClient,
    openPerformance,
    mountPerformance,
  }) => {
    const client = screen === 'canvas' ? getCanvasClient() : getMediaLibraryClient()
    const id = client.config().resource?.id
    if (!id) throw new Error(`Missing ${screen} ID for the startup benchmark`)
    const collection = screen === 'canvas' ? 'canvases' : 'media-libraries'
    await benchmark(`${screen}-startup-inferred`, async () => {
      const app = await openPerformance({screen, inferResources: true})
      const [duration] = await Promise.all([
        mountPerformance(app, '[data-testid="perf-inferred-resource"]', 'ready'),
        page.waitForResponse(
          (response) =>
            response.ok() &&
            new URL(response.url()).pathname.endsWith(`/${collection}/${id}/query`),
        ),
      ])
      return duration
    })
  })
}

test('minimal common-hook screen startup', async ({
  createDocuments,
  getClient,
  openPerformance,
  mountPerformance,
}) => {
  const name = 'Performance hook author'
  const {
    documentIds: [documentId],
  } = await createDocuments([{_type: 'author', name}], {asDraft: false})
  const {projectId, dataset} = getClient().config()
  const expected =
    JSON.stringify({auth: 'logged-in', resource: {projectId, dataset}, projectId}) + name.repeat(3)
  await benchmark('common-hooks-startup', async () => {
    const app = await openPerformance({screen: 'hooks', documentId})
    return mountPerformance(app, '[data-testid="perf-hooks"]', expected)
  })
})

test('editing screen startup', async ({createDocuments, openPerformance, mountPerformance}) => {
  const name = 'Performance editor author'
  const {
    documentIds: [documentId],
  } = await createDocuments([{_type: 'author', name}], {asDraft: false})
  await benchmark('editor-startup', async () => {
    const app = await openPerformance({screen: 'editor', documentId})
    const duration = await mountPerformance(app, '[data-testid="document-loaded-name"]', name)
    await expect(app.getByTestId('name-input')).toHaveValue(name)
    await expect(app.getByTestId('name-input')).toBeEditable()
    return duration
  })
})
