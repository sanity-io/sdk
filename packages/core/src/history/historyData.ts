// Selects open edit cycles and merges raw history streams using an existing client.

import {type SanityClient} from '@sanity/client'
import {type TransactionLogEventWithEffects} from '@sanity/types'
import {catchError, map, type Observable, of} from 'rxjs'

import {
  fetchDocumentTransactions,
  type KnownDocumentHistoryEvent,
  type RawDocumentHistoryEvent,
} from './historyClient'
import {type ResolvedDocumentHistoryRequest} from './historyOptions'
import {mergeRawDocumentEvents} from './normalizeHistoryEvents'

/** Raw lifecycle streams accumulated across history pages. */
export type HistoryStreams = Record<string, RawDocumentHistoryEvent[]>

/** The current open edit cycle, replaced whenever the newest page is refreshed. */
export interface HistoryOpenEdits {
  transactions: Record<string, TransactionLogEventWithEffects[]>
  error?: unknown
}

/** Merges a fresh page into each copy's stream, retaining older loaded events. */
export function mergeHistoryStreams(
  primary: HistoryStreams,
  secondary: HistoryStreams,
): HistoryStreams {
  return Object.fromEntries(
    Array.from(new Set([...Object.keys(primary), ...Object.keys(secondary)])).map((id) => [
      id,
      mergeRawDocumentEvents(primary[id] ?? [], secondary[id] ?? []),
    ]),
  )
}

function openTarget(raw: HistoryStreams, request: ResolvedDocumentHistoryRequest) {
  if (request.mode === 'liveEdit') return undefined
  if (request.mode === 'version') return request.versionId
  if (request.mode === 'release' && request.versionId && raw[request.versionId]?.length) {
    return request.versionId
  }
  return request.draftId
}

function isOpenEvent(
  event: RawDocumentHistoryEvent | undefined,
): event is Extract<
  KnownDocumentHistoryEvent,
  {type: 'createDocumentVersion' | 'unpublishDocument'}
> {
  return Boolean(
    event &&
    (event.type === 'createDocumentVersion' || event.type === 'unpublishDocument') &&
    'versionRevisionId' in event &&
    'versionId' in event &&
    'timestamp' in event,
  )
}

/** Fetches edits only for an open draft/version; failure never hides lifecycle history. */
export function fetchHistoryOpenEdits(
  client: SanityClient,
  raw: HistoryStreams,
  request: ResolvedDocumentHistoryRequest,
): Observable<HistoryOpenEdits> {
  const target = openTarget(raw, request)
  const newest = target ? raw[target]?.[0] : undefined
  if (!target || !isOpenEvent(newest) || newest.versionId !== target) {
    return of({transactions: {}})
  }

  // A group deletion closes an older draft even if its own stream has no closing event.
  const deleted = raw[request.publishedId]?.some(
    (event) =>
      event.type === 'deleteDocumentGroup' &&
      'timestamp' in event &&
      Date.parse(event.timestamp) >= Date.parse(newest.timestamp),
  )
  if (deleted) return of({transactions: {}})

  return fetchDocumentTransactions(client, {
    targetDocumentId: target,
    fromTransaction: newest.versionRevisionId,
  }).pipe(
    map(({transactions, truncated}) => ({
      transactions: {[target]: transactions},
      ...(truncated
        ? {error: new Error('Open document edits exceeded the history transaction page limit.')}
        : {}),
    })),
    catchError((error: unknown) => of({transactions: {}, error})),
  )
}
