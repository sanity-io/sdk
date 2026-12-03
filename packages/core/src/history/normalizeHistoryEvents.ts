import {type TransactionLogEventWithEffects} from '@sanity/types'

import {toResolvedAuthor} from './historyAuthors'
import {getEffectState, type RawDocumentHistoryEvent} from './historyClient'
import {type DocumentHistoryMode} from './historyOptions'
import {
  type DocumentHistoryAction,
  type DocumentHistoryAuthor,
  type DocumentHistoryEvent,
  type DocumentHistoryState,
} from './types'

const MERGE_WINDOW_MS = 5 * 60 * 1000

type StreamRole = 'published' | 'draft' | 'version'

interface StreamPosition {
  stream: StreamRole
  index: number
}

const streamPositionMap = new WeakMap<DocumentHistoryEvent, StreamPosition>()

const ACTION_SORT_RANK: Record<DocumentHistoryAction, number> = {
  deleted: 0,
  unpublished: 1,
  published: 2,
  discarded: 3,
  edited: 4,
  created: 5,
}

type RawEventFieldResolver<TType extends RawDocumentHistoryEvent['type']> = (
  event: Extract<RawDocumentHistoryEvent, {type: TType}>,
) => string

const RAW_EVENT_KEY_RESOLVERS: {
  [K in RawDocumentHistoryEvent['type']]: RawEventFieldResolver<K>
} = {
  publishDocumentVersion: (ev) => `publish:${ev.revisionId || ev.timestamp}`,
  createDocumentVersion: (ev) => `createVersion:${ev.versionRevisionId || ev.timestamp}`,
  deleteDocumentVersion: (ev) => `discardVersion:${ev.versionRevisionId || ev.timestamp}`,
  unpublishDocument: (ev) => `unpublish:${ev.versionRevisionId || ev.timestamp}`,
  createLiveDocument: (ev) => `createLive:${ev.revisionId || ev.timestamp}`,
  updateLiveDocument: (ev) => `updateLive:${ev.revisionId || ev.timestamp}`,
  deleteDocumentGroup: (ev) => `deleteGroup:${ev.timestamp || 'unknown'}`,
}

const CANONICAL_ID_RESOLVERS: {
  [K in RawDocumentHistoryEvent['type']]: RawEventFieldResolver<K>
} = {
  publishDocumentVersion: (ev) => ev.revisionId || `published:${ev.timestamp || 'unknown'}`,
  createDocumentVersion: (ev) => ev.versionRevisionId || `created:${ev.timestamp || 'unknown'}`,
  deleteDocumentVersion: (ev) => ev.versionRevisionId || `discarded:${ev.timestamp || 'unknown'}`,
  unpublishDocument: (ev) =>
    ev.versionRevisionId
      ? `unpublish-${ev.versionRevisionId}`
      : `unpublishAt-${ev.timestamp || 'unknown'}`,
  createLiveDocument: (ev) => ev.revisionId || `created:${ev.timestamp || 'unknown'}`,
  updateLiveDocument: (ev) => ev.revisionId || `edited:${ev.timestamp || 'unknown'}`,
  deleteDocumentGroup: (ev) => `deleted-${ev.timestamp || 'unknown'}`,
}

const RAW_TO_ACTION: Record<RawDocumentHistoryEvent['type'], DocumentHistoryAction> = {
  publishDocumentVersion: 'published',
  deleteDocumentVersion: 'discarded',
  unpublishDocument: 'unpublished',
  deleteDocumentGroup: 'deleted',
  createLiveDocument: 'created',
  updateLiveDocument: 'edited',
  createDocumentVersion: 'created',
}

function nonEmpty(value: string | undefined): string | undefined {
  return value ? value : undefined
}

function isWithinMergeWindow(timestampA: string, timestampB: string): boolean {
  return Math.abs(Date.parse(timestampA) - Date.parse(timestampB)) < MERGE_WINDOW_MS
}

function getRawEventKey(event: RawDocumentHistoryEvent): string {
  const resolver = RAW_EVENT_KEY_RESOLVERS[event.type] as (ev: RawDocumentHistoryEvent) => string
  return resolver(event)
}

function getCanonicalEventId(event: RawDocumentHistoryEvent): string {
  const resolver = CANONICAL_ID_RESOLVERS[event.type] as (ev: RawDocumentHistoryEvent) => string
  return resolver(event)
}

