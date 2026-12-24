import {type HistoryEntry} from './historyStoreState'
import {type DocumentHistoryEvent} from './types'

/** Saved entry options and cached data used to reconnect details without a timeline reader. */
export type HistoryEntrySnapshot = Pick<
  HistoryEntry,
  'resolvedOptions' | 'raw' | 'open' | 'authors' | 'nextCursor'
>

/* Track individual events outside of the store -- for example, someone
 * examining a transaction history without subscribing to a whole document's history.
 */
const eventSnapshots = new WeakMap<DocumentHistoryEvent, HistoryEntrySnapshot>()

/** Associates a normalized event with a shared snapshot of its originating entry. */
export function attachHistoryEventSnapshot(
  event: DocumentHistoryEvent,
  snapshot: HistoryEntrySnapshot,
): void {
  eventSnapshots.set(event, snapshot)
}

/** Reads the entry snapshot attached to an event by the history store. */
export function getHistoryEventSnapshot(
  event: DocumentHistoryEvent,
): HistoryEntrySnapshot | undefined {
  return eventSnapshots.get(event)
}

/**
 * Inclusive transaction ranges for an event, which may differ from the event's revision
 * (because of event normalization).
 * Bounds use the History API's parameter names. A copy's revision ID identifies the transaction
 * that wrote it, so lifecycle revision IDs and transaction-log IDs can be compared directly.
 * Event ranges are as follows:
 *   - Publication or discard: all transactions from the draft/version’s creation or unpublication through its
     last content revision.
     - Creation: just the transaction that created that document copy.
     - Edit group: just the editing transactions grouped into that timeline entry.
 * @internal
 */
export interface HistoryEventRange {
  /** Exact published, draft, or version document that the transactions happened against. */
  documentId: string
  /** Inclusive opening revision / transaction ID. Omitted when a lifecycle opening is not loaded. */
  fromTransaction?: string
  /** Inclusive ending revision / transaction ID on this copy, which may precede its closing event. */
  toTransaction: string
  /** Whether subsequent edits can extend this range (i.e., events that are occurring to a draft that hasn't been published yet). Unrelated to loading completeness. */
  open: boolean
}

/* eventRanges associates each normalized event object
 * with its internal transaction range or null when transaction details
 * weren't available. It's stored here to be a retrievable source of truth
 * during event normalization / deduplication.
* Once an event is no longer referenced, its metadata can be garbage collected too.

 * Keys use object identity. Copying an event with {...event} doesn’t carry its
 * metadata, so grouping and deduplication must explicitly attach the range to the resulting object.
 */
const eventRanges = new WeakMap<DocumentHistoryEvent, HistoryEventRange | null>()

/** Associates transaction bounds with an event. */
export function attachHistoryEventRange(
  event: DocumentHistoryEvent,
  range: HistoryEventRange | null,
): void {
  eventRanges.set(event, range)
}

/** Reads the transaction range from the weakmap associated with an event during normalization.
 * `null` means details are unavailable; `undefined` means the event was not annotated.
 */
export function getHistoryEventRange(
  event: DocumentHistoryEvent,
): HistoryEventRange | null | undefined {
  return eventRanges.get(event)
}
