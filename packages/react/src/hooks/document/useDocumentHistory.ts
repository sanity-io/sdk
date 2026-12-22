import {type PerspectiveHandle, type SanityInstance} from '@sanity/sdk'
import {
  type DocumentHistoryEvent,
  type DocumentHistoryOptions,
  getDocumentHistoryErrorState,
  getDocumentHistoryHasMoreState,
  getDocumentHistoryOptionsKey,
  getDocumentHistoryState,
  loadMoreDocumentHistory,
  parseDocumentHistoryOptionsKey,
  refetchDocumentHistory,
  resolveDocumentHistory,
} from '@sanity/sdk/_internal'
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from 'react'

import {type DocumentHandle} from '../../config/handles'
import {PerspectiveContext} from '../../context/PerspectiveContext'
import {ResourcesContext} from '../../context/ResourcesContext'
import {useSanityInstance} from '../context/useSanityInstance'
import {
  normalizeResourceOptions,
  useEffectiveContextResource,
} from '../helpers/useNormalizedResourceOptions'
import {trackHookUsage} from '../helpers/useTrackHookUsage'
import {withSdkOrigin} from '../helpers/withSdkOrigin'

/**
 * Options for {@link useDocumentHistory}.
 *
 * @internal
 * @category Types
 * @category Document History
 */
export interface UseDocumentHistoryOptions<
  TDataset extends string = string,
  TProjectId extends string = string,
> extends DocumentHandle<string, TDataset, TProjectId> {
  /**
   * Page size for the History Events API stream (1-100).
   *
   * @defaultValue 100
   */
  limit?: number
}

/**
 * Return value of {@link useDocumentHistory}.
 *
 * @internal
 * @category Types
 * @category Document History
 */
export interface UseDocumentHistoryResult {
  /**
   * History events ordered newest first, combining published milestones with live open
   * draft or release version edits. Copy-scoped events (`created`, `edited`, `discarded`)
   * include `state` (`'draft' | 'published' | 'version'`).
   */
  data: DocumentHistoryEvent[]
  /** True when older pages are available via `loadMore`. */
  hasMore: boolean
  /** True while paginating or transitioning between document or release perspective selections. */
  isPending: boolean
  /**
   * Non-fatal background reload, listener, or pagination error. Also warns when the open-edit page
   * budget leaves newer edits unloaded; call `refetch` to continue loading them.
   */
  error: unknown
  /** Loads the next page of older history events. Failures are exposed through `error`. */
  loadMore: () => void
  /** Reloads the latest history events from the server. */
  refetch: () => Promise<void>
}

const FALLBACK_OPTIONS: DocumentHistoryOptions = {documentId: '', documentType: ''}

function createDeferredHistoryEntry(key: string) {
  let controller = new AbortController()
  return {
    key,
    getSignal: () => {
      // Activity and StrictMode can clean up effects while preserving this entry.
      if (controller.signal.aborted) controller = new AbortController()
      return controller.signal
    },
    abort: () => controller.abort(),
  }
}

type ContextPerspective = PerspectiveHandle['perspective'] | undefined

function isReleaseContextPerspective(
  perspective: ContextPerspective,
): perspective is {releaseName: string} {
  return typeof perspective === 'object' && perspective !== null && 'releaseName' in perspective
}

function useNormalizedDocumentHistoryOptions(options: UseDocumentHistoryOptions): {
  normalized: DocumentHistoryOptions
  validationError: Error | undefined
} {
  const resources = useContext(ResourcesContext)
  const effectiveContextResource = useEffectiveContextResource()
  const contextPerspective = useContext(PerspectiveContext)
  const instancePerspective = useSanityInstance().config.perspective

  return useMemo(() => {
    try {
      const normalized = normalizeResourceOptions(
        options,
        resources,
        effectiveContextResource,
        // Core treats an undefined perspective on a `versions.*` handle as an isolated
        // version/variant lookup, so a `'drafts'`/`'published'` ambient perspective is left out.
        // It is still copied in when the instance config carries a release perspective, which
        // core would otherwise fall back to.
        isReleaseContextPerspective(contextPerspective) ||
          isReleaseContextPerspective(instancePerspective)
          ? contextPerspective
          : undefined,
      ) as DocumentHistoryOptions
      return {normalized, validationError: undefined}
    } catch (error) {
      return {
        normalized: FALLBACK_OPTIONS,
        validationError: error instanceof Error ? error : new Error(String(error)),
      }
    }
  }, [options, resources, effectiveContextResource, contextPerspective, instancePerspective])
}

function useDeferredHistoryOptions(normalized: DocumentHistoryOptions) {
  const currentKey = getDocumentHistoryOptionsKey(normalized)
  const [isTransitionPending, startTransition] = useTransition()
  const [deferred, setDeferred] = useState(() => createDeferredHistoryEntry(currentKey))
  const activeAbortRef = useRef(deferred.abort)
  // The latest key requested by the caller, not the committed one. Comparing against the
  // committed key would skip A→B→A while B is still pending and leave B's update queued.
  const requestedKeyRef = useRef(deferred.key)

  useEffect(() => {
    activeAbortRef.current = deferred.abort
  }, [deferred.abort])

  useEffect(() => {
    if (currentKey === requestedKeyRef.current) return
    requestedKeyRef.current = currentKey
    activeAbortRef.current()
    const next = createDeferredHistoryEntry(currentKey)
    activeAbortRef.current = next.abort
    startTransition(() => {
      setDeferred(next)
    })
  }, [currentKey])

  useEffect(() => () => activeAbortRef.current(), [])

  const activeOptions = useMemo(() => parseDocumentHistoryOptionsKey(deferred.key), [deferred.key])

  return {activeOptions, getSignal: deferred.getSignal, isTransitionPending}
}

