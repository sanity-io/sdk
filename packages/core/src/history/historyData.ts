// Selects open edit cycles and merges raw history streams using an existing client.

import {type SanityClient} from '@sanity/client'
import {type TransactionLogEventWithEffects} from '@sanity/types'
import {catchError, defer, EMPTY, expand, map, type Observable, of, startWith} from 'rxjs'

import {
  fetchDocumentTransactions,
  type KnownDocumentHistoryEvent,
  type RawDocumentHistoryEvent,
} from './historyClient'
import {type ResolvedDocumentHistoryOptions} from './historyOptions'
import {mergeRawDocumentEvents} from './normalizeHistoryEvents'

const MAX_OPEN_EDIT_PAGES_PER_LOAD = 10

/** Raw lifecycle streams accumulated across history pages. */
export type HistoryStreams = Record<string, RawDocumentHistoryEvent[]>

/** Cached transactions for the current open edit cycle. */
export interface HistoryOpenEdits {
  transactions: Record<string, TransactionLogEventWithEffects[]>
  /** Lifecycle opening revision ID; also the ID of the transaction that wrote this copy. */
  fromTransaction?: string
  /** Last successful raw transaction-log ID for this document copy and opening revision. */
  nextCursor?: string
  /** Whether the open cycle is caught up to the observed head. */
  complete: boolean
  /** Whether the last load stopped at its page budget with more transactions available. */
  batchLimitReached?: boolean
  error?: unknown
}

interface OpenEditsBatch {
  open: HistoryOpenEdits
  more: boolean
}

function hasCursorProgress(
  cached: TransactionLogEventWithEffects[],
  cursor: string | undefined,
  nextCursor: string | undefined,
): boolean {
  return Boolean(nextCursor) && nextCursor !== cursor && !cached.some((tx) => tx.id === nextCursor)
}

function fetchOpenEditsBatch(
  client: SanityClient,
  target: string,
  fromTransaction: string,
  previous: HistoryOpenEdits,
): Observable<OpenEditsBatch> {
  const cached = previous.transactions[target] ?? []
  const cursor = previous.nextCursor
  return defer(() =>
    fetchDocumentTransactions(client, {
      targetDocumentId: target,
      fromTransaction: cursor ?? fromTransaction,
      ...(cursor ? {skipFromCursor: true} : {}),
      maxPages: 1,
    }),
  ).pipe(
    map(({transactions, nextCursor, complete, error}): OpenEditsBatch => {
      const stalled =
        !complete && error === undefined && !hasCursorProgress(cached, cursor, nextCursor)
      const failure =
        error ?? (stalled ? new Error('Open document edit pagination did not advance.') : undefined)
      return {
        open: {
          fromTransaction,
          transactions: {
            [target]: Array.from(
              new Map([...cached, ...transactions].map((tx) => [tx.id, tx])).values(),
            ),
          },
          nextCursor: failure !== undefined ? cursor : nextCursor,
          complete,
          ...(failure !== undefined ? {error: failure} : {}),
        },
        more: !complete && failure === undefined,
      }
    }),
    catchError((error: unknown) =>
      of({open: {...previous, fromTransaction, complete: false, error}, more: false}),
    ),
  )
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

function openTarget(raw: HistoryStreams, resolvedOptions: ResolvedDocumentHistoryOptions) {
  if (resolvedOptions.mode === 'liveEdit') return undefined
  if (resolvedOptions.mode === 'version') return resolvedOptions.versionId
  if (
    resolvedOptions.mode === 'release' &&
    resolvedOptions.versionId &&
    raw[resolvedOptions.versionId]?.length
  ) {
    return resolvedOptions.versionId
  }
  return resolvedOptions.draftId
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

/**
 * Fetches new transactions for an open draft/version, retaining cached edits on failure.
 * Emits each page, fetching at most ten pages per load. Later loads resume from the cached cursor.
 * Reaching the page budget leaves more to load, independently of request failures.
 */
export function fetchHistoryOpenEdits(
  client: SanityClient,
  raw: HistoryStreams,
  resolvedOptions: ResolvedDocumentHistoryOptions,
  previous: HistoryOpenEdits,
): Observable<HistoryOpenEdits> {
  const target = openTarget(raw, resolvedOptions)
  const newest = target ? raw[target]?.[0] : undefined
  if (!target || !isOpenEvent(newest) || newest.versionId !== target) {
    return of({transactions: {}, complete: true})
  }

  // A group deletion closes an older draft even if its own stream has no closing event.
  const deleted = raw[resolvedOptions.publishedId]?.some(
    (event) =>
      event.type === 'deleteDocumentGroup' &&
      'timestamp' in event &&
      Date.parse(event.timestamp) >= Date.parse(newest.timestamp),
  )
  if (deleted) return of({transactions: {}, complete: true})

  const cached =
    previous.fromTransaction === newest.versionRevisionId
      ? {...previous, batchLimitReached: false}
      : {transactions: {}, complete: false}
  const progress = fetchOpenEditsBatch(client, target, newest.versionRevisionId, cached).pipe(
    expand((batch, index) =>
      batch.more && index + 1 < MAX_OPEN_EDIT_PAGES_PER_LOAD
        ? fetchOpenEditsBatch(client, target, newest.versionRevisionId, batch.open)
        : EMPTY,
    ),
    map((batch, index) => ({
      ...batch.open,
      batchLimitReached: batch.more && index + 1 >= MAX_OPEN_EDIT_PAGES_PER_LOAD,
    })),
  )
  // A continuation is actively loading again, so the previous cap no longer warrants a warning.
  return previous.batchLimitReached ? progress.pipe(startWith(cached)) : progress
}
