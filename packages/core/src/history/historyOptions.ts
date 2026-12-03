import {DocumentId, getDraftId, getPublishedId, getVersionId, isVersionId} from '@sanity/id-utils'

import {type DatasetHandle, type DocumentResource} from '../config/sanityConfig'
import {getEffectiveDocumentModel} from '../document/resourceRules'
import {isReleasePerspective} from '../releases/utils/isReleasePerspective'
import {type SanityInstance} from '../store/createSanityInstance'
import {type DocumentHistoryOptions} from './types'

/**
 * Default page size for the History Events API.
 *
 * @internal
 */
export const DEFAULT_HISTORY_LIMIT = 100

/**
 * Resolved timeline mode for a document history query.
 *
 * - `'published'` — reads only the published document (`<id>`), used for `perspective: 'published'`
 *   or `liveEdit` documents.
 * - `'drafts'` — reads `<id>` and `drafts.<id>` in one request and presents a unified timeline.
 * - `'release'` — reads `versions.<release>.<id>`, `<id>`, and `drafts.<id>` in one request,
 *   showing the release version's timeline when present and falling back to `'drafts'` otherwise.
 * - `'version'` — reads an explicit `versions.<scope>.<id>` document alone (release version or
 *   Content Variant) without assuming `<scope>` is a release name or falling back to base drafts.
 *
 * @internal
 */
export type DocumentHistoryMode = 'drafts' | 'published' | 'release' | 'version'

/**
 * Normalized request parameters for reading a single document's history timeline.
 *
 * @internal
 */
export interface ResolvedDocumentHistoryRequest {
  resource: DocumentResource
  publishedId: string
  draftId: string
  versionId?: string
  releaseName?: string
  targetDocumentIds: string[]
  mode: DocumentHistoryMode
  limit: number
}

/**
 * Resolves the effective {@link DocumentResource} for a history read from explicit options
 * (`resource` or `projectId`/`dataset`) or the `SanityInstance` config.
 *
 * @internal
 */
export function resolveHistoryResource(
  instance: SanityInstance,
  options?: DatasetHandle,
): DocumentResource {
  if (options?.resource) return options.resource
  if (options?.projectId && options?.dataset) {
    return {projectId: options.projectId, dataset: options.dataset}
  }
  if (instance.config.resource) return instance.config.resource
  if (instance.config.projectId && instance.config.dataset) {
    return {projectId: instance.config.projectId, dataset: instance.config.dataset}
  }
  throw new Error('This API requires a project ID and dataset configured.')
}

function resolveRequestForPerspective(
  perspective: DocumentHistoryOptions['perspective'],
  {
    resource,
    docId,
    publishedId,
    draftId,
    supportsReleases,
    limit,
  }: {
    resource: DocumentResource
    docId: ReturnType<typeof DocumentId>
    publishedId: string
    draftId: string
    supportsReleases: boolean
    limit: number
  },
): ResolvedDocumentHistoryRequest {
  if (supportsReleases && isReleasePerspective(perspective)) {
    const {releaseName} = perspective
    const versionId = getVersionId(docId, releaseName)
    return {
      resource,
      publishedId,
      draftId,
      versionId,
      releaseName,
      targetDocumentIds: [versionId, publishedId, draftId],
      mode: 'release',
      limit,
    }
  }

  if (perspective === 'published') {
    return {
      resource,
      publishedId,
      draftId,
      targetDocumentIds: [publishedId],
      mode: 'published',
      limit,
    }
  }

  return {
    resource,
    publishedId,
    draftId,
    targetDocumentIds: [publishedId, draftId],
    mode: 'drafts',
    limit,
  }
}

/**
 * Resolves {@link DocumentHistoryOptions} into its resource, timeline mode, and the exact
 * Content Lake document IDs to request from `/history/events/documents/<ids>`.
 *
 * @internal
 */
export function resolveDocumentHistoryRequest(
  instance: SanityInstance,
  options: DocumentHistoryOptions,
): ResolvedDocumentHistoryRequest {
  const resource = resolveHistoryResource(instance, options)
  const docId = DocumentId(options.documentId)
  const publishedId = getPublishedId(docId)
  const draftId = getDraftId(docId)
  const limit = options.limit ?? DEFAULT_HISTORY_LIMIT
  const model = getEffectiveDocumentModel(resource, options.documentType)

  if ((model.liveEdit ?? options.liveEdit) === true) {
    return {
      resource,
      publishedId,
      draftId,
      targetDocumentIds: [publishedId],
      mode: 'published',
      limit,
    }
  }

  const base = {
    resource,
    docId,
    publishedId,
    draftId,
    supportsReleases: model.supportsReleases,
    limit,
  }

  if (options.perspective !== undefined) {
    return resolveRequestForPerspective(options.perspective, base)
  }

  // A standalone `versions.<scope>.<id>` without an explicit perspective may be a
  // release version or a Content Variant (draft, published, or release). Query it
  // in isolation instead of fabricating a releaseName or falling back to base drafts.
  if (isVersionId(docId)) {
    return {
      resource,
      publishedId,
      draftId,
      versionId: docId,
      targetDocumentIds: [docId],
      mode: 'version',
      limit,
    }
  }

  return resolveRequestForPerspective(instance.config.perspective, base)
}
