# Document History Internals

This guide is for SDK contributors working on the history foundation in [`packages/core/src/history`](../src/history).

It explains how lifecycle events and transaction logs become a timeline. The types, store actions, and helpers in this directory are internal; this guide describes the current implementation rather than a public hook contract.

## Where to start

| File                                                                    | Responsibility                                                              |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| [`historyOptions.ts`](../src/history/historyOptions.ts)                 | Resolve resource rules, perspective, and document IDs into a request mode   |
| [`historyClient.ts`](../src/history/historyClient.ts)                   | Make HTTP requests and parse lifecycle pages and transaction logs           |
| [`normalizeHistoryEvents.ts`](../src/history/normalizeHistoryEvents.ts) | Map events, link revisions, group edits, and merge streams                  |
| [`historyEventMeta.ts`](../src/history/historyEventMeta.ts)             | Associate publication/discard events with their transaction bounds          |
| [`types.ts`](../src/history/types.ts)                                   | Define the normalized event contract                                        |
| [`historyStore.ts`](../src/history/historyStore.ts)                     | Load, paginate, and refresh entries in one resource store                   |
| [`historyStoreState.ts`](../src/history/historyStoreState.ts)           | Key entries and manage their subscribers and cleanup                        |
| [`historyData.ts`](../src/history/historyData.ts)                       | Fetch open edits and merge raw streams                                      |
| [`historyWindowLoader.ts`](../src/history/historyWindowLoader.ts)       | Load closed ranges and discover missing creation boundaries backward        |
| [`historyWindowStore.ts`](../src/history/historyWindowStore.ts)         | Share and retain closed-window transaction loads independently of timelines |
| [`historyChanges.ts`](../src/history/historyChanges.ts)                 | Derive grouped detail changes and chronological effects for one copy        |
| [`historyAuthors.ts`](../src/history/historyAuthors.ts)                 | Resolve authors through the shared users cache                              |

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

## Store loading and lifetime

Each history store (one per dataset resource) holds entries keyed by document handle, timeline mode (`drafts`, `version`, `liveEdit`, etc.), and page size. Each store shares one connection to the resource's mutation listener shared with the document store, listening to document changes so history can be re-fetched when documents the store is listening for have changed.

As in the projection and comments stores, subscriber IDs identify the entries being read. Adding an entry starts observing its document changes; removing it stops that observation. Progress (since history loading paginates) is retained in memory in `HistoryEntry.open`. The entry is removed about one second after its last reader or imperative operation releases it; this cache is not persisted.

The first page of lifecycle events will be visible before transaction or user requests finish. Open draft/version edits start at the newest known creation or unpublish revision and are fetched chronologically.

The open-edit loader merges each page into `HistoryEntry.open`, and `loadHistoryPage` saves it through `updateTimeline`, notifying store subscribers as progress arrives. The transaction client leaves `complete: false` without an error when its page budget runs out. The open-edit loader adds a nonfatal warning to `open.error` when it stops at ten pages with more edits remaining: "Open document edits are incomplete. Refresh to load more transactions." Timeline readers and `useDocumentHistory` expose that warning through their existing error state because they do not yet expose completeness. A later refetch resumes from the retained cursor and clears the warning once caught up.

Author lookup runs independently through the shared users cache. Rows start with ID-only authors, then receive names and avatars.

`loadMoreDocumentHistory` follows the lifecycle events API cursor. Matching mutations and resync signals trigger a newest-page refresh after a one-second throttle. This merges the result into the loaded lifecycle streams and appends newly fetched open transactions. The transaction cache resets when the open edit cycle's creation or unpublish revision changes, or when the cycle closes. Explicit refetch does the same immediately. Operations are serialized per entry; refresh promises settle after their bounded transaction load completes, while timeline readers receive each transaction page as it arrives. Refresh retains the cursor for the oldest loaded lifecycle page; it does not walk back to fill gaps if more than one page arrived between refreshes.

## Which copies enter the timeline?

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

`state` belongs to document-copy-scoped actions (`created`, `edited`, `discarded`). Publication, unpublication, and deletion are lifecycle milestones without a `state` field, since they affect multiple document copies. Publication records its cause in `publishCause` as `document`, `release`, or `schedule`.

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

## Transaction windows for publication and discard

A event's addressed revision and its transaction window can refer to different document copies. For example, `event.revision` can identify published revision `P1` on `book-1`, but the changes leading to that publication ran from `D0` through `D2` on `drafts.book-1`.

The normalizer retains that window and its metadata through `getHistoryEventRange(event)`. The range's `documentId` identifies the draft/version transaction target. Both `fromTransaction` and `toTransaction` are inclusive: the opening transaction is part of the window. This differs from an edit group's `revision.fromId`, which identifies the revision _preceding_ the first edit.

Creation and unpublication open a lifecycle window, and publication and discard close it.

If the opening event is outside the loaded history, `fromTransaction` remains unknown. If publication omits `versionRevisionId`, no range is attached. Normalization makes no requests to discover missing boundaries.

### Revision IDs and transaction IDs

`fromTransaction` and `toTransaction` follow the History API's parameter names. A document copy's revision ID also identifies the transaction that wrote that revision. This means that `revisionId` / `versionRevisionId` values can be used as transaction bounds and compared directly with transaction-log entries' `id` values.

