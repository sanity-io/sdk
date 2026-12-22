import {DocumentId, getVersionId} from '@sanity/id-utils'
import {type TransactionLogEventWithEffects} from '@sanity/types'

import {type DocumentHandle} from '../config/sanityConfig'
import {isReleasePerspective} from '../releases/utils/isReleasePerspective'
import {createLogger} from '../utils/logger'
import {
  getEffectState,
  type KnownDocumentHistoryEvent,
  type RawDocumentHistoryEvent,
} from './historyClient'
import {
  attachHistoryEventRange,
  getHistoryEventRange,
  type HistoryEventRange,
} from './historyEventMeta'
import {type DocumentHistoryMode} from './historyOptions'
import {
  type DocumentHistoryAction,
  type DocumentHistoryAuthor,
  type DocumentHistoryEvent,
  type DocumentHistoryRevision,
  type DocumentHistoryState,
} from './types'

const MERGE_WINDOW_MS = 5 * 60 * 1000

const MAX_GROUP_SPAN_MS = 60 * 60 * 1000
const logger = createLogger('history')

function toResolvedAuthor(
  authorId: string,
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
): DocumentHistoryAuthor {
  return authors[authorId] ?? {id: authorId}
}

const ACTION_SORT_RANK: Record<DocumentHistoryAction, number> = {
  deleted: 0,
  unpublished: 1,
  published: 2,
  discarded: 3,
  edited: 4,
  created: 5,
}

/* Raw keys (the internal identifier the SDK uses to recognize the same event,
 * like `createVersion:revisionId`) are used to reconcile pages
 * within one stream from the API response.
 */
type RawEventFieldResolver<TType extends KnownDocumentHistoryEvent['type']> = (
  event: Extract<KnownDocumentHistoryEvent, {type: TType}>,
) => string

const RAW_EVENT_KEY_RESOLVERS: {
  [K in KnownDocumentHistoryEvent['type']]: RawEventFieldResolver<K>
} = {
  publishDocumentVersion: (ev) => `publish:${ev.revisionId || ev.timestamp}`,
  createDocumentVersion: (ev) => `createVersion:${ev.versionRevisionId || ev.timestamp}`,
  deleteDocumentVersion: (ev) => `discardVersion:${ev.versionRevisionId || ev.timestamp}`,
  unpublishDocument: (ev) =>
    ev.versionRevisionId
      ? `unpublish:${ev.versionRevisionId}:${ev.timestamp || 'unknown'}`
      : `unpublish:${ev.timestamp || 'unknown'}`,
  createLiveDocument: (ev) => `createLive:${ev.revisionId || ev.timestamp}`,
  updateLiveDocument: (ev) => `updateLive:${ev.revisionId || ev.timestamp}`,
  deleteDocumentGroup: (ev) => `deleteGroup:${ev.timestamp || 'unknown'}`,
}

/* The SDK uses canonical IDs are used to dedupe the same lifecycle event
 * across document copies (i.e., draft, published, etc.)
 * For example, when we're combining events from draft and published history,
 * "published" events may appear in both.
 */
type CanonicalIdResolver<TType extends KnownDocumentHistoryEvent['type']> = (
  event: Extract<KnownDocumentHistoryEvent, {type: TType}>,
  document: DocumentHandle,
) => string

/* Prefix each ID with its action.
 * When we merge history, we store each event for each document copy (draft, published, etc.)
 * in a keyed map.
 *
 * The revision ID alone isn't sufficient as a key.
 * For example, creating and discarding a draft without making any edits:
 * createDocumentVersion → versionRevisionId: "rev123"
 * deleteDocumentVersion → versionRevisionId: "rev123"
 *
 * Both reference "rev123" because the draft’s content never changed.
 * But they represent two separate actions, so their canonical IDs are:
 * created:draft:rev123
 * discarded:draft:rev123
 *
 * Keeping the action ensures they're separate keys in the map.
 */
