import {type TransactionLogEventWithEffects} from '@sanity/types'
import {map, Observable, of, type Subscription} from 'rxjs'

import {type DocumentResource} from '../config/sanityConfig'
import {type SanityInstance} from '../store/createSanityInstance'
import {type StateSource} from '../store/createStateSourceAction'
import {type Fetcher, type FetcherSnapshot} from '../store/fetcherStore'
import {
  closedHistoryTransactions,
  type HistoryTransactionRangeOptions,
  type HistoryTransactionRangePayload,
  openHistoryTransactions,
} from './documentTransactions'
import {buildHistoryChanges, isWithinMergeWindow} from './historyChanges'
import {
  getHistoryEventMeta,
  type HistoryEventRangeMeta,
  type PreloadedHistoryTransactions,
} from './historyEventMeta'
import {getHistoryResourceKey} from './historyOptions'
import {
  type DocumentHistoryAuthor,
  type DocumentHistoryEvent,
  type DocumentHistoryEventDetail,
} from './types'

const derivedDetailCache = new WeakMap<
  PreloadedHistoryTransactions,
  Map<string, DocumentHistoryEventDetail>
>()

type OpenSyncListener = (payload: PreloadedHistoryTransactions) => void

interface PreloadedEventRegistry {
  bypassed: Set<string>
  bypassListeners: Map<string, Set<() => void>>
  openSyncListeners: Map<string, Set<OpenSyncListener>>
}

const preloadedRegistryByInstance = new WeakMap<SanityInstance, PreloadedEventRegistry>()

function getPreloadedRegistry(instance: SanityInstance): PreloadedEventRegistry {
  let registry = preloadedRegistryByInstance.get(instance)
  if (!registry) {
    registry = {
      bypassed: new Set(),
      bypassListeners: new Map(),
      openSyncListeners: new Map(),
    }
    preloadedRegistryByInstance.set(instance, registry)
  }
  return registry
}

function toDocScopeKey(resource: DocumentResource, targetDocumentId: string): string {
  return `${getHistoryResourceKey(resource)}:${targetDocumentId}`
}

function getBypassKey(event: DocumentHistoryEvent, meta: HistoryEventRangeMeta): string {
  return JSON.stringify([
    getHistoryResourceKey(meta.resource),
    meta.targetDocumentId,
    event.id,
    meta.fromTransaction ?? '',
    meta.toTransaction ?? '',
  ])
}

function isPreloadedBypassed(
  instance: SanityInstance,
  event: DocumentHistoryEvent,
  meta: HistoryEventRangeMeta,
): boolean {
  const registry = preloadedRegistryByInstance.get(instance)
  if (!registry) return false
  return registry.bypassed.has(getBypassKey(event, meta))
}

function notifyBypassKey(registry: PreloadedEventRegistry, key: string): void {
  registry.bypassed.add(key)
  const listeners = registry.bypassListeners.get(key)
  if (!listeners) return
  for (const notify of Array.from(listeners)) {
    notify()
  }
}

function bypassPreloadedEvent(
  instance: SanityInstance,
  event: DocumentHistoryEvent,
  meta: HistoryEventRangeMeta,
): void {
  notifyBypassKey(getPreloadedRegistry(instance), getBypassKey(event, meta))
}

/**
 * Pushes updated open-stream transactions fetched by `historyStore` into any active preloaded
 * open-event subscribers on `targetDocumentId` without triggering a parallel `/transactions` fetch.
 *
 * @internal
 */
export function syncOpenPreloadedEventsForDocument(
  instance: SanityInstance,
  resource: DocumentResource,
  targetDocumentId: string,
  transactions: readonly TransactionLogEventWithEffects[],
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
): void {
  const registry = preloadedRegistryByInstance.get(instance)
  if (!registry) return
  const listeners = registry.openSyncListeners.get(toDocScopeKey(resource, targetDocumentId))
  if (!listeners) return
  const payload: PreloadedHistoryTransactions = {transactions, authors}
  for (const listener of Array.from(listeners)) {
    listener(payload)
  }
}

function onPreloadedBypass(
  instance: SanityInstance,
  event: DocumentHistoryEvent,
  meta: HistoryEventRangeMeta,
  listener: () => void,
): () => void {
  const registry = getPreloadedRegistry(instance)
  const key = getBypassKey(event, meta)
  let listeners = registry.bypassListeners.get(key)
  if (!listeners) {
    listeners = new Set()
    registry.bypassListeners.set(key, listeners)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      registry.bypassListeners.delete(key)
    }
  }
}

