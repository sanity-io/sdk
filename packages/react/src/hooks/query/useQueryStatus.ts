import {getQueryStatus, type QueryOptions, type QueryStatus, retryQuery} from '@sanity/sdk'
import {getQueryKey, parseQueryKey} from '@sanity/sdk/_internal'
import {useCallback, useContext, useMemo, useSyncExternalStore} from 'react'

import {PerspectiveContext} from '../../context/PerspectiveContext'
import {useSanityInstance} from '../context/useSanityInstance'
import {useNamedResourceSnapshot} from '../helpers/useNamedResources'
import {
  normalizeResourceOptions,
  useEffectiveContextResource,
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

const idle: QueryStatus<never> = {
  data: undefined,
  error: undefined,
  failure: undefined,
  retryCount: 0,
  retrying: false,
  throwing: false,
  nextRetryAt: undefined,
  live: 'connecting',
}
const inactive = {subscribe: () => () => {}, getCurrent: () => idle}

function useQueryStatusValue<TData = unknown>(
  options: WithResourceNameSupport<QueryOptions>,
): UseQueryStatusResult<TData> {
  const instance = useSanityInstance()
  const {resources, retry: retryDiscovery} = useNamedResourceSnapshot(options)
  const resource = useEffectiveContextResource()
  const perspective = useContext(PerspectiveContext)
  const queryKey =
    resources &&
    getQueryKey(instance, normalizeResourceOptions(options, resources, resource, perspective))

  // Keyed on the string so a new options object with the same query keeps its subscription
  const {subscribe, getCurrent} = useMemo(
    () => (queryKey ? getQueryStatus<TData>(instance, parseQueryKey(queryKey)) : inactive),
    [instance, queryKey],
  )
  const status = useSyncExternalStore<QueryStatus<TData>>(subscribe, getCurrent)
  const retry = useCallback(() => {
    if (queryKey) retryQuery(instance, parseQueryKey(queryKey))
    else retryDiscovery?.()
  }, [instance, queryKey, retryDiscovery])

  const {resourceName} = options
  return useMemo(
    (): UseQueryStatusResult<TData> =>
      queryKey === null
        ? {
            ...idle,
            retry,
            failure: 'terminal',
            error: new Error(`Could not resolve resource "${resourceName}"`),
          }
        : {...status, retry},
    [status, retry, queryKey, resourceName],
  )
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
