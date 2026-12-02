import {
  DocumentId,
  getDraftId,
  getPublishedId,
  getVersionId,
  getVersionNameFromId,
  isVersionId,
} from '@sanity/id-utils'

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
 *
 * @internal
 */
export type DocumentHistoryMode = 'drafts' | 'published' | 'release'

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
  variantIds: string[]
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

function resolveReleaseName(
  docId: ReturnType<typeof DocumentId>,
  perspective: DocumentHistoryOptions['perspective'],
  supportsReleases: boolean,
): string | undefined {
  if (isVersionId(docId)) {
    return getVersionNameFromId(docId)
  }
  if (supportsReleases && isReleasePerspective(perspective)) {
    return perspective.releaseName
  }
  return undefined
}

/**
 * Resolves {@link DocumentHistoryOptions} into its resource, timeline mode, and the exact
 * Content Lake variant IDs to request from `/history/events/documents/<ids>`.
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
  const effectivePerspective = options.perspective ?? instance.config.perspective
  const model = getEffectiveDocumentModel(resource, options.documentType)

  if ((model.liveEdit ?? options.liveEdit) === true) {
    return {
      resource,
      publishedId,
      draftId,
      variantIds: [publishedId],
      mode: 'published',
      limit,
    }
  }

  const releaseName = resolveReleaseName(docId, effectivePerspective, model.supportsReleases)
  if (releaseName) {
    const versionId = getVersionId(docId, releaseName)
    return {
      resource,
      publishedId,
      draftId,
      versionId,
      releaseName,
      variantIds: [versionId, publishedId, draftId],
      mode: 'release',
      limit,
    }
  }

  if (effectivePerspective === 'published') {
    return {
      resource,
      publishedId,
      draftId,
      variantIds: [publishedId],
      mode: 'published',
      limit,
    }
  }

  return {
    resource,
    publishedId,
    draftId,
    variantIds: [publishedId, draftId],
    mode: 'drafts',
    limit,
  }
}
