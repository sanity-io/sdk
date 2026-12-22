import {
  DocumentId,
  getVersionNameFromId,
  isDraftId,
  isPublishedId,
  isVersionId,
} from '@sanity/id-utils'

import {type DocumentVersion, type DocumentVersions} from './types'

/**
 * Builds one query that lists the version set of every given published ID. `sanity::versionOf`
 * takes a single ID (an array parameter returns no documents), so each ID gets its own subquery
 * and the result is an array aligned with `publishedIds`.
 */
export function createDocumentVersionsQuery(publishedIds: string[]): {
  query: string
  params: Record<string, string>
} {
  const subqueries = publishedIds.map(
    (_, index) => `*[sanity::versionOf($id${index})] | order(_id asc){_id, _updatedAt}`,
  )
  return {
    query: `[${subqueries.join(',')}]`,
    params: Object.fromEntries(publishedIds.map((id, index) => [`id${index}`, id])),
  }
}

/** Sorts one `sanity::versionOf` result into published, draft and release versions. */
export function toDocumentVersions(results: DocumentVersion[]): DocumentVersions {
  const value: DocumentVersions = {versions: []}
  for (const {_id, _updatedAt} of results) {
    const id = DocumentId(_id)
    if (isDraftId(id)) {
      value.draft = {_id, _updatedAt}
    } else if (isVersionId(id)) {
      value.versions.push({_id, _updatedAt, releaseName: getVersionNameFromId(id)})
    } else if (isPublishedId(id)) {
      value.published = {_id, _updatedAt}
    }
  }
  return value
}
