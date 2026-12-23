import {type ClientParams, type ResponseQueryOptions} from '@sanity/client'
import {
  catchError,
  combineLatest,
  distinctUntilChanged,
  EMPTY,
  filter,
  first,
  firstValueFrom,
  groupBy,
  map,
  mergeMap,
  NEVER,
  Observable,
  of,
  pairwise,
  race,
  share,
  startWith,
  switchMap,
  tap,
} from 'rxjs'

import {getClientAuthState} from '../auth/authStore'
import {withProjectAccessMessage} from '../auth/projectAccessError'
import {getClientState} from '../client/clientStore'
import {type LiveConnectionState, observeLiveEvents} from '../client/liveEvents'
import {type FailedReadAttempt, retryRead} from '../client/retry'
import {type DatasetHandle} from '../config/sanityConfig'
import {getPerspectiveState} from '../releases/getPerspectiveState'
import {isReleasePerspective} from '../releases/utils/isReleasePerspective'
import {bindActionByResource, type BoundResourceKey} from '../store/createActionBinder'
import {type SanityInstance} from '../store/createSanityInstance'
import {
  createStateSourceAction,
  type SelectorContext,
  type StateSource,
} from '../store/createStateSourceAction'
import {type StoreState} from '../store/createStoreState'
import {defineStore, type StoreContext} from '../store/defineStore'
import {type ResolveQueryResult} from '../typegen/resolve'
import {randomId} from '../utils/ids'
import {setCleanupTimeout} from '../utils/setCleanupTimeout'
import {
  QUERY_STATE_CLEAR_DELAY,
  QUERY_STORE_API_VERSION,
  QUERY_STORE_DEFAULT_PERSPECTIVE,
} from './queryStoreConstants'
import {
  addSubscriber,
  bumpRetryNonce,
  type QueryStoreState,
  removeSubscriber,
  setFailedAttempt,
  setLastLiveEventId,
  setLastLiveEventIdOnStatusQueries,
  setLiveConnectionState,
  setQueryData,
  setQueryError,
  STATUS_SUBSCRIBER_PREFIX,
} from './reducers'

/**
 * @beta
 */
export interface QueryOptions<
  TQuery extends string = string,
  TDataset extends string = string,
  TProjectId extends string = string,
>
  extends
    Pick<ResponseQueryOptions, 'useCdn' | 'cache' | 'next' | 'cacheMode' | 'tag'>,
    DatasetHandle<TDataset, TProjectId> {
  query: TQuery
  /**
   * The query's parameters. For a query carrying a `__groqParams` brand, such as the default
   * export of a `.groq` file imported through `@sanity-labs/groq-content-mapper`, these are
   * checked against the branded params type (experimental).
   *
   * `any` satisfies that brand check and would type `params` as `any`. It keeps the open
   * record, which is what an untyped query accepted before. See {@link ResolveQueryResult}
   * for why the check is written this way.
   */
  params?: boolean extends (TQuery extends never ? true : false)
    ? Record<string, unknown>
    : ClientParams<TQuery, Record<string, unknown>>
}

/**
 * @beta
 */
export interface ResolveQueryOptions<
  TQuery extends string = string,
  TDataset extends string = string,
  TProjectId extends string = string,
> extends QueryOptions<TQuery, TDataset, TProjectId> {
  signal?: AbortSignal
}

const EMPTY_ARRAY: never[] = []

/** @internal */
export const getQueryKey = (instance: SanityInstance, options: QueryOptions): string =>
  JSON.stringify(normalizeOptionsWithPerspective(instance, options))
/** @internal */
export const parseQueryKey = (key: string): QueryOptions => JSON.parse(key)

/**
 * Ensures the query key includes an effective perspective so that
 * implicit differences (e.g. different instance.config.perspective)
 * don't collide in the dataset-scoped store.
 *
 * Since perspectives are unique, we can depend on the release stacks
 * to be correct when we retrieve the results.
 *
 */
function normalizeOptionsWithPerspective(
  instance: SanityInstance,
  options: QueryOptions,
): QueryOptions {
  if (options.perspective !== undefined) return options
  const instancePerspective = instance.config.perspective
  return {
    ...options,
    perspective:
      instancePerspective !== undefined ? instancePerspective : QUERY_STORE_DEFAULT_PERSPECTIVE,
  }
}