const CANONICAL_ID_RESOLVERS: {
  [K in KnownDocumentHistoryEvent['type']]: CanonicalIdResolver<K>
} = {
  publishDocumentVersion: (ev) => `published:${ev.revisionId || ev.timestamp || 'unknown'}`,
  createDocumentVersion: (ev, document) =>
    `created:${resolveVersionCopyState(resolveEventReleaseId(ev, document))}:${ev.versionRevisionId || ev.timestamp || 'unknown'}`,
  deleteDocumentVersion: (ev, document) =>
    `discarded:${resolveVersionCopyState(resolveEventReleaseId(ev, document))}:${ev.versionRevisionId || ev.timestamp || 'unknown'}`,
  unpublishDocument: (ev) =>
    ev.versionRevisionId
      ? `unpublished:${ev.versionRevisionId}:${ev.timestamp || 'unknown'}`
      : `unpublished:${ev.timestamp || 'unknown'}`,
  createLiveDocument: (ev) => `created:published:${ev.revisionId || ev.timestamp || 'unknown'}`,
  updateLiveDocument: (ev) => `edited:published:${ev.revisionId || ev.timestamp || 'unknown'}`,
  deleteDocumentGroup: (ev) => `deleted:${ev.timestamp || 'unknown'}`,
}

function isKnownEvent(event: RawDocumentHistoryEvent): event is KnownDocumentHistoryEvent {
  if (Object.hasOwn(RAW_EVENT_KEY_RESOLVERS, event.type)) return true
  logger.debug('Skipping unknown history event type', {type: event.type})
  return false
}

function isWithinMergeWindow(timestampA: string, timestampB: string): boolean {
  return Math.abs(Date.parse(timestampA) - Date.parse(timestampB)) < MERGE_WINDOW_MS
}

function getRawEventKey(event: KnownDocumentHistoryEvent): string {
  const resolver = RAW_EVENT_KEY_RESOLVERS[event.type] as (ev: KnownDocumentHistoryEvent) => string
  return resolver(event)
}

function getCanonicalEventId(event: KnownDocumentHistoryEvent, document: DocumentHandle): string {
  const resolver = CANONICAL_ID_RESOLVERS[event.type] as (
    ev: KnownDocumentHistoryEvent,
    document: DocumentHandle,
  ) => string
  return resolver(event, document)
}

function mergeTwoRawEvents(
  primary: KnownDocumentHistoryEvent,
  secondary: KnownDocumentHistoryEvent,
): KnownDocumentHistoryEvent {
  if (primary.type === 'publishDocumentVersion' && secondary.type === 'publishDocumentVersion') {
    const versionRevisionId = primary.versionRevisionId || secondary.versionRevisionId
    const releaseId = primary.releaseId || secondary.releaseId
    return {
      ...secondary,
      ...primary,
      ...(versionRevisionId !== undefined ? {versionRevisionId} : {}),
      ...(releaseId !== undefined ? {releaseId} : {}),
      contributors: primary.contributors ?? secondary.contributors,
    }
  }
  return primary
}

/**
 * Merges two raw event lists for a single document copy.
 * For example: an existing list for `drafts.book-1`
 * and another page or refreshed results for `drafts.book-1`.
 *
 *  Deduplicates by canonical event key and orders newest first
 * while preserving relative server order on equal timestamps.
 *
 * @internal
 */
export function mergeRawDocumentEvents(
  primary: readonly RawDocumentHistoryEvent[],
  secondary: readonly RawDocumentHistoryEvent[],
): RawDocumentHistoryEvent[] {
  const byKey = new Map<string, KnownDocumentHistoryEvent>()
  for (const ev of primary.filter(isKnownEvent)) {
    byKey.set(getRawEventKey(ev), ev)
  }
  for (const ev of secondary.filter(isKnownEvent)) {
    const key = getRawEventKey(ev)
    const existing = byKey.get(key)
    byKey.set(key, existing ? mergeTwoRawEvents(existing, ev) : ev)
  }
  return Array.from(byKey.values()).sort(
    (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp),
  )
}

