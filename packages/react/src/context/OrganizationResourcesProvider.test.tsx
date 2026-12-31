import {createSanityInstance, type DocumentResource} from '@sanity/sdk'
import {act, render} from '@testing-library/react'
import {type ReactNode, Suspense, useContext, useEffect} from 'react'
import {beforeEach, describe, expect, it, vi} from 'vitest'

import {useOptionalOrganizationId} from '../hooks/dashboard/useOrganizationId'
import {resolveOrgResources} from '../utils/resolveOrgResources'
import {OrganizationResourcesProvider} from './OrganizationResourcesProvider'
import {ResourcesContext} from './ResourcesContext'

function promiseWithResolvers<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
} {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return {promise, resolve}
}

// Reset to a fresh instance per test so the module-level WeakMap cache (keyed by
// instance) starts empty. `useSanityInstance` returns the same object across
// renders within a test, which is what the cache relies on.
let instance = createSanityInstance()

vi.mock('../hooks/context/useSanityInstance', () => {
  return {useSanityInstance: () => instance}
})

vi.mock('../hooks/dashboard/useOrganizationId', () => ({
  useOptionalOrganizationId: vi.fn(),
}))

vi.mock('../utils/resolveOrgResources', () => ({
  resolveOrgResources: vi.fn(),
}))

const mockResolveOrgResources = vi.mocked(resolveOrgResources)
const mockUseOrganizationId = vi.mocked(useOptionalOrganizationId)

