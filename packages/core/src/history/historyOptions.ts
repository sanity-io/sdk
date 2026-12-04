import {DocumentId, getDraftId, getPublishedId, getVersionId, isVersionId} from '@sanity/id-utils'

import {
  type DatasetHandle,
  type DocumentResource,
  isCanvasResource,
  isDatasetResource,
  isMediaLibraryResource,
} from '../config/sanityConfig'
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
 * - `'liveEdit'` — reads only the published document (`<id>`), used for `liveEdit` documents
 *   and live-edit resources such as Canvas or non-asset Media Library types.
 * - `'drafts'` — reads `<id>` and `drafts.<id>` in one request and presents a unified timeline,
 *   regardless of whether the caller passed `'drafts'`, `'published'`, `'raw'`, or omitted
 *   `perspective`.
 * - `'release'` — reads `versions.<release>.<id>`, `<id>`, and `drafts.<id>` in one request,
 *   merging the release version's timeline with published history when present and falling back
 *   to `'drafts'` otherwise.
 * - `'version'` — reads an explicit `versions.<scope>.<id>` document alone (release version or
 *   Content Variant) without assuming `<scope>` is a release name or falling back to base drafts.
 *
 * @internal
 */
export type DocumentHistoryMode = 'drafts' | 'liveEdit' | 'release' | 'version'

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
      mode: 'liveEdit',
      limit,
    }
  }

  const effectivePerspective = options.perspective ?? instance.config.perspective

  if (model.supportsReleases && isReleasePerspective(effectivePerspective)) {
    const {releaseName} = effectivePerspective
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

  // A standalone `versions.<scope>.<id>` without an explicit perspective (and without an
  // ambient release perspective) may be a release version or a Content Variant. Query it
  // in isolation instead of fabricating a releaseName or falling back to base drafts.
  if (
    options.perspective === undefined &&
    !isReleasePerspective(instance.config.perspective) &&
    isVersionId(docId)
  ) {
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

  return {
    resource,
    publishedId,
    draftId,
    targetDocumentIds: [publishedId, draftId],
    mode: 'drafts',
    limit,
  }
}

function normalizeHistoryPerspectiveKey(
  perspective: DocumentHistoryOptions['perspective'],
): DocumentHistoryOptions['perspective'] {
  if (perspective === undefined) return undefined
  return isReleasePerspective(perspective) ? perspective : 'drafts'
}

/**
 * Serializes a {@link DocumentResource} into a deterministic string key for cache keys.
 *
 * @internal
 */
export function getHistoryResourceKey(resource: DocumentResource): string {
  if (isDatasetResource(resource)) return `dataset:${resource.projectId}:${resource.dataset}`
  if (isMediaLibraryResource(resource)) return `media-library:${resource.mediaLibraryId}`
  if (isCanvasResource(resource)) return `canvas:${resource.canvasId}`
  return JSON.stringify(resource)
}

/**
 * Serializes {@link DocumentHistoryOptions} into a deterministic string key so React hooks can
 * memoize and defer option changes without bundling `historyStore` into unrelated entry points.
 *
 * @internal
 */
export function getDocumentHistoryOptionsKey(options: DocumentHistoryOptions): string {
  return JSON.stringify({
    documentId: options.documentId,
    documentType: options.documentType,
    projectId: options.projectId,
    dataset: options.dataset,
    resource: options.resource,
    perspective: normalizeHistoryPerspectiveKey(options.perspective),
    liveEdit: options.liveEdit,
    limit: options.limit,
  } satisfies DocumentHistoryOptions & Record<keyof DocumentHistoryOptions, unknown>)
}

/**
 * Reconstructs {@link DocumentHistoryOptions} from a key produced by
 * {@link getDocumentHistoryOptionsKey}.
 *
 * @internal
 */
export function parseDocumentHistoryOptionsKey(key: string): DocumentHistoryOptions {
  return JSON.parse(key) as DocumentHistoryOptions
}
