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
import {buildHistoryChanges} from './historyChanges'
import {
  getHistoryEventMeta,
  type HistoryEventRangeMeta,
  type PreloadedHistoryTransactions,
} from './historyEventMeta'
import {getHistoryResourceKey} from './historyOptions'
import {type DocumentHistoryEvent, type DocumentHistoryEventDetail} from './types'

const derivedDetailCache = new WeakMap<
  PreloadedHistoryTransactions,
  Map<string, DocumentHistoryEventDetail>
>()

interface PreloadedBypassRegistry {
  bypassed: Set<string>
  openKeysByDoc: Map<string, Set<string>>
  listeners: Map<string, Set<() => void>>
}

const bypassRegistryByInstance = new WeakMap<SanityInstance, PreloadedBypassRegistry>()

function getBypassRegistry(instance: SanityInstance): PreloadedBypassRegistry {
  let registry = bypassRegistryByInstance.get(instance)
  if (!registry) {
    registry = {
      bypassed: new Set(),
      openKeysByDoc: new Map(),
      listeners: new Map(),
    }
    bypassRegistryByInstance.set(instance, registry)
  }
  return registry
}

function toDocBypassScopeKey(resource: DocumentResource, targetDocumentId: string): string {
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

function trackOpenBypassKey(
  registry: PreloadedBypassRegistry,
  meta: HistoryEventRangeMeta,
  bypassKey: string,
): void {
  if (!meta.open) return
  const docKey = toDocBypassScopeKey(meta.resource, meta.targetDocumentId)
  let keys = registry.openKeysByDoc.get(docKey)
  if (!keys) {
    keys = new Set()
    registry.openKeysByDoc.set(docKey, keys)
  }
  keys.add(bypassKey)
}

function isPreloadedBypassed(
  instance: SanityInstance,
  event: DocumentHistoryEvent,
  meta: HistoryEventRangeMeta,
): boolean {
  const registry = getBypassRegistry(instance)
  const key = getBypassKey(event, meta)
  trackOpenBypassKey(registry, meta, key)
  return registry.bypassed.has(key)
}

function notifyBypassKey(registry: PreloadedBypassRegistry, key: string): void {
  registry.bypassed.add(key)
  const listeners = registry.listeners.get(key)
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
  notifyBypassKey(getBypassRegistry(instance), getBypassKey(event, meta))
}

/**
 * Transitions any active preloaded open-event subscribers on `targetDocumentId` to live range
 * fetching when a live update mutation arrives on that open document.
 *
 * @internal
 */
export function bypassOpenPreloadedEventsForDocument(
  instance: SanityInstance,
  resource: DocumentResource,
  targetDocumentId: string,
): void {
  const registry = bypassRegistryByInstance.get(instance)
  if (!registry) return
  const keys = registry.openKeysByDoc.get(toDocBypassScopeKey(resource, targetDocumentId))
  if (!keys) return
  for (const key of Array.from(keys)) {
    notifyBypassKey(registry, key)
  }
}

function onPreloadedBypass(
  instance: SanityInstance,
  event: DocumentHistoryEvent,
  meta: HistoryEventRangeMeta,
  listener: () => void,
): () => void {
  const registry = getBypassRegistry(instance)
  const key = getBypassKey(event, meta)
  trackOpenBypassKey(registry, meta, key)
  let listeners = registry.listeners.get(key)
  if (!listeners) {
    listeners = new Set()
    registry.listeners.set(key, listeners)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      registry.listeners.delete(key)
    }
  }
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
    payload.transactions,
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

function createPreloadedDetailSource(
  instance: SanityInstance,
  event: DocumentHistoryEvent,
  meta: HistoryEventRangeMeta,
  preloaded: PreloadedHistoryTransactions,
): StateSource<FetcherSnapshot<DocumentHistoryEventDetail>> {
  const preloadedSnapshot: FetcherSnapshot<DocumentHistoryEventDetail> = {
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

  const getCurrent = (): FetcherSnapshot<DocumentHistoryEventDetail> => {
    if (!isPreloadedBypassed(instance, event, meta)) return preloadedSnapshot
    const rangeSnapshot = getRangeSource().getCurrent()
    if (rangeSnapshot.status === 'pending' && rangeSnapshot.isFetching) {
      return {...preloadedSnapshot, isFetching: true}
    }
    return rangeSnapshot
  }

  const subscribe = (onStoreChange?: () => void): (() => void) => {
    if (isPreloadedBypassed(instance, event, meta)) {
      return getRangeSource().subscribe(onStoreChange)
    }
    let unsubRange: (() => void) | undefined
    const unsubBypass = onPreloadedBypass(instance, event, meta, () => {
      unsubBypass()
      unsubRange = getRangeSource().subscribe(onStoreChange)
      onStoreChange?.()
    })
    return () => {
      unsubBypass()
      unsubRange?.()
    }
  }

  const observable = new Observable<FetcherSnapshot<DocumentHistoryEventDetail>>((subscriber) => {
    subscriber.next(getCurrent())
    if (isPreloadedBypassed(instance, event, meta)) {
      const sub = getRangeSource().observable.subscribe(subscriber)
      return () => sub.unsubscribe()
    }
    let rangeSub: Subscription | undefined
    const unsubBypass = onPreloadedBypass(instance, event, meta, () => {
      unsubBypass()
      rangeSub = getRangeSource()
        .observable.pipe(map(() => getCurrent()))
        .subscribe(subscriber)
    })
    return () => {
      unsubBypass()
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
    if (meta.preloaded && !isPreloadedBypassed(instance, event, meta)) {
      return createPreloadedDetailSource(instance, event, meta, meta.preloaded)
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
