import {type DocumentResource, getClientState, type SanityInstance} from '@sanity/sdk'
import {firstValueFrom} from 'rxjs'

type ResourceName = 'media-library' | 'canvas'
type ResourcePromise = Promise<DocumentResource | undefined>

// React retries suspended renders from scratch. Keep the same promise across retries and
// share it with actions, including when multiple providers use the same instance.
const cache = new WeakMap<SanityInstance, Map<string, ResourcePromise>>()

async function discover(instance: SanityInstance, organizationId: string, name: ResourceName) {
  const client = await firstValueFrom(
    getClientState(instance, {apiVersion: 'v2026-07-09', scope: 'global'}).observable,
  )
  const endpoint = name === 'canvas' ? 'canvases' : 'media-libraries'
  const response = await client
    .request<{data: {id: string}[]}>({
      url: `/${endpoint}`,
      query: {organizationId},
      tag: `org-resources.${endpoint}`,
    })
    .catch(() => undefined)
  const id = response?.data?.[0]?.id
  if (!id) return undefined
  return name === 'canvas' ? {canvasId: id} : {mediaLibraryId: id}
}

/** Fetch just the requested resource, scoped to the current Dashboard organization. */
export function resolveOrgResource(
  instance: SanityInstance,
  organizationId: string,
  name: ResourceName,
): ResourcePromise {
  let resources = cache.get(instance)
  if (!resources) {
    resources = new Map()
    cache.set(instance, resources)
  }
  const key = `${organizationId}:${name}`
  let pending = resources.get(key)
  if (!pending) {
    pending = discover(instance, organizationId, name).catch((error: unknown) => {
      // eslint-disable-next-line no-console
      console.warn('[sanity/sdk] Failed to infer org resources:', error)
      return undefined
    })
    resources.set(key, pending)
  }
  return pending
}
