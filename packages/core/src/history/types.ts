import {type DocumentHandle, type DocumentResource} from '../config/sanityConfig'

/**
 * Types of known actions in a document history timeline.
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

/**
 * A document revision and, for grouped edits, the revision preceding the group.
 *
 * @internal
 */
export interface DocumentHistoryRevision {
  /** Exact draft, published, or version document ID containing the revision. */
  documentId: string
  /** Revision at the end of the event. */
  id: string
  /** Revision immediately before the oldest edit in a group, when known. */
  fromId?: string
}

interface DocumentHistoryEventBase {
  /** Document ID supplied by the caller. */
  documentId: string
  /** Document type supplied by the caller. */
  documentType: string
  /** Resource supplied by the caller, when present. */
  resource?: DocumentResource
  /** Revision addressed by this event. Not present for deletions. */
  revision?: DocumentHistoryRevision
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
      /** What "kind" of doc within the document group was created -- published, draft, or a version? */
      state: DocumentHistoryState
      /** Release name (`release.name`) when the event belongs to a content release. */
      releaseId?: string
    })
  | (DocumentHistoryEventBase & {
      action: 'edited'
      state: DocumentHistoryState
      releaseId?: string
    })
  | (DocumentHistoryEventBase & {
      action: 'discarded'
      /** What "kind" of doc within the document group was discarded? */
      state: 'draft' | 'version'
      releaseId?: string
    })
  | (DocumentHistoryEventBase & {
      action: 'published'
      /** What triggered publication. */
      publishCause: 'document' | 'release' | 'schedule'
      releaseId?: string
    })
  | (DocumentHistoryEventBase & {
      action: 'unpublished'
      releaseId?: string
    })
  | (DocumentHistoryEventBase & {
      action: 'deleted'
      /** Deletion has no resulting revision. */
      revision?: never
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