function mergeTwoRawEvents(
  primary: RawDocumentHistoryEvent,
  secondary: RawDocumentHistoryEvent,
): RawDocumentHistoryEvent {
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
  const byKey = new Map<string, RawDocumentHistoryEvent>()
  for (const ev of primary) {
    byKey.set(getRawEventKey(ev), ev)
  }
  for (const ev of secondary) {
    const key = getRawEventKey(ev)
    const existing = byKey.get(key)
    byKey.set(key, existing ? mergeTwoRawEvents(existing, ev) : ev)
  }
  return Array.from(byKey.values()).sort(
    (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp),
  )
}

function resolveVersionCopyState(
  documentId: string,
  versionId: string,
  releaseId: string | undefined,
): DocumentHistoryState {
  if (nonEmpty(releaseId) !== undefined) return 'version'
  return documentId !== versionId ? 'draft' : 'version'
}

function resolveEventState(
  event: RawDocumentHistoryEvent,
  role: StreamRole,
  releaseName?: string,
): DocumentHistoryState {
  if (event.type === 'createDocumentVersion' || event.type === 'deleteDocumentVersion') {
    if (role === 'version') {
      if (releaseName !== undefined) return 'version'
      return resolveVersionCopyState(event.documentId, event.versionId, event.releaseId)
    }
    return nonEmpty(event.releaseId) !== undefined ? 'version' : 'draft'
  }
  return 'published'
}

function resolveContributors(
  authorIds: readonly string[],
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
): DocumentHistoryAuthor[] | undefined {
  const uniqueIds = Array.from(new Set(authorIds.filter(Boolean)))
  return uniqueIds.length > 0 ? uniqueIds.map((id) => toResolvedAuthor(id, authors)) : undefined
}

function toHistoryEvent(
  event: RawDocumentHistoryEvent,
  role: StreamRole,
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
  fallbackReleaseId?: string,
): DocumentHistoryEvent {
  const rawReleaseId = 'releaseId' in event ? nonEmpty(event.releaseId) : undefined
  const releaseId = rawReleaseId ?? nonEmpty(fallbackReleaseId)
  const contributors =
    event.type === 'publishDocumentVersion' && event.contributors?.length
      ? resolveContributors(event.contributors, authors)
      : undefined

  return {
    id: getCanonicalEventId(event),
    action: RAW_TO_ACTION[event.type],
    state: resolveEventState(event, role, fallbackReleaseId),
    timestamp: event.timestamp,
    author: toResolvedAuthor(event.author, authors),
    ...(contributors !== undefined ? {contributors} : {}),
    ...(releaseId !== undefined ? {releaseId} : {}),
  }
}

function squashConsecutiveEdits(events: DocumentHistoryEvent[]): DocumentHistoryEvent[] {
  const result: DocumentHistoryEvent[] = []
  for (const event of events) {
    const previous = result.at(-1)
    if (
      previous &&
      previous.action === 'edited' &&
      event.action === 'edited' &&
      previous.author.id === event.author.id &&
      isWithinMergeWindow(previous.timestamp, event.timestamp)
    ) {
      continue
    }
    result.push(event)
  }
  return result
}

function normalizeStream(
  rawEvents: readonly RawDocumentHistoryEvent[],
  role: StreamRole,
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
  fallbackReleaseId?: string,
): DocumentHistoryEvent[] {
  const mapped = rawEvents.map((ev, index) => {
    const event = toHistoryEvent(ev, role, authors, fallbackReleaseId)
    streamPositionMap.set(event, {stream: role, index})
    return event
  })
  return squashConsecutiveEdits(mapped)
}

function resolveOpenVersionEditState(
  newestEvent: RawDocumentHistoryEvent | undefined,
): DocumentHistoryState {
  if (
    newestEvent &&
    (newestEvent.type === 'createDocumentVersion' || newestEvent.type === 'unpublishDocument')
  ) {
    return resolveVersionCopyState(
      newestEvent.documentId,
      newestEvent.versionId,
      newestEvent.releaseId,
    )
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

function synthesizeOpenEditEvents(
  transactions: readonly TransactionLogEventWithEffects[] | undefined,
  {
    targetDocumentId,
    state,
    authors,
    releaseId,
  }: {
    targetDocumentId: string
    state: DocumentHistoryState
    authors: Readonly<Record<string, DocumentHistoryAuthor>>
    releaseId?: string
  },
): DocumentHistoryEvent[] {
  if (!transactions?.length) return []

  const modified = [...transactions]
    .reverse()
    .filter((tx) => getEffectState(tx.effects?.[targetDocumentId]) === 'modified')
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))

  if (modified.length === 0) return []

  const groups: TransactionLogEventWithEffects[][] = []
  for (const tx of modified) {
    const currentGroup = groups.at(-1)
    if (currentGroup && isWithinMergeWindow(currentGroup[0]!.timestamp, tx.timestamp)) {
      currentGroup.push(tx)
    } else {
      groups.push([tx])
    }
  }

  return groups.map((group) => {
    const newest = group[0]!
    const contributors = resolveContributors(
      group.map((tx) => tx.author),
      authors,
    )
    return {
      id: newest.id,
      action: 'edited',
      state,
      timestamp: newest.timestamp,
      author: toResolvedAuthor(newest.author, authors),
      ...(contributors !== undefined ? {contributors} : {}),
      ...(releaseId !== undefined ? {releaseId} : {}),
    }
  })
}

