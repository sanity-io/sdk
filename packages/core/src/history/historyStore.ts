import {type SanityClient} from '@sanity/client'
import {
  catchError,
  defer,
  distinctUntilChanged,
  EMPTY,
  first,
  firstValueFrom,
  groupBy,
  map,
  merge,
  mergeMap,
  NEVER,
  Observable,
  pairwise,
  race,
  startWith,
  Subject,
  switchMap,
  tap,
} from 'rxjs'

import {getClientAuthState} from '../auth/authStore'
import {getClientState} from '../client/clientStore'
import {retryRead} from '../client/retry'
import {type DocumentResource} from '../config/sanityConfig'
import {type DocumentChangeEvent, observeDocumentChanges} from '../document/documentChangeSource'
import {bindActionByResource, type BoundResourceKey} from '../store/createActionBinder'
import {type SanityInstance} from '../store/createSanityInstance'
import {
  createStateSourceAction,
  type SelectorContext,
  type StateSource,
} from '../store/createStateSourceAction'
import {type StoreState} from '../store/createStoreState'
import {defineStore, type StoreContext} from '../store/defineStore'
import {randomId} from '../utils/ids'
import {setCleanupTimeout} from '../utils/setCleanupTimeout'
import {resolveHistoryAuthors} from './historyAuthors'
import {
  fetchDocumentsHistoryEvents,
  HISTORY_API_VERSION,
  type RawDocumentHistoryEvent,
} from './historyClient'
import {
  DEFAULT_HISTORY_LIMIT,
  type DocumentHistoryMode,
  type ResolvedDocumentHistoryRequest,
  resolveDocumentHistoryRequest,
} from './historyOptions'
import {mergeRawDocumentEvents, normalizeDocumentHistoryTimeline} from './normalizeHistoryEvents'
import {
  type DocumentHistoryAuthor,
  type DocumentHistoryEvent,
  type DocumentHistoryOptions,
  type ResolveDocumentHistoryOptions,
} from './types'

const HISTORY_STATE_CLEAR_DELAY = 5000
const RELOAD_HISTORY_LIMIT = 10

interface HistoryEntryContent {
  rawByDocument: Record<string, RawDocumentHistoryEvent[]>
  authors: Record<string, DocumentHistoryAuthor>
  mode: DocumentHistoryMode
  publishedId: string
  draftId: string
  versionId?: string
  releaseName?: string
  paginationDocumentIds: string[]
}

interface HistoryEntryState {
  subscribers: string[]
  request: EntryRequestMeta
  content?: HistoryEntryContent
  nextCursor: string
  error?: unknown
}

interface EntryRequestMeta {
  publishedId: string
  draftId: string
  versionId?: string
  releaseName?: string
  targetDocumentIds: string[]
  mode: DocumentHistoryMode
  limit: number
}

interface HistoryStoreState {
  entries: Record<string, HistoryEntryState | undefined>
  inFlightLoadMore: Map<string, {cursor: string; promise: Promise<void>}>
  error?: unknown
}

interface FetchedHistoryBatch {
  rawByDocument: Record<string, RawDocumentHistoryEvent[]>
  authors: Record<string, DocumentHistoryAuthor>
  nextCursor: string
  paginationDocumentIds: string[]
}

interface BoundHistoryRequest extends EntryRequestMeta {
  resource: DocumentResource
}

interface BoundResolveHistoryRequest extends BoundHistoryRequest {
  signal?: AbortSignal
}

function toHistoryEntryKey(request: EntryRequestMeta): string {
  return JSON.stringify([
    request.mode,
    request.publishedId,
    request.draftId,
    request.versionId ?? '',
    request.releaseName ?? '',
    request.limit,
  ])
}

function createEmptyEntry(request: EntryRequestMeta): HistoryEntryState {
  return {
    subscribers: [],
    request,
    nextCursor: '',
  }
}

function addEntrySubscriber(entryKey: string, request: EntryRequestMeta, subscriptionId: string) {
  return (prev: HistoryStoreState): HistoryStoreState => {
    const existing = prev.entries[entryKey] ?? createEmptyEntry(request)
    if (existing.subscribers.includes(subscriptionId)) return prev
    return {
      ...prev,
      entries: {
        ...prev.entries,
        [entryKey]: {
          ...existing,
          subscribers: [...existing.subscribers, subscriptionId],
        },
      },
    }
  }
}