// Only use perspective context for the copy belonging to that release. Historical
// published events and base-draft events can appear in the same unified timeline.
function getDocumentReleaseName(document: DocumentHandle, copyId: string): string | undefined {
  const {perspective} = document
  if (
    isReleasePerspective(perspective) &&
    copyId === getVersionId(DocumentId(document.documentId), perspective.releaseName)
  ) {
    return perspective.releaseName || undefined
  }
  return undefined
}

function resolveEventReleaseId(
  event: KnownDocumentHistoryEvent,
  document: DocumentHandle,
): string | undefined {
  const releaseId = 'releaseId' in event ? event.releaseId : undefined
  return (
    releaseId ||
    ('versionId' in event ? getDocumentReleaseName(document, event.versionId) : undefined)
  )
}

function resolveVersionCopyState(releaseId: string | undefined): 'draft' | 'version' {
  return releaseId ? 'version' : 'draft'
}

function resolveContributors(
  authorIds: readonly string[],
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
): DocumentHistoryAuthor[] | undefined {
  const uniqueIds = Array.from(new Set(authorIds.filter(Boolean)))
  return uniqueIds.length > 0 ? uniqueIds.map((id) => toResolvedAuthor(id, authors)) : undefined
}

interface HistoryEventBuildContext {
  base: DocumentHandle & {
    id: string
    timestamp: string
    author: DocumentHistoryAuthor
  }
  authors: Readonly<Record<string, DocumentHistoryAuthor>>
  releaseField: {releaseId?: string}
  document: DocumentHandle
}

type RawHistoryEventBuilder<TType extends KnownDocumentHistoryEvent['type']> = (
  event: Extract<KnownDocumentHistoryEvent, {type: TType}>,
  context: HistoryEventBuildContext,
) => DocumentHistoryEvent

const RAW_EVENT_BUILDERS: {
  [K in KnownDocumentHistoryEvent['type']]: RawHistoryEventBuilder<K>
} = {
  createLiveDocument: (ev, {base}) => ({
    ...base,
    action: 'created',
    state: 'published',
    revision: {documentId: ev.documentId, id: ev.revisionId},
  }),
  updateLiveDocument: (ev, {base}) => ({
    ...base,
    action: 'edited',
    state: 'published',
    revision: {documentId: ev.documentId, id: ev.revisionId},
  }),
  createDocumentVersion: (ev, {base, releaseField, document}) => ({
    ...base,
    action: 'created',
    revision: {documentId: ev.versionId, id: ev.versionRevisionId},
    state: resolveVersionCopyState(resolveEventReleaseId(ev, document)),
    ...releaseField,
  }),
  deleteDocumentVersion: (ev, {base, releaseField, document}) => ({
    ...base,
    action: 'discarded',
    revision: {documentId: ev.versionId, id: ev.versionRevisionId},
    state: resolveVersionCopyState(resolveEventReleaseId(ev, document)),
    ...releaseField,
  }),
  publishDocumentVersion: (ev, {base, authors, releaseField}) => {
    const contributors = ev.contributors?.length
      ? resolveContributors(ev.contributors, authors)
      : undefined
    return {
      ...base,
      action: 'published',
      revision: {documentId: ev.documentId, id: ev.revisionId},
      publishCause:
        ev.publishCause === 'release.publish'
          ? 'release'
          : ev.publishCause === 'release.schedule'
            ? 'schedule'
            : 'document',
      ...releaseField,
      ...(contributors !== undefined ? {contributors} : {}),
    }
  },
  unpublishDocument: (ev, {base, releaseField}) => ({
    ...base,
    action: 'unpublished',
    revision: {documentId: ev.versionId, id: ev.versionRevisionId},
    ...releaseField,
  }),
  deleteDocumentGroup: (_ev, {base}) => ({...base, action: 'deleted'}),
}

