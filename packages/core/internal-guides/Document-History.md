# Document History Internals

This guide is for SDK contributors working on the history foundation in [`packages/core/src/history`](../src/history).

It explains how lifecycle events and transaction logs become a timeline. The types and helpers in this directory are internal; this guide describes the current implementation rather than a public hook contract.

## Where to start

| File                                                                              | Responsibility                                                            |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [`historyOptions.ts`](../src/history/historyOptions.ts)                           | Resolve resource rules, perspective, and document IDs into a request mode |
| [`historyClient.ts`](../src/history/historyClient.ts)                             | Fetch lifecycle event pages and transaction logs                          |
| [`normalizeHistoryEvents.ts`](../src/history/normalizeHistoryEvents.ts)           | Map events, link revisions, group edits, and merge streams                |
| [`types.ts`](../src/history/types.ts)                                             | Define the normalized event contract                                      |
| [`normalizeHistoryEvents.test.ts`](../src/history/normalizeHistoryEvents.test.ts) | Examples and regression coverage for the timeline rules                   |

## Terms

- "copy" or "document copy": The different ways a document can exist. A draft is a copy, a release version is a copy, a variant is a copy.
- "lifecycle events": publish, discard, etc. Events that change the state of a copy.
- "open edits" or "open transactions": If there have been edits to a copy that have happened after the last lifecycle event, they are considered "open". The current state of the content of the document, that hasn't been "closed" by a lifecycle event.

## Two inputs are required for different purposes

The History Events API (`/history/events/documents/<ids>`) provides semantic lifecycle events: creation, publication, unpublication, discard, deletion, and live-document updates.

The API response returns a separate event list for each requested document copy, ordered newest first. Some events can appear in more than one copy's stream. For example, a `publish` event shows up in the published document AND deletes the draft.

Transaction logs (`/history/transactions/<id>`) provide the edits for an open stream; in other words, changes to content since a document's lifecycle event. The client requests Mendoza effects without document content or mutations. The normalizer uses those effects to identify modifications and synthesize `edited` events.
It does not apply patches or reconstruct document contents.

```mermaid
flowchart TD
  Options[Resource rules, perspective, document ID] --> Request[Resolve request mode and copy IDs]
  Request --> Lifecycle[Lifecycle event streams]
  Request --> Transactions[Open transaction logs]
  Lifecycle --> Normalize[Map events and link revisions per copy]
  Normalize --> Group[Group consecutive edits per stream]
  Transactions --> Effects[Classify effects and synthesize edits]
  Effects --> Group
  Group --> Merge[Merge selected streams and deduplicate milestones]
  Merge --> Timeline[Timeline ordered newest first]
```

These normalizer helpers do not orchestrate loading themselves. A caller will supply accumulated event pages,
resolved authors, and optional open transactions.

`fetchDocumentsHistoryEvents` fetches one page and returns a cursor.

`mergeRawDocumentEvents` reconciles two lists for a single copy (for example, pages of an API response), deduplicating known events and preserving relative order for equal timestamps. If the same event shows up in both lists, the normalizer will use the event from the first, but may use the same event from the secondary list to fill missing version revision, release, and contributor metadata. Draft/version events
take precedence over duplicates from published history.

`fetchDocumentTransactions` follows forward pagination in 50-entry pages, up to `maxPages` (currently, default 10). Its `truncated` flag means more transactions may remain; normalization cannot recover missing pages.

## Which copies enter the timeline?

`resolveDocumentHistoryRequest` chooses the mode before normalization. Resource storage rules
take precedence over the caller's `liveEdit` hint.

| Mode       | Requested lifecycle streams                  | Normalized timeline                                                                                                                                            |
| ---------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `liveEdit` | Published copy                               | Published lifecycle events, including grouped live updates; open transactions are ignored                                                                      |
| `drafts`   | Published and draft copies                   | Draft lifecycle events and open draft edits, merged with published history                                                                                     |
| `release`  | Release version, published, and draft copies | Release lifecycle events and open version edits, merged with published history; falls back to the drafts timeline if the release has no known lifecycle events |
| `version`  | Explicit `versions.<scope>.<id>` copy        | Only that copy's lifecycle events and open edits; no base-document fallback                                                                                    |

An explicit version ID without an explicit perspective can select `version` mode. This might happen because its scope may be a Content Variant rather than a release.

A resolved release perspective takes precedence when the resource supports releases (currently: datasets). Ordinary `published`, `drafts`, and `raw` perspectives all select the unified drafts timeline.

If the caller supplies release / version data, but also HASN'T supplied a releaseName / perspective as part of the document handle, the normalizer won't return a unified timeline that includes those release events.

## From raw events to normalized actions