function removeEntrySubscriber(entryKey: string, subscriptionId: string) {
  return (prev: HistoryStoreState): HistoryStoreState => {
    const existing = prev.entries[entryKey]
    if (!existing) return prev
    const nextSubscribers = existing.subscribers.filter((id) => id !== subscriptionId)
    if (nextSubscribers.length === 0) {
      const nextEntries = {...prev.entries}
      delete nextEntries[entryKey]
      return {...prev, entries: nextEntries}
    }
    return {
      ...prev,
      entries: {
        ...prev.entries,
        [entryKey]: {...existing, subscribers: nextSubscribers},
      },
    }
  }
}

function setEntryError(entryKey: string, error: unknown) {
  return (prev: HistoryStoreState): HistoryStoreState => {
    const existing = prev.entries[entryKey]
    if (!existing || existing.error === error) return prev
    return {
      ...prev,
      entries: {
        ...prev.entries,
        [entryKey]: {...existing, error},
      },
    }
  }
}

function mergeRawByDocument(
  primary: Readonly<Record<string, readonly RawDocumentHistoryEvent[]>>,
  secondary: Readonly<Record<string, readonly RawDocumentHistoryEvent[]>>,
  targetDocumentIds: readonly string[],
): Record<string, RawDocumentHistoryEvent[]> {
  const merged: Record<string, RawDocumentHistoryEvent[]> = {}
  for (const docId of targetDocumentIds) {
    merged[docId] = mergeRawDocumentEvents(primary[docId] ?? [], secondary[docId] ?? [])
  }
  return merged
}

function applyInitialBatch(entryKey: string, batch: FetchedHistoryBatch) {
  return (prev: HistoryStoreState): HistoryStoreState => {
    const existing = prev.entries[entryKey]
    if (!existing) return prev
    const {request} = existing
    return {
      ...prev,
      entries: {
        ...prev.entries,
        [entryKey]: {
          ...existing,
          content: {
            rawByDocument: mergeRawByDocument(batch.rawByDocument, {}, request.targetDocumentIds),
            authors: batch.authors,
            mode: request.mode,
            publishedId: request.publishedId,
            draftId: request.draftId,
            versionId: request.versionId,
            releaseName: request.releaseName,
            paginationDocumentIds: batch.paginationDocumentIds,
          },
          nextCursor: batch.nextCursor,
          error: undefined,
        },
      },
    }
  }
}

function applyReloadBatch(entryKey: string, batch: FetchedHistoryBatch) {
  return (prev: HistoryStoreState): HistoryStoreState => {
    const existing = prev.entries[entryKey]
    if (!existing) return prev
    if (!existing.content) {
      return applyInitialBatch(entryKey, batch)(prev)
    }

    return {
      ...prev,
      entries: {
        ...prev.entries,
        [entryKey]: {
          ...existing,
          content: {
            ...existing.content,
            rawByDocument: mergeRawByDocument(
              batch.rawByDocument,
              existing.content.rawByDocument,
              existing.request.targetDocumentIds,
            ),
            authors: {...existing.content.authors, ...batch.authors},
          },
          error: undefined,
        },
      },
    }
  }
}

function applyLoadMorePage(entryKey: string, batch: FetchedHistoryBatch) {
  return (prev: HistoryStoreState): HistoryStoreState => {
    const existing = prev.entries[entryKey]
    if (!existing?.content) return prev
    return {
      ...prev,
      entries: {
        ...prev.entries,
        [entryKey]: {
          ...existing,
          content: {
            ...existing.content,
            rawByDocument: mergeRawByDocument(
              existing.content.rawByDocument,
              batch.rawByDocument,
              existing.request.targetDocumentIds,
            ),
            authors: {...existing.content.authors, ...batch.authors},
          },
          nextCursor: batch.nextCursor,
          error: undefined,
        },
      },
    }
  }
}

function collectAuthorIds(
  eventsByDocument: Readonly<Record<string, readonly RawDocumentHistoryEvent[]>>,
): Set<string> {
  const ids = new Set<string>()
  for (const events of Object.values(eventsByDocument)) {
    for (const ev of events) {
      if (ev.author) ids.add(ev.author)
    }
  }
  return ids
}

