// Coordinates entry loading, credential-aware retries, and live updates in one resource store.

import {
  AsyncSubject,
  catchError,
  concatMap,
  defer,
  distinctUntilChanged,
  EMPTY,
  exhaustMap,
  expand,
  filter,
  finalize,
  first,
  firstValueFrom,
  fromEvent,
  ignoreElements,
  map,
  merge,
  mergeMap,
  of,
  pairwise,
  scan,
  startWith,
  Subject,
  switchMap,
  takeUntil,
  tap,
  throttleTime,
  throwIfEmpty,
} from 'rxjs'

import {getClientAuthState} from '../auth/authStore'
import {getClientState} from '../client/clientStore'
import {retryRead} from '../client/retry'
import {
  acquireDocumentChangeSource,
  type DocumentChangeSource,
} from '../document/documentChangeSource'
import {bindActionByResource} from '../store/createActionBinder'
import {type SanityInstance} from '../store/createSanityInstance'
import {
  createStateSourceAction,
  type SelectorContext,
  type StateSource,
} from '../store/createStateSourceAction'
import {type StoreState} from '../store/createStoreState'
import {defineStore} from '../store/defineStore'
import {collectHistoryAuthorIds, resolveHistoryAuthors} from './historyAuthors'
import {fetchDocumentsHistoryEvents} from './historyClient'
import {fetchHistoryOpenEdits, mergeHistoryStreams} from './historyData'
import {attachHistoryEventSnapshot, type HistoryEntrySnapshot} from './historyEventMeta'
import {resolveDocumentHistoryOptions} from './historyOptions'
import {
  currentEntry,
  getHistoryEntryKey,
  type HistoryEntry,
  type HistoryEntryContext,
  type HistoryStoreContext,
  type HistoryStoreState,
  setEntryError,
  subscribeHistoryEntry,
  updateHistoryEntry,
} from './historyStoreState'
import {normalizeDocumentHistoryTimeline} from './normalizeHistoryEvents'
import {type DocumentHistoryEvent, type DocumentHistoryOptions} from './types'

type HistoryReader<T> = (
  instance: SanityInstance,
  options: DocumentHistoryOptions,
) => StateSource<T>
type HistoryOperation = (instance: SanityInstance, options: DocumentHistoryOptions) => Promise<void>
type HistoryLoadMode = 'refresh' | 'more' | 'open'
interface Command {
  kind: HistoryLoadMode
  result: AsyncSubject<void>
}
interface HistorySession {
  enqueue: (kind: HistoryLoadMode) => Promise<void>
  dispose: () => void
  initial?: Promise<void>
}

// Track request queues against the store's lifetime, outside data snapshots.
const sessionsByStore = new WeakMap<StoreState<HistoryStoreState>, Map<string, HistorySession>>()

const INCOMPLETE_OPEN_EDITS = new Error(
  'Open document edits are incomplete. Refresh to load more transactions.',
)

function openError(open: HistoryEntry['open']) {
  return open.error ?? (open.batchLimitReached ? INCOMPLETE_OPEN_EDITS : undefined)
}

/*
 * Invokes the timeline normalizer to format raw events data
 * and sets the entry in the store.
 */
function updateTimeline(context: HistoryEntryContext, patch: Partial<HistoryEntry>) {
  const {state, entryKey} = context
  updateHistoryEntry(state, entryKey, (previous) => {
    const next = {...previous, ...patch}
    const {resolvedOptions} = next
    const data = normalizeDocumentHistoryTimeline(next.raw, next.authors, {
      documentId: resolvedOptions.documentId,
      documentType: resolvedOptions.documentType,
      resource: resolvedOptions.resource,
      perspective: resolvedOptions.perspective,
      ...(resolvedOptions.liveEdit !== undefined ? {liveEdit: resolvedOptions.liveEdit} : {}),
      mode: resolvedOptions.mode,
      publishedId: resolvedOptions.publishedId,
      draftId: resolvedOptions.draftId,
      ...(resolvedOptions.versionId ? {versionId: resolvedOptions.versionId} : {}),
      openTransactions: next.open.transactions,
    })
    const snapshot: HistoryEntrySnapshot = {
      resolvedOptions,
      raw: next.raw,
      open: next.open,
      authors: next.authors,
      nextCursor: next.nextCursor,
    }
    for (const event of data) attachHistoryEventSnapshot(event, snapshot)
    return {
      ...next,
      data,
    }
  })
}

/*
 * Uses store context to fetch a page of history events, passing to
 * merge helpers before saving to the store, while handling erroring and timeouts.
 */
