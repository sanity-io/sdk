import {
  catchError,
  defer,
  distinctUntilChanged,
  filter,
  finalize,
  first,
  ignoreElements,
  map,
  merge,
  NEVER,
  type Observable,
  of,
  repeat,
  shareReplay,
  Subject,
  switchMap,
  takeUntil,
  tap,
  timer,
} from 'rxjs'

import {getClientState} from '../client/clientStore'
import {type DocumentResource} from '../config/sanityConfig'
import {bindActionByResource, type BoundResourceKey} from '../store/createActionBinder'
import {type StoreState} from '../store/createStoreState'
import {defineStore, type StoreContext} from '../store/defineStore'
import {setCleanupTimeout} from '../utils/setCleanupTimeout'
import {type TransactionLoadResult} from './historyClient'
import {type HistoryEventRange} from './historyEventMeta'
import {
  fetchHistoryWindow,
  type HistoryWindowLoadResult,
  validateHistoryWindow,
} from './historyWindowLoader'

// Freshness never expires for complete windows; unused windows are still collected.
const WINDOW_RETAIN_MS = 5 * 60 * 1000

/**
 * Options for a bounded load of one closed event's transactions.
 *
 * @internal
 */
export interface HistoryWindowOptions {
  /** Resource containing the exact document copy. Defaults to the instance's resource. */
  resource?: DocumentResource
  /** Inclusive, fixed bounds. Open ranges are rejected. */
  range: HistoryEventRange
  /** Maximum number of 50-entry pages in this load. Defaults to ten. */
  maxPages?: number
  /** Contiguous progress starting at or before the opening bound, from the same lifecycle. */
  preloaded?: TransactionLoadResult
}

interface WindowStoreState {
  windows: Record<string, HistoryWindowLoadResult | undefined>
}

interface WindowSession {
  readers: number
  keys: Set<string>
  request?: Observable<HistoryWindowLoadResult>
  cleanup?: ReturnType<typeof setTimeout>
}

interface WindowRuntime {
  sessions: Map<string, WindowSession>
  disposed: Subject<void>
}

type WindowContext = StoreContext<WindowStoreState, BoundResourceKey>
const runtimes = new WeakMap<StoreState<WindowStoreState>, WindowRuntime>()

function windowKey(
  range: Pick<HistoryEventRange, 'documentId' | 'fromTransaction' | 'toTransaction'>,
) {
  return JSON.stringify([range.documentId, range.fromTransaction, range.toTransaction])
}

function saveProgress(
  {state}: WindowContext,
  session: WindowSession,
  result: HistoryWindowLoadResult,
): void {
  // Once backward discovery proves the full window, known-bound requests can reuse it too.
  const key = windowKey(result)
  const sessions = runtimes.get(state)!.sessions
  if (result.complete && !sessions.has(key)) {
    sessions.set(key, session)
    session.keys.add(key)
  }
  state.set('historyWindowProgress', ({windows}) => ({
    windows: {...windows, ...Object.fromEntries([...session.keys].map((alias) => [alias, result]))},
  }))
}

function releaseWindow(context: WindowContext, session: WindowSession): void {
  if (--session.readers) return
  session.cleanup = setCleanupTimeout(() => {
    const runtime = runtimes.get(context.state)
    if (!runtime) return
    for (const key of session.keys) runtime.sessions.delete(key)
    context.state.set('collectHistoryWindow', ({windows}) => ({
      windows: Object.fromEntries(
        Object.entries(windows).filter(([key]) => !session.keys.has(key)),
      ),
    }))
  }, WINDOW_RETAIN_MS)
}

function windowRequest(
  context: WindowContext,
  options: HistoryWindowOptions,
  key: string,
  session: WindowSession,
): Observable<HistoryWindowLoadResult> {
  const cached = context.state.get().windows[key]
  if (cached?.complete) return of(cached)
  if (session.request) return session.request
  const runtime = runtimes.get(context.state)!
  const clearRequest = () => {
    if (session.request === request) session.request = undefined
  }
  const request: Observable<HistoryWindowLoadResult> = defer(
    () =>
      getClientState(context.instance, {
        apiVersion: '2025-05-06',
        resource: context.key.resource,
      }).observable,
  ).pipe(
    first(),
    switchMap((client) => fetchHistoryWindow(client, options.range, cached, options.maxPages)),
    catchError((error: unknown) =>
      of({
        documentId: options.range.documentId,
        fromTransaction: options.range.fromTransaction,
        toTransaction: options.range.toTransaction,
        ...cached,
        transactions: cached?.transactions ?? [],
        complete: false,
        exhausted: cached?.exhausted ?? false,
        error,
      }),
    ),
    tap({next: (result) => saveProgress(context, session, result), complete: clearRequest}),
    finalize(clearRequest),
    takeUntil(runtime.disposed),
    shareReplay({bufferSize: 1, refCount: true}),
  )
  session.request = request
  return request
}