function toHistoryEvent(
  event: KnownDocumentHistoryEvent,
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
  document: DocumentHandle,
  previousRevision?: DocumentHistoryRevision,
): DocumentHistoryEvent {
  const releaseId = resolveEventReleaseId(event, document)
  const builder = RAW_EVENT_BUILDERS[event.type] as (
    ev: KnownDocumentHistoryEvent,
    context: HistoryEventBuildContext,
  ) => DocumentHistoryEvent

  const normalized = builder(event, {
    base: {
      ...document,
      id: getCanonicalEventId(event, document),
      timestamp: event.timestamp,
      author: toResolvedAuthor(event.author, authors),
    },
    authors,
    releaseField: releaseId !== undefined ? {releaseId} : {},
    document,
  })
  if (normalized.action !== 'edited' || !normalized.revision) return normalized
  return {
    ...normalized,
    contributors: [normalized.author],
    revision: {
      ...normalized.revision,
      // Only the immediately preceding event on the same copy can supply fromId.
      ...(previousRevision?.documentId === normalized.revision.documentId
        ? {fromId: previousRevision.id}
        : {}),
    },
  }
}

function mergeEditContributors(
  newest: DocumentHistoryEvent,
  oldest: DocumentHistoryEvent,
): DocumentHistoryAuthor[] {
  const authors = [
    ...(newest.contributors ?? [newest.author]),
    ...(oldest.contributors ?? [oldest.author]),
  ]
  return Array.from(new Map(authors.map((author) => [author.id, author])).values())
}

function canMergeEdits(
  previous: DocumentHistoryEvent | undefined,
  event: DocumentHistoryEvent,
  groupStart: string,
): event is Extract<DocumentHistoryEvent, {action: 'edited'}> {
  return (
    previous?.action === 'edited' &&
    event.action === 'edited' &&
    previous.revision?.documentId === event.revision?.documentId &&
    isWithinMergeWindow(previous.timestamp, event.timestamp) &&
    Date.parse(event.timestamp) - Date.parse(groupStart) <= MAX_GROUP_SPAN_MS
  )
}

function mergeEditGroup(
  previous: DocumentHistoryEvent,
  event: Extract<DocumentHistoryEvent, {action: 'edited'}>,
): DocumentHistoryEvent {
  // Keep the oldest edit's identity and starting revision as the group grows, but expose
  // the newest edit's timestamp, actor, and ending revision.
  const revision = event.revision
    ? {
        documentId: event.revision.documentId,
        id: event.revision.id,
        ...(previous.revision?.fromId ? {fromId: previous.revision.fromId} : {}),
      }
    : undefined
  const merged = {
    ...event,
    id: previous.id,
    ...(revision ? {revision} : {}),
    contributors: mergeEditContributors(event, previous),
  }
  const first = getHistoryEventRange(previous)
  const last = getHistoryEventRange(event)
  if (first && last) {
    attachHistoryEventRange(merged, {...last, fromTransaction: first.fromTransaction})
  }
  return merged
}

function squashConsecutiveEdits(
  events: DocumentHistoryEvent[],
  growing = false,
): DocumentHistoryEvent[] {
  const chronological: DocumentHistoryEvent[] = []
  let groupStart = ''
  for (const event of [...events].reverse()) {
    const previous = chronological.at(-1)
    if (previous && canMergeEdits(previous, event, groupStart)) {
      chronological[chronological.length - 1] = mergeEditGroup(previous, event)
    } else {
      groupStart = event.timestamp
      chronological.push(event)
    }
  }
  const latest = chronological.at(-1)
  const range = latest && getHistoryEventRange(latest)
  if (latest?.action === 'edited' && range && growing) {
    attachHistoryEventRange(latest, {...range, open: true})
  }
  return chronological.reverse()
}