function resolveBatchAuthors(
  instance: SanityInstance,
  resource: DocumentResource,
  eventsByDocument: Record<string, RawDocumentHistoryEvent[]>,
  nextCursor: string,
  paginationDocumentIds: string[],
): Observable<FetchedHistoryBatch> {
  const authorIds = collectAuthorIds(eventsByDocument)
  return resolveHistoryAuthors(instance, resource, authorIds).pipe(
    map((authors) => ({
      rawByDocument: eventsByDocument,
      authors,
      nextCursor,
      paginationDocumentIds,
    })),
  )
}

/**
 * Fetches one page of `/events/documents/<ids>` and resolves any author IDs in the batch.
 *
 * For release perspective initial loads where `versionId` returned empty on a truncated page
 * (`nextCursor !== ''`), probes `[versionId]` once so archived/older releases on busy documents
 * are discovered instead of falsely falling back to drafts.
 */
function fetchHistoryBatch(
  client: SanityClient,
  instance: SanityInstance,
  resource: DocumentResource,
  request: EntryRequestMeta,
  {
    documentIds = request.targetDocumentIds,
    limit = request.limit,
    nextCursor,
    probeRelease = false,
  }: {
    documentIds?: readonly string[]
    limit?: number
    nextCursor?: string
    probeRelease?: boolean
  } = {},
): Observable<FetchedHistoryBatch> {
  return fetchDocumentsHistoryEvents(client, {documentIds, limit, nextCursor}).pipe(
    switchMap(({eventsByDocument, nextCursor: next}) => {
      const shouldProbeRelease =
        probeRelease &&
        request.mode === 'release' &&
        request.versionId !== undefined &&
        (eventsByDocument[request.versionId]?.length ?? 0) === 0 &&
        Boolean(next)

      if (!shouldProbeRelease || !request.versionId) {
        return resolveBatchAuthors(
          instance,
          resource,
          eventsByDocument,
          next,
          Array.from(documentIds),
        )
      }

      const versionId = request.versionId
      return fetchDocumentsHistoryEvents(client, {
        documentIds: [versionId],
        limit,
      }).pipe(
        switchMap((probe) => {
          if ((probe.eventsByDocument[versionId]?.length ?? 0) > 0) {
            return resolveBatchAuthors(
              instance,
              resource,
              {...eventsByDocument, [versionId]: probe.eventsByDocument[versionId]!},
              probe.nextCursor,
              [versionId],
            )
          }
          return resolveBatchAuthors(
            instance,
            resource,
            eventsByDocument,
            next,
            Array.from(documentIds),
          )
        }),
        catchError(() =>
          resolveBatchAuthors(instance, resource, eventsByDocument, next, Array.from(documentIds)),
        ),
      )
    }),
  )
}

type ReloadTrigger = {kind: 'resync'} | {kind: 'mutation'; id: string}

function isDocumentAlreadyOpen(
  entry: HistoryEntryState | undefined,
  targetDocumentId: string,
): boolean {
  const newest = entry?.content?.rawByDocument[targetDocumentId]?.[0]
  return Boolean(
    newest && (newest.type === 'createDocumentVersion' || newest.type === 'unpublishDocument'),
  )
}

function classifyReloadTrigger(
  event: DocumentChangeEvent,
  request: EntryRequestMeta,
  entry: HistoryEntryState | undefined,
): ReloadTrigger | undefined {
  if (event.type === 'resync') return {kind: 'resync'}
  if (event.type !== 'mutation') return undefined

  if (event.documentId === request.publishedId) {
    return {kind: 'mutation', id: event.transactionId}
  }

  if (event.documentId === request.draftId || event.documentId === request.versionId) {
    if (event.transition === 'update' && isDocumentAlreadyOpen(entry, event.documentId)) {
      return undefined
    }
    return {kind: 'mutation', id: event.transactionId}
  }

  return undefined
}

