import {catchError, defer, map, type Observable, of} from 'rxjs'

import {type DocumentResource, isDatasetResource} from '../config/sanityConfig'
import {type SanityInstance} from '../store/createSanityInstance'
import {type SanityUser} from '../users/types'
import {users} from '../users/users'
import {type DocumentHistoryAuthor} from './types'

function buildFallbackAuthors(ids: readonly string[]): Record<string, DocumentHistoryAuthor> {
  const result: Record<string, DocumentHistoryAuthor> = {}
  for (const id of ids) {
    result[id] = {id}
  }
  return result
}

function toHistoryAuthor(user: SanityUser, id: string): DocumentHistoryAuthor {
  return {
    id,
    ...(user.profile.displayName ? {name: user.profile.displayName} : {}),
    ...(user.profile.imageUrl ? {avatarUrl: user.profile.imageUrl} : {}),
  }
}

function buildAuthorRecord(
  ids: readonly string[],
  resolved: readonly SanityUser[],
): Record<string, DocumentHistoryAuthor> {
  const byId = new Map<string, SanityUser>()
  for (const user of resolved) {
    byId.set(user.profile.id, user)
    if (!byId.has(user.sanityUserId)) {
      byId.set(user.sanityUserId, user)
    }
  }

  const result: Record<string, DocumentHistoryAuthor> = {}
  for (const id of ids) {
    const user = byId.get(id)
    result[id] = user ? toHistoryAuthor(user, id) : {id}
  }
  return result
}

/**
 * Resolves a set of author IDs into {@link DocumentHistoryAuthor} objects through the shared
 * {@link users} fetcher cache.
 *
 * Lookup failures fall back gracefully to `{id}` so author resolution never fails history reads.
 *
 * @internal
 */
export function resolveHistoryAuthors(
  instance: SanityInstance,
  resource: DocumentResource,
  authorIds: Iterable<string>,
): Observable<Record<string, DocumentHistoryAuthor>> {
  const uniqueIds = Array.from(new Set(Array.from(authorIds).filter(Boolean)))
  if (uniqueIds.length === 0) {
    return of({})
  }

  if (!isDatasetResource(resource)) {
    return of(buildFallbackAuthors(uniqueIds))
  }

  return defer(() =>
    users.resolveState(instance, {projectId: resource.projectId, userIds: uniqueIds}),
  ).pipe(
    map((pages) => buildAuthorRecord(uniqueIds, pages[0]?.data ?? [])),
    catchError(() => of(buildFallbackAuthors(uniqueIds))),
  )
}

/**
 * Looks up a resolved {@link DocumentHistoryAuthor} for `authorId`, falling back to `{id}`.
 *
 * @internal
 */
export function toResolvedAuthor(
  authorId: string,
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
): DocumentHistoryAuthor {
  return authors[authorId] ?? {id: authorId}
}