function setDefaultRevisionRange(
  event: DocumentHistoryEvent,
  raw: KnownDocumentHistoryEvent,
): HistoryEventRange | null {
  const revision = event.revision
  return revision && raw.type !== 'publishDocumentVersion'
    ? {
        documentId: revision.documentId,
        fromTransaction: revision.id,
        toTransaction: revision.id,
        open: false,
      }
    : null
}

/*
 * Annotate significant lifecycle events (like publishing or discarding a document)
 * with the revision IDs that start and end a period of possible edits.
 *
 * In other words, save the revision ID that marks when a draft or version was created,
 * as well as the revision ID that marks the draft / version's last edit, so we can later
 * understand which editing transactions fall into that window.
 */
function annotateEventsWithRevisionWindow(
  chronological: readonly KnownDocumentHistoryEvent[],
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
  document: DocumentHandle,
): DocumentHistoryEvent[] {
  // Track when drafts / versions begin without changing the supplied events.
  const openings = new Map<string, string>()
  let previousRevision: DocumentHistoryRevision | undefined
  return chronological.map((raw) => {
    const event = toHistoryEvent(raw, authors, document, previousRevision)
    previousRevision = event.revision
    attachHistoryEventRange(event, setDefaultRevisionRange(event, raw))
    if (raw.type === 'deleteDocumentGroup') openings.clear()
    if (raw.type === 'createDocumentVersion' || raw.type === 'unpublishDocument') {
      openings.set(raw.versionId, raw.versionRevisionId)
    }
    if (raw.type === 'publishDocumentVersion' || raw.type === 'deleteDocumentVersion') {
      const fromTransaction = openings.get(raw.versionId)
      if (raw.versionRevisionId) {
        // This is the version's last writing transaction, preceding the publish/discard transaction.
        attachHistoryEventRange(event, {
          documentId: raw.versionId,
          ...(fromTransaction ? {fromTransaction} : {}),
          toTransaction: raw.versionRevisionId,
          open: false,
        })
      }
      openings.delete(raw.versionId)
    }
    return event
  })
}

function normalizeStream(
  rawEvents: readonly RawDocumentHistoryEvent[],
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
  document: DocumentHandle,
): DocumentHistoryEvent[] {
  // Input streams are newest first. Link revisions and lifecycle bounds before grouping.
  const chronological = rawEvents.filter(isKnownEvent).reverse()
  const events = annotateEventsWithRevisionWindow(chronological, authors, document)
  return squashConsecutiveEdits(
    events.reverse(),
    chronological.at(-1)?.type === 'updateLiveDocument',
  )
}

function resolveOpenVersionEditState(
  newestEvent: RawDocumentHistoryEvent | undefined,
): DocumentHistoryState {
  if (
    newestEvent &&
    isKnownEvent(newestEvent) &&
    (newestEvent.type === 'createDocumentVersion' || newestEvent.type === 'unpublishDocument')
  ) {
    return resolveVersionCopyState(newestEvent.releaseId)
  }
  return 'version'
}

function toTransactionEdit(
  tx: TransactionLogEventWithEffects,
  targetDocumentId: string,
  document: DocumentHandle,
  state: DocumentHistoryState,
  author: DocumentHistoryAuthor,
  previousId?: string,
  releaseId?: string,
): DocumentHistoryEvent {
  const event: DocumentHistoryEvent = {
    ...document,
    id: `edited:${state}:${tx.id}`,
    action: 'edited',
    state,
    timestamp: tx.timestamp,
    author,
    revision: {
      documentId: targetDocumentId,
      // The modified copy's resulting revision ID is the writing transaction's ID.
      id: tx.id,
      ...(previousId ? {fromId: previousId} : {}),
    },
    contributors: [author],
    ...(releaseId !== undefined ? {releaseId} : {}),
  }
  attachHistoryEventRange(event, {
    documentId: targetDocumentId,
    fromTransaction: tx.id,
    toTransaction: tx.id,
    open: false,
  })
  return event
}

