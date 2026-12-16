import {DocumentId, getDraftId, getPublishedId, getVersionId, isVersionId} from '@sanity/id-utils'

import {type DocumentHandle, type DocumentResource} from '../config/sanityConfig'
import {isReleasePerspective} from '../releases/utils/isReleasePerspective'
import {getEffectiveDocumentModel} from './resourceRules'

/**
 * Resolves a document handle (and optional resource) to the exact Content Lake
 * target document ID (`<id>`, `drafts.<id>`, or `versions.<scope>.<id>`).
 *
 * Distinct from {@link getEffectiveDocumentId}, which resolves the canonical key
 * a document's state is stored under and collapses a draft onto its published ID.
 * Use this helper whenever the exact stored document ID matters—such as presence
 * locations (which must match Studio's exact document ID).
 *
 * When a `resource` is supplied, resource-specific editing rules from
 * {@link getEffectiveDocumentModel} are applied (for example, Canvas forces
 * `liveEdit` and disables release perspectives, and Media Library uses drafts
 * only for `sanity.asset`).
 *
 * When `handle.perspective` is omitted and `handle.documentId` is already a
 * `versions.*` ID (a release version or a Content Variant), it is preserved as-is
 * rather than collapsed to `drafts.<id>`.
 *
 * @internal
 */
export function getTargetDocumentId(
  handle: Pick<DocumentHandle, 'documentId' | 'liveEdit' | 'perspective'> &
    Partial<Pick<DocumentHandle, 'documentType'>>,
  resource?: DocumentResource,
): string {
  const docId = DocumentId(handle.documentId)
  const model = getEffectiveDocumentModel(resource, handle.documentType)

  if ((model.liveEdit ?? handle.liveEdit) === true) {
    return getPublishedId(docId)
  }

  if (model.supportsReleases && isReleasePerspective(handle.perspective)) {
    return getVersionId(docId, handle.perspective.releaseName)
  }

  if (handle.perspective === 'published') {
    return getPublishedId(docId)
  }

  if (handle.perspective === undefined && model.supportsReleases && isVersionId(docId)) {
    return docId
  }

  return getDraftId(docId)
}
