import {type DocumentHandle} from '../config/sanityConfig'

/**
 * Action discriminant in a document history timeline.
 *
 * @internal
 */
export type DocumentHistoryAction =
  | 'created'
  | 'edited'
  | 'published'
  | 'unpublished'
  | 'discarded'
  | 'deleted'

/**
 * Which copy within a document group a history event occurred on.
 *
 * @internal
 */
export type DocumentHistoryState = 'draft' | 'published' | 'version'

/**
 * Resolved author metadata for a document history event.
 *
 * @internal
 */
export interface DocumentHistoryAuthor {
  /** User ID of the actor, or empty string when unknown or system-initiated. */
  id: string
  /** Display name of the user when resolved. */
  name?: string
  /** Avatar image URL of the user when resolved. */
  avatarUrl?: string
}

interface DocumentHistoryEventBase {
  /** Deterministic identifier for deduplication and UI keys. */
  id: string
  /** ISO-8601 timestamp when the event occurred. */
  timestamp: string
  /** Resolved actor who performed the event (latest contributor for grouped edits). */
  author: DocumentHistoryAuthor
  /**
   * Whether this event summarizes a closed draft or release version lifecycle whose nested
   * changes can be hydrated on demand via `historyEvent` or `useHistoryEvent`.
   */
  hasChanges: boolean
  /** Distinct resolved contributors when multiple authors or transactions contributed. */
  contributors?: DocumentHistoryAuthor[]
}

/**
 * An event in a document's history timeline.
 *
 * @internal
 */
export type DocumentHistoryEvent =
  | (DocumentHistoryEventBase & {
      /** Action that occurred on the document. */
      action: 'created'
      /** Copy within the document group where this event occurred. */
      state: DocumentHistoryState
      /** Release name (`release.name`) when the event belongs to a content release. */
      releaseId?: string
    })
  | (DocumentHistoryEventBase & {
      /** Action that occurred on the document. */
      action: 'edited'
      /** Copy within the document group where this event occurred. */
      state: DocumentHistoryState
      /** Release name (`release.name`) when the event belongs to a content release. */
      releaseId?: string
    })
  | (DocumentHistoryEventBase & {
      /** Action that occurred on the document. */
      action: 'discarded'
      /** Copy within the document group that was discarded. */
      state: 'draft' | 'version'
      /** Release name (`release.name`) when the discarded version belonged to a content release. */
      releaseId?: string
    })
  | (DocumentHistoryEventBase & {
      /** Action that occurred on the document. */
      action: 'published'
      /** Release name (`release.name`) when the event involved a content release. */
      releaseId?: string
    })
  | (DocumentHistoryEventBase & {
      /** Action that occurred on the document. */
      action: 'unpublished'
      /** Release name (`release.name`) when the event involved a content release. */
      releaseId?: string
    })
  | (DocumentHistoryEventBase & {
      /** Action that occurred on the document. */
      action: 'deleted'
    })

/**
 * A single Mendoza patch in the Content Lake transaction log.
 *
 * @internal
 */
export type MendozaPatch = unknown[]

/**
 * Action discriminant for a grouped change within a hydrated history event.
 *
 * @internal
 */
export type DocumentHistoryChangeAction = 'created' | 'edited' | 'discarded' | 'deleted'

/**
 * A single chronological Mendoza effect pair within a {@link DocumentHistoryChange}.
 *
 * @internal
 */
export interface DocumentHistoryEffect {
  /** ISO-8601 timestamp of the underlying transaction. */
  timestamp: string
  /** User ID of the actor who authored the transaction. */
  author: string
  /** Forward Mendoza patch transforming the document to the next state. */
  apply: MendozaPatch
  /** Reverse Mendoza patch reverting the document to the previous state. */
  revert: MendozaPatch
}

/**
 * A grouped change (such as a 5-minute edit burst or standalone creation/discard) inside a
 * hydrated {@link DocumentHistoryEventDetail}.
 *
 * @internal
 */
export interface DocumentHistoryChange {
  /** Deterministic identifier for UI keys (`<targetDocumentId>:<latestTransactionId>`). */
  id: string
  /** Action represented by this grouped change. */
  action: DocumentHistoryChangeAction
  /** ISO-8601 timestamp of the latest transaction in this change. */
  timestamp: string
  /** Distinct resolved authors who contributed to this change. */
  authors: DocumentHistoryAuthor[]
  /** Underlying Mendoza effects ordered chronologically (oldest first). */
  effects: DocumentHistoryEffect[]
}

/**
 * A {@link DocumentHistoryEvent} hydrated with its grouped changes and Mendoza effects.
 *
 * @internal
 */
export type DocumentHistoryEventDetail = DocumentHistoryEvent & {
  /** Grouped changes ordered newest first. */
  changes: DocumentHistoryChange[]
}

/**
 * Options for reading the history timeline of a document.
 *
 * @internal
 */
export interface DocumentHistoryOptions<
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
 * Options for resolving a document's history timeline as a one-shot promise.
 *
 * @internal
 */
export interface ResolveDocumentHistoryOptions<
  TDataset extends string = string,
  TProjectId extends string = string,
> extends DocumentHistoryOptions<TDataset, TProjectId> {
  /** Optional abort signal to cancel the pending read. */
  signal?: AbortSignal
}
