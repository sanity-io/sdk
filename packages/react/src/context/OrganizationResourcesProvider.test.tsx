import {createSanityInstance, type DocumentResource} from '@sanity/sdk'
import {act, render, renderHook, screen} from '@testing-library/react'
import {type ReactNode, Suspense} from 'react'
import {beforeEach, describe, expect, it, vi} from 'vitest'

import {useOptionalOrganizationId} from '../hooks/dashboard/useOrganizationId'
import {useRunWithResources} from '../hooks/helpers/useNamedResources'
import {useNormalizedResourceOptions} from '../hooks/helpers/useNormalizedResourceOptions'
import {resolveOrgResource} from '../utils/resolveOrgResources'
import {OrganizationResourcesProvider} from './OrganizationResourcesProvider'

const instance = createSanityInstance()
vi.mock('../hooks/context/useSanityInstance', () => ({useSanityInstance: () => instance}))
vi.mock('../hooks/dashboard/useOrganizationId', () => ({
  useOptionalOrganizationId: vi.fn(),
  pendingOrganization: vi.fn(),
}))
vi.mock('@sanity/sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sanity/sdk')>()),
  getDashboardOrganizationId: () => ({getCurrent: () => 'org'}),
}))
vi.mock('../utils/resolveOrgResources', () => ({resolveOrgResource: vi.fn()}))

function Resource({name}: {name: string}) {
  const {resource} = useNormalizedResourceOptions({resourceName: name})
  return <span>{JSON.stringify(resource)}</span>
}

function Provider({
  children,
  resources,
}: {
  children: ReactNode
  resources?: Record<string, DocumentResource>
}) {
  return (
    <OrganizationResourcesProvider resources={resources} inferMediaLibraryAndCanvas>
      {children}
    </OrganizationResourcesProvider>
  )
}

describe('OrganizationResourcesProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(useOptionalOrganizationId).mockImplementation((sdk) => sdk && 'org')
  })

  it('renders a dataset and explicit resources without waiting for the Dashboard', () => {
    vi.mocked(useOptionalOrganizationId).mockImplementation((sdk) => {
      if (sdk) throw new Promise(() => {})
      return undefined
    })
    render(
      <Suspense fallback="loading">
        <Provider
          resources={{default: {projectId: 'p', dataset: 'prod'}, canvas: {canvasId: 'explicit'}}}
        >
          <Resource name="default" />
          <Resource name="canvas" />
        </Provider>
      </Suspense>,
    )
    expect(screen.getByText(/prod/)).toBeInTheDocument()
    expect(screen.getByText(/explicit/)).toBeInTheDocument()
    expect(resolveOrgResource).not.toHaveBeenCalled()
  })

  it('only suspends the consumer of the missing resource', async () => {
    let finish!: (resource: DocumentResource) => void
    const pending = new Promise<DocumentResource>((resolve) => {
      finish = resolve
    })
    vi.mocked(resolveOrgResource).mockReturnValue(pending)
    await act(async () => {
      render(
        <Provider resources={{'media-library': {mediaLibraryId: 'explicit'}}}>
          <Resource name="media-library" />
          <Suspense fallback="loading">
            <Resource name="canvas" />
          </Suspense>
        </Provider>,
      )
    })
    expect(screen.getByText(/explicit/)).toBeInTheDocument()
    expect(screen.getByText('loading')).toBeInTheDocument()
    await act(async () => finish({canvasId: 'inferred'}))
    expect(screen.getByText(/inferred/)).toBeInTheDocument()
    expect(resolveOrgResource).toHaveBeenCalledWith(instance, 'org', 'canvas')
    expect(resolveOrgResource).not.toHaveBeenCalledWith(instance, 'org', 'media-library')
  })

  it('only discovers resources for an action when it runs', async () => {
    vi.mocked(resolveOrgResource).mockResolvedValue({mediaLibraryId: 'library'})
    const {result} = renderHook(useRunWithResources, {wrapper: Provider})
    expect(resolveOrgResource).not.toHaveBeenCalled()
    const resources = await result.current([{resourceName: 'media-library'}], async (map) => map)
    expect(resources['media-library']).toEqual({mediaLibraryId: 'library'})
  })

  it('keeps the missing resource error when inference is disabled', () => {
    expect(() =>
      render(
        <OrganizationResourcesProvider>
          <Resource name="canvas" />
        </OrganizationResourcesProvider>,
      ),
    ).toThrow(/no resource named "canvas"/)
    expect(resolveOrgResource).not.toHaveBeenCalled()
  })
})
