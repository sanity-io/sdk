import {type SanityClient} from '@sanity/client'
import {
  type CanvasResource,
  getClientState,
  type MediaLibraryResource,
  type SanityInstance,
} from '@sanity/sdk'
import {firstValueFrom} from 'rxjs'

const API_VERSION = 'v2026-07-09'

interface OrgResourcesApiItem {
  id: string
}

interface OrgResourcesApiResponse {
  data: OrgResourcesApiItem[]
}

interface OrgResources {
  mediaLibrary?: MediaLibraryResource
  canvas?: CanvasResource
}

/**
 * Gets the id of the first resource from a settled request result. The request
 * is already scoped to a single organization, so the first item is the one we want.
 */
function getFirstResourceId(
  result: PromiseSettledResult<OrgResourcesApiResponse | undefined>,
): string | undefined {
  if (result.status !== 'fulfilled') return undefined
  return result.value?.data?.[0]?.id
}

/**
 * Fetches the organization's resources from the selected endpoint.
 * Returns `undefined` without sending a request when discovery is disabled for that endpoint.
 */
function requestOrgResource(
  client: SanityClient,
  organizationId: string,
  endpoint: 'media-libraries' | 'canvases',
  enabled: boolean,
) {
  if (!enabled) return undefined
  return client.request<OrgResourcesApiResponse>({
    url: `/${endpoint}`,
    query: {organizationId},
    tag: `org-resources.${endpoint}`,
  })
}

/**
 * Fetches the requested resources for the given organization.
 * Both requests are scoped to `organizationId` so each response contains only
 * that org's resources. Each resource is fetched independently — a failure for
 * one does not prevent the other from resolving.
 */
export async function resolveOrgResources(
  instance: SanityInstance,
  organizationId: string,
  requested = {mediaLibrary: true, canvas: true},
): Promise<OrgResources> {
  const client = await firstValueFrom(
    getClientState(instance, {apiVersion: API_VERSION, scope: 'global'}).observable,
  )

  const [mediaLibrariesResult, canvasesResult] = await Promise.allSettled([
    requestOrgResource(client, organizationId, 'media-libraries', requested.mediaLibrary),
    requestOrgResource(client, organizationId, 'canvases', requested.canvas),
  ])

  const mediaLibraryId = getFirstResourceId(mediaLibrariesResult)
  const canvasId = getFirstResourceId(canvasesResult)

  return {
    mediaLibrary: mediaLibraryId ? {mediaLibraryId} : undefined,
    canvas: canvasId ? {canvasId} : undefined,
  }
}
