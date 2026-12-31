import {type DocumentResource, type SanityInstance} from '@sanity/sdk'
import {type ReactElement, type ReactNode, use, useMemo} from 'react'

import {useSanityInstance} from '../hooks/context/useSanityInstance'
import {useOptionalOrganizationId} from '../hooks/dashboard/useOrganizationId'
import {resolveOrgResources} from '../utils/resolveOrgResources'
import {ResourcesContext} from './ResourcesContext'

const DEFAULT_MEDIA_LIBRARY_RESOURCE_NAME = 'media-library'
const DEFAULT_CANVAS_RESOURCE_NAME = 'canvas'

type OrgResource = typeof DEFAULT_MEDIA_LIBRARY_RESOURCE_NAME | typeof DEFAULT_CANVAS_RESOURCE_NAME
type OrgResourcePromises = Map<OrgResource, PromiseLike<DocumentResource | undefined>>

// Module-level cache keyed by SanityInstance so Promise references are stable
// across Suspense unmount/remount cycles. React's use() tracks promises by
// identity, so stable references prevent unnecessary re-suspensions.
// WeakMap entries are GC'd when the instance is disposed.
// There is only ever one org at a time, so the instance alone is a sufficient
// key — organizationId only scopes the fetch, it doesn't need to key the cache.
const inferredResourceCache = new WeakMap<SanityInstance, OrgResourcePromises>()

function getCachedPromises(instance: SanityInstance): OrgResourcePromises {
  let promises = inferredResourceCache.get(instance)
  if (!promises) {
    promises = new Map()
    inferredResourceCache.set(instance, promises)
  }
  return promises
}

function getOrgResourcePromises(
  instance: SanityInstance,
  organizationId: string,
  explicitResources: Record<string, DocumentResource>,
): OrgResourcePromises {
  const promises = getCachedPromises(instance)
  const names: OrgResource[] = [DEFAULT_MEDIA_LIBRARY_RESOURCE_NAME, DEFAULT_CANVAS_RESOURCE_NAME]
  const missing = names.filter((name) => !explicitResources[name] && !promises.has(name))
  if (!missing.length) return promises
  const mediaLibrary = missing.includes(DEFAULT_MEDIA_LIBRARY_RESOURCE_NAME)
  const canvas = missing.includes(DEFAULT_CANVAS_RESOURCE_NAME)
  const basePromise = resolveOrgResources(instance, organizationId, {mediaLibrary, canvas}).catch(
    (error: unknown) => {
      // eslint-disable-next-line no-console
      console.warn('[sanity/sdk] Failed to infer org resources:', error)
      return {mediaLibrary: undefined, canvas: undefined}
    },
  )
  for (const name of missing) {
    const key = name === DEFAULT_MEDIA_LIBRARY_RESOURCE_NAME ? 'mediaLibrary' : 'canvas'
    promises.set(
      name,
      basePromise.then((resources) => resources[key]),
    )
  }
  return promises
}

/**
 * Suspends only for resources missing from this provider's configuration.
 * Requires a Suspense boundary from the caller (usually a top ResourceProvider).
 */
function InferredResourcesProvider({
  explicitResources,
  children,
}: {
  explicitResources: Record<string, DocumentResource>
  children: ReactNode
}): ReactElement {
  const instance = useSanityInstance()
  const needsInference =
    !explicitResources[DEFAULT_MEDIA_LIBRARY_RESOURCE_NAME] ||
    !explicitResources[DEFAULT_CANVAS_RESOURCE_NAME]
  const orgId = useOptionalOrganizationId(needsInference ? instance : undefined)
  const promises = orgId ? getOrgResourcePromises(instance, orgId, explicitResources) : undefined
  const ml = useMissingResource(promises, explicitResources, DEFAULT_MEDIA_LIBRARY_RESOURCE_NAME)
  const canvas = useMissingResource(promises, explicitResources, DEFAULT_CANVAS_RESOURCE_NAME)

  const resources = useMemo(() => {
    const inferred: Record<string, DocumentResource> = {}
    if (ml !== undefined) inferred[DEFAULT_MEDIA_LIBRARY_RESOURCE_NAME] = ml
    if (canvas !== undefined) inferred[DEFAULT_CANVAS_RESOURCE_NAME] = canvas
    return {...inferred, ...explicitResources}
  }, [ml, canvas, explicitResources])

  return <ResourcesContext.Provider value={resources}>{children}</ResourcesContext.Provider>
}

/**
 * When `inferMediaLibraryAndCanvas` is set, this component suspends until
 * inference resolves. The nearest Suspense boundary (e.g. from ResourceProvider)
 * shows its fallback during that window.

 * If a user explicitly names a 'media-library' or 'canvas' resource,
 * this component will use that resource instead of inferring it.
 */
export function OrganizationResourcesProvider({
  resources: explicitResources = {},
  inferMediaLibraryAndCanvas,
  children,
}: {
  resources?: Record<string, DocumentResource>
  inferMediaLibraryAndCanvas?: boolean
  children: ReactNode
}): ReactElement {
  if (!inferMediaLibraryAndCanvas) {
    return (
      <ResourcesContext.Provider value={explicitResources}>{children}</ResourcesContext.Provider>
    )
  }

  return (
    <InferredResourcesProvider explicitResources={explicitResources}>
      {children}
    </InferredResourcesProvider>
  )
}

function useMissingResource(
  promises: OrgResourcePromises | undefined,
  explicit: Record<string, DocumentResource>,
  name: OrgResource,
) {
  const pending = promises?.get(name)
  return pending && !explicit[name] ? use(pending) : undefined
}