function collapseBufferedReloadTriggers(
  buffered: readonly DocumentChangeEvent[],
  request: EntryRequestMeta,
  entry: HistoryEntryState | undefined,
): ReloadTrigger | undefined {
  let lastMutation: ReloadTrigger | undefined
  for (const event of buffered) {
    const trigger = classifyReloadTrigger(event, request, entry)
    if (!trigger) continue
    if (trigger.kind === 'resync') return trigger
    lastMutation = trigger
  }
  return lastMutation
}

function runReloadOnce({
  state,
  instance,
  resource,
  entryKey,
  request,
  clients$,
  credential,
  reloadLimit,
}: {
  state: StoreState<HistoryStoreState>
  instance: SanityInstance
  resource: DocumentResource
  entryKey: string
  request: EntryRequestMeta
  clients$: Observable<SanityClient>
  credential: ReturnType<typeof getClientAuthState>
  reloadLimit: number
}): Observable<unknown> {
  return defer(() => {
    const onError = (error: unknown) => state.set('setHistoryError', setEntryError(entryKey, error))
    const hasLoadedReleaseEvents = Boolean(
      request.versionId &&
      state.get().entries[entryKey]?.content?.rawByDocument[request.versionId]?.length,
    )
    return clients$.pipe(
      first(),
      switchMap((client) =>
        fetchHistoryBatch(client, instance, resource, request, {
          limit: reloadLimit,
          probeRelease: request.mode === 'release' && !hasLoadedReleaseEvents,
        }).pipe(retryRead(credential, onError)),
      ),
      tap((batch) => state.set('applyReloadHistory', applyReloadBatch(entryKey, batch))),
      catchError((error: unknown) => {
        onError(error)
        return EMPTY
      }),
    )
  })
}

function observeHistoryEntry(
  {state, instance, key}: StoreContext<HistoryStoreState, BoundResourceKey>,
  entryKey: string,
): Observable<unknown> {
  const initialEntry = state.get().entries[entryKey]
  if (!initialEntry) return EMPTY

  const {request} = initialEntry
  const reloadLimit = Math.min(
    DEFAULT_HISTORY_LIMIT,
    Math.max(RELOAD_HISTORY_LIMIT, request.targetDocumentIds.length * 4),
  )
  const clients$ = getClientState(instance, {
    apiVersion: HISTORY_API_VERSION,
    resource: key.resource,
  }).observable
  const credential = getClientAuthState(instance)
  const onError = (error: unknown) => state.set('setHistoryError', setEntryError(entryKey, error))

  return defer(() => {
    const bufferedDuringInitial: DocumentChangeEvent[] = []
    let initialLoaded = Boolean(state.get().entries[entryKey]?.content)
    const reloadTriggers$ = new Subject<ReloadTrigger>()

    const liveChanges$ = observeDocumentChanges(instance, {
      resource: key.resource,
      documentIds: request.targetDocumentIds,
    }).pipe(
      retryRead(credential, onError),
      tap((event) => {
        if (!initialLoaded) {
          if (event.type !== 'connected') {
            bufferedDuringInitial.push(event)
          }
          return
        }
        const trigger = classifyReloadTrigger(event, request, state.get().entries[entryKey])
        if (trigger !== undefined) {
          reloadTriggers$.next(trigger)
        }
      }),
    )

    const initialLoad$ = initialLoaded
      ? EMPTY
      : clients$.pipe(
          first(),
          switchMap((client) =>
            fetchHistoryBatch(client, instance, key.resource, request, {
              probeRelease: request.mode === 'release',
            }).pipe(retryRead(credential, onError)),
          ),
          tap((batch) => {
            state.set('setInitialHistory', applyInitialBatch(entryKey, batch))
            initialLoaded = true
            const bufferedTrigger = collapseBufferedReloadTriggers(
              bufferedDuringInitial,
              request,
              state.get().entries[entryKey],
            )
            bufferedDuringInitial.length = 0
            if (bufferedTrigger !== undefined) {
              reloadTriggers$.next(bufferedTrigger)
            }
          }),
        )

    const reloads$ = reloadTriggers$.pipe(
      distinctUntilChanged(
        (prev, next) => prev.kind === 'mutation' && next.kind === 'mutation' && prev.id === next.id,
      ),
      switchMap(() =>
        runReloadOnce({
          state,
          instance,
          resource: key.resource,
          entryKey,
          request,
          clients$,
          credential,
          reloadLimit,
        }),
      ),
    )

    return merge(liveChanges$, initialLoad$, reloads$).pipe(
      catchError((error: unknown) => {
        onError(error)
        return EMPTY
      }),
    )
  })
}