const queryStore = defineStore<QueryStoreState, BoundResourceKey>({
  name: 'QueryStore',
  getInitialState: () => ({queries: {}}),
  initialize(context) {
    const subscription = listenForNewSubscribersAndFetch(context)
    return () => subscription.unsubscribe()
  },
  upstream: (context) => listenToLiveClientAndSetLastLiveEventIds(context),
})

const errorHandler = (state: StoreState<{error?: unknown}>) => {
  return (error: unknown): void => state.set('setError', {error})
}

const listenForNewSubscribersAndFetch = ({state, instance}: StoreContext<QueryStoreState>) => {
  return state.observable
    .pipe(
      map((s) => new Set(Object.keys(s.queries))),
      distinctUntilChanged((curr, next) => {
        if (curr.size !== next.size) return false
        return Array.from(next).every((i) => curr.has(i))
      }),
      startWith(new Set<string>()),
      pairwise(),
      mergeMap(([curr, next]) => {
        const added = Array.from(next).filter((i) => !curr.has(i))
        const removed = Array.from(curr).filter((i) => !next.has(i))

        return [
          ...added.map((key) => ({key, added: true})),
          ...removed.map((key) => ({key, added: false})),
        ]
      }),
      groupBy((i) => i.key),
      mergeMap((group$) =>
        group$.pipe(
          switchMap((e) => {
            if (!e.added) return EMPTY

            const lastLiveEventId$ = state.observable.pipe(
              map((s) => s.queries[group$.key]?.lastLiveEventId),
              distinctUntilChanged(),
            )
            const {
              query,
              params,
              projectId,
              dataset,
              tag,
              resource,
              perspective: perspectiveFromOptions,
              ...restOptions
            } = parseQueryKey(group$.key)

            // Short-circuit perspective resolution for non-release perspectives to avoid
            // touching the releases store (and its initialization) unnecessarily.
            const perspective$ = isReleasePerspective(perspectiveFromOptions)
              ? getPerspectiveState(instance, {
                  perspective: perspectiveFromOptions,
                  resource,
                }).observable.pipe(filter(Boolean))
              : of(perspectiveFromOptions ?? QUERY_STORE_DEFAULT_PERSPECTIVE)

            const client$ = getClientState(instance, {
              apiVersion: QUERY_STORE_API_VERSION,
              projectId,
              dataset,
              resource,
            }).observable

            // `retryQuery` bumps the nonce: restarting here drops a pending backoff and resets
            // the retry count. Without a call it emits once, so the fetch starts as before.
            const retryNonce$ = state.observable.pipe(
              filter((s) => s.queries[group$.key] !== undefined),
              map((s) => s.queries[group$.key]?.retryNonce),
              distinctUntilChanged(),
            )

            const fetch$ = combineLatest({
              lastLiveEventId: lastLiveEventId$,
              client: client$,
              perspective: perspective$,
            }).pipe(
              switchMap(({lastLiveEventId, client, perspective}) =>
                client.observable.fetch(query, params, {
                  ...restOptions,
                  perspective,
                  filterResponse: false,
                  returnQuery: false,
                  lastLiveEventId,
                  tag,
                }),
              ),
              tap(({result, syncTags}) => {
                state.set('setQueryData', setQueryData(group$.key, result, syncTags))
              }),
              // Retry inside the per-event stream: erroring the group pipe would
              // complete the group's subscription, and since `groupBy` above never
              // removes its group subjects, re-adding the key would emit into a
              // subject with no subscribers — the key could never be fetched again.
              retryRead(
                getClientAuthState(instance),
                (error) =>
                  state.set(
                    'setQueryError',
                    setQueryError(group$.key, withProjectAccessMessage(instance, error)),
                  ),
                undefined,
                // The same error `getQueryState` throws, with the project access message
                ({error, ...attempt}) =>
                  state.set(
                    'setFailedAttempt',
                    setFailedAttempt(group$.key, {
                      ...attempt,
                      error: withProjectAccessMessage(instance, error),
                    }),
                  ),
              ),
            )

            return retryNonce$.pipe(switchMap(() => fetch$))
          }),
        ),
      ),
    )
    .subscribe({error: errorHandler(state)})
}