function compareMilestones(a: DocumentHistoryEvent, b: DocumentHistoryEvent): number {
  const timeDiff = Date.parse(b.timestamp) - Date.parse(a.timestamp)
  if (timeDiff !== 0) return timeDiff
  const posA = streamPositionMap.get(a)
  const posB = streamPositionMap.get(b)
  if (posA && posB && posA.stream === posB.stream && posA.index !== posB.index) {
    return posA.index - posB.index
  }
  const rankDiff = ACTION_SORT_RANK[a.action] - ACTION_SORT_RANK[b.action]
  if (rankDiff !== 0) return rankDiff
  return a.id.localeCompare(b.id)
}

function mergeDuplicateEvent(
  existing: DocumentHistoryEvent,
  incoming: DocumentHistoryEvent,
): DocumentHistoryEvent {
  const releaseId = existing.releaseId ?? incoming.releaseId
  const contributors = existing.contributors ?? incoming.contributors
  if (releaseId === existing.releaseId && contributors === existing.contributors) {
    return existing
  }
  const merged: DocumentHistoryEvent = {
    ...existing,
    ...(releaseId !== undefined ? {releaseId} : {}),
    ...(contributors !== undefined ? {contributors} : {}),
  }
  const pos = streamPositionMap.get(existing)
  if (pos) streamPositionMap.set(merged, pos)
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
 * Preserves all lifecycle events (`createDocumentVersion` stays `'created'`), annotates every
 * event with its document copy `state` (`'draft' | 'published' | 'version'`), synthesizes
 * grouped `'edited'` events from open transactions, deduplicates shared publish/unpublish/delete
 * events across streams, and merges release timelines with published history (falling back to
 * drafts when the document has no events in the requested release).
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
    releaseName,
    openTransactions,
  }: {
    mode: DocumentHistoryMode
    publishedId: string
    draftId: string
    versionId?: string
    releaseName?: string
    openTransactions?: Readonly<Record<string, readonly TransactionLogEventWithEffects[]>>
  },
): DocumentHistoryEvent[] {
  if (mode === 'liveEdit') {
    return normalizeStream(rawByDocument[publishedId] ?? [], 'published', authors).sort(
      compareMilestones,
    )
  }

  if (mode === 'version' && versionId) {
    const versionRaw = rawByDocument[versionId] ?? []
    const versionEvents = normalizeStream(versionRaw, 'version', authors)
    const openEdits = synthesizeOpenEditEvents(openTransactions?.[versionId], {
      targetDocumentId: versionId,
      state: resolveOpenVersionEditState(versionRaw[0]),
      authors,
      releaseId: resolveOpenVersionReleaseId(versionRaw[0]),
    })
    return mergeMilestones(openEdits, versionEvents)
  }

  const publishedEvents = normalizeStream(rawByDocument[publishedId] ?? [], 'published', authors)

  if (mode === 'release' && versionId) {
    const versionRaw = rawByDocument[versionId] ?? []
    if (versionRaw.length > 0) {
      const versionEvents = normalizeStream(versionRaw, 'version', authors, releaseName)
      const openEdits = synthesizeOpenEditEvents(openTransactions?.[versionId], {
        targetDocumentId: versionId,
        state: 'version',
        authors,
        releaseId: nonEmpty(releaseName),
      })
      return mergeMilestones([...openEdits, ...versionEvents], publishedEvents)
    }
  }

  const draftEvents = normalizeStream(rawByDocument[draftId] ?? [], 'draft', authors)
  const openEdits = synthesizeOpenEditEvents(openTransactions?.[draftId], {
    targetDocumentId: draftId,
    state: 'draft',
    authors,
  })
  return mergeMilestones([...openEdits, ...draftEvents], publishedEvents)
}