function loadHistoryPage(context: HistoryEntryContext, kind: HistoryLoadMode) {
  return defer(() => {
    const before = currentEntry(context)
    if (kind === 'open' && !needsOpenContinuation(context)) return of(undefined)
    if (kind === 'more' && (!before.data || !before.nextCursor)) return of(undefined)
    const hasLoadedHistory =
      before.data !== undefined || Object.values(before.raw).some((events) => events.length > 0)
    const {
      resolvedOptions: {resource, targetDocumentIds: documentIds, limit},
    } = before
    let failure: unknown
    const failures = new Subject<{error: unknown} | undefined>()
    // Imperative calls retain the entry, but only readers justify retrying a failed request.
    const stopUnwatchedRetry = failures.pipe(
      switchMap((failed) =>
        failed
          ? context.state.observable.pipe(
              filter((state) => {
                const entry = state.entries[context.entryKey]
                return !entry?.subscribers.length && !entry?.detailSubscribers.length
              }),
              first(),
              map(() => {
                throw failed.error
              }),
            )
          : EMPTY,
      ),
    )
    // Reacquire the client on every retry so credential changes can recover the request.
    return defer(() =>
      getClientState(context.instance, {
        apiVersion: '2025-05-06',
        resource,
      }).observable.pipe(
        first(),
        switchMap((client) =>
          (kind === 'open'
            ? of({eventsByDocument: {}, nextCursor: before.nextCursor})
            : fetchDocumentsHistoryEvents(client, {
                documentIds,
                limit,
                ...(kind === 'more' ? {nextCursor: before.nextCursor} : {}),
              })
          ).pipe(map((page) => ({client, page}))),
        ),
      ),
    ).pipe(
      tap({
        error: (error: unknown) => failures.next({error}),
        next: () => failures.next(undefined),
      }),
      retryRead(getClientAuthState(context.instance), (error) => {
        failure = error
        setEntryError(context, error)
      }),
      // retryRead completes on terminal errors. loadMore and refetch still need to reject.
      throwIfEmpty(() => failure),
      switchMap(({client, page}) => {
        const raw = mergeHistoryStreams(page.eventsByDocument, currentEntry(context).raw)
        const patch = {
          raw,
          nextCursor:
            kind === 'more' || !hasLoadedHistory
              ? page.nextCursor
              : currentEntry(context).nextCursor,
        }
        if (kind === 'more') {
          updateTimeline(context, {...patch, error: currentEntry(context).open.error})
          return of(undefined)
        }
        // First-load lifecycle rows are visible before transactions or users settle.
        if (!before.data) updateTimeline(context, {...patch, error: undefined})
        return fetchHistoryOpenEdits(
          client,
          raw,
          currentEntry(context).resolvedOptions,
          currentEntry(context).open,
        ).pipe(
          tap((open) => updateTimeline(context, {...patch, open, error: open.error})),
          map(() => undefined),
        )
      }),
      takeUntil(stopUnwatchedRetry),
    )
  })
}

/*
 * Populate each entry with authors as they're added to the store.
 */
function watchAuthors(context: HistoryEntryContext) {
  return context.state.observable.pipe(
    map((state) => state.entries[context.entryKey]),
    filter((entry): entry is HistoryEntry => entry?.data !== undefined),
    map((entry) =>
      Array.from(
        new Set([
          ...collectHistoryAuthorIds(Object.values(entry.raw).flat()),
          ...Object.values(entry.open.transactions)
            .flat()
            .map((tx) => tx.author)
            .filter(Boolean),
        ]),
      ).sort(),
    ),
    distinctUntilChanged(
      (a, b) => a.length === b.length && a.every((id, index) => id === b[index]),
    ),
    switchMap((ids) => resolveHistoryAuthors(context.instance, context.key.resource, ids)),
    tap((authors) => updateTimeline(context, {authors})),
  )
}

/*
 * Update history entries as documents change.
 */
function watchChanges(context: HistoryEntryContext, source: DocumentChangeSource) {
  return source.observe(currentEntry(context).resolvedOptions.targetDocumentIds).pipe(
    retryRead(getClientAuthState(context.instance), (listenerError) =>
      updateHistoryEntry(context.state, context.entryKey, (entry) => ({...entry, listenerError})),
    ),
    // A connected signal after a retry may follow missed mutations.
    scan(
      (previous, event) => ({
        connected: previous.connected || event.type === 'connected',
        refresh: event.type !== 'connected' || previous.connected,
      }),
      {connected: false, refresh: false},
    ),
    filter((event) => event.refresh),
    throttleTime(1000, undefined, {leading: false, trailing: true}),
  )
}