const listenToLiveClientAndSetLastLiveEventIds = ({
  state,
  instance,
  key: {resource},
}: StoreContext<QueryStoreState, BoundResourceKey>) => {
  // A restart on the first connection says nothing about missed messages: the queries were just fetched
  let connected = false
  const liveMessages$ = observeLiveEvents(instance, {
    resource,
    // Surface CORS errors as store state (handled by the Cors Error
    // component) instead of erroring the stream: a stream error here would
    // reach the outer subscription's errorHandler, set the store-wide
    // `state.error`, and permanently brick every query selector.
    onCorsError: (error) => state.set('setError', {error}),
    onConnectionState: (live) => {
      // A new connection, after a reopen or a token change, is a first connection again
      if (live === 'connecting') connected = false
      connected ||= live === 'connected'
      state.set('setLiveConnectionState', setLiveConnectionState(live))
    },
    onRestart: (id) => {
      if (!connected) return
      state.set('setLastLiveEventIdOnStatusQueries', setLastLiveEventIdOnStatusQueries(id))
    },
  }).pipe(share())

  return state.observable
    .pipe(
      mergeMap((s) => Object.entries(s.queries)),
      groupBy(([key]) => key),
      mergeMap((group$) => {
        const syncTags$ = group$.pipe(
          map(([, queryState]) => queryState),
          map((i) => i?.syncTags ?? EMPTY_ARRAY),
          distinctUntilChanged(),
        )

        return combineLatest([liveMessages$, syncTags$]).pipe(
          filter(([message, syncTags]) => message.tags.some((tag) => syncTags.includes(tag))),
          tap(([message]) => {
            state.set('setLastLiveEventId', setLastLiveEventId(group$.key, message.id))
          }),
        )
      }),
    )
    .subscribe({error: errorHandler(state)})
}

/**
 * Returns the state source for a query.
 *
 * This function returns a state source that represents the current result of a GROQ query.
 * Subscribing to the state source will instruct the SDK to fetch the query (if not already fetched)
 * and will keep the query live using the Live content API (considering sync tags) to provide up-to-date results.
 * When the last subscriber is removed, the query state is automatically cleaned up from the store.
 *
 * Note: This functionality is for advanced users who want to build their own framework integrations.
 * Our SDK also provides a React integration (useQuery hook) for convenient usage.
 *
 * Note: Automatic cleanup can interfere with React Suspense because if a component suspends while being the only subscriber,
 * cleanup might occur unexpectedly. In such cases, consider using `resolveQuery` instead.
 *
 * @beta
 */
export function getQueryState<
  TQuery extends string = string,
  TDataset extends string = string,
  TProjectId extends string = string,
>(
  instance: SanityInstance,
  queryOptions: QueryOptions<TQuery, TDataset, TProjectId>,
): StateSource<ResolveQueryResult<TQuery, `${TProjectId}.${TDataset}`> | undefined>

/**
 * `TQuery` is never written at a call site. With `TData` given it stays `string`, so params are
 * the open record; without it, it is inferred, so a branded query's params are still checked.
 *
 * @beta
 */
export function getQueryState<TData, TQuery extends string = string>(
  instance: SanityInstance,
  queryOptions: QueryOptions<TQuery>,
): StateSource<TData | undefined>

/** @beta */
export function getQueryState<TQuery extends string = string>(
  instance: SanityInstance,
  queryOptions: QueryOptions<TQuery>,
): StateSource<unknown>

/** @beta */
export function getQueryState(
  ...args: Parameters<typeof _getQueryState>
): ReturnType<typeof _getQueryState> {
  return _getQueryState(...args)
}
const _getQueryState = bindActionByResource(
  queryStore,
  createStateSourceAction({
    selector: ({state, instance}: SelectorContext<QueryStoreState>, options: QueryOptions) => {
      if (state.error) throw state.error
      const key = getQueryKey(instance, options)
      const queryState = state.queries[key]
      if (queryState?.error) throw queryState.error
      return queryState?.result
    },
    onSubscribe: subscribeToQuery,
  }),
)

