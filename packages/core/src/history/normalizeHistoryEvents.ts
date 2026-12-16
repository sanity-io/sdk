import {type TransactionLogEventWithEffects} from '@sanity/types'

import {type DocumentHandle} from '../config/sanityConfig'
import {createLogger} from '../utils/logger'
import {
  getEffectState,
  type KnownDocumentHistoryEvent,
  type RawDocumentHistoryEvent,
} from './historyClient'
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

type HistoryDocument = Pick<DocumentHandle, 'documentId' | 'documentType' | 'resource'>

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

type CanonicalIdResolver<TType extends KnownDocumentHistoryEvent['type']> = (
  event: Extract<KnownDocumentHistoryEvent, {type: TType}>,
  fallbackReleaseId?: string,
) => string

const CANONICAL_ID_RESOLVERS: {
  [K in KnownDocumentHistoryEvent['type']]: CanonicalIdResolver<K>
} = {
  publishDocumentVersion: (ev) => `published:${ev.revisionId || ev.timestamp || 'unknown'}`,
  createDocumentVersion: (ev, fallbackReleaseId) =>
    `created:${resolveVersionCopyState(ev.releaseId, fallbackReleaseId)}:${ev.versionRevisionId || ev.timestamp || 'unknown'}`,
  deleteDocumentVersion: (ev, fallbackReleaseId) =>
    `discarded:${resolveVersionCopyState(ev.releaseId, fallbackReleaseId)}:${ev.versionRevisionId || ev.timestamp || 'unknown'}`,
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

function nonEmpty(value: string | undefined): string | undefined {
  return value ? value : undefined
}

function isWithinMergeWindow(timestampA: string, timestampB: string): boolean {
  return Math.abs(Date.parse(timestampA) - Date.parse(timestampB)) < MERGE_WINDOW_MS
}

function getRawEventKey(event: KnownDocumentHistoryEvent): string {
  const resolver = RAW_EVENT_KEY_RESOLVERS[event.type] as (ev: KnownDocumentHistoryEvent) => string
  return resolver(event)
}

function getCanonicalEventId(event: KnownDocumentHistoryEvent, fallbackReleaseId?: string): string {
  const resolver = CANONICAL_ID_RESOLVERS[event.type] as (
    ev: KnownDocumentHistoryEvent,
    fallbackReleaseId?: string,
  ) => string
  return resolver(event, fallbackReleaseId)
}

function mergeTwoRawEvents(
  primary: KnownDocumentHistoryEvent,
  secondary: KnownDocumentHistoryEvent,
): KnownDocumentHistoryEvent {
  if (primary.type === 'publishDocumentVersion' && secondary.type === 'publishDocumentVersion') {
    const versionRevisionId =
      nonEmpty(primary.versionRevisionId) ?? nonEmpty(secondary.versionRevisionId)
    const releaseId = nonEmpty(primary.releaseId) ?? nonEmpty(secondary.releaseId)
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
 * Merges two raw event lists for a single document stream, deduplicating by canonical event key
 * and ordering newest first while preserving relative server order on equal timestamps.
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

function resolveVersionCopyState(
  releaseId: string | undefined,
  releaseName?: string,
): 'draft' | 'version' {
  return nonEmpty(releaseId) !== undefined || nonEmpty(releaseName) !== undefined
    ? 'version'
    : 'draft'
}

function resolveContributors(
  authorIds: readonly string[],
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
): DocumentHistoryAuthor[] | undefined {
  const uniqueIds = Array.from(new Set(authorIds.filter(Boolean)))
  return uniqueIds.length > 0 ? uniqueIds.map((id) => toResolvedAuthor(id, authors)) : undefined
}

interface HistoryEventBuildContext {
  base: HistoryDocument & {
    id: string
    timestamp: string
    author: DocumentHistoryAuthor
  }
  authors: Readonly<Record<string, DocumentHistoryAuthor>>
  releaseField: {releaseId?: string}
  fallbackReleaseId?: string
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
  createDocumentVersion: (ev, {base, releaseField, fallbackReleaseId}) => ({
    ...base,
    action: 'created',
    revision: {documentId: ev.versionId, id: ev.versionRevisionId},
    state: resolveVersionCopyState(ev.releaseId, fallbackReleaseId),
    ...releaseField,
  }),
  deleteDocumentVersion: (ev, {base, releaseField, fallbackReleaseId}) => ({
    ...base,
    action: 'discarded',
    revision: {documentId: ev.versionId, id: ev.versionRevisionId},
    state: resolveVersionCopyState(ev.releaseId, fallbackReleaseId),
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
  document: HistoryDocument,
  fallbackReleaseId?: string,
): DocumentHistoryEvent {
  const rawReleaseId = 'releaseId' in event ? nonEmpty(event.releaseId) : undefined
  const releaseId = rawReleaseId ?? nonEmpty(fallbackReleaseId)
  const builder = RAW_EVENT_BUILDERS[event.type] as (
    ev: KnownDocumentHistoryEvent,
    context: HistoryEventBuildContext,
  ) => DocumentHistoryEvent

  return builder(event, {
    base: {
      ...document,
      id: getCanonicalEventId(event, fallbackReleaseId),
      timestamp: event.timestamp,
      author: toResolvedAuthor(event.author, authors),
    },
    authors,
    releaseField: releaseId !== undefined ? {releaseId} : {},
    fallbackReleaseId,
  })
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
  const revision = event.revision
    ? {
        documentId: event.revision.documentId,
        id: event.revision.id,
        ...(previous.revision?.fromId ? {fromId: previous.revision.fromId} : {}),
      }
    : undefined
  return {
    ...event,
    id: previous.id,
    ...(revision ? {revision} : {}),
    contributors: mergeEditContributors(event, previous),
  }
}

function squashConsecutiveEdits(events: DocumentHistoryEvent[]): DocumentHistoryEvent[] {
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
  return chronological.reverse()
}

function normalizeStream(
  rawEvents: readonly RawDocumentHistoryEvent[],
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
  document: HistoryDocument,
  fallbackReleaseId?: string,
): DocumentHistoryEvent[] {
  const chronological = rawEvents
    .filter(isKnownEvent)
    .map((ev) => toHistoryEvent(ev, authors, document, fallbackReleaseId))
    .reverse()
  let previousRevision: DocumentHistoryRevision | undefined
  for (const event of chronological) {
    if (event.action === 'edited' && event.revision) {
      event.contributors = [event.author]
      if (previousRevision?.documentId === event.revision.documentId) {
        event.revision = {...event.revision, fromId: previousRevision.id}
      }
    }
    previousRevision = event.revision
  }
  return squashConsecutiveEdits(chronological.reverse())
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

function resolveOpenVersionReleaseId(
  newestEvent: RawDocumentHistoryEvent | undefined,
): string | undefined {
  if (newestEvent && 'releaseId' in newestEvent) {
    return nonEmpty(newestEvent.releaseId)
  }
  return undefined
}

function toTransactionEdit(
  tx: TransactionLogEventWithEffects,
  targetDocumentId: string,
  document: HistoryDocument,
  state: DocumentHistoryState,
  author: DocumentHistoryAuthor,
  previousId?: string,
  releaseId?: string,
): DocumentHistoryEvent {
  return {
    ...document,
    id: `edited:${state}:${tx.id}`,
    action: 'edited',
    state,
    timestamp: tx.timestamp,
    author,
    revision: {
      documentId: targetDocumentId,
      id: tx.id,
      ...(previousId ? {fromId: previousId} : {}),
    },
    contributors: [author],
    ...(releaseId !== undefined ? {releaseId} : {}),
  }
}

function synthesizeOpenEditEvents(
  transactions: readonly TransactionLogEventWithEffects[] | undefined,
  {
    targetDocumentId,
    state,
    authors,
    releaseId,
    document,
    baseline,
  }: {
    targetDocumentId: string
    state: DocumentHistoryState
    authors: Readonly<Record<string, DocumentHistoryAuthor>>
    releaseId?: string
    document: HistoryDocument
    baseline?: DocumentHistoryRevision
  },
): DocumentHistoryEvent[] {
  const chronological = [...(transactions ?? [])].sort(
    (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp),
  )
  const events: DocumentHistoryEvent[] = []
  let previousId = baseline?.documentId === targetDocumentId ? baseline.id : undefined
  for (const tx of chronological) {
    const effect = getEffectState(tx.effects?.[targetDocumentId])
    if (effect === 'noop') continue
    if (effect === 'modified') {
      events.push(
        toTransactionEdit(
          tx,
          targetDocumentId,
          document,
          state,
          toResolvedAuthor(tx.author, authors),
          previousId,
          releaseId,
        ),
      )
    }
    previousId = effect === 'deleted' ? undefined : tx.id
  }
  return squashConsecutiveEdits(events.reverse())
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
  if (releaseId === existingReleaseId && contributors === existing.contributors) {
    return existing
  }
  return withMergedFields(existing, releaseId, contributors)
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
 * events (`created`, `edited`, `discarded`) with their document copy `state`, synthesizes
 * grouped `'edited'` events from open transactions, deduplicates shared publish/unpublish/delete
 * events across streams, and merges release timelines with published history (falling back to
 * drafts when the document has no events in the requested release). Edits from any author merge
 * until a five-minute gap or a total span exceeding one hour starts a new group.
 *
 * @internal
 */
export function normalizeDocumentHistoryTimeline(
  rawByDocument: Readonly<Record<string, readonly RawDocumentHistoryEvent[]>>,
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
  {
    documentId,
    documentType,
    resource,
    mode,
    publishedId,
    draftId,
    versionId,
    releaseName,
    openTransactions,
  }: HistoryDocument & {
    mode: DocumentHistoryMode
    publishedId: string
    draftId: string
    versionId?: string
    releaseName?: string
    openTransactions?: Readonly<Record<string, readonly TransactionLogEventWithEffects[]>>
  },
): DocumentHistoryEvent[] {
  const document: HistoryDocument = {documentId, documentType, ...(resource ? {resource} : {})}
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
      baseline: versionEvents[0]?.revision,
      targetDocumentId: versionId,
      state: resolveOpenVersionEditState(versionRaw[0]),
      authors,
      releaseId: resolveOpenVersionReleaseId(versionRaw[0]),
    })
    return mergeMilestones(openEdits, versionEvents)
  }

  const publishedEvents = normalizeStream(rawByDocument[publishedId] ?? [], authors, document)

  if (mode === 'release' && versionId) {
    const versionRaw = (rawByDocument[versionId] ?? []).filter(isKnownEvent)
    if (versionRaw.length > 0) {
      const versionEvents = normalizeStream(versionRaw, authors, document, releaseName)
      const openEdits = synthesizeOpenEditEvents(openTransactions?.[versionId], {
        document,
        baseline: versionEvents[0]?.revision,
        targetDocumentId: versionId,
        state: 'version',
        authors,
        releaseId: nonEmpty(releaseName),
      })
      return mergeMilestones([...openEdits, ...versionEvents], publishedEvents)
    }
  }

  const draftEvents = normalizeStream(rawByDocument[draftId] ?? [], authors, document)
  const openEdits = synthesizeOpenEditEvents(openTransactions?.[draftId], {
    document,
    baseline: draftEvents[0]?.revision,
    targetDocumentId: draftId,
    state: 'draft',
    authors,
  })
  return mergeMilestones([...openEdits, ...draftEvents], publishedEvents)
}