function onOpenSync(
  instance: SanityInstance,
  meta: HistoryEventRangeMeta,
  listener: OpenSyncListener,
): () => void {
  if (!meta.open) return () => {}
  const registry = getPreloadedRegistry(instance)
  const docKey = toDocScopeKey(meta.resource, meta.targetDocumentId)
  let listeners = registry.openSyncListeners.get(docKey)
  if (!listeners) {
    listeners = new Set()
    registry.openSyncListeners.set(docKey, listeners)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      registry.openSyncListeners.delete(docKey)
    }
  }
}

function sliceTransactionsFrom(
  transactions: readonly TransactionLogEventWithEffects[],
  fromTransaction: string | undefined,
): readonly TransactionLogEventWithEffects[] | undefined {
  if (!fromTransaction) return transactions
  const startIndex = transactions.findIndex((tx) => tx.id === fromTransaction)
  if (startIndex === -1) return undefined
  // An open edit event is one burst of edits; later bursts are separate events in the timeline.
  const burst = [transactions[startIndex]!]
  for (const tx of transactions.slice(startIndex + 1)) {
    if (!isWithinMergeWindow(burst.at(-1)!.timestamp, tx.timestamp)) break
    burst.push(tx)
  }
  return burst
}

function toRangeOptions(meta: HistoryEventRangeMeta): HistoryTransactionRangeOptions {
  return {
    resource: meta.resource,
    targetDocumentId: meta.targetDocumentId,
    ...(meta.fromTransaction !== undefined ? {fromTransaction: meta.fromTransaction} : {}),
    ...(meta.toTransaction !== undefined ? {toTransaction: meta.toTransaction} : {}),
  }
}

function getRangeFetcher(meta: HistoryEventRangeMeta) {
  return meta.open ? openHistoryTransactions : closedHistoryTransactions
}

function getDetailTransactions(
  payload: PreloadedHistoryTransactions,
  meta: HistoryEventRangeMeta,
): readonly TransactionLogEventWithEffects[] {
  if (!meta.open) return payload.transactions
  return sliceTransactionsFrom(payload.transactions, meta.fromTransaction) ?? payload.transactions
}

function buildEventDetail(
  event: DocumentHistoryEvent,
  meta: HistoryEventRangeMeta,
  payload: PreloadedHistoryTransactions,
): DocumentHistoryEventDetail {
  const cacheKey = `${event.id}:${event.timestamp}:${meta.targetDocumentId}:${meta.open}:${meta.isPublishedTarget ?? ''}`
  let byEvent = derivedDetailCache.get(payload)
  const cached = byEvent?.get(cacheKey)
  if (cached) return cached

  const changes = buildHistoryChanges(
    getDetailTransactions(payload, meta),
    {
      targetDocumentId: meta.targetDocumentId,
      isPublishedTarget: meta.isPublishedTarget,
      excludeTerminalDelete: meta.excludeTerminalDelete,
      skipCreationAtRevisionId: meta.skipCreationAtRevisionId,
    },
    payload.authors,
  )

  const latestChangeTimestamp = changes[0]?.timestamp
  const shouldAdvanceTimestamp =
    meta.open &&
    latestChangeTimestamp !== undefined &&
    Date.parse(latestChangeTimestamp) > Date.parse(event.timestamp)

  const detail: DocumentHistoryEventDetail = {
    ...event,
    ...(shouldAdvanceTimestamp ? {timestamp: latestChangeTimestamp} : {}),
    changes,
  }

  if (!byEvent) {
    byEvent = new Map()
    derivedDetailCache.set(payload, byEvent)
  }
  byEvent.set(cacheKey, detail)
  return detail
}

function createEmptyDetailSource(
  event: DocumentHistoryEvent,
): StateSource<FetcherSnapshot<DocumentHistoryEventDetail>> {
  const snapshot: FetcherSnapshot<DocumentHistoryEventDetail> = {
    status: 'success',
    data: {...event, changes: []},
    error: undefined,
    isFetching: false,
    dataUpdatedAt: 0,
  }
  return {
    subscribe: () => () => {},
    getCurrent: () => snapshot,
    observable: of(snapshot),
  }
}

function mapTransactionSnapshot(
  snapshot: FetcherSnapshot<HistoryTransactionRangePayload>,
  event: DocumentHistoryEvent,
  meta: HistoryEventRangeMeta,
): FetcherSnapshot<DocumentHistoryEventDetail> {
  if (snapshot.status !== 'success') {
    return snapshot
  }
  return {
    ...snapshot,
    data: buildEventDetail(event, meta, snapshot.data),
  }
}

