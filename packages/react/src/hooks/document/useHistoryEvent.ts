import {
  type DocumentHistoryEvent,
  type DocumentHistoryEventDetail,
  historyEvent,
} from '@sanity/sdk/_internal'

import {createFetcherHook, type FetcherHookResult} from '../helpers/createFetcherHook'
import {useTrackHookUsage} from '../helpers/useTrackHookUsage'
import {withSdkOrigin} from '../helpers/withSdkOrigin'

const useHistoryEventBase = createFetcherHook(historyEvent)

function useHistoryEventImpl(
  event: DocumentHistoryEvent,
): FetcherHookResult<DocumentHistoryEventDetail> {
  useTrackHookUsage('useHistoryEvent')
  return useHistoryEventBase(event)
}

/**
 * Hydrates any `DocumentHistoryEvent` returned by {@link useDocumentHistory} with its grouped
 * `changes` and chronological Mendoza `effects` on demand.
 *
 * Safe to call blindly on any milestone event:
 * - Open draft and release edit events preloaded by `useDocumentHistory` render immediately
 *   without an extra network request and stay synchronized with live edits.
 * - Closed milestones (`published`, `discarded`, live edits) are lazily fetched and cached
 *   immutably so collapsing and re-expanding renders immediately without re-fetching.
 * - Milestones with no edits yet (such as a freshly cloned release version) or no transaction
 *   range resolve cleanly with `changes: []`.
 *
 * @internal
 * @category Document History
 * @function
 * @param event - Any history milestone event returned by `useDocumentHistory`
 * @returns A {@link FetcherHookResult} whose `data` is the hydrated event with `changes`
 *
 * @example Hydrate any history milestone on demand
 * ```tsx
 * import {Suspense, useState} from 'react'
 * import {useHistoryEvent, type DocumentHistoryEvent} from '@sanity/sdk-react/_internal'
 *
 * function EventDetails({event}: {event: DocumentHistoryEvent}) {
 *   const {data: detail} = useHistoryEvent(event)
 *   if (detail.changes.length === 0) return <p>No edits</p>
 *   return (
 *     <ul>
 *       {detail.changes.map((change) => (
 *         <li key={change.id}>
 *           {change.action} ({change.effects.length} effects)
 *         </li>
 *       ))}
 *     </ul>
 *   )
 * }
 *
 * function HistoryRow({event}: {event: DocumentHistoryEvent}) {
 *   const [expanded, setExpanded] = useState(false)
 *   return (
 *     <li>
 *       <span>{event.action}</span>
 *       {event.hasChanges && (
 *         <button onClick={() => setExpanded((prev) => !prev)} type="button">
 *           {expanded ? 'Hide' : 'Details'}
 *         </button>
 *       )}
 *       {expanded && (
 *         <Suspense fallback={<span>Loading…</span>}>
 *           <EventDetails event={event} />
 *         </Suspense>
 *       )}
 *     </li>
 *   )
 * }
 * ```
 */
export const useHistoryEvent: (
  event: DocumentHistoryEvent,
) => FetcherHookResult<DocumentHistoryEventDetail> = withSdkOrigin(useHistoryEventImpl)