function preloadedWindow(
  range: HistoryEventRange,
  preloaded: TransactionLoadResult,
): HistoryWindowLoadResult | undefined {
  if (!range.fromTransaction) return undefined
  const start = preloaded.transactions.findIndex((tx) => tx.id === range.fromTransaction)
  const end = preloaded.transactions.findIndex((tx) => tx.id === range.toTransaction)
  if (start < 0 || (end >= 0 && end < start)) return undefined
  const transactions = preloaded.transactions.slice(start, end < 0 ? undefined : end + 1)
  return {
    documentId: range.documentId,
    fromTransaction: range.fromTransaction,
    toTransaction: range.toTransaction,
    transactions,
    nextCursor: end < 0 ? preloaded.nextCursor : range.toTransaction,
    complete: end >= start,
    exhausted: false,
  }
}

function seedWindow(context: WindowContext, options: HistoryWindowOptions, session: WindowSession) {
  if (!options.preloaded || session.request) return
  const result = preloadedWindow(options.range, options.preloaded)
  if (!result) return
  const cached = context.state.get().windows[windowKey(options.range)]
  if (cached && (cached.complete || cached.transactions.length >= result.transactions.length))
    return
  saveProgress(context, session, result)
}

function subscribeWindow(
  context: WindowContext,
  options: HistoryWindowOptions,
  continuous: boolean,
) {
  validateHistoryWindow(options.range, options.maxPages)
  return defer(() => {
    const runtime = runtimes.get(context.state)!
    const key = windowKey(options.range)
    let session = runtime.sessions.get(key)
    if (!session) {
      session = {readers: 0, keys: new Set([key])}
      runtime.sessions.set(key, session)
    }
    clearTimeout(session.cleanup)
    session.readers++
    const retained = session
    seedWindow(context, options, retained)
    let latest: HistoryWindowLoadResult | undefined
    const request = defer(() => windowRequest(context, options, key, retained))
    return (
      continuous
        ? merge(
            context.state.observable.pipe(
              map(({windows}) => windows[key]),
              filter((result): result is HistoryWindowLoadResult => result !== undefined),
              distinctUntilChanged(),
            ),
            request.pipe(
              tap((result) => {
                latest = result
              }),
              // Yield between bounded batches. Errors and exhausted history wait for an explicit retry.
              repeat({
                delay: () =>
                  latest?.complete || latest?.exhausted || latest?.error !== undefined
                    ? NEVER
                    : timer(0),
              }),
              ignoreElements(),
            ),
          )
        : request
    ).pipe(
      takeUntil(runtime.disposed),
      finalize(() => releaseWindow(context, retained)),
    )
  })
}

const historyWindowStore = defineStore<WindowStoreState, BoundResourceKey>({
  name: 'HistoryWindows',
  getInitialState: () => ({windows: {}}),
  initialize: ({state}) => {
    const runtime: WindowRuntime = {sessions: new Map(), disposed: new Subject<void>()}
    runtimes.set(state, runtime)
    return () => {
      runtime.disposed.next()
      runtime.disposed.complete()
      for (const session of new Set(runtime.sessions.values())) clearTimeout(session.cleanup)
      runtimes.delete(state)
    }
  },
})

/**
 * Loads one bounded batch of a closed transaction window, emitting each page's progress.
 * Concurrent subscribers share the request; cancellation preserves pages already emitted.
 * Later loads resume partial windows. Complete windows never refetch while retained, and all
 * unused windows are collected five minutes after their last load subscription ends.
 * This cache is scoped by resource, exact document copy, and inclusive transaction bounds.
 *
 * @internal
 */
export const loadHistoryWindow = bindActionByResource(
  historyWindowStore,
  (context, options: HistoryWindowOptions): Observable<HistoryWindowLoadResult> => {
    return subscribeWindow(context, options, false)
  },
)

/**
 * Continues closed-window batches while subscribed and retains the result until released.
 * Request failures and unprovable boundaries stop automatic continuation without losing progress.
 * @internal
 */
export const observeHistoryWindow = bindActionByResource(
  historyWindowStore,
  (context, options: HistoryWindowOptions) => subscribeWindow(context, options, true),
)
