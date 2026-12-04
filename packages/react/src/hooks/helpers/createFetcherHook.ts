import {type SanityInstance, type StateSource} from '@sanity/sdk'
import {type Fetcher, type FetcherSnapshot, getFetcherKey, isDeepEqual} from '@sanity/sdk/_internal'
import {useRef, useSyncExternalStore} from 'react'

import {useSanityInstance} from '../context/useSanityInstance'
import {withSdkOrigin} from './withSdkOrigin'

/**
 * The value returned by a fetcher-backed hook. The hook suspends until the
 * first fetch succeeds, so `data` is always present once your component renders.
 *
 * @public
 * @category Types
 * @category Platform
 */
export interface FetcherHookResult<TData> {
  /**
   * The resolved data. Always present: the hook suspends until the first fetch succeeds, or until
   * it shows a fallback, like a preference's default while the API can't be reached.
   */
  data: TData
  /** A fetch for this entry is in flight (background revalidation or a `refetch()`). */
  isFetching: boolean
  /** The most recent background-fetch failure while data still renders; cleared by the next success. */
  error: unknown
  /** Imperatively refetch, bypassing staleness. Resolves with the refreshed data. */
  refetch: () => Promise<TData>
}

/**
 * Builds a Suspense hook over a {@link Fetcher}: it suspends until the first
 * success via the snapshot's `status`, throws the error arm to the nearest error
 * boundary, and returns the live `{data, isFetching, error, refetch}` envelope.
 *
 * @internal
 */
export function createFetcherHook<TParams extends unknown[], TData>(
  fetcher: Fetcher<TParams, TData>,
): (...params: TParams) => FetcherHookResult<TData> {
  return withSdkOrigin(function useFetcherHook(...params: TParams): FetcherHookResult<TData> {
    const instance = useSanityInstance()
    // Keep one state source while the instance, params and cache entry are unchanged. A new source
    // on each render hands `useSyncExternalStore` a new `subscribe`, so React resubscribes on
    // every render, and each resubscribe to a stale entry refetches. Params are compared by value,
    // since callers often pass a new but equal options object on each render. The entry is checked
    // too, as a key can follow more than the params, like the Dashboard's organization.
    const key = getFetcherKey(fetcher, instance, params)
    const kept = useRef<{
      instance: SanityInstance
      key: string | undefined
      params: TParams
      source: StateSource<FetcherSnapshot<TData>>
    } | null>(null)
    if (
      kept.current?.instance !== instance ||
      kept.current.key !== key ||
      !isDeepEqual(kept.current.params, params)
    ) {
      kept.current = {instance, key, params, source: fetcher.getState(instance, ...params)}
    }
    const source = kept.current.source

    // No entry/data yet — suspend on the first fetch (matches an 'error' below never reaching here).
    if (source.getCurrent().status === 'pending') {
      throw fetcher.resolveState(instance, ...params)
    }

    // The store replaces its cache entry on every (un)subscribe (it bumps a
    // subscription counter), so `getCurrent()` hands back a fresh snapshot object
    // with identical fields on each commit. Passed raw to `useSyncExternalStore`
    // — which compares by `Object.is` — that reads as a perpetual change and
    // re-renders forever. Reuse the previous snapshot while its fields are
    // unchanged so React sees a stable reference.
    const previous = useRef<FetcherSnapshot<TData> | null>(null)
    const snapshot = useSyncExternalStore(source.subscribe, () => {
      const next = source.getCurrent()
      const prev = previous.current
      if (prev && isDeepEqual(prev, next)) return prev
      previous.current = next
      return next
    })

    if (snapshot.status !== 'success') {
      // 'pending' already suspended above; 'error' surfaces to the error boundary.
      throw snapshot.status === 'error' ? snapshot.error : fetcher.resolveState(instance, ...params)
    }

    return {
      data: snapshot.data,
      isFetching: snapshot.isFetching,
      error: snapshot.error,
      refetch: () => fetcher.refetch(instance, ...params),
    }
  })
}