function subscribeToQuery(
  {state, instance}: StoreContext<QueryStoreState>,
  options: QueryOptions,
  idPrefix = '',
): () => void {
  const subscriptionId = `${idPrefix}${randomId(16)}`
  const key = getQueryKey(instance, options)

  state.set('addSubscriber', addSubscriber(key, subscriptionId))

  return () => {
    // this runs on unsubscribe
    setCleanupTimeout(
      () => state.set('removeSubscriber', removeSubscriber(key, subscriptionId)),
      QUERY_STATE_CLEAR_DELAY,
    )
  }
}

/**
 * The fetch and live connection status of a query, from {@link getQueryStatus}.
 *
 * @beta
 */
export interface QueryStatus<TData = unknown> {
  /** The latest result, kept while later fetches fail. `undefined` until the first fetch succeeds. */
  data: TData | undefined
  /**
   * The latest failed fetch, reported from its first failure on. Cleared once a fetch succeeds or
   * `retryQuery` is called.
   */
  error: unknown
  /**
   * How the latest failure is retried: `transient` after a backoff, `session` and `access` once
   * the token changes, `blocked` once the browser is back online, `terminal` not at all.
   */
  failure: 'transient' | 'session' | 'blocked' | 'access' | 'terminal' | undefined
  /** How many fetches in a row have failed. `0` after a success. */
  retryCount: number
  /** Whether {@link getQueryState} throws for this query now. */
  throwing: boolean
  /**
   * Whether a fetch is on its way without another call to `retryQuery`: a retry is scheduled, or
   * a `retryQuery` fetch hasn't settled yet.
   */
  retrying: boolean
  /** When the next retry is sent, in milliseconds since the epoch, if it waits on a timer. */
  nextRetryAt: number | undefined
  /** The state of the live connection that refetches the query when its documents change. */
  live: LiveConnectionState
}

/**
 * Returns a state source for a query's result and fetch status. Subscribing fetches the query and
 * keeps it live, the same as {@link getQueryState}, but the source never throws: a failed fetch is
 * reported in the status, next to the last result.
 *
 * @beta
 */
export function getQueryStatus<TData = unknown>(
  instance: SanityInstance,
  queryOptions: QueryOptions,
): StateSource<QueryStatus<TData>> {
  const source = _getQueryStatus(instance, queryOptions) as StateSource<QueryStatus<TData>>
  // The selector builds a new object on every read. Return the previous one while it is equal, so
  // `getCurrent` is a stable snapshot, which `useSyncExternalStore` requires.
  let last: QueryStatus<TData> | undefined
  const getCurrent = () => {
    const next = source.getCurrent()
    if (last === undefined || !shallowEqual(last, next)) last = next
    return last
  }
  return {...source, getCurrent}
}

const _getQueryStatus = bindActionByResource(
  queryStore,
  createStateSourceAction({
    selector: ({state, instance}: SelectorContext<QueryStoreState>, options: QueryOptions) => {
      const queryState = state.queries[getQueryKey(instance, options)]
      // What `getQueryState` throws, which can be a store-wide error with no failed attempt
      const thrown = state.error ?? queryState?.error
      const attempt = queryState?.failedAttempt
      return {
        data: queryState?.result,
        throwing: thrown !== undefined,
        live: state.live ?? 'connecting',
        ...attemptStatus(attempt, queryState?.retryPending === true),
        error: attempt ? attempt.error : thrown,
      } satisfies QueryStatus
    },
    // Marked, so a live `restart` refetches only the queries a status subscriber watches
    onSubscribe: (context, options: QueryOptions) =>
      subscribeToQuery(context, options, STATUS_SUBSCRIBER_PREFIX),
    isEqual: shallowEqual,
  }),
)

function attemptStatus(
  attempt: FailedReadAttempt | undefined,
  retryPending: boolean,
): Pick<QueryStatus, 'failure' | 'retryCount' | 'retrying' | 'nextRetryAt'> {
  if (!attempt) {
    return {failure: undefined, retryCount: 0, retrying: retryPending, nextRetryAt: undefined}
  }
  return {
    failure: attempt.failure,
    retryCount: attempt.retryCount,
    retrying: attempt.failure !== 'terminal',
    nextRetryAt: attempt.retryAt,
  }
}

function shallowEqual(a: QueryStatus, b: QueryStatus): boolean {
  return (Object.keys(a) as (keyof QueryStatus)[]).every((k) => Object.is(a[k], b[k]))
}

