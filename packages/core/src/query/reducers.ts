import {type LiveConnectionState} from '../client/liveEvents'
import {type FailedReadAttempt} from '../client/retry'
import {omitProperty} from '../utils/object'

interface QueryState {
  /** The latest failed attempt, cleared once a fetch succeeds. Read only by `getQueryStatus`. */
  failedAttempt?: FailedReadAttempt
  syncTags?: string[]
  result?: unknown
  error?: unknown
  lastLiveEventId?: string
  /** Bumped by `retryQuery` to restart the query's fetch. */
  retryNonce?: number
  /** Set by `retryQuery` until the restarted fetch succeeds or fails. Read only by `getQueryStatus`. */
  retryPending?: boolean
  subscribers: string[]
}

export interface QueryStoreState {
  queries: {[key: string]: QueryState | undefined}
  error?: unknown
  /** The live connection's state, `undefined` until it is first opened. */
  live?: LiveConnectionState
}

/** Prefix of the subscriber IDs that `getQueryStatus` adds. */
export const STATUS_SUBSCRIBER_PREFIX = 'status:'

/**
 * Sets `lastLiveEventId` on every query watched through `getQueryStatus`, which refetches them.
 * Queries read only through `getQueryState` keep their result.
 */
export const setLastLiveEventIdOnStatusQueries =
  (lastLiveEventId: string) =>
  (prev: QueryStoreState): QueryStoreState => {
    const watched = Object.entries(prev.queries).filter(([, query]) =>
      query?.subscribers.some((id) => id.startsWith(STATUS_SUBSCRIBER_PREFIX)),
    )
    if (!watched.length) return prev
    return watched.reduce((next, [key]) => setLastLiveEventId(key, lastLiveEventId)(next), prev)
  }

export const setLiveConnectionState =
  (live: LiveConnectionState) =>
  (prev: QueryStoreState): QueryStoreState =>
    prev.live === live ? prev : {...prev, live}

export const setQueryError =
  (key: string, error: unknown) =>
  (prev: QueryStoreState): QueryStoreState => {
    const prevQuery = prev.queries[key]
    if (!prevQuery) return prev
    // A cleared error ends the failure, so the failed attempt goes in the same update
    const failedAttempt = error === undefined ? undefined : prevQuery.failedAttempt
    if (prevQuery.error === error && prevQuery.failedAttempt === failedAttempt) return prev
    return {...prev, queries: {...prev.queries, [key]: {...prevQuery, error, failedAttempt}}}
  }

export const setFailedAttempt =
  (key: string, failedAttempt: FailedReadAttempt | undefined) =>
  (prev: QueryStoreState): QueryStoreState => {
    const prevQuery = prev.queries[key]
    if (!prevQuery || prevQuery.failedAttempt === failedAttempt) return prev
    return {
      ...prev,
      queries: {...prev.queries, [key]: {...prevQuery, failedAttempt, retryPending: undefined}},
    }
  }

export const bumpRetryNonce =
  (key: string) =>
  (prev: QueryStoreState): QueryStoreState => {
    const prevQuery = prev.queries[key]
    if (!prevQuery) return prev
    const retryNonce = (prevQuery.retryNonce ?? 0) + 1
    return {
      ...prev,
      queries: {
        ...prev.queries,
        [key]: {...prevQuery, retryNonce, retryPending: true, failedAttempt: undefined},
      },
    }
  }

export const setQueryData =
  (key: string, result: unknown, syncTags?: string[]) =>
  (prev: QueryStoreState): QueryStoreState => {
    const prevQuery = prev.queries[key]
    if (!prevQuery) return prev
    return {
      ...prev,
      queries: {
        ...prev.queries,
        [key]: {
          ...prevQuery,
          result: result ?? null,
          syncTags,
          retryPending: undefined,
          // A shown error is cleared right after this, together with its failed attempt
          failedAttempt: prevQuery.error === undefined ? undefined : prevQuery.failedAttempt,
        },
      },
    }
  }

export const setLastLiveEventId =
  (key: string, lastLiveEventId: string) =>
  (prev: QueryStoreState): QueryStoreState => {
    const prevQuery = prev.queries[key]
    if (!prevQuery) return prev
    return {...prev, queries: {...prev.queries, [key]: {...prevQuery, lastLiveEventId}}}
  }

export const addSubscriber =
  (key: string, subscriptionId: string) =>
  (prev: QueryStoreState): QueryStoreState => {
    const prevQuery = prev.queries[key]
    const subscribers = [...(prevQuery?.subscribers ?? []), subscriptionId]
    return {...prev, queries: {...prev.queries, [key]: {...prevQuery, subscribers}}}
  }

export const removeSubscriber =
  (key: string, subscriptionId: string) =>
  (prev: QueryStoreState): QueryStoreState => {
    const prevQuery = prev.queries[key]
    if (!prevQuery) return prev
    const subscribers = prevQuery.subscribers.filter((id) => id !== subscriptionId)
    if (!subscribers.length) return {...prev, queries: omitProperty(prev.queries, key)}
    return {...prev, queries: {...prev.queries, [key]: {...prevQuery, subscribers}}}
  }