function getOpenEditContext(
  document: DocumentHandle,
  targetDocumentId: string,
  baseline?: DocumentHistoryEvent,
): {previousId?: string; releaseId?: string} {
  const releaseId = getDocumentReleaseName(document, targetDocumentId)
  if (baseline?.revision?.documentId !== targetDocumentId) return {releaseId}
  return {
    previousId: baseline.revision.id,
    releaseId: getEventReleaseId(baseline) || releaseId,
  }
}

function synthesizeOpenEditEvents(
  transactions: readonly TransactionLogEventWithEffects[] | undefined,
  {
    targetDocumentId,
    state,
    authors,
    document,
    baseline,
  }: {
    targetDocumentId: string
    state: DocumentHistoryState
    authors: Readonly<Record<string, DocumentHistoryAuthor>>
    document: DocumentHandle
    baseline?: DocumentHistoryEvent
  },
): DocumentHistoryEvent[] {
  const chronological = [...(transactions ?? [])].sort(
    (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp),
  )
  const events: DocumentHistoryEvent[] = []
  const context = getOpenEditContext(document, targetDocumentId, baseline)
  let previousId = context.previousId
  for (const tx of chronological) {
    const effect = getEffectState(tx.effects?.[targetDocumentId])
    if (effect === 'noop') continue
    // Lifecycle events already represent creation/deletion. Their effects still advance
    // or clear the revision baseline used by the next modification.
    if (effect === 'modified') {
      events.push(
        toTransactionEdit(
          tx,
          targetDocumentId,
          document,
          state,
          toResolvedAuthor(tx.author, authors),
          previousId,
          context.releaseId,
        ),
      )
    }
    previousId = effect === 'deleted' ? undefined : tx.id
  }
  const latest = [...chronological]
    .reverse()
    .find((tx) => getEffectState(tx.effects?.[targetDocumentId]) !== 'noop')
  return squashConsecutiveEdits(
    events.reverse(),
    getEffectState(latest?.effects?.[targetDocumentId]) === 'modified',
  )
}

function compareMilestones(a: DocumentHistoryEvent, b: DocumentHistoryEvent): number {
  const timeDiff = Date.parse(b.timestamp) - Date.parse(a.timestamp)
  if (timeDiff !== 0) return timeDiff
  const rankDiff = ACTION_SORT_RANK[a.action] - ACTION_SORT_RANK[b.action]
  if (rankDiff !== 0) return rankDiff
  return a.id.localeCompare(b.id)
}

function getEventReleaseId(event: DocumentHistoryEvent): string | undefined {
  return 'releaseId' in event ? event.releaseId : undefined
}

function withMergedFields(
  existing: DocumentHistoryEvent,
  releaseId: string | undefined,
  contributors: DocumentHistoryAuthor[] | undefined,
): DocumentHistoryEvent {
  const contributorsField = contributors !== undefined ? {contributors} : {}
  if (existing.action === 'deleted') {
    return {...existing, ...contributorsField}
  }
  return {
    ...existing,
    ...(releaseId !== undefined ? {releaseId} : {}),
    ...contributorsField,
  }
}

function mergeDuplicateEvent(
  existing: DocumentHistoryEvent,
  incoming: DocumentHistoryEvent,
): DocumentHistoryEvent {
  const existingReleaseId = getEventReleaseId(existing)
  const releaseId = existingReleaseId ?? getEventReleaseId(incoming)
  const contributors = existing.contributors ?? incoming.contributors
  const merged =
    releaseId === existingReleaseId && contributors === existing.contributors
      ? existing
      : withMergedFields(existing, releaseId, contributors)
  const primaryRange = getHistoryEventRange(existing)
  const secondaryRange = getHistoryEventRange(incoming)
  // Prefer a range with a known opening over a duplicate with only an endpoint.
  const range = primaryRange?.fromTransaction ? primaryRange : (secondaryRange ?? primaryRange)
  if (range !== undefined) {
    attachHistoryEventRange(merged, range)
  }
  return merged
}