| Raw event                | Action        | Copy state / revision                           |
| ------------------------ | ------------- | ----------------------------------------------- |
| `createLiveDocument`     | `created`     | `published`; published document revision        |
| `updateLiveDocument`     | `edited`      | `published`; published document revision        |
| `createDocumentVersion`  | `created`     | `draft` or `version`; version document revision |
| `deleteDocumentVersion`  | `discarded`   | `draft` or `version`; version document revision |
| `publishDocumentVersion` | `published`   | Published document revision                     |
| `unpublishDocument`      | `unpublished` | Version document revision                       |
| `deleteDocumentGroup`    | `deleted`     | No revision                                     |

For version creation and discard, a nonempty release ID (or the release-mode fallback, if the caller is working with a named `perspective`) selects `version`. Otherwise the state is `draft`.

Open edits infer their state from the newest known creation or unpublish event on their timeline, defaulting to `version` otherwise. They take release metadata from the newest known event without assuming that the ID scope is a release.

`state` belongs to document-copy-scoped actions (`created`, `edited`, `discarded`). Publication, unpublication, and deletion are lifecycle milestones without a `state` field, since they affect multiple document copies. Publication also maps its "cause" to `document`, `release`, or `schedule`.

The event's top-level document handle comes from the caller. `revision.documentId` identifies the exact copy containing the revision. That distinction will be necessary to keep in mind when building revision readers.

Unknown event types are skipped with a debug log. Missing author metadata (that is, metadata that is not handed to the normalizer; the normalizer doesn't fetch) falls back to the user's `{id}`.

## Revision links and edit groups

Each lifecycle stream is walked oldest first to establish revision links. An edit gets `revision.fromId` ONLY when the immediately preceding normalized lifecycle event has a revision on the same copy.

Open transactions are sorted oldest first and seeded with the newest lifecycle event's revision. Effects are classified as follows:

- No effect for the target copy: ignore the transaction, retain the baseline.
- Creation (`revert` is a Mendoza null patch): advance the baseline without emitting an edit.
- Deletion (`apply` is a Mendoza null patch): clear the baseline without emitting an edit.
- Modification: emit an edit from the baseline to this transaction, then advance the baseline.

Creation and deletion remain represented by lifecycle events. This avoids labelling either as an edit while allowing a later modification to start from the correct revision.

Consecutive edits merge when they address the same copy, the gap between adjacent edits is **strictly less than five minutes**, and the span from the oldest edit is **at most one hour**. An intervening lifecycle event breaks the group. Authors can differ: grouping represents a continuous editing period, and `contributors` collects distinct actors.

For example, modifications at 10:01, 10:03, and 10:07 form one group. Another at 10:12 starts a new group because the gap is exactly five minutes. The first group retains the 10:01 event ID and its `fromId`, but uses the 10:07 timestamp, author, and ending revision. This keeps its UI key stable as newer edits join the group. Loading older edits can still change the group's oldest member and therefore its ID.

Grouping happens within each stream before the final merge. The normalizer doesn't regroup edits across published, draft, or version streams.

## Identity and ordering

There are two identity layers: raw event keys reconcile pages within a stream, while canonical event IDs reconcile normalized events across streams. Unpublish IDs also include the timestamp: the same untouched draft can be unpublished more than once.

The final merge keeps one event per canonical ID.

Output is ordered newest first. Equal timestamps use action order (`deleted`, `unpublished`, `published`, `discarded`, `edited`, `created`), then the event ID as a deterministic tie-breaker. (The action order doesn't pertain to anything in the API; it simply prioritizes "terminal" events.)

Creation events are preserved even when the copy was later discarded or the group deleted.

## How this differs from Studio

Studio also combines lifecycle events with edits synthesized from transactions, but the resulting timelines aren't identical.

- **Which copies are included:** Studio loads history for the document copy being viewed. By default, the SDK builds a unified timeline from draft or release history and published history, as described above. Using `mode: 'version'` conforms the tooling here to the Studio-like experience.
- **Edit grouping:** Studio groups transactions newest first, within five minutes of the group's newest transaction. The SDK groups oldest first, using the gap between adjacent edits, up to a one-hour span. For example, edits at 10:01, 10:03, and 10:07 form one SDK group, but two Studio groups (10:01, and 10:03–10:07).
- **Group identity vs. revision:** Studio uses the newest transaction ID for both the edit group's identity and its ending revision. That ID is also used for revision selection. The SDK keeps the oldest transaction in the group's event ID for stability as new edits arrive, and puts the ending revision in `revision.id`. A future revision reader or restore operation should use `revision.id`, not the event ID.
- **Live edits:** Studio only squashes adjacent API live-update events from the same author. The SDK groups them across authors and records the contributors.
- **Timeline structure:** Studio attaches creation and edit events to their publish/discard event so they can be expanded in the UI. The SDK returns a flat list; it doesn't fetch or nest the historical edits that led up to a publication or discard. The SDK can still be used to build the studio-like experience; we're just trying to be careful about what loads when.
