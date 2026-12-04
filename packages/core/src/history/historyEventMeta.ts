import {type TransactionLogEventWithEffects} from '@sanity/types'

import {type DocumentResource} from '../config/sanityConfig'
import {type DocumentHistoryAuthor, type DocumentHistoryEvent} from './types'

/**
 * Preloaded Mendoza transactions and resolved authors already fetched by `historyStore` for an
 * open stream, allowing {@link historyEvent} to hydrate without a redundant network call.
 *
 * @internal
 */
export interface PreloadedHistoryTransactions {
  transactions: readonly TransactionLogEventWithEffects[]
  authors: Readonly<Record<string, DocumentHistoryAuthor>>
}

/**
 * Opaque internal transaction-range metadata attached to a {@link DocumentHistoryEvent} so
 * {@link historyEvent} and `useHistoryEvent` can hydrate any milestone blindly without exposing
 * Content Lake target document IDs or revision bounds on the public event object.
 *
 * @internal
 */
export interface HistoryEventRangeMeta {
  resource: DocumentResource
  targetDocumentId: string
  fromTransaction?: string
  toTransaction?: string
  open: boolean
  isPublishedTarget?: boolean
  excludeTerminalDelete?: boolean
  skipCreationAtRevisionId?: string
  preloaded?: PreloadedHistoryTransactions
}

const eventMetaMap = new WeakMap<DocumentHistoryEvent, HistoryEventRangeMeta>()

/**
 * Attaches opaque range metadata to a {@link DocumentHistoryEvent} in a WeakMap.
 *
 * @internal
 */
export function attachHistoryEventMeta<TEvent extends DocumentHistoryEvent>(
  event: TEvent,
  meta: HistoryEventRangeMeta,
): TEvent {
  eventMetaMap.set(event, meta)
  return event
}

/**
 * Reads opaque range metadata previously attached to a {@link DocumentHistoryEvent}.
 *
 * @internal
 */
export function getHistoryEventMeta(
  event: DocumentHistoryEvent,
): HistoryEventRangeMeta | undefined {
  return eventMetaMap.get(event)
}
