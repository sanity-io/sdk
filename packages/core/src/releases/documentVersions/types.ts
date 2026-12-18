/**
 * One document in a document's version set: the published document, its draft, or a release
 * version.
 * @beta
 */
export interface DocumentVersion {
  /** The full document ID, for example `drafts.abc` or `versions.rXyz.abc` */
  _id: string
  /** When this document was last edited */
  _updatedAt: string
}

/**
 * A release version of a document.
 * @beta
 */
export interface DocumentReleaseVersion extends DocumentVersion {
  /** The release's name, the `releaseName` of a `ReleasePerspective` that reads this version */
  releaseName: string
}

/**
 * Every version of one document that exists in the dataset.
 * @beta
 */
export interface DocumentVersions {
  /** The published document, if it exists */
  published?: DocumentVersion
  /** The draft, if it exists */
  draft?: DocumentVersion
  /** One entry per release that holds a version of the document, sorted by document ID */
  versions: DocumentReleaseVersion[]
}

export interface DocumentVersionsStoreState {
  /** Subscriber IDs per published document ID */
  subscriptions: {[publishedId: string]: {[subscriptionId: string]: true}}
  /** The last fetched version set per published document ID */
  values: {[publishedId: string]: DocumentVersions}
  /** The error from the last failed fetch per published document ID, cleared by a later success */
  errors: {[publishedId: string]: unknown}
}
