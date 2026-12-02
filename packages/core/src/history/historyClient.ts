import {type SanityClient} from '@sanity/client'
import {
  type MendozaEffectPair,
  type MendozaPatch,
  type TransactionLogEventWithEffects,
} from '@sanity/types'
import {EMPTY, expand, map, type Observable, reduce} from 'rxjs'

/**
 * API version used for Content Lake History API requests.
 *
 * @internal
 */
export const HISTORY_API_VERSION = 'v2025-05-06'

const TRANSACTIONS_PAGE_SIZE = 50
const MAX_REVERSE_PAGES = 10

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

interface TransactionPage {
  entries: TransactionLogEventWithEffects[]
  rawCount: number
  lastRawId?: string
  fromCursor?: string
}

interface ReverseTransactionPage {
  entries: TransactionLogEventWithEffects[]
  rawCount: number
  oldestId?: string
  cursor: string
  pageIndex: number
  reachedBoundary: boolean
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

function fetchTransactionPage(
  client: SanityClient,
  {
    targetDocumentId,
    fromCursor,
    toTransaction,
    skipFrom,
  }: {
    targetDocumentId: string
    fromCursor?: string
    toTransaction?: string
    skipFrom: boolean
  },
): Observable<TransactionPage> {
  const query: Record<string, string> = {
    excludeContent: 'true',
    excludeMutations: 'true',
    includeIdentifiedDocumentsOnly: 'true',
    effectFormat: 'mendoza',
    limit: String(TRANSACTIONS_PAGE_SIZE),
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
          fromCursor,
        }
      }),
    )
}

/**
 * Fetches forward-paginated Mendoza-effect transaction logs for a single document from Content Lake
 * `/history/transactions/<id>`, stitching 50-item NDJSON pages into a single chronological list.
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
  }: {
    targetDocumentId: string
    fromTransaction?: string
    toTransaction?: string
    skipFromCursor?: boolean
  },
): Observable<TransactionLogEventWithEffects[]> {
  return fetchTransactionPage(client, {
    targetDocumentId,
    fromCursor: fromTransaction,
    toTransaction,
    skipFrom: skipFromCursor,
  }).pipe(
    expand((page) => {
      if (
        page.rawCount < TRANSACTIONS_PAGE_SIZE ||
        !page.lastRawId ||
        page.lastRawId === page.fromCursor ||
        (toTransaction && page.lastRawId === toTransaction)
      ) {
        return EMPTY
      }
      return fetchTransactionPage(client, {
        targetDocumentId,
        fromCursor: page.lastRawId,
        toTransaction,
        skipFrom: true,
      })
    }),
    reduce(
      (all, page) => (page.entries.length > 0 ? all.concat(page.entries) : all),
      [] as TransactionLogEventWithEffects[],
    ),
  )
}

function sliceReverseLifecycleEntries(
  rawEntries: readonly TransactionLogEventWithEffects[],
  targetDocumentId: string,
  pageIndex: number,
): {entries: TransactionLogEventWithEffects[]; reachedBoundary: boolean} {
  const entries: TransactionLogEventWithEffects[] = []
  for (let i = 0; i < rawEntries.length; i++) {
    const entry = rawEntries[i]!
    const state = getEffectState(entry.effects?.[targetDocumentId])
    if (state === 'deleted' && (pageIndex > 0 || i > 0)) {
      return {entries, reachedBoundary: true}
    }
    entries.push(entry)
    if (state === 'created') {
      return {entries, reachedBoundary: true}
    }
  }
  return {entries, reachedBoundary: false}
}

function fetchReverseTransactionPage(
  client: SanityClient,
  {
    targetDocumentId,
    cursor,
    pageIndex,
  }: {
    targetDocumentId: string
    cursor: string
    pageIndex: number
  },
): Observable<ReverseTransactionPage> {
  const query: Record<string, string> = {
    excludeContent: 'true',
    excludeMutations: 'true',
    includeIdentifiedDocumentsOnly: 'true',
    effectFormat: 'mendoza',
    reverse: 'true',
    limit: String(TRANSACTIONS_PAGE_SIZE),
    toTransaction: cursor,
    toInclusive: pageIndex === 0 ? 'true' : 'false',
  }

  return client.observable
    .request<unknown>({
      url: client.getDataUrl('history', `transactions/${encodeURIComponent(targetDocumentId)}`),
      query,
      tag: 'history.transactions',
    })
    .pipe(
      map((response): ReverseTransactionPage => {
        const rawEntries = parseTransactionsResponse(response)
        const oldestId = rawEntries.at(-1)?.id
        const {entries, reachedBoundary} = sliceReverseLifecycleEntries(
          rawEntries,
          targetDocumentId,
          pageIndex,
        )
        return {
          entries,
          rawCount: rawEntries.length,
          oldestId,
          cursor,
          pageIndex,
          reachedBoundary,
        }
      }),
    )
}

function shouldContinueReverseScan(page: ReverseTransactionPage): boolean {
  return (
    !page.reachedBoundary &&
    page.rawCount >= TRANSACTIONS_PAGE_SIZE &&
    page.pageIndex + 1 < MAX_REVERSE_PAGES &&
    Boolean(page.oldestId) &&
    page.oldestId !== page.cursor
  )
}

/**
 * Scans backwards from `toTransaction` in 50-item pages (up to 10 pages) until the lifecycle's
 * `'created'` transaction or a prior lifecycle's `'deleted'` boundary is reached, returning the
 * collected transactions in chronological order.
 *
 * @internal
 */
export function fetchLifecycleTransactionsReverse(
  client: SanityClient,
  {
    targetDocumentId,
    toTransaction,
  }: {
    targetDocumentId: string
    toTransaction: string
  },
): Observable<TransactionLogEventWithEffects[]> {
  return fetchReverseTransactionPage(client, {
    targetDocumentId,
    cursor: toTransaction,
    pageIndex: 0,
  }).pipe(
    expand((page) => {
      if (!shouldContinueReverseScan(page)) return EMPTY
      return fetchReverseTransactionPage(client, {
        targetDocumentId,
        cursor: page.oldestId!,
        pageIndex: page.pageIndex + 1,
      })
    }),
    reduce(
      (all, page) => (page.entries.length > 0 ? all.concat(page.entries) : all),
      [] as TransactionLogEventWithEffects[],
    ),
    map((newestFirst) => newestFirst.reverse()),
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