describe('OrganizationResourcesProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    instance = createSanityInstance()
    mockResolveOrgResources.mockResolvedValue({})
    mockUseOrganizationId.mockReturnValue(undefined)
  })

  // Captures ResourcesContext via useEffect (side-effect territory, not render)
  // to satisfy the react-compiler purity rule.
  function makeCapture() {
    const deferred = promiseWithResolvers<Record<string, DocumentResource>>()

    const CaptureContexts = () => {
      const resources = useContext(ResourcesContext)
      useEffect(() => {
        deferred.resolve(resources)
      }, [resources])
      return null
    }

    return {CaptureContexts, capturedResources: deferred.promise}
  }

  function renderProvider(
    children: ReactNode,
    options?: {
      resources?: Record<string, DocumentResource>
      inferMediaLibraryAndCanvas?: boolean
    },
  ) {
    return render(
      <Suspense fallback={<div>loading</div>}>
        <OrganizationResourcesProvider
          resources={options?.resources}
          inferMediaLibraryAndCanvas={options?.inferMediaLibraryAndCanvas}
        >
          {children}
        </OrganizationResourcesProvider>
      </Suspense>,
    )
  }

  it("does not suspend when inferMediaLibraryAndCanvas is not set, even while the Dashboard's organization is unknown", async () => {
    // In a Dashboard, `useOrganizationId` suspends until the Dashboard publishes the organization
    mockUseOrganizationId.mockImplementation(() => {
      throw new Promise(() => {})
    })
    const {CaptureContexts, capturedResources} = makeCapture()
    const {queryByText} = renderProvider(<CaptureContexts />)
    expect(queryByText('loading')).toBeNull()
    const resources = await capturedResources
    expect(Object.keys(resources)).toHaveLength(0)
    expect(mockResolveOrgResources).not.toHaveBeenCalled()
  })

  it('suspends children while org resources are being fetched, then renders with resolved resources', async () => {
    mockUseOrganizationId.mockReturnValue('org-suspend-test')
    const {promise, resolve} = promiseWithResolvers<void>()
    mockResolveOrgResources.mockReturnValue(
      promise.then(() => ({
        mediaLibrary: {mediaLibraryId: 'ml-id'},
        canvas: {canvasId: 'canvas-id'},
      })) as ReturnType<typeof mockResolveOrgResources>,
    )

    const {CaptureContexts, capturedResources} = makeCapture()
    await act(async () => {
      renderProvider(<CaptureContexts />, {inferMediaLibraryAndCanvas: true})
    })

    await act(async () => {
      resolve()
    })

    const resources = await capturedResources
    expect(resources['media-library']).toEqual({mediaLibraryId: 'ml-id'})
    expect(resources['canvas']).toEqual({canvasId: 'canvas-id'})
  })

  it('renders without inferred entries and logs a warning when resolveOrgResources rejects', async () => {
    mockUseOrganizationId.mockReturnValue('org-warn-test')
    const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    mockResolveOrgResources.mockRejectedValue(new Error('fetch failed'))

    const {CaptureContexts, capturedResources} = makeCapture()
    await act(async () => {
      renderProvider(<CaptureContexts />, {inferMediaLibraryAndCanvas: true})
    })

    const resources = await capturedResources
    expect(resources['media-library']).toBeUndefined()
    expect(resources['canvas']).toBeUndefined()
    expect(consoleSpy).toHaveBeenCalledWith(
      '[sanity/sdk] Failed to infer org resources:',
      expect.any(Error),
    )
    consoleSpy.mockRestore()
  })

  it('caches Promise references across providers for the same instance', () => {
    mockUseOrganizationId.mockReturnValue('org-cache-test')
    render(
      <Suspense fallback={null}>
        <OrganizationResourcesProvider inferMediaLibraryAndCanvas>
          {null}
        </OrganizationResourcesProvider>
      </Suspense>,
    )
    render(
      <Suspense fallback={null}>
        <OrganizationResourcesProvider inferMediaLibraryAndCanvas>
          {null}
        </OrganizationResourcesProvider>
      </Suspense>,
    )

    // resolveOrgResources should only have been called once across both providers.
    expect(mockResolveOrgResources).toHaveBeenCalledTimes(1)
  })

  it('explicit resources are passed through to ResourcesContext', async () => {
    const explicitResources = {
      default: {projectId: 'p1', dataset: 'prod'},
      secondary: {projectId: 'p2', dataset: 'staging'},
    }

    const {CaptureContexts, capturedResources} = makeCapture()
    renderProvider(<CaptureContexts />, {resources: explicitResources})

    expect(await capturedResources).toEqual(explicitResources)
  })

  it('renders immediately without reading the Dashboard when both resources are supplied', async () => {
    const resources = {'media-library': {mediaLibraryId: 'ml'}, 'canvas': {canvasId: 'c'}}
    const {CaptureContexts, capturedResources} = makeCapture()
    renderProvider(<CaptureContexts />, {resources, inferMediaLibraryAndCanvas: true})
    expect(mockUseOrganizationId).toHaveBeenCalledWith(undefined)
    expect(mockResolveOrgResources).not.toHaveBeenCalled()
    expect(await capturedResources).toEqual(resources)
  })

  it('keeps children mounted when only Canvas remains explicit', async () => {
    mockUseOrganizationId.mockImplementation((sdk) => sdk && 'org')
    mockResolveOrgResources.mockResolvedValue({mediaLibrary: {mediaLibraryId: 'inferred'}})
    const canvas = {canvasId: 'c'}
    const app = (resources: Record<string, DocumentResource>) => (
      <Suspense fallback={null}>
        <OrganizationResourcesProvider resources={resources} inferMediaLibraryAndCanvas>
          <input />
        </OrganizationResourcesProvider>
      </Suspense>
    )
    const {getByRole, rerender} = render(app({canvas, 'media-library': {mediaLibraryId: 'ml'}}))
    const input = getByRole('textbox')
    await act(async () => rerender(app({canvas})))
    expect(getByRole('textbox')).toBe(input)
    expect(mockResolveOrgResources).toHaveBeenCalledWith(instance, 'org', {
      mediaLibrary: true,
      canvas: false,
    })
  })

  it('shares inferred resources without caching explicit values across providers', async () => {
    mockUseOrganizationId.mockReturnValue('org-override-test')
    mockResolveOrgResources
      .mockResolvedValueOnce({canvas: {canvasId: 'inferred-canvas'}})
      .mockResolvedValueOnce({mediaLibrary: {mediaLibraryId: 'inferred-ml'}})

    const explicitResources = {'media-library': {mediaLibraryId: 'explicit-ml'}}
    const {CaptureContexts, capturedResources} = makeCapture()
    await act(async () => {
      renderProvider(<CaptureContexts />, {
        resources: explicitResources,
        inferMediaLibraryAndCanvas: true,
      })
    })

    expect(mockResolveOrgResources).toHaveBeenCalledWith(instance, 'org-override-test', {
      mediaLibrary: false,
      canvas: true,
    })
    expect(await capturedResources).toEqual({
      ...explicitResources,
      canvas: {canvasId: 'inferred-canvas'},
    })

    const second = makeCapture()
    await act(async () => {
      renderProvider(<second.CaptureContexts />, {inferMediaLibraryAndCanvas: true})
    })
    expect(mockResolveOrgResources).toHaveBeenLastCalledWith(instance, 'org-override-test', {
      mediaLibrary: true,
      canvas: false,
    })
    expect(await second.capturedResources).toEqual({
      'media-library': {mediaLibraryId: 'inferred-ml'},
      'canvas': {canvasId: 'inferred-canvas'},
    })
  })
})