function createSession(context: HistoryEntryContext, source: DocumentChangeSource): HistorySession {
  const commands = new Subject<Command>()
  const pending = new Set<AsyncSubject<void>>()
  let loadMore: Promise<void> | undefined
  let queuedRefresh: Promise<void> | undefined

  const subscription = commands
    .pipe(
      concatMap(({kind, result}) => {
        // Changes during this request may need one more refresh after it finishes.
        if (kind === 'refresh') queuedRefresh = undefined
        return loadHistoryPage(context, kind).pipe(
          tap({
            complete: () => {
              result.next(undefined)
              result.complete()
            },
          }),
          catchError((error: unknown) => {
            setEntryError(context, error)
            result.error(error)
            return EMPTY
          }),
          finalize(() => pending.delete(result)),
        )
      }),
    )
    .subscribe()

  const enqueue = (kind: HistoryLoadMode): Promise<void> => {
    if (kind === 'more' && loadMore) return loadMore
    if (kind === 'refresh' && queuedRefresh) return queuedRefresh
    const result = new AsyncSubject<void>()
    const promise = firstValueFrom(result)
    pending.add(result)
    if (kind === 'refresh') queuedRefresh = promise
    commands.next({kind, result})
    if (kind === 'more') {
      loadMore = promise
      const clear = () => {
        loadMore = undefined
      }
      promise.then(clear, clear)
    }
    return promise
  }
  subscription.add(
    merge(
      watchAuthors(context),
      context.state.observable.pipe(
        filter(() => needsOpenContinuation(context)),
        exhaustMap(() =>
          defer(() => enqueue('open')).pipe(
            expand(() => (needsOpenContinuation(context) ? defer(() => enqueue('open')) : EMPTY)),
            catchError(() => EMPTY),
          ),
        ),
      ),
      watchChanges(context, source).pipe(
        switchMap(() => defer(() => enqueue('refresh')).pipe(catchError(() => EMPTY))),
      ),
    ).subscribe(),
  )
  return {
    enqueue,
    dispose: () => {
      const unfinished = Array.from(pending)
      subscription.unsubscribe()
      commands.complete()
      for (const result of unfinished) {
        result.error(new DOMException('The operation was aborted.', 'AbortError'))
      }
    },
  }
}

function needsOpenContinuation(context: HistoryEntryContext): boolean {
  const entry = currentEntry(context)
  return Boolean(
    entry?.data &&
    entry.detailSubscribers.length &&
    entry.open.fromTransaction &&
    !entry.open.complete &&
    entry.open.error === undefined,
  )
}

const historyStore = defineStore<HistoryStoreState, HistoryStoreContext['key']>({
  name: 'History',
  getInitialState: () => ({entries: {}}),
  initialize: (context) => {
    const source = acquireDocumentChangeSource(context.instance, context.key.resource)
    const sessions = new Map<string, HistorySession>()
    sessionsByStore.set(context.state, sessions)
    // Like projection subscriptions, diff the active keys so unrelated entries keep running.
    const subscription = context.state.observable
      .pipe(
        map((state) => Object.keys(state.entries)),
        distinctUntilChanged(
          (a, b) => a.length === b.length && a.every((key, index) => key === b[index]),
        ),
        startWith([] as string[]),
        pairwise(),
        mergeMap(([previous, next]) => next.filter((key) => !previous.includes(key))),
        mergeMap((key) =>
          defer(() => {
            const session = createSession({...context, entryKey: key}, source)
            sessions.set(key, session)
            session.initial = session.enqueue('refresh')
            // Initial errors are surfaced by the timeline reader, not an unhandled promise.
            void session.initial.catch(() => {})
            return context.state.observable.pipe(
              filter((state) => !state.entries[key]),
              first(),
              ignoreElements(),
              finalize(() => {
                sessions.delete(key)
                session.dispose()
              }),
            )
          }),
        ),
      )
      .subscribe()
    return () => {
      subscription.unsubscribe()
      source.release()
      sessionsByStore.delete(context.state)
    }
  },
})

const eventEntryAction = createStateSourceAction({
  selector: ({state}: SelectorContext<HistoryStoreState>, snapshot: HistoryEntrySnapshot) =>
    state.entries[getHistoryEntryKey(snapshot.resolvedOptions)],
  onSubscribe: (context: HistoryStoreContext, snapshot: HistoryEntrySnapshot) =>
    subscribeHistoryEntry(context, snapshot.resolvedOptions, 'detail', {
      // Preserve resolved mode: resolving an explicit version again with its default
      // perspective filled in would select the unified drafts timeline.
      resolvedOptions: snapshot.resolvedOptions,
      raw: snapshot.raw,
      open: snapshot.open,
      authors: snapshot.authors,
      nextCursor: snapshot.nextCursor,
    }),
})

