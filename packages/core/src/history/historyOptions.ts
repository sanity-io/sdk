import {DocumentId, getDraftId, getPublishedId, getVersionId, isVersionId} from '@sanity/id-utils'

import {type DocumentResource} from '../config/sanityConfig'
import {getEffectiveDocumentModel} from '../document/resourceRules'
import {isReleasePerspective} from '../releases/utils/isReleasePerspective'
import {createResourceKey} from '../store/createActionBinder'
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
 * Resolved options for loading and identifying a single document's history timeline.
 *
 * @internal
 */
export interface ResolvedDocumentHistoryOptions extends DocumentHistoryOptions {
  resource: DocumentResource
  publishedId: string
  draftId: string
  versionId?: string
  targetDocumentIds: string[]
  mode: DocumentHistoryMode
  limit: number
}

/**
 * Resolves {@link DocumentHistoryOptions} into a timeline mode and the exact Content Lake
 * document IDs to request from `/history/events/documents/<ids>`, resolving resource and
 * perspective defaults from the instance when the options omit them.
 *
 * @internal
 */
export function resolveDocumentHistoryOptions(
  instance: SanityInstance,
  options: DocumentHistoryOptions,
): ResolvedDocumentHistoryOptions {
  const {resource} = createResourceKey(instance, options.resource)
  const perspective = options.perspective ?? instance.config.perspective ?? 'drafts'
  const docId = DocumentId(options.documentId)
  const publishedId = getPublishedId(docId)
  const draftId = getDraftId(docId)
  const limit = options.limit ?? DEFAULT_HISTORY_LIMIT
  const model = getEffectiveDocumentModel(resource, options.documentType)
  const document = {...options, resource, perspective}

  // Resource rules describe how documents are stored and take precedence over caller hints.
  if ((model.liveEdit ?? options.liveEdit) === true) {
    return {
      ...document,
      resource,
      publishedId,
      draftId,
      targetDocumentIds: [publishedId],
      mode: 'liveEdit',
      limit,
    }
  }

  if (model.supportsReleases && isReleasePerspective(perspective)) {
    const {releaseName} = perspective
    const versionId = getVersionId(docId, releaseName)
    return {
      ...document,
      resource,
      publishedId,
      draftId,
      versionId,
      targetDocumentIds: [versionId, publishedId, draftId],
      mode: 'release',
      limit,
    }
  }

  // A standalone `versions.<scope>.<id>` without an explicit perspective (and without an
  // resolved release perspective) may be a release version or a Content Variant. Query it
  // in isolation instead of fabricating a releaseName or falling back to base drafts.
  if (
    options.perspective === undefined &&
    !isReleasePerspective(perspective) &&
    isVersionId(docId)
  ) {
    return {
      ...document,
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
    ...document,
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
