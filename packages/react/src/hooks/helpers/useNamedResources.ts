import {type DocumentResource, getDashboardOrganizationId, type SanityInstance} from '@sanity/sdk'
import {use, useCallback, useContext, useEffect, useMemo, useState} from 'react'

import {InferenceContext, ResourcesContext} from '../../context/ResourcesContext'
import {resolveOrgResource} from '../../utils/resolveOrgResources'
import {
  pendingOrganization,
  useOptionalOrganizationId,
  useOrganizationSnapshot,
} from '../dashboard/useOrganizationId'

type Resources = Record<string, DocumentResource>
type Handle = {resourceName?: string; resource?: DocumentResource}
type Handles = Handle | Handle[]

function missingNames(resources: Resources, handles: Handles) {
  const names = new Set<'canvas' | 'media-library'>()
  for (const {resourceName, resource} of Array.isArray(handles) ? handles : [handles]) {
    if (
      !resource &&
      (resourceName === 'canvas' || resourceName === 'media-library') &&
      !Object.hasOwn(resources, resourceName)
    ) {
      names.add(resourceName)
    }
  }
  return names
}

/** Suspend the requesting hook, leaving validation of unknown names to normalizeResourceOptions. */
export function useNamedResources(handles: Handles): Resources {
  const resources = useContext(ResourcesContext)
  const instance = useContext(InferenceContext)
  const names = instance && missingNames(resources, handles)
  const orgId = useOptionalOrganizationId(names?.size ? instance : undefined)
  const canvas =
    instance && orgId && names?.has('canvas')
      ? resolveOrgResource(instance, orgId, 'canvas')
      : undefined
  const library =
    instance && orgId && names?.has('media-library')
      ? resolveOrgResource(instance, orgId, 'media-library')
      : undefined
  const canvasResource = canvas && use(canvas)
  const mediaLibrary = library && use(library)
  return useMemo(() => {
    if (!canvasResource && !mediaLibrary) return resources
    return {
      ...resources,
      ...(canvasResource && {canvas: canvasResource}),
      ...(mediaLibrary && {'media-library': mediaLibrary}),
    }
  }, [resources, canvasResource, mediaLibrary])
}

/** Read a single resource without suspending. Undefined means pending, null means unavailable. */
export function useNamedResourceSnapshot(handle: Handle): Resources | null | undefined {
  const resources = useContext(ResourcesContext)
  const instance = useContext(InferenceContext)
  const name = instance && missingNames(resources, handle).values().next().value
  const orgId = useOrganizationSnapshot(name ? instance : undefined)
  const request = instance && name && orgId ? resolveOrgResource(instance, orgId, name) : undefined
  const [result, setResult] = useState<{
    request: NonNullable<typeof request>
    resource?: DocumentResource
  }>()
  useEffect(() => {
    if (!request) return
    let active = true
    void request.then((resource) => {
      if (active) setResult({request, resource})
    })
    return () => {
      active = false
    }
  }, [request])
  if (!name) return resources
  if (orgId === null) return null
  if (!result || result.request !== request) return undefined
  return result.resource ? {...resources, [name]: result.resource} : null
}

async function loadResources(
  instance: SanityInstance,
  resources: Resources,
  names: ReturnType<typeof missingNames>,
) {
  const pending = pendingOrganization(instance)
  if (pending) await pending
  const orgId = getDashboardOrganizationId(instance).getCurrent()
  if (!orgId) return resources
  const resolved = {...resources}
  await Promise.all(
    Array.from(names, async (name) => {
      const resource = await resolveOrgResource(instance, orgId, name)
      if (resource) resolved[name] = resource
    }),
  )
  return resolved
}

/** Actions receive handles after render. Only defer their synchronous validation and
 * optimistic updates when a named resource actually needs discovery. */
export function useRunWithResources(): <T>(
  handles: Handles,
  run: (resources: Resources) => Promise<T>,
) => Promise<T> {
  const resources = useContext(ResourcesContext)
  const instance = useContext(InferenceContext)
  return useCallback(
    <T>(handles: Handles, run: (resources: Resources) => Promise<T>) => {
      if (instance) {
        const names = missingNames(resources, handles)
        if (names.size) return loadResources(instance, resources, names).then(run)
      }
      return run(resources)
    },
    [instance, resources],
  )
}