function createRangeDetailSource(
  instance: SanityInstance,
  event: DocumentHistoryEvent,
  meta: HistoryEventRangeMeta,
): StateSource<FetcherSnapshot<DocumentHistoryEventDetail>> {
  const baseSource = getRangeFetcher(meta).getState(instance, toRangeOptions(meta))
  let lastRaw: FetcherSnapshot<HistoryTransactionRangePayload> | undefined
  let lastMapped: FetcherSnapshot<DocumentHistoryEventDetail> | undefined

  const toMapped = (
    snapshot: FetcherSnapshot<HistoryTransactionRangePayload>,
  ): FetcherSnapshot<DocumentHistoryEventDetail> => {
    if (snapshot === lastRaw && lastMapped) return lastMapped
    lastRaw = snapshot
    lastMapped = mapTransactionSnapshot(snapshot, event, meta)
    return lastMapped
  }

  return {
    subscribe: baseSource.subscribe,
    getCurrent: () => toMapped(baseSource.getCurrent()),
    observable: baseSource.observable.pipe(map(toMapped)),
  }
}

const preloadedSourceCache = new WeakMap<
  DocumentHistoryEvent,
  WeakMap<SanityInstance, StateSource<FetcherSnapshot<DocumentHistoryEventDetail>>>
>()

/**
 * Returns one preloaded source per event and instance. Live updates and refetch state live on the
 * source, so `getState` must hand back the same one the hook subscribed to.
 */
function getPreloadedDetailSource(
  instance: SanityInstance,
  event: DocumentHistoryEvent,
  meta: HistoryEventRangeMeta,
  preloaded: PreloadedHistoryTransactions,
): StateSource<FetcherSnapshot<DocumentHistoryEventDetail>> {
  let byInstance = preloadedSourceCache.get(event)
  if (!byInstance) {
    byInstance = new WeakMap()
    preloadedSourceCache.set(event, byInstance)
  }
  let source = byInstance.get(instance)
  if (!source) {
    source = createPreloadedDetailSource(instance, event, meta, preloaded)
    byInstance.set(instance, source)
  }
  return source
}

function createPreloadedDetailSource(
  instance: SanityInstance,
  event: DocumentHistoryEvent,
  meta: HistoryEventRangeMeta,
  preloaded: PreloadedHistoryTransactions,
): StateSource<FetcherSnapshot<DocumentHistoryEventDetail>> {
  let lastSyncedTxs = preloaded.transactions
  let lastSyncedAuthors = preloaded.authors
  let preloadedSnapshot: FetcherSnapshot<DocumentHistoryEventDetail> = {
    status: 'success',
    data: buildEventDetail(event, meta, preloaded),
    error: undefined,
    isFetching: false,
    dataUpdatedAt: 0,
  }

  let rangeSource: StateSource<FetcherSnapshot<DocumentHistoryEventDetail>> | undefined
  const getRangeSource = () => {
    rangeSource ??= createRangeDetailSource(instance, event, meta)
    return rangeSource
  }

  const applySyncedPayload = (payload: PreloadedHistoryTransactions): void => {
    const sliced = sliceTransactionsFrom(payload.transactions, meta.fromTransaction)
    if (!sliced) return
    if (
      sliced.length === lastSyncedTxs.length &&
      sliced.at(-1)?.id === lastSyncedTxs.at(-1)?.id &&
      payload.authors === lastSyncedAuthors
    ) {
      return
    }
    lastSyncedTxs = sliced
    lastSyncedAuthors = payload.authors
    preloadedSnapshot = {
      status: 'success',
      data: buildEventDetail(event, meta, {transactions: sliced, authors: payload.authors}),
      error: undefined,
      isFetching: false,
      dataUpdatedAt: 0,
    }
  }

  const getCurrent = (): FetcherSnapshot<DocumentHistoryEventDetail> => {
    if (!isPreloadedBypassed(instance, event, meta)) return preloadedSnapshot
    const rangeSnapshot = getRangeSource().getCurrent()
    if (rangeSnapshot.status === 'pending') {
      return {...preloadedSnapshot, isFetching: true}
    }
    return rangeSnapshot
  }

  const subscribe = (onStoreChange?: () => void): (() => void) => {
    if (isPreloadedBypassed(instance, event, meta)) {
      return getRangeSource().subscribe(onStoreChange)
    }
    let unsubRange: (() => void) | undefined
    let lastNotified = preloadedSnapshot
    const unsubSync = onOpenSync(instance, meta, (payload) => {
      applySyncedPayload(payload)
      if (preloadedSnapshot !== lastNotified) {
        lastNotified = preloadedSnapshot
        onStoreChange?.()
      }
    })
    const unsubBypass = onPreloadedBypass(instance, event, meta, () => {
      unsubBypass()
      unsubSync()
      unsubRange = getRangeSource().subscribe(onStoreChange)
      onStoreChange?.()
    })
    return () => {
      unsubBypass()
      unsubSync()
      unsubRange?.()
    }
  }

  const observable = new Observable<FetcherSnapshot<DocumentHistoryEventDetail>>((subscriber) => {
    let lastNotified = preloadedSnapshot
    subscriber.next(getCurrent())
    if (isPreloadedBypassed(instance, event, meta)) {
      const sub = getRangeSource().observable.subscribe(subscriber)
      return () => sub.unsubscribe()
    }
    let rangeSub: Subscription | undefined
    const unsubSync = onOpenSync(instance, meta, (payload) => {
      applySyncedPayload(payload)
      if (preloadedSnapshot !== lastNotified) {
        lastNotified = preloadedSnapshot
        subscriber.next(getCurrent())
      }
    })
    const unsubBypass = onPreloadedBypass(instance, event, meta, () => {
      unsubBypass()
      unsubSync()
      rangeSub = getRangeSource()
        .observable.pipe(map(() => getCurrent()))
        .subscribe(subscriber)
    })
    return () => {
      unsubBypass()
      unsubSync()
      rangeSub?.unsubscribe()
    }
  })

  return {subscribe, getCurrent, observable}
}

