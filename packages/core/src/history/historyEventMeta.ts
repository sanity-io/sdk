import {type DocumentHistoryEvent} from './types'

/**
 * Transactions that happen within events
 * (for example, between a draft creation and resulting publication or discard)
 *
 * @internal
 */
export interface HistoryEventRange {
  /** Exact draft or version document that the transactions happened against. */
  documentId: string
  /** Inclusive lifecycle opening revision. Omitted when the opening event is not loaded. */
  fromTransaction?: string
  /** Inclusive last content revision of the draft or version at publication or discard. */
  toTransaction: string
}

const eventRanges = new WeakMap<DocumentHistoryEvent, HistoryEventRange>()

/** Associates internal transaction bounds with an event. */
export function attachHistoryEventRange(
  event: DocumentHistoryEvent,
  range: HistoryEventRange,
): void {
  eventRanges.set(event, range)
}

/** Reads the transaction range associated with an event during normalization.
 * A range is available only when the raw event supplies its closing draft/version revision.
 */
export function getHistoryEventRange(event: DocumentHistoryEvent): HistoryEventRange | undefined {
  return eventRanges.get(event)
}
