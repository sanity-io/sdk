import {type SanityClient} from '@sanity/client'
import {
  type MendozaEffectPair,
  type MendozaPatch,
  type TransactionLogEventWithEffects,
} from '@sanity/types'
import {catchError, defer, EMPTY, expand, map, type Observable, of} from 'rxjs'

/** Maximum number of raw transactions requested per page. */
export const TRANSACTIONS_PAGE_SIZE = 50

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
export type KnownDocumentHistoryEvent =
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

/**
 * History API events, including as-of-yet-unknown types.
 *
 * @internal
 */
export type RawDocumentHistoryEvent = KnownDocumentHistoryEvent | {type: string}

interface HistoryEventsApiResponse {
  events?: Record<string, RawDocumentHistoryEvent[] | undefined>
  nextCursor?: string
}

/** One raw transaction page, with pagination metadata before boundary deduplication. */
export interface TransactionPage {
  entries: TransactionLogEventWithEffects[]
  rawCount: number
  lastRawId?: string
}

function isMendozaNull(patch: MendozaPatch | undefined): boolean {
  return Array.isArray(patch) && patch[0] === 0 && patch[1] === null
}

/**
 * Classifies a Mendoza effect pair for a document within a transaction.
 *
 * @internal
 */
export function getEffectState(
  effect?: MendozaEffectPair,
): 'noop' | 'deleted' | 'modified' | 'created' {
  if (!effect) return 'noop'
  if (isMendozaNull(effect.apply)) return 'deleted'
  if (isMendozaNull(effect.revert)) return 'created'
  return 'modified'
}

function formatStreamError(errorValue: unknown): string {
  if (typeof errorValue === 'string' && errorValue) return errorValue
  if (typeof errorValue === 'object' && errorValue !== null) {
    const {description, message} = errorValue as {description?: unknown; message?: unknown}
    if (typeof description === 'string' && description) return description
    if (typeof message === 'string' && message) return message
  }
  return 'History transactions request failed.'
}

function parseTransactionRecord(value: unknown): TransactionLogEventWithEffects {
  if (typeof value !== 'object' || value === null) {
    throw new Error('Unexpected history transaction log entry.')
  }
  if ('error' in value) {
    throw new Error(formatStreamError((value as {error: unknown}).error))
  }
  return value as TransactionLogEventWithEffects
}

function parseTransactionsResponse(raw: unknown): TransactionLogEventWithEffects[] {
  if (raw === null || raw === undefined || raw === '') return []
  if (typeof raw === 'string') {
    const entries: TransactionLogEventWithEffects[] = []
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      entries.push(parseTransactionRecord(JSON.parse(trimmed)))
    }
    return entries
  }
  return [parseTransactionRecord(raw)]
}

/** Fetches one transaction page in either direction, preserving raw pagination metadata. */
export function fetchTransactionPage(
  client: SanityClient,
  {
    targetDocumentId,
    fromCursor,
    toTransaction,
    skipFrom,
    reverse = false,
  }: {
    targetDocumentId: string
    fromCursor?: string
    toTransaction?: string
    skipFrom: boolean
    reverse?: boolean
  },
): Observable<TransactionPage> {
  const query: Record<string, string> = {
    excludeContent: 'true',
    excludeMutations: 'true',
    includeIdentifiedDocumentsOnly: 'true',
    effectFormat: 'mendoza',
    limit: String(TRANSACTIONS_PAGE_SIZE),
    ...(reverse ? {reverse: 'true'} : {}),
    ...(fromCursor ? {fromTransaction: fromCursor} : {}),
    ...(toTransaction ? {toTransaction} : {}),
  }

  return client.observable
    .request<unknown>({
      url: client.getDataUrl('history', `transactions/${encodeURIComponent(targetDocumentId)}`),
      query,
      tag: 'history.transactions',
    })
    .pipe(
      map((response): TransactionPage => {
        const rawEntries = parseTransactionsResponse(response)
        const lastRawId = rawEntries.at(-1)?.id
        const entries =
          skipFrom && fromCursor
            ? rawEntries.filter((entry) => entry.id !== fromCursor)
            : rawEntries
        return {
          entries,
          rawCount: rawEntries.length,
          lastRawId,
        }
      }),
    )
}

/**
 * Progress for a bounded transaction load, including a cursor usable after completion or failure.
 *
 * @internal
 */
export interface TransactionLoadResult {
  /** Transactions accumulated in chronological order across successful pages in this load. */
  transactions: TransactionLogEventWithEffects[]
  /**
   * Last successful raw transaction-log ID, or the initial bound before any page succeeds.
   * Revision IDs identify their writing transaction and can also serve as these cursors.
   * Retained at the head so open windows can load later edits.
   */
  nextCursor?: string
  /** Whether this load reached the observed head or requested endpoint. */
  complete: boolean
  /** Request, parsing, or cursor-progress failure. Reaching the batch limit is not an error. */
  error?: unknown
}