function mergeMilestones(
  primary: readonly DocumentHistoryEvent[],
  secondary: readonly DocumentHistoryEvent[],
): DocumentHistoryEvent[] {
  const byId = new Map<string, DocumentHistoryEvent>()
  for (const event of primary) {
    byId.set(event.id, event)
  }
  for (const event of secondary) {
    const existing = byId.get(event.id)
    byId.set(event.id, existing ? mergeDuplicateEvent(existing, event) : event)
  }
  return Array.from(byId.values()).sort(compareMilestones)
}

/**
 * Translates raw per-document `/events/documents` responses and optional open-stream
 * `/transactions` logs into a unified, non-destructive history timeline ordered newest first.
 *
 * Preserves all lifecycle events (`createDocumentVersion` stays `'created'`), annotates copy-scoped
 * events (`created`, `edited`, `discarded`) with their document copy `state` (draft or version),
 * synthesizes grouped `'edited'` events from open transactions,
 * deduplicates shared publish/unpublish/delete events across streams,
 * and merges release timelines with published history (falling back to drafts
 * when the document has no events in the requested release). Edits from any author merge
 * until a five-minute gap or a total span exceeding one hour starts a new group.
 *
 * @internal
 */
export function normalizeDocumentHistoryTimeline(
  rawByDocument: Readonly<Record<string, readonly RawDocumentHistoryEvent[]>>,
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
  {
    mode,
    publishedId,
    draftId,
    versionId,
    openTransactions,
    ...document
  }: DocumentHandle & {
    mode: DocumentHistoryMode
    publishedId: string
    draftId: string
    versionId?: string
    openTransactions?: Readonly<Record<string, readonly TransactionLogEventWithEffects[]>>
  },
): DocumentHistoryEvent[] {
  if (mode === 'liveEdit') {
    return normalizeStream(rawByDocument[publishedId] ?? [], authors, document).sort(
      compareMilestones,
    )
  }

  if (mode === 'version' && versionId) {
    const versionRaw = (rawByDocument[versionId] ?? []).filter(isKnownEvent)
    const versionEvents = normalizeStream(versionRaw, authors, document)
    const openEdits = synthesizeOpenEditEvents(openTransactions?.[versionId], {
      document,
      baseline: versionEvents[0],
      targetDocumentId: versionId,
      state: resolveOpenVersionEditState(versionRaw[0]),
      authors,
    })
    return mergeMilestones(openEdits, versionEvents)
  }

  const publishedEvents = normalizeStream(rawByDocument[publishedId] ?? [], authors, document)

  if (mode === 'release' && versionId) {
    const versionRaw = (rawByDocument[versionId] ?? []).filter(isKnownEvent)
    // Fall back based on known lifecycle events.
    // If the release stream contains only unknown event types,
    // fall back to draft and published history.
    if (versionRaw.length > 0) {
      const versionEvents = normalizeStream(versionRaw, authors, document)
      const openEdits = synthesizeOpenEditEvents(openTransactions?.[versionId], {
        document,
        baseline: versionEvents[0],
        targetDocumentId: versionId,
        state: 'version',
        authors,
      })
      return mergeMilestones([...openEdits, ...versionEvents], publishedEvents)
    }
  }

  const draftEvents = normalizeStream(rawByDocument[draftId] ?? [], authors, document)
  const openEdits = synthesizeOpenEditEvents(openTransactions?.[draftId], {
    document,
    baseline: draftEvents[0],
    targetDocumentId: draftId,
    state: 'draft',
    authors,
  })
  return mergeMilestones([...openEdits, ...draftEvents], publishedEvents)
}