/** Retains and observes an event's originating entry using its saved snapshot. @internal */
export const getHistoryEventEntryState = bindActionByResource(
  historyStore,
  (
    context,
    options: {
      resource: HistoryEntrySnapshot['resolvedOptions']['resource']
      snapshot: HistoryEntrySnapshot
    },
  ) => eventEntryAction(context, options.snapshot),
)

/* @__NO_SIDE_EFFECTS__ */
function createHistoryReader<T>(select: (entry: HistoryEntry | undefined) => T): HistoryReader<T> {
  const action = createStateSourceAction({
    selector: (
      {state, instance}: SelectorContext<HistoryStoreState>,
      options: DocumentHistoryOptions,
    ) =>
      select(state.entries[getHistoryEntryKey(resolveDocumentHistoryOptions(instance, options))]),
    onSubscribe: subscribeHistoryEntry,
  })
  return bindActionByResource(historyStore, (context, options: DocumentHistoryOptions) =>
    action(context, {...options, resource: context.key.resource}),
  )
}

/**
 * Observes one document's timeline, newest first. Undefined until lifecycle history loads.
 * Author profiles fill in afterwards (as new data for subscribers).
 * Initial failures will throw. Later failures will retain the timeline.
 *
 * @internal
 */
export const getDocumentHistoryState = createHistoryReader((entry) => {
  if (!entry?.data && entry?.error !== undefined) throw entry.error
  return entry?.data
})

/**
 * Whether the History API supplied a cursor for another page.
 *
 * @internal
 */
export const getDocumentHistoryHasMoreState = createHistoryReader((entry) =>
  Boolean(entry?.nextCursor),
)

/**
 * Non-fatal transaction, pagination, refetch, or listener failure after history loads.
 * Also reports when the open-edit page budget leaves newer edits unloaded; refetch to continue.
 * Load and open-edit failures take precedence over listener failures.
 *
 * @internal
 */
export const getDocumentHistoryErrorState = createHistoryReader((entry) =>
  entry?.data ? (entry.error ?? openError(entry.open) ?? entry.listenerError) : undefined,
)

function abortStream(signal?: AbortSignal) {
  return signal
    ? defer(() => {
        if (signal.aborted) throw new DOMException('The operation was aborted.', 'AbortError')
        return fromEvent(signal, 'abort').pipe(
          tap(() => {
            throw new DOMException('The operation was aborted.', 'AbortError')
          }),
        )
      })
    : EMPTY
}

/**
 * Waits for lifecycle history, holding a temporary subscription to its entry.
 *
 * @internal
 */
export function resolveDocumentHistory(
  instance: SanityInstance,
  options: DocumentHistoryOptions & {signal?: AbortSignal},
): Promise<DocumentHistoryEvent[]> {
  return firstValueFrom(
    getDocumentHistoryState(instance, options).observable.pipe(
      filter((data): data is DocumentHistoryEvent[] => data !== undefined),
      takeUntil(abortStream(options.signal)),
    ),
  )
}

function enqueueHistoryLoad(
  context: HistoryStoreContext,
  options: DocumentHistoryOptions,
  kind: HistoryLoadMode,
): Promise<void> {
  const scopedOptions = {...options, resource: context.key.resource}
  const entryKey = getHistoryEntryKey(
    resolveDocumentHistoryOptions(context.instance, scopedOptions),
  )
  const existed = Boolean(context.state.get().entries[entryKey])
  if (kind === 'more' && !existed) return Promise.resolve()
  const release = subscribeHistoryEntry(context, scopedOptions, 'imperative')
  const session = sessionsByStore.get(context.state)!.get(entryKey)!
  const promise = existed ? session.enqueue(kind) : session.initial!
  promise.then(release, release)
  return promise
}

/**
 * @remarks
 * Loads the next API cursor once, retaining the current timeline on failure.
 *
 * @internal
 */
export const loadMoreDocumentHistory: HistoryOperation = bindActionByResource(
  historyStore,
  (context, options) => enqueueHistoryLoad(context, options, 'more'),
)

/**
 * Reloads and merges the newest page, retaining older pages and their cursor.
 *
 * @internal
 */
export const refetchDocumentHistory: HistoryOperation = bindActionByResource(
  historyStore,
  (context, options) => enqueueHistoryLoad(context, options, 'refresh'),
)
