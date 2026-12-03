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
