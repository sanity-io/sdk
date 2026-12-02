import {type SanityClient} from '@sanity/client'
import {map, type Observable} from 'rxjs'

import {type DocumentHistoryAuthor} from './types'

/**
 * API version used for Content Lake History API requests.
 *
 * @internal
 */
export const HISTORY_API_VERSION = 'v2025-05-06'

interface RawDocumentHistoryBaseEvent {
  author: string
  timestamp: string
  documentId: string
}

/**
 * Raw semantic event returned by `/events/documents/<ids>` before normalization to
 * {@link DocumentHistoryEvent}.
 *
 * @internal
 */
export type RawDocumentHistoryEvent =
  | (RawDocumentHistoryBaseEvent & {
      type: 'createLiveDocument'
      revisionId: string
    })
  | (RawDocumentHistoryBaseEvent & {
      type: 'updateLiveDocument'
      revisionId: string
    })
  | (RawDocumentHistoryBaseEvent & {
      type: 'deleteDocumentGroup'
    })
  | (RawDocumentHistoryBaseEvent & {
      type: 'createDocumentVersion'
      releaseId?: string
      versionId: string
      versionRevisionId: string
      revisionId?: string
    })
  | (RawDocumentHistoryBaseEvent & {
      type: 'deleteDocumentVersion'
      releaseId?: string
      versionId: string
      versionRevisionId: string
    })
  | (RawDocumentHistoryBaseEvent & {
      type: 'publishDocumentVersion'
      revisionId: string
      releaseId?: string
      versionId: string
      versionRevisionId?: string
      publishCause: 'document.publish' | 'release.publish' | 'release.schedule'
      contributors?: string[]
    })
  | (RawDocumentHistoryBaseEvent & {
      type: 'unpublishDocument'
      releaseId?: string
      versionId: string
      versionRevisionId: string
    })

interface HistoryEventsApiResponse {
  events?: Record<string, RawDocumentHistoryEvent[] | undefined>
  nextCursor?: string
}

interface RawHistoryUser {
  id?: string
  displayName?: string
  imageUrl?: string
}

/**
 * Fetches one page of semantic lifecycle events for one or more `variantIds` from Content Lake.
 *
 * @internal
 */
export function fetchDocumentsHistoryEvents(
  client: SanityClient,
  {
    variantIds,
    limit,
    nextCursor,
  }: {
    variantIds: readonly string[]
    limit?: number
    nextCursor?: string
  },
): Observable<{eventsByVariant: Record<string, RawDocumentHistoryEvent[]>; nextCursor: string}> {
  const query: Record<string, string> = {
    ...(limit !== undefined ? {limit: String(limit)} : {}),
    ...(nextCursor ? {nextCursor} : {}),
  }
  const encodedIds = variantIds.map((id) => encodeURIComponent(id)).join(',')

  return client.observable
    .request<HistoryEventsApiResponse>({
      url: client.getDataUrl('history', `events/documents/${encodedIds}`),
      query,
      tag: 'history.events',
    })
    .pipe(
      map((response) => {
        const eventsByVariant: Record<string, RawDocumentHistoryEvent[]> = {}
        for (const [variantId, events] of Object.entries(response.events ?? {})) {
          if (events) {
            eventsByVariant[variantId] = events
          }
        }
        return {
          eventsByVariant,
          nextCursor: response.nextCursor ?? '',
        }
      }),
    )
}

function toHistoryAuthor(raw: RawHistoryUser): DocumentHistoryAuthor | undefined {
  if (!raw.id) return undefined
  return {
    id: raw.id,
    ...(raw.displayName ? {name: raw.displayName} : {}),
    ...(raw.imageUrl ? {avatarUrl: raw.imageUrl} : {}),
  }
}

/**
 * Batch-fetches user profiles from `/users/<ids>` for a list of author IDs on a project client.
 *
 * @internal
 */
export function fetchHistoryUsers(
  client: SanityClient,
  userIds: readonly string[],
): Observable<DocumentHistoryAuthor[]> {
  const encodedIds = userIds.map((id) => encodeURIComponent(id)).join(',')
  return client.observable
    .request<RawHistoryUser | RawHistoryUser[] | null | undefined>({
      url: `/users/${encodedIds}`,
      tag: 'history.users',
    })
    .pipe(
      map((response) => {
        if (!response) return []
        const list = Array.isArray(response) ? response : [response]
        const authors: DocumentHistoryAuthor[] = []
        for (const entry of list) {
          const author = toHistoryAuthor(entry)
          if (author) authors.push(author)
        }
        return authors
      }),
    )
}