/**
 * Fetches a query again now, without waiting for a pending retry. This also refetches a query
 * whose fetch failed in a way that isn't retried, like a 400. The retry count starts again from
 * zero, and the error is cleared, so {@link getQueryState} stops throwing it until the new fetch
 * fails in a way that is shown. Does nothing for a query with no subscribers.
 *
 * @beta
 */
export const retryQuery = bindActionByResource(
  queryStore,
  ({state, instance}, options: QueryOptions): void => {
    state.set('bumpRetryNonce', bumpRetryNonce(getQueryKey(instance, options)))
  },
)

/**
 * Resolves the result of a query without registering a lasting subscriber.
 *
 * This function fetches the result of a GROQ query and returns a promise that resolves with the query result.
 * It registers a temporary subscriber for the lifetime of the resolution (released shortly after the promise
 * settles), so the query state participates in normal cleanup even when no lasting subscriber ever attaches —
 * e.g. when a suspended component errors before committing. This makes it ideal for use with React Suspense,
 * where the returned promise is thrown to delay rendering until the query result becomes available.
 * Once the promise resolves, it is expected that a real subscriber will be added via `getQueryState` to manage ongoing updates.
 *
 * Additionally, an optional AbortSignal can be provided to cancel the query and immediately clear the associated state
 * if there are no other active subscribers.
 *
 * @beta
 */
export function resolveQuery<
  TQuery extends string = string,
  TDataset extends string = string,
  TProjectId extends string = string,
>(
  instance: SanityInstance,
  queryOptions: ResolveQueryOptions<TQuery, TDataset, TProjectId>,
): Promise<ResolveQueryResult<TQuery, `${TProjectId}.${TDataset}`>>

/**
 * `TQuery` is never written at a call site; see the matching {@link getQueryState} overload.
 *
 * @beta
 */
export function resolveQuery<TData, TQuery extends string = string>(
  instance: SanityInstance,
  queryOptions: ResolveQueryOptions<TQuery>,
): Promise<TData>
/** @beta */
export function resolveQuery(...args: Parameters<typeof _resolveQuery>): Promise<unknown> {
  return _resolveQuery(...args)
}
const _resolveQuery = bindActionByResource(
  queryStore,
  ({state, instance}, {signal, ...options}: ResolveQueryOptions) => {
    const normalized = normalizeOptionsWithPerspective(instance, options)
    const {getCurrent} = getQueryState(instance, normalized)
    const key = getQueryKey(instance, normalized)

    // Hold a temporary subscription for the lifetime of this resolution so the
    // key participates in normal cleanup. Without one, a fetch that errors
    // while a component is suspended leaves a subscriber-less key behind — the
    // component never commits, so no other subscriber exists — and its stored
    // error would be rethrown on every future mount without ever refetching.
    const subscriptionId = randomId(16)
    state.set('addSubscriber', addSubscriber(key, subscriptionId))

    const aborted$ = signal
      ? new Observable<void>((observer) => {
          const cleanup = () => {
            signal.removeEventListener('abort', listener)
          }

          const listener = () => {
            observer.error(new DOMException('The operation was aborted.', 'AbortError'))
            observer.complete()
            cleanup()
          }
          signal.addEventListener('abort', listener)

          return cleanup
        }).pipe(
          catchError((error) => {
            if (error instanceof Error && error.name === 'AbortError') {
              // Release immediately (not after the clear delay) so that when
              // this was the only subscriber, the key removal tears down the
              // in-flight request right away — e.g. when useQuery switches
              // to a different query
              state.set('removeSubscriber', removeSubscriber(key, subscriptionId))
            }
            throw error
          }),
        )
      : NEVER

    const resolved$ = state.observable.pipe(
      map(getCurrent),
      first((i) => i !== undefined),
    )

    const promise = firstValueFrom(race([resolved$, aborted$]))
    const releaseSubscriber = () => {
      setCleanupTimeout(() => {
        state.set('removeSubscriber', removeSubscriber(key, subscriptionId))
      }, QUERY_STATE_CLEAR_DELAY)
    }
    promise.then(releaseSubscriber, releaseSubscriber)
    return promise
  },
)