/**
 * Hydrates any {@link DocumentHistoryEvent} returned by {@link getDocumentHistoryState} (or
 * `useDocumentHistory`) with its grouped `changes` and chronological Mendoza `effects`.
 *
 * Safe to call blindly on any milestone event:
 * - Open draft and release edit events preloaded by `getDocumentHistoryState` resolve
 *   immediately without an extra network request.
 * - Closed milestones (`published`, `discarded`, live edits) are lazily fetched and cached
 *   immutably (`staleTime: Infinity`).
 * - Milestones with no edits or no transaction range resolve with `changes: []`.
 *
 * @internal
 */
export const historyEvent: Fetcher<[event: DocumentHistoryEvent], DocumentHistoryEventDetail> = {
  getState(
    instance: SanityInstance,
    event: DocumentHistoryEvent,
  ): StateSource<FetcherSnapshot<DocumentHistoryEventDetail>> {
    const meta = getHistoryEventMeta(event)
    if (!meta) {
      return createEmptyDetailSource(event)
    }
    if (meta.preloaded) {
      return getPreloadedDetailSource(instance, event, meta, meta.preloaded)
    }
    return createRangeDetailSource(instance, event, meta)
  },
  resolveState(
    instance: SanityInstance,
    event: DocumentHistoryEvent,
  ): Promise<DocumentHistoryEventDetail> {
    const meta = getHistoryEventMeta(event)
    if (!meta) {
      return Promise.resolve({...event, changes: []})
    }
    if (meta.preloaded && !isPreloadedBypassed(instance, event, meta)) {
      return Promise.resolve(buildEventDetail(event, meta, meta.preloaded))
    }
    return getRangeFetcher(meta)
      .resolveState(instance, toRangeOptions(meta))
      .then((payload) => buildEventDetail(event, meta, payload))
  },
  refetch(
    instance: SanityInstance,
    event: DocumentHistoryEvent,
  ): Promise<DocumentHistoryEventDetail> {
    const meta = getHistoryEventMeta(event)
    if (!meta) {
      return Promise.resolve({...event, changes: []})
    }
    const promise = getRangeFetcher(meta)
      .refetch(instance, toRangeOptions(meta))
      .then((payload) => buildEventDetail(event, meta, payload))
    if (meta.preloaded) {
      bypassPreloadedEvent(instance, event, meta)
    }
    return promise
  },
  invalidate(instance: SanityInstance, event: DocumentHistoryEvent): void {
    const meta = getHistoryEventMeta(event)
    if (!meta) return
    getRangeFetcher(meta).invalidate(instance, toRangeOptions(meta))
    if (meta.preloaded) {
      bypassPreloadedEvent(instance, event, meta)
    }
  },
  invalidateAll(instance: SanityInstance): void {
    closedHistoryTransactions.invalidateAll(instance)
    openHistoryTransactions.invalidateAll(instance)
  },
}