function watchSubscribedHistoryEntries(context: StoreContext<HistoryStoreState, BoundResourceKey>) {
  return context.state.observable
    .pipe(
      map((current) => new Set(Object.keys(current.entries))),
      distinctUntilChanged(
        (prev, next) => prev.size === next.size && Array.from(next).every((id) => prev.has(id)),
      ),
      startWith(new Set<string>()),
      pairwise(),
      mergeMap(([prev, next]) => [
        ...Array.from(next)
          .filter((id) => !prev.has(id))
          .map((id) => ({entryKey: id, active: true})),
        ...Array.from(prev)
          .filter((id) => !next.has(id))
          .map((id) => ({entryKey: id, active: false})),
      ]),
      groupBy((change) => change.entryKey),
      mergeMap((group$) =>
        group$.pipe(
          switchMap((change) =>
            change.active ? observeHistoryEntry(context, change.entryKey) : EMPTY,
          ),
        ),
      ),
    )
    .subscribe({error: (error: unknown) => context.state.set('setError', {error})})
}

const historyStore = defineStore<HistoryStoreState, BoundResourceKey>({
  name: 'History',
  getInitialState: () => ({
    entries: {},
    inFlightLoadMore: new Map(),
  }),
  initialize: (context) => {
    const subscription = watchSubscribedHistoryEntries(context)
    return () => subscription.unsubscribe()
  },
})

const timelineCache = new WeakMap<HistoryEntryContent, DocumentHistoryEvent[]>()

function selectCachedTimeline(content: HistoryEntryContent): DocumentHistoryEvent[] {
  const cached = timelineCache.get(content)
  if (cached) return cached

  const timeline = normalizeDocumentHistoryTimeline(content.rawByDocument, content.authors, {
    mode: content.mode,
    publishedId: content.publishedId,
    draftId: content.draftId,
    versionId: content.versionId,
    releaseName: content.releaseName,
  })
  timelineCache.set(content, timeline)
  return timeline
}

function selectHistoryEvents(
  {state}: SelectorContext<HistoryStoreState>,
  request: BoundHistoryRequest,
): DocumentHistoryEvent[] | undefined {
  if (state.error) throw state.error

  const entry = state.entries[toHistoryEntryKey(request)]
  if (entry?.error && !entry.content) throw entry.error
  if (!entry?.content) return undefined

  return selectCachedTimeline(entry.content)
}

function subscribeToHistoryEntry(
  state: StoreState<HistoryStoreState>,
  request: EntryRequestMeta,
): () => void {
  const entryKey = toHistoryEntryKey(request)
  const subscriptionId = randomId(16)
  state.set('addHistorySubscriber', addEntrySubscriber(entryKey, request, subscriptionId))
  return () => {
    setCleanupTimeout(
      () => state.set('removeHistorySubscriber', removeEntrySubscriber(entryKey, subscriptionId)),
      HISTORY_STATE_CLEAR_DELAY,
    )
  }
}

const historyStateAction = createStateSourceAction({
  selector: selectHistoryEvents,
  onSubscribe: ({state}, request: BoundHistoryRequest) => subscribeToHistoryEntry(state, request),
})

const historyHasMoreStateAction = createStateSourceAction(
  ({state}: SelectorContext<HistoryStoreState>, request: BoundHistoryRequest) =>
    Boolean(state.entries[toHistoryEntryKey(request)]?.nextCursor),
)

const historyErrorStateAction = createStateSourceAction(
  ({state}: SelectorContext<HistoryStoreState>, request: BoundHistoryRequest) => {
    const entry = state.entries[toHistoryEntryKey(request)]
    return entry?.content ? entry.error : undefined
  },
)

const boundGetHistoryState = bindActionByResource(
  historyStore,
  (context: StoreContext<HistoryStoreState, BoundResourceKey>, request: BoundHistoryRequest) =>
    historyStateAction(context, request),
)

const boundGetHistoryHasMoreState = bindActionByResource(
  historyStore,
  (context: StoreContext<HistoryStoreState, BoundResourceKey>, request: BoundHistoryRequest) =>
    historyHasMoreStateAction(context, request),
)

