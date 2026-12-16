import {type BrowserContext, type Page, test as base} from '@playwright/test'
import {type MultipleMutationResult, SanityClient} from '@sanity/client'

import {getCanvasClient, getClient, getMediaLibraryClient} from './helpers/clients'
import {
  cleanupDocuments,
  createDocuments,
  type DocumentStub,
  trackDocumentsForCleanup,
} from './helpers/documents'
import {createPageContext, type PageContext} from './helpers/pageContext'
import {routeRateLimitBypass} from './helpers/rateLimitBypass'

interface SanityFixtures {
  createDocuments: (
    data: DocumentStub[],
    options?: {asDraft?: boolean},
    dataset?: string,
  ) => Promise<MultipleMutationResult>
  trackDocumentsForCleanup: (...ids: string[]) => void
  getClient: (dataset?: string) => SanityClient
  getMediaLibraryClient: () => SanityClient
  getCanvasClient: () => SanityClient
  getPageContext: (page: Page) => Promise<PageContext>
  context: BrowserContext
}

/**
 * @internal
 * Playwright test configuration for SDK E2E tests
 */
export const test = base.extend<SanityFixtures>({
  // Override context to grant local network access permission for Chromium
  // ref https://github.com/microsoft/playwright/issues/37769#issuecomment-3415573246
  context: async ({context}, use) => {
    if (context.browser()?.browserType().name() === 'chromium') {
      await context.grantPermissions(['local-network-access'])
    }
    await routeRateLimitBypass(context)
    await use(context)
  },
  // Playwright will error if we don't pass an object to destructure
  // eslint-disable-next-line no-empty-pattern
  createDocuments: async ({}, use) => {
    await use(createDocuments)

    // cleanup documents after each test
    await cleanupDocuments()
  },
  // Lets tests register IDs minted by the app under test (e.g. via
  // useCreateDocument) so they're deleted during teardown.
  // eslint-disable-next-line no-empty-pattern
  trackDocumentsForCleanup: async ({}, use) => {
    await use(trackDocumentsForCleanup)

    // cleanup documents after each test (no-op if createDocuments already ran it)
    await cleanupDocuments()
  },
  // eslint-disable-next-line no-empty-pattern
  getClient: async ({}, use) => {
    await use(getClient)
  },
  // eslint-disable-next-line no-empty-pattern
  getMediaLibraryClient: async ({}, use) => {
    await use(getMediaLibraryClient)
  },
  // eslint-disable-next-line no-empty-pattern
  getCanvasClient: async ({}, use) => {
    await use(getCanvasClient)
  },
  // eslint-disable-next-line no-empty-pattern
  getPageContext: async ({}, use, testInfo) => {
    const getPageContext = async (page: Page) => {
      return await createPageContext(page, testInfo.project.name)
    }
    await use(getPageContext)
  },
})