interface TransactionBatch {
  result: TransactionLoadResult
  cursors: readonly string[]
}

function accumulateTransactionPage(
  previous: TransactionBatch,
  page: TransactionPage,
  toTransaction?: string,
): TransactionBatch {
  const {lastRawId} = page
  // A document revision ID is the ID of its writing transaction, even when supplied as an API bound.
  const complete =
    (lastRawId === toTransaction && toTransaction !== undefined) ||
    page.rawCount < TRANSACTIONS_PAGE_SIZE
  const stalled = !complete && (!lastRawId || previous.cursors.includes(lastRawId))
  return {
    result: {
      transactions: Array.from(
        new Map(
          [...previous.result.transactions, ...page.entries].map((tx) => [tx.id, tx]),
        ).values(),
      ),
      nextCursor: stalled ? previous.result.nextCursor : (lastRawId ?? previous.result.nextCursor),
      complete,
      ...(stalled ? {error: new Error('History transaction pagination did not advance.')} : {}),
    },
    cursors: lastRawId ? [...previous.cursors, lastRawId] : previous.cursors,
  }
}

/**
 * Fetches at most `maxPages` 50-item transaction pages, emitting accumulated progress after each page.
 * Failures emit the last successful progress with an error. Resume from `nextCursor` with
 * `skipFromCursor` to exclude the inclusive boundary. A batch limit leaves `complete` false
 * without an error; for open windows, completion means caught up to the observed head.
 *
 * @internal
 */
export function fetchDocumentTransactions(
  client: SanityClient,
  {
    targetDocumentId,
    fromTransaction,
    toTransaction,
    skipFromCursor = false,
    maxPages = 10,
  }: {
    targetDocumentId: string
    /** Inclusive transaction ID, also addressable by the revision ID of the copy it wrote. */
    fromTransaction?: string
    /** Inclusive transaction ID, also addressable by the revision ID of the copy it wrote. */
    toTransaction?: string
    skipFromCursor?: boolean
    /** Maximum number of transaction pages to fetch (default 10). */
    maxPages?: number
  },
): Observable<TransactionLoadResult> {
  if (!Number.isInteger(maxPages) || maxPages < 1) {
    throw new RangeError('maxPages must be a positive integer.')
  }
  const fetchNext = (previous: TransactionBatch, skipFrom: boolean) =>
    defer(() =>
      fetchTransactionPage(client, {
        targetDocumentId,
        fromCursor: previous.result.nextCursor,
        toTransaction,
        skipFrom,
      }),
    ).pipe(
      map((page) => accumulateTransactionPage(previous, page, toTransaction)),
      catchError((error: unknown) =>
        of({
          ...previous,
          result: {...previous.result, complete: false, error},
        }),
      ),
    )

  return fetchNext(
    {
      result: {transactions: [], nextCursor: fromTransaction, complete: false},
      cursors: fromTransaction ? [fromTransaction] : [],
    },
    skipFromCursor,
  ).pipe(
    expand((batch, index) => {
      if (index + 1 >= maxPages || batch.result.complete || batch.result.error !== undefined) {
        return EMPTY
      }
      return fetchNext(batch, true)
    }),
    map((batch) => batch.result),
  )
}

/**
 * Fetches one page of semantic lifecycle events for one or more `documentIds` from Content Lake.
 *
 * @internal
 */
export function fetchDocumentsHistoryEvents(
  client: SanityClient,
  {
    documentIds,
    limit,
    nextCursor,
  }: {
    documentIds: readonly string[]
    limit?: number
    nextCursor?: string
  },
): Observable<{eventsByDocument: Record<string, RawDocumentHistoryEvent[]>; nextCursor: string}> {
  const query: Record<string, string> = {
    ...(limit !== undefined ? {limit: String(limit)} : {}),
    ...(nextCursor ? {nextCursor} : {}),
  }
  const encodedIds = documentIds.map((id) => encodeURIComponent(id)).join(',')

  return client.observable
    .request<HistoryEventsApiResponse>({
      url: client.getDataUrl('history', `events/documents/${encodedIds}`),
      query,
      tag: 'history.events',
    })
    .pipe(
      map((response) => {
        const eventsByDocument: Record<string, RawDocumentHistoryEvent[]> = {}
        for (const [docId, events] of Object.entries(response.events ?? {})) {
          if (events) {
            eventsByDocument[docId] = events
          }
        }
        return {
          eventsByDocument,
          nextCursor: response.nextCursor ?? '',
        }
      }),
    )
}