const boundGetHistoryErrorState = bindActionByResource(
  historyStore,
  (context: StoreContext<HistoryStoreState, BoundResourceKey>, request: BoundHistoryRequest) =>
    historyErrorStateAction(context, request),
)

function toBoundRequest(resolved: ResolvedDocumentHistoryRequest): BoundHistoryRequest {
  return {
    resource: resolved.resource,
    publishedId: resolved.publishedId,
    draftId: resolved.draftId,
    versionId: resolved.versionId,
    releaseName: resolved.releaseName,
    targetDocumentIds: resolved.targetDocumentIds,
    mode: resolved.mode,
    limit: resolved.limit,
  }
}

/**
 * Reactive state source emitting the milestone history timeline for a document ordered newest
 * first, or `undefined` until the initial snapshot has loaded.
 *
 * Uses only the Content Lake `/events` endpoint (zero `/transactions` calls on mount) and
 * resolves author profiles in batches.
 *
 * @public
 */
export function getDocumentHistoryState(
  instance: SanityInstance,
  options: DocumentHistoryOptions,
): StateSource<DocumentHistoryEvent[] | undefined> {
  return boundGetHistoryState(
    instance,
    toBoundRequest(resolveDocumentHistoryRequest(instance, options)),
  )
}

/**
 * Reactive state source emitting `true` when older pages of history milestones can be fetched via
 * {@link loadMoreDocumentHistory}.
 *
 * @public
 */
export function getDocumentHistoryHasMoreState(
  instance: SanityInstance,
  options: DocumentHistoryOptions,
): StateSource<boolean> {
  return boundGetHistoryHasMoreState(
    instance,
    toBoundRequest(resolveDocumentHistoryRequest(instance, options)),
  )
}

/**
 * Reactive state source emitting any non-fatal error encountered during pagination or live
 * reloads after the initial timeline has loaded.
 *
 * @public
 */
export function getDocumentHistoryErrorState(
  instance: SanityInstance,
  options: DocumentHistoryOptions,
): StateSource<unknown> {
  return boundGetHistoryErrorState(
    instance,
    toBoundRequest(resolveDocumentHistoryRequest(instance, options)),
  )
}

function createAbortStream(
  signal: AbortSignal | undefined,
  onAbort: () => void,
): Observable<never> {
  if (!signal) return NEVER
  return new Observable<never>((observer) => {
    const fail = () => {
      onAbort()
      observer.error(new DOMException('The operation was aborted.', 'AbortError'))
    }
    if (signal.aborted) {
      fail()
      return undefined
    }
    signal.addEventListener('abort', fail)
    return () => signal.removeEventListener('abort', fail)
  })
}

const boundResolveHistory = bindActionByResource(
  historyStore,
  (
    context: StoreContext<HistoryStoreState, BoundResourceKey>,
    {signal, ...request}: BoundResolveHistoryRequest,
  ): Promise<DocumentHistoryEvent[]> => {
    if (signal?.aborted) {
      return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'))
    }

    const entryKey = toHistoryEntryKey(request)
    const {getCurrent} = historyStateAction(context, request)

    const subscriptionId = randomId(16)
    context.state.set('addHistorySubscriber', addEntrySubscriber(entryKey, request, subscriptionId))
    const releaseNow = () =>
      context.state.set('removeHistorySubscriber', removeEntrySubscriber(entryKey, subscriptionId))

    const aborted$ = createAbortStream(signal, releaseNow)
    const resolved$ = context.state.observable.pipe(
      map(() => getCurrent()),
      first((events): events is DocumentHistoryEvent[] => events !== undefined),
    )

    const promise = firstValueFrom(race([aborted$, resolved$]))
    const releaseLater = () => setCleanupTimeout(releaseNow, HISTORY_STATE_CLEAR_DELAY)
    promise.then(releaseLater, releaseLater)
    return promise
  },
)

/**
 * Resolves once the initial history timeline has loaded. Holds a temporary subscription while
 * resolving so suspended renders participate in normal cleanup.
 *
 * @public
 */
