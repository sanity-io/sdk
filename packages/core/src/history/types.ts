import {type DocumentHandle} from '../config/sanityConfig'

/**
 * Milestone action discriminant in a document history timeline.
 *
 * @public
 */
export type DocumentHistoryAction =
  | 'draft'
  | 'created'
  | 'edited'
  | 'published'
  | 'unpublished'
  | 'discarded'
  | 'deleted'

/**
 * Resolved author metadata for a document history event.
 *
 * @public
 */
export interface DocumentHistoryAuthor {
  /** User ID of the actor, or empty string when unknown or system-initiated. */
  id: string
  /** Display name of the user when resolved. */
  name?: string
  /** Avatar image URL of the user when resolved. */
  avatarUrl?: string
}

/**
 * A milestone event in a document's history timeline.
 *
 * @public
 */
export interface DocumentHistoryEvent {
  /** Deterministic identifier for deduplication and UI keys. */
  id: string
  /** Milestone action that occurred on the document. */
  action: DocumentHistoryAction
  /** ISO-8601 timestamp when the milestone occurred. */
  timestamp: string
  /** Resolved actor who performed the milestone. */
  author: DocumentHistoryAuthor
  /** Release name (`release.name`) when the event belongs to a content release. */
  releaseId?: string
}

/**
 * Options for reading the history timeline of a document.
 *
 * @public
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
 * @public
 */
export interface ResolveDocumentHistoryOptions<
  TDataset extends string = string,
  TProjectId extends string = string,
> extends DocumentHistoryOptions<TDataset, TProjectId> {
  /** Optional abort signal to cancel the pending read. */
  signal?: AbortSignal
}
