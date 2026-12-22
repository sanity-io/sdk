import {type SanityClient} from '@sanity/client'
import {type TransactionLogEventWithEffects} from '@sanity/types'
import {catchError, defer, EMPTY, expand, map, type Observable, of} from 'rxjs'

import {
  fetchTransactionPage,
  getEffectState,
  type TransactionLoadResult,
  type TransactionPage,
  TRANSACTIONS_PAGE_SIZE,
} from './historyClient'
import {type HistoryEventRange} from './historyEventMeta'

/**
 * Progress for an inclusive, fixed transaction window.
 *
 * @internal
 */
export interface HistoryWindowLoadResult extends TransactionLoadResult {
  /** Exact document copy whose history is being loaded. */
  documentId: string
  /** Opening revision ID, also the writing transaction's ID; discovered from creation if unknown. */
  fromTransaction?: string
  /** Inclusive, fixed ending revision / transaction ID on this document copy. */
  toTransaction: string
  /** Available history ended before completeness could be proven.
   * Loading again will start from the bounds, not from a cursor.
   */
  exhausted: boolean
}

interface WindowBatch {
  result: HistoryWindowLoadResult
  cursors: readonly string[]
  more: boolean
}

interface WindowPage {
  entries: TransactionLogEventWithEffects[]
  opening?: string
  crossedDeletion: boolean
}

function discoverOpening(page: TransactionPage, documentId: string): WindowPage {
  const entries: TransactionLogEventWithEffects[] = []
  // Reverse pages are newest first.
  for (const transaction of page.entries) {
    const effect = getEffectState(transaction.effects[documentId])
    // A deletion belongs to a different lifecycle event; we've reached the end.
    if (effect === 'deleted') return {entries, crossedDeletion: true}
    entries.push(transaction)
    if (effect === 'created') {
      return {entries, opening: transaction.id, crossedDeletion: false}
    }
  }
  return {entries, crossedDeletion: false}
}

function mergeWindowTransactions(
  cached: TransactionLogEventWithEffects[],
  entries: TransactionLogEventWithEffects[],
  reverse: boolean,
): TransactionLogEventWithEffects[] {
  const ordered = reverse ? [...entries].reverse().concat(cached) : cached.concat(entries)
  return Array.from(new Map(ordered.map((transaction) => [transaction.id, transaction])).values())
}

function hasWindowEndpoints(
  transactions: TransactionLogEventWithEffects[],
  fromTransaction: string | undefined,
  toTransaction: string,
): boolean {
  // Lifecycle revision IDs identify the transactions that wrote this copy, matching transaction.id.
  // A closing event's versionRevisionId can identify the write before publication/discard itself.
  // See the revision-ID explanation in internal-guides/Document-History.md.
  return (
    Boolean(fromTransaction) &&
    transactions.some((transaction) => transaction.id === fromTransaction) &&
    transactions.some((transaction) => transaction.id === toTransaction)
  )
}

function isWindowExhausted(
  page: TransactionPage,
  discovered: WindowPage,
  range: HistoryEventRange,
) {
  return (
    page.rawCount < TRANSACTIONS_PAGE_SIZE ||
    discovered.crossedDeletion ||
    (range.fromTransaction
      ? page.entries.some((transaction) => transaction.id === range.toTransaction)
      : Boolean(discovered.opening))
  )
}

function windowPagination(previous: WindowBatch, page: TransactionPage, stopped: boolean) {
  const {lastRawId} = page
  if (stopped) {
    return {nextCursor: lastRawId ?? previous.result.nextCursor, cursors: [], more: false}
  }
  const stalled = !lastRawId || previous.cursors.includes(lastRawId)
  return {
    nextCursor: stalled ? previous.result.nextCursor : lastRawId,
    cursors: lastRawId ? [...previous.cursors, lastRawId] : previous.cursors,
    more: !stalled,
    error: stalled ? new Error('History window pagination did not advance.') : undefined,
  }
}

function accumulateWindowPage(
  previous: WindowBatch,
  page: TransactionPage,
  range: HistoryEventRange,
): WindowBatch {
  const reverse = !range.fromTransaction
  const discovered = reverse
    ? discoverOpening(page, range.documentId)
    : {entries: page.entries, opening: range.fromTransaction, crossedDeletion: false}
  const transactions = mergeWindowTransactions(
    previous.result.exhausted ? [] : previous.result.transactions,
    discovered.entries,
    reverse,
  )
  const fromTransaction = discovered.opening
  const complete = hasWindowEndpoints(transactions, fromTransaction, range.toTransaction)
  const exhausted = !complete && isWindowExhausted(page, discovered, range)
  const pagination = windowPagination(previous, page, complete || exhausted)
  return {
    result: {
      documentId: range.documentId,
      fromTransaction,
      toTransaction: range.toTransaction,
      transactions,
      nextCursor: pagination.nextCursor,
      complete,
      exhausted,
      error: pagination.error,
    },
    cursors: pagination.cursors,
    more: pagination.more,
  }
}

/** Rejects open ranges and invalid page budgets before starting a window load. */
export function validateHistoryWindow(range: HistoryEventRange, maxPages = 10): void {
  if (range.open) throw new Error('History window loading requires a closed range.')
  if (!Number.isInteger(maxPages) || maxPages < 1) {
    throw new RangeError('maxPages must be a positive integer.')
  }
}

/**
 * Loads a closed event's inclusive transaction window in bounded batches, emitting each page.
 * Known bounds paginate forward; an unknown opening is discovered backward from the fixed end.
 * Short pages without both endpoints remain incomplete, including history lost to retention.
 * Partial results and their cursor can be supplied on the next load to resume after failure or a cap.
 *
 * @internal
 */
export function fetchHistoryWindow(
  client: SanityClient,
  range: HistoryEventRange,
  previous?: HistoryWindowLoadResult,
  maxPages = 10,
): Observable<HistoryWindowLoadResult> {
  validateHistoryWindow(range, maxPages)
  const initial: HistoryWindowLoadResult = previous ?? {
    documentId: range.documentId,
    fromTransaction: range.fromTransaction,
    toTransaction: range.toTransaction,
    transactions: [],
    complete: false,
    exhausted: false,
  }
  // Revisit the original bounds after retention or an unavailable endpoint; that cursor cannot help.
  const resumable = initial.exhausted ? {...initial, nextCursor: undefined} : initial
  const reverse = !range.fromTransaction
  const cursor = resumable.nextCursor ?? (reverse ? range.toTransaction : range.fromTransaction)
  const cursors = resumable.exhausted
    ? []
    : resumable.transactions.map((transaction) => transaction.id)
  const fetchNext = (batch: WindowBatch): Observable<WindowBatch> => {
    const next = batch.result.nextCursor ?? cursor
    return defer(() =>
      fetchTransactionPage(client, {
        targetDocumentId: range.documentId,
        fromCursor: reverse ? undefined : next,
        toTransaction: reverse ? next : range.toTransaction,
        reverse,
        skipFrom: !reverse && batch.result.nextCursor !== undefined,
      }),
    ).pipe(
      map((page) => accumulateWindowPage(batch, page, range)),
      catchError((error: unknown) =>
        of({
          ...batch,
          result: {...batch.result, complete: false, error},
          more: false,
        }),
      ),
    )
  }
  return fetchNext({
    result: resumable,
    cursors: cursor ? [...cursors, cursor] : cursors,
    more: true,
  }).pipe(
    expand((batch, index) => (batch.more && index + 1 < maxPages ? fetchNext(batch) : EMPTY)),
    map((batch) => batch.result),
  )
}
