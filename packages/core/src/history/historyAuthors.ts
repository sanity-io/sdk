import {catchError, defer, map, type Observable, of} from 'rxjs'

import {type DocumentResource, isDatasetResource} from '../config/sanityConfig'
import {type SanityInstance} from '../store/createSanityInstance'
import {type SanityUser} from '../users/types'
import {users} from '../users/users'
import {type RawDocumentHistoryEvent} from './historyClient'
import {type DocumentHistoryAuthor} from './types'

/** Collects actors and publication contributors without assuming every event type is known. */
export function collectHistoryAuthorIds(events: readonly RawDocumentHistoryEvent[]): string[] {
  const ids = new Set<string>()
  for (const event of events) {
    if ('author' in event && event.author) ids.add(event.author)
    if ('contributors' in event) {
      for (const id of event.contributors ?? []) if (id) ids.add(id)
    }
  }
  return Array.from(ids)
}

function toAuthor(user: SanityUser, id: string): DocumentHistoryAuthor {
  return {
    id,
    ...(user.profile.displayName ? {name: user.profile.displayName} : {}),
    ...(user.profile.imageUrl ? {avatarUrl: user.profile.imageUrl} : {}),
  }
}

/** Resolves authors through the shared users cache; failures retain ID-only authors. */
export function resolveHistoryAuthors(
  instance: SanityInstance,
  resource: DocumentResource,
  ids: string[],
): Observable<Record<string, DocumentHistoryAuthor>> {
  const fallback = Object.fromEntries(ids.map((id) => [id, {id}]))
  if (!ids.length || !isDatasetResource(resource)) return of(fallback)

  return defer(() =>
    users.resolveState(instance, {projectId: resource.projectId, userIds: ids}),
  ).pipe(
    map((pages) => {
      const byId = new Map<string, SanityUser>()
      for (const user of pages.flatMap((page) => page.data)) {
        byId.set(user.sanityUserId, user)
        byId.set(user.profile.id, user)
      }
      return Object.fromEntries(
        ids.map((id) => {
          const user = byId.get(id)
          return [id, user ? toAuthor(user, id) : {id}]
        }),
      )
    }),
    catchError(() => of(fallback)),
  )
}
