import {type SanityClient} from '@sanity/client'
import {catchError, forkJoin, map, type Observable, of} from 'rxjs'

import {type DocumentResource, isDatasetResource} from '../config/sanityConfig'
import {type SanityInstance} from '../store/createSanityInstance'
import {fetchHistoryUsers} from './historyClient'
import {type DocumentHistoryAuthor} from './types'

const USER_BATCH_SIZE = 50

const authorCaches = new WeakMap<SanityInstance, Map<string, Map<string, DocumentHistoryAuthor>>>()

function getProjectAuthorCache(
  instance: SanityInstance,
  projectId: string,
): Map<string, DocumentHistoryAuthor> {
  let byProject = authorCaches.get(instance)
  if (!byProject) {
    byProject = new Map()
    authorCaches.set(instance, byProject)
  }
  let cache = byProject.get(projectId)
  if (!cache) {
    cache = new Map()
    byProject.set(projectId, cache)
  }
  return cache
}

function chunkIds(ids: readonly string[], size: number): string[][] {
  const chunks: string[][] = []
  for (let i = 0; i < ids.length; i += size) {
    chunks.push(ids.slice(i, i + size))
  }
  return chunks
}

function buildAuthorRecord(
  ids: readonly string[],
  cache: ReadonlyMap<string, DocumentHistoryAuthor>,
): Record<string, DocumentHistoryAuthor> {
  const result: Record<string, DocumentHistoryAuthor> = {}
  for (const id of ids) {
    result[id] = cache.get(id) ?? {id}
  }
  return result
}

/**
 * Resolves a set of author IDs into {@link DocumentHistoryAuthor} objects, reading from a
 * per-instance project cache and batch-fetching any uncached IDs via `/users/<ids>`.
 *
 * Lookup failures fall back gracefully to `{id}` so author resolution never fails history reads.
 *
 * @internal
 */
export function resolveHistoryAuthors(
  client: SanityClient,
  instance: SanityInstance,
  resource: DocumentResource,
  authorIds: Iterable<string>,
): Observable<Record<string, DocumentHistoryAuthor>> {
  const uniqueIds = Array.from(new Set(Array.from(authorIds).filter(Boolean)))
  if (uniqueIds.length === 0) {
    return of({})
  }

  if (!isDatasetResource(resource)) {
    const fallback: Record<string, DocumentHistoryAuthor> = {}
    for (const id of uniqueIds) {
      fallback[id] = {id}
    }
    return of(fallback)
  }

  const cache = getProjectAuthorCache(instance, resource.projectId)
  const uncached = uniqueIds.filter((id) => !cache.has(id))
  if (uncached.length === 0) {
    return of(buildAuthorRecord(uniqueIds, cache))
  }

  const chunks = chunkIds(uncached, USER_BATCH_SIZE)
  return forkJoin(
    chunks.map((chunk) =>
      fetchHistoryUsers(client, chunk).pipe(
        map((resolved) => {
          const found = new Set<string>()
          for (const author of resolved) {
            cache.set(author.id, author)
            found.add(author.id)
          }
          for (const id of chunk) {
            if (!found.has(id)) {
              cache.set(id, {id})
            }
          }
        }),
        catchError(() => of(undefined)),
      ),
    ),
  ).pipe(map(() => buildAuthorRecord(uniqueIds, cache)))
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
