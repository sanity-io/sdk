import {getQueryStatus, type QueryOptions, type QueryStatus, retryQuery} from '@sanity/sdk'
import {getQueryKey, parseQueryKey} from '@sanity/sdk/_internal'
import {useCallback, useMemo, useSyncExternalStore} from 'react'

import {useSanityInstance} from '../context/useSanityInstance'
import {
  useNormalizedResourceOptions,
  type WithResourceNameSupport,
} from '../helpers/useNormalizedResourceOptions'
import {withSdkOrigin} from '../helpers/withSdkOrigin'

/**
 * What {@link useQueryStatus} returns: the query's result and fetch status, and a function that
 * fetches it again now.
 *
 * @beta
 */
export interface UseQueryStatusResult<TData = unknown> extends QueryStatus<TData> {
  /** Fetches the query again without waiting for a pending retry. */
  retry: () => void
}

function useQueryStatusValue<TData = unknown>(
  options: WithResourceNameSupport<QueryOptions>,
): UseQueryStatusResult<TData> {
  const instance = useSanityInstance()
  const normalized = useNormalizedResourceOptions(options)
  const queryKey = getQueryKey(instance, normalized)

  // Keyed on the string so a new options object with the same query keeps its subscription
  const {subscribe, getCurrent} = useMemo(
    () => getQueryStatus<TData>(instance, parseQueryKey(queryKey)),
    [instance, queryKey],
  )
  const status = useSyncExternalStore(subscribe, getCurrent)
  const retry = useCallback(
    () => retryQuery(instance, parseQueryKey(queryKey)),
    [instance, queryKey],
  )

  return useMemo(() => ({...status, retry}), [status, retry])
}

/**
 * Returns a query's result together with its fetch status and the state of the live connection
 * that keeps it up to date. Unlike {@link useQuery}, it doesn't suspend and doesn't throw: before
 * the first result `data` is `undefined`, and a failed fetch is reported in `error`, `failure`,
 * `retryCount` and `retrying` while `data` keeps the last result.
 *
 * Reading a query through this hook also refetches it when the live connection restarts and can't
 * resume, so it doesn't miss changes made while the connection was down.
 *
 * @example
 * ```tsx
 * const {data, error, retrying, retryCount, live, retry} = useQueryStatus<Movie[]>({
 *   query: '*[_type == "movie"]',
 * })
 * if (live === 'reconnecting') return <Banner>Trying to connect…</Banner>
 * if (error && !retrying) return <button onClick={retry}>Retry</button>
 * ```
 *
 * @beta
 */
export const useQueryStatus = withSdkOrigin(useQueryStatusValue) as <TData = unknown>(
  options: WithResourceNameSupport<QueryOptions>,
) => UseQueryStatusResult<TData>