function useHistorySnapshot(
  instance: SanityInstance,
  activeOptions: DocumentHistoryOptions,
  skip: boolean,
) {
  const historySource = useMemo(
    () => (skip ? undefined : getDocumentHistoryState(instance, activeOptions)),
    [activeOptions, instance, skip],
  )
  const hasMoreSource = useMemo(
    () => (skip ? undefined : getDocumentHistoryHasMoreState(instance, activeOptions)),
    [activeOptions, instance, skip],
  )
  const errorSource = useMemo(
    () => (skip ? undefined : getDocumentHistoryErrorState(instance, activeOptions)),
    [activeOptions, instance, skip],
  )

  const subscribeNoop = useCallback(() => () => {}, [])
  const getUndefined = useCallback(() => undefined, [])
  const getFalse = useCallback(() => false, [])

  const events = useSyncExternalStore(
    historySource ? historySource.subscribe : subscribeNoop,
    historySource ? historySource.getCurrent : getUndefined,
  )
  const hasMore = useSyncExternalStore(
    hasMoreSource ? hasMoreSource.subscribe : subscribeNoop,
    hasMoreSource ? hasMoreSource.getCurrent : getFalse,
  )
  const error = useSyncExternalStore(
    errorSource ? errorSource.subscribe : subscribeNoop,
    errorSource ? errorSource.getCurrent : getUndefined,
  )

  return {events, hasMore, error}
}

function useHistoryActions(instance: SanityInstance, activeOptions: DocumentHistoryOptions) {
  const [isLoadingMore, setIsLoadingMore] = useState(false)

  const loadMore = useCallback(() => {
    setIsLoadingMore(true)
    const clearLoading = () => setIsLoadingMore(false)
    void loadMoreDocumentHistory(instance, activeOptions).then(clearLoading, clearLoading)
  }, [activeOptions, instance])

  const refetch = useCallback(
    () => refetchDocumentHistory(instance, activeOptions),
    [activeOptions, instance],
  )

  return {isLoadingMore, loadMore, refetch}
}

function useDocumentHistoryImpl(options: UseDocumentHistoryOptions): UseDocumentHistoryResult {
  const instance = useSanityInstance()
  trackHookUsage(instance, 'useDocumentHistory')

  const {normalized, validationError} = useNormalizedDocumentHistoryOptions(options)
  const {activeOptions, getSignal, isTransitionPending} = useDeferredHistoryOptions(normalized)
  const {events, hasMore, error} = useHistorySnapshot(
    instance,
    activeOptions,
    Boolean(validationError),
  )
  const {isLoadingMore, loadMore, refetch} = useHistoryActions(instance, activeOptions)

  const result = useMemo(
    () => ({
      data: events ?? [],
      hasMore,
      isPending: isTransitionPending || isLoadingMore,
      error,
      loadMore,
      refetch,
    }),
    [error, events, hasMore, isTransitionPending, isLoadingMore, loadMore, refetch],
  )

  // All hooks have run unconditionally — safe to throw validation or suspense promises now.
  if (validationError) {
    throw validationError
  }
  if (events === undefined) {
    throw resolveDocumentHistory(instance, {...activeOptions, signal: getSignal()})
  }

  return result
}

/**
 * Reads the unified history timeline for a document, keeping it synchronized with live
 * changes and supporting cursor pagination.
 *
 * Accepts any {@link DocumentHandle} directly and unifies published and draft history
 * automatically — toggling between `'drafts'` and `'published'` perspectives reads the same
 * timeline without re-fetching. Handles carrying a release `perspective` merge the release
 * version's history with published history, falling back cleanly to the unified draft timeline
 * when the document has no version in that release.
 *
 * Combines Content Lake `/events` milestones with open draft and release version edit events
 * fetched automatically from `/transactions`, updates them live as edits arrive, and resolves
 * author profiles in batches. Lifecycle rows become available first; open edits and author
 * profiles fill in as their requests finish. Copy-scoped events (`created`, `edited`, `discarded`) include
 * `state` (`'draft' | 'published' | 'version'`).
 *
 * Suspends until the initial lifecycle history has loaded. Changing the document, release perspective,
 * or `limit` runs inside a React transition so previously loaded events remain visible with
 * `isPending: true` while the new timeline loads.
 *
 * @internal
 * @category Document History
 * @function
 * @param options - Document handle (including optional `perspective`) and optional `limit`
 * @returns Unified history timeline events, pagination status, and actions (`loadMore`, `refetch`)
 *
 * @example Render a document's history timeline
 * ```tsx
 * import {type DocumentHandle} from '@sanity/sdk-react'
 * import {useDocumentHistory} from '@sanity/sdk-react/_internal'
 *
 * function HistoryTimeline({doc}: {doc: DocumentHandle}) {
 *   const {data: events, hasMore, isPending, loadMore} = useDocumentHistory(doc)
 *
 *   return (
 *     <div>
 *       <ul>
 *         {events.map((event) => (
 *           <li key={event.id}>
 *             {event.action}
 *             {'state' in event ? ` (${event.state})` : ''} — {event.author.name ?? event.author.id}{' '}
 *             — {event.timestamp}
 *           </li>
 *         ))}
 *       </ul>
 *       {hasMore && (
 *         <button disabled={isPending} onClick={loadMore}>
 *           Load older events
 *         </button>
 *       )}
 *     </div>
 *   )
 * }
 * ```
 */
export const useDocumentHistory: <
  TDataset extends string = string,
  TProjectId extends string = string,
>(
  options: UseDocumentHistoryOptions<TDataset, TProjectId>,
) => UseDocumentHistoryResult = withSdkOrigin(useDocumentHistoryImpl)