export function resolveDocumentHistory(
  instance: SanityInstance,
  options: ResolveDocumentHistoryOptions,
): Promise<DocumentHistoryEvent[]> {
  return boundResolveHistory(instance, {
    ...toBoundRequest(resolveDocumentHistoryRequest(instance, options)),
    signal: options.signal,
  })
}

function getLoadedHistoryEntry(
  state: StoreState<HistoryStoreState>,
  request: BoundHistoryRequest,
): {entryKey: string; entry: HistoryEntryState & {content: HistoryEntryContent}} | undefined {
  const entryKey = toHistoryEntryKey(request)
  const entry = state.get().entries[entryKey]
  if (!entry?.content) return undefined
  return {entryKey, entry: entry as HistoryEntryState & {content: HistoryEntryContent}}
}

const boundLoadMoreHistory = bindActionByResource(
  historyStore,
  (
    {state, instance, key}: StoreContext<HistoryStoreState, BoundResourceKey>,
    request: BoundHistoryRequest,
  ): Promise<void> => {
    const loaded = getLoadedHistoryEntry(state, request)
    if (!loaded || !loaded.entry.nextCursor) {
      return Promise.resolve()
    }

    const {entryKey, entry} = loaded
    const cursor = entry.nextCursor
    const inFlightMap = state.get().inFlightLoadMore
    const existingInFlight = inFlightMap.get(entryKey)
    if (existingInFlight?.cursor === cursor) {
      return existingInFlight.promise
    }

    const promise = firstValueFrom(
      getClientState(instance, {
        apiVersion: HISTORY_API_VERSION,
        resource: key.resource,
      }).observable.pipe(
        first(),
        switchMap((client) =>
          fetchHistoryBatch(client, instance, key.resource, entry.request, {
            documentIds: entry.content.paginationDocumentIds,
            limit: entry.request.limit,
            nextCursor: cursor,
          }),
        ),
      ),
    )
      .then((batch) => {
        state.set('appendHistoryPage', applyLoadMorePage(entryKey, batch))
      })
      .catch((error: unknown) => {
        state.set('setHistoryError', setEntryError(entryKey, error))
        throw error
      })
      .finally(() => {
        if (inFlightMap.get(entryKey)?.cursor === cursor) {
          inFlightMap.delete(entryKey)
        }
      })

    inFlightMap.set(entryKey, {cursor, promise})
    return promise
  },
)

/**
 * Fetches the next page of older history milestones using the stored `nextCursor`. Preserves
 * existing events and `nextCursor` if the request fails.
 *
 * @public
 */
export function loadMoreDocumentHistory(
  instance: SanityInstance,
  options: DocumentHistoryOptions,
): Promise<void> {
  return boundLoadMoreHistory(
    instance,
    toBoundRequest(resolveDocumentHistoryRequest(instance, options)),
  )
}

const boundRefetchHistory = bindActionByResource(
  historyStore,
  (
    {state, instance, key}: StoreContext<HistoryStoreState, BoundResourceKey>,
    request: BoundHistoryRequest,
  ): Promise<void> => {
    const loaded = getLoadedHistoryEntry(state, request)
    if (!loaded) {
      return boundResolveHistory(instance, request).then(() => {})
    }

    const {entryKey, entry} = loaded
    return firstValueFrom(
      getClientState(instance, {
        apiVersion: HISTORY_API_VERSION,
        resource: key.resource,
      }).observable.pipe(
        first(),
        switchMap((client) =>
          fetchHistoryBatch(client, instance, key.resource, entry.request, {
            limit: entry.request.limit,
            probeRelease: entry.request.mode === 'release',
          }),
        ),
      ),
    )
      .then((batch) => {
        state.set('refetchHistory', applyReloadBatch(entryKey, batch))
      })
      .catch((error: unknown) => {
        state.set('setHistoryError', setEntryError(entryKey, error))
        throw error
      })
  },
)

/**
 * Reloads the latest history milestones from Content Lake while preserving any pagination cursor
 * already loaded.
 *
 * @public
 */
export function refetchDocumentHistory(
  instance: SanityInstance,
  options: DocumentHistoryOptions,
): Promise<void> {
  return boundRefetchHistory(
    instance,
    toBoundRequest(resolveDocumentHistoryRequest(instance, options)),
  )
}
