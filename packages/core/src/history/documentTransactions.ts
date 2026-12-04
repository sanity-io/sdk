import {type TransactionLogEventWithEffects} from '@sanity/types'
import {first, map, type Observable, switchMap} from 'rxjs'

import {getClientState} from '../client/clientStore'
import {type DocumentResource} from '../config/sanityConfig'
import {type SanityInstance} from '../store/createSanityInstance'
import {defineFetcher} from '../store/fetcherStore'
import {resolveHistoryAuthors} from './historyAuthors'
import {
  fetchDocumentTransactions,
  fetchLifecycleTransactionsReverse,
  HISTORY_API_VERSION,
} from './historyClient'
import {getHistoryResourceKey} from './historyOptions'
import {type DocumentHistoryAuthor} from './types'

const IMMUTABLE_GC_TIME = 300_000

/**
 * Options for reading a transaction range (closed or open) on a target document.
 *
 * @internal
 */
export interface HistoryTransactionRangeOptions {
  resource: DocumentResource
  targetDocumentId: string
  fromTransaction?: string
  toTransaction?: string
}

/**
 * Fetched Mendoza transactions paired with resolved author profiles for every actor in the range.
 *
 * @internal
 */
export interface HistoryTransactionRangePayload {
  transactions: TransactionLogEventWithEffects[]
  authors: Record<string, DocumentHistoryAuthor>
}

function getRangeKey(options: HistoryTransactionRangeOptions): string {
  return JSON.stringify([
    getHistoryResourceKey(options.resource),
    options.targetDocumentId,
    options.fromTransaction ?? '',
    options.toTransaction ?? '',
  ])
}

function fetchRangeWithAuthors(
  instance: SanityInstance,
  options: HistoryTransactionRangeOptions,
): Observable<HistoryTransactionRangePayload> {
  return getClientState(instance, {
    apiVersion: HISTORY_API_VERSION,
    resource: options.resource,
  }).observable.pipe(
    first(),
    switchMap((client) => {
      const transactions$ =
        !options.fromTransaction && options.toTransaction
          ? fetchLifecycleTransactionsReverse(client, {
              targetDocumentId: options.targetDocumentId,
              toTransaction: options.toTransaction,
            })
          : fetchDocumentTransactions(client, {
              targetDocumentId: options.targetDocumentId,
              fromTransaction: options.fromTransaction,
              toTransaction: options.toTransaction,
            })

      return transactions$.pipe(
        switchMap((transactions) => {
          const authorIds = transactions.map((tx) => tx.author).filter(Boolean)
          return resolveHistoryAuthors(instance, options.resource, authorIds).pipe(
            map((authors) => ({transactions, authors})),
          )
        }),
      )
    }),
  )
}

/**
 * Shared immutable fetcher for closed Mendoza transaction ranges (`staleTime: Infinity`).
 *
 * @internal
 */
export const closedHistoryTransactions = defineFetcher<
  [options: HistoryTransactionRangeOptions],
  HistoryTransactionRangePayload
>({
  name: 'document-history-closed-transactions',
  staleTime: Infinity,
  gcTime: IMMUTABLE_GC_TIME,
  refetchOnWindowFocus: false,
  getKey: (_instance, options) => getRangeKey(options),
  fetch: (instance) => (options) => fetchRangeWithAuthors(instance, options),
})

const openRangeFromByDoc = new WeakMap<SanityInstance, Map<string, Set<string>>>()

function toOpenDocScopeKey(resource: DocumentResource, targetDocumentId: string): string {
  return `${getHistoryResourceKey(resource)}:${targetDocumentId}`
}

function recordOpenRange(instance: SanityInstance, options: HistoryTransactionRangeOptions): void {
  let byDoc = openRangeFromByDoc.get(instance)
  if (!byDoc) {
    byDoc = new Map()
    openRangeFromByDoc.set(instance, byDoc)
  }
  const docKey = toOpenDocScopeKey(options.resource, options.targetDocumentId)
  let fromSet = byDoc.get(docKey)
  if (!fromSet) {
    fromSet = new Set()
    byDoc.set(docKey, fromSet)
  }
  fromSet.add(options.fromTransaction ?? '')
}

/**
 * Shared live-invalidatable fetcher for open Mendoza transaction ranges (such as an active draft
 * or an open content release version).
 *
 * @internal
 */
export const openHistoryTransactions = defineFetcher<
  [options: HistoryTransactionRangeOptions],
  HistoryTransactionRangePayload
>({
  name: 'document-history-open-transactions',
  gcTime: IMMUTABLE_GC_TIME,
  refetchOnWindowFocus: true,
  getKey: (instance, options) => {
    recordOpenRange(instance, options)
    return getRangeKey(options)
  },
  fetch: (instance) => (options) => fetchRangeWithAuthors(instance, options),
})

/**
 * Invalidates all cached open-range transaction fetches for `targetDocumentId` when a live
 * mutation arrives on an open draft or release version.
 *
 * @internal
 */
export function invalidateOpenHistoryTransactions(
  instance: SanityInstance,
  resource: DocumentResource,
  targetDocumentId: string,
): void {
  const fromSet = openRangeFromByDoc
    .get(instance)
    ?.get(toOpenDocScopeKey(resource, targetDocumentId))
  if (!fromSet) return
  for (const fromTransaction of Array.from(fromSet)) {
    openHistoryTransactions.invalidate(instance, {
      resource,
      targetDocumentId,
      ...(fromTransaction ? {fromTransaction} : {}),
    })
  }
}