This relationship is copy-specific, especially for events that cross different copies. A publication's published `revisionId` can identify a different transaction from its draft/version `versionRevisionId`; use the bound for the copy being loaded.

### Loading closed windows

`loadHistoryWindow(instance, {range, resource?, maxPages?})` loads one bounded batch of transactions for a closed range (for example, the creation of a draft and its subsequent publication) and returns an Observable. It may have the full history of transactions -- in which case `complete` is marked true. It may be `false` if we hit the batch limit. `exhausted` means available history ended, a deletion blocked discovery, or a boundary was reached without proving the whole window. These partial results are explicitly incomplete.

A later load resumes partial windows from their retained cursor. Exhausted windows restart at the original bounds so newly available history can be picked up.

The on-demand detail hydration in commit `b9c62fda` (Binoy's implementation) also attaches preloaded open transactions and synchronizes active detail readers with live edits. Those pieces and the `historyEvent` reader / React hook remain follow-ups. Studio's nested timeline presentation remains a separate difference, described below.

## Deriving detail changes and effects

`buildHistoryChanges(transactions, options, authors)` is a pure helper; it reads only `options.targetDocumentId`, deduplicates transactions by ID, and orders them chronologically. It returns two separate views:

- `changes`: newest-first display changes, with chronological effects inside each change. Consecutive modifications use the same grouping rule as the timeline: adjacent gaps strictly less than five minutes and total span at most one hour.
- `effects`: every effect for the exact copy, oldest first, including creation and deletion patches. Apply patches in this order; revert patches in reverse order. This sequence does not depend on edit grouping or display filtering, and partial windows may lack the baseline required to reconstruct a document.

Every creation or deletion breaks an edit group.

The result carries no completeness claim. Callers must preserve the transaction loader's `complete`, `exhausted`, and error state separately. Connecting these derived details to retained store subscriptions remains the next step.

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
- **Live-update timing** Studio synthesizes ordinary edit rows directly from incoming mutations. The SDK waits for its throttled history/transaction refresh, adding a network round trip. (sanity/src/core/store/events/getRemoteTransactionsSubscription.ts:78) Studio's implementation is based on confirmed remote mutations, so this might be worth waiting on for the ongoing shared editing implementation work.
- **Cleared history or missing baselines** Studio can read transactions without a known starting revision
  and synthesize a historyCleared marker. The SDK currently skips open-edit loading without a baseline
  and has no equivalent marker. (sanity/packages/sanity/src/core/store/events/getInitialFetchEvents.ts:63)
- **Transaction limits** Studio keeps paging through the requested transaction range. The SDK fetches at most ten transaction pages per load and publishes progress after each page. Reaching that limit leaves the result incomplete; the timeline reports a nonfatal warning so viewers know to refresh for the remaining open edits. Later refreshes resume from the explicit cached cursor, so the full open edit cycle can accumulate without one load blocking the entry's queue indefinitely. Studio implementation (sanity/packages/sanity/src/core/store/events/getDocumentTransactions.ts:46)
- **Failure handling** The SDK preserves lifecycle rows, cached edits, and the last successful transaction cursor from the same open cycle when transaction loading fails. It also preserves the lifecycle pagination cursor after a load-more failure. Studio’s combined loading pipeline can lose the incoming lifecycle page on transaction failure; check with Studio on which approach is preferred (sanity/packages/sanity/src/core/store/events/getInitialFetchEvents.ts:139)
- **Ordering** Studio explicitly places a publication before the edit it closes, even when their timestamps disagree slightly. The SDK sorts by timestamp first, then action and ID. Studio implementation (sanity/packages/sanity/src/core/store/events/utils.ts:261)

## Possible follow-ups

These are outside the simplified store's scope and can be evaluated as history support expands.

- **Release-stream discovery:** If a combined first page contains no release-version events, the timeline will fall back to drafts. Loading an older page MAY reveal a release stream and change which timeline is shown. Binoy's original PR [#1612](https://github.com/sanity-io/sdk/pull/1612) probes the version stream separately when the first page has a cursor but no version events. This is probably more "correct"; we just need to validate the complexity it adds.
- **Dedicated open-edit refresh:** Open-edit requests already resume from their stored transaction cursor, but each refresh also requests the newest lifecycle page. Binoy's #1612 has a separate transaction tail channel that could avoid that lifecycle request for ordinary edits; live updates already work through the shared document change source.
- **Expand older edit cycles:** Closed transaction bounds can now be loaded on demand, including backward discovery of unknown creation boundaries. Connecting grouped changes and Mendoza effects to active detail subscriptions, and exposing the event reader / React hook remain follow-ups toward the lazy hydration in PR [#1624](https://github.com/sanity-io/sdk/pull/1624).
- **Delayed History API visibility:** Verify whether a mutation notification can arrive before the corresponding history data is readable. If the throttled refresh succeeds without the new event and no further mutation, resync, or explicit refetch occurs, the timeline could remain stale. Cover this with an integration test that subscribes only to history, without opening the document for editing, and consider a bounded follow-up refresh if delayed visibility is observed.
