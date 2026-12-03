import {type TransactionLogEventWithEffects} from '@sanity/types'

import {type DocumentResource} from '../config/sanityConfig'
import {toResolvedAuthor} from './historyAuthors'
import {getEffectState, type RawDocumentHistoryEvent} from './historyClient'
import {
  attachHistoryEventMeta,
  getHistoryEventMeta,
  type HistoryEventRangeMeta,
} from './historyEventMeta'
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
  unpublishDocument: (ev) =>
    ev.versionRevisionId
      ? `unpublish:${ev.versionRevisionId}:${ev.timestamp || 'unknown'}`
      : `unpublish:${ev.timestamp || 'unknown'}`,
  createLiveDocument: (ev) => `createLive:${ev.revisionId || ev.timestamp}`,
  updateLiveDocument: (ev) => `updateLive:${ev.revisionId || ev.timestamp}`,
  deleteDocumentGroup: (ev) => `deleteGroup:${ev.timestamp || 'unknown'}`,
}

type CanonicalIdResolver<TType extends RawDocumentHistoryEvent['type']> = (
  event: Extract<RawDocumentHistoryEvent, {type: TType}>,
  fallbackReleaseId?: string,
) => string

const CANONICAL_ID_RESOLVERS: {
  [K in RawDocumentHistoryEvent['type']]: CanonicalIdResolver<K>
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

function getCanonicalEventId(event: RawDocumentHistoryEvent, fallbackReleaseId?: string): string {
  const resolver = CANONICAL_ID_RESOLVERS[event.type] as (
    ev: RawDocumentHistoryEvent,
    fallbackReleaseId?: string,
  ) => string
  return resolver(event, fallbackReleaseId)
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

function hasCollapsibleChanges(event: RawDocumentHistoryEvent): boolean {
  return (
    (event.type === 'publishDocumentVersion' || event.type === 'deleteDocumentVersion') &&
    Boolean(event.versionId && nonEmpty(event.versionRevisionId))
  )
}

interface HistoryEventBuildContext {
  base: {
    id: string
    timestamp: string
    author: DocumentHistoryAuthor
    hasChanges: boolean
  }
  authors: Readonly<Record<string, DocumentHistoryAuthor>>
  releaseField: {releaseId?: string}
  fallbackReleaseId?: string
}

type RawHistoryEventBuilder<TType extends RawDocumentHistoryEvent['type']> = (
  event: Extract<RawDocumentHistoryEvent, {type: TType}>,
  context: HistoryEventBuildContext,
) => DocumentHistoryEvent

const RAW_EVENT_BUILDERS: {
  [K in RawDocumentHistoryEvent['type']]: RawHistoryEventBuilder<K>
} = {
  createLiveDocument: (_ev, {base}) => ({...base, action: 'created', state: 'published'}),
  updateLiveDocument: (_ev, {base}) => ({...base, action: 'edited', state: 'published'}),
  createDocumentVersion: (ev, {base, releaseField, fallbackReleaseId}) => ({
    ...base,
    action: 'created',
    state: resolveVersionCopyState(ev.releaseId, fallbackReleaseId),
    ...releaseField,
  }),
  deleteDocumentVersion: (ev, {base, releaseField, fallbackReleaseId}) => ({
    ...base,
    action: 'discarded',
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
      ...releaseField,
      ...(contributors !== undefined ? {contributors} : {}),
    }
  },
  unpublishDocument: (_ev, {base, releaseField}) => ({
    ...base,
    action: 'unpublished',
    ...releaseField,
  }),
  deleteDocumentGroup: (_ev, {base}) => ({...base, action: 'deleted'}),
}

function toHistoryEvent(
  event: RawDocumentHistoryEvent,
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
  fallbackReleaseId?: string,
): DocumentHistoryEvent {
  const rawReleaseId = 'releaseId' in event ? nonEmpty(event.releaseId) : undefined
  const releaseId = rawReleaseId ?? nonEmpty(fallbackReleaseId)
  const builder = RAW_EVENT_BUILDERS[event.type] as (
    ev: RawDocumentHistoryEvent,
    context: HistoryEventBuildContext,
  ) => DocumentHistoryEvent

  return builder(event, {
    base: {
      id: getCanonicalEventId(event, fallbackReleaseId),
      timestamp: event.timestamp,
      author: toResolvedAuthor(event.author, authors),
      hasChanges: hasCollapsibleChanges(event),
    },
    authors,
    releaseField: releaseId !== undefined ? {releaseId} : {},
    fallbackReleaseId,
  })
}

interface LifecycleOrigin {
  fromRevisionId: string
  fromUnpublish: boolean
}

function toOpeningOrigin(ev: RawDocumentHistoryEvent): LifecycleOrigin | undefined {
  if (ev.type !== 'createDocumentVersion' && ev.type !== 'unpublishDocument') return undefined
  if (!ev.versionId || !ev.versionRevisionId) return undefined
  return {
    fromRevisionId: ev.versionRevisionId,
    fromUnpublish: ev.type === 'unpublishDocument',
  }
}

function recordLifecycleOriginStep(
  ev: RawDocumentHistoryEvent,
  index: number,
  pendingByVersionId: Map<string, LifecycleOrigin>,
  origins: Map<number, LifecycleOrigin>,
): void {
  if (ev.type === 'deleteDocumentGroup') {
    pendingByVersionId.clear()
    return
  }

  const opening = toOpeningOrigin(ev)
  if (opening && 'versionId' in ev) {
    pendingByVersionId.set(ev.versionId, opening)
    return
  }

  if (ev.type !== 'publishDocumentVersion' && ev.type !== 'deleteDocumentVersion') return
  const origin = pendingByVersionId.get(ev.versionId)
  if (!origin) return
  origins.set(index, origin)
  pendingByVersionId.delete(ev.versionId)
}

function computeCloseEventOrigins(
  rawEvents: readonly RawDocumentHistoryEvent[],
): Map<number, LifecycleOrigin> {
  const origins = new Map<number, LifecycleOrigin>()
  const pendingByVersionId = new Map<string, LifecycleOrigin>()

  for (let i = rawEvents.length - 1; i >= 0; i--) {
    recordLifecycleOriginStep(rawEvents[i]!, i, pendingByVersionId, origins)
  }

  return origins
}

function buildCloseEventMeta(
  ev: Extract<RawDocumentHistoryEvent, {type: 'publishDocumentVersion' | 'deleteDocumentVersion'}>,
  origin: LifecycleOrigin | undefined,
  resource: DocumentResource,
): HistoryEventRangeMeta | undefined {
  const toTransaction = nonEmpty(ev.versionRevisionId)
  if (!ev.versionId || !toTransaction) return undefined
  return {
    resource,
    targetDocumentId: ev.versionId,
    ...(origin ? {fromTransaction: origin.fromRevisionId} : {}),
    toTransaction,
    open: false,
    isPublishedTarget: false,
    ...(ev.type === 'publishDocumentVersion' ? {excludeTerminalDelete: true} : {}),
    ...(origin?.fromUnpublish ? {skipCreationAtRevisionId: origin.fromRevisionId} : {}),
  }
}

function buildLiveEventMeta(
  ev: Extract<RawDocumentHistoryEvent, {type: 'createLiveDocument' | 'updateLiveDocument'}>,
  streamDocumentId: string,
  resource: DocumentResource,
): HistoryEventRangeMeta | undefined {
  const revisionId = nonEmpty(ev.revisionId)
  if (!revisionId) return undefined
  return {
    resource,
    targetDocumentId: streamDocumentId,
    fromTransaction: revisionId,
    toTransaction: revisionId,
    open: false,
    isPublishedTarget: true,
  }
}

function buildCreateVersionMeta(
  ev: Extract<RawDocumentHistoryEvent, {type: 'createDocumentVersion'}>,
  streamDocumentId: string,
  resource: DocumentResource,
  openTransactions: Readonly<Record<string, readonly TransactionLogEventWithEffects[]>> | undefined,
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
): HistoryEventRangeMeta | undefined {
  const revisionId = nonEmpty(ev.versionRevisionId)
  if (!revisionId) return undefined
  const targetDocumentId = nonEmpty(ev.versionId) ?? streamDocumentId
  const matchingOpenTx = openTransactions?.[targetDocumentId]?.find((tx) => tx.id === revisionId)
  return {
    resource,
    targetDocumentId,
    fromTransaction: revisionId,
    toTransaction: revisionId,
    open: false,
    isPublishedTarget: false,
    ...(matchingOpenTx ? {preloaded: {transactions: [matchingOpenTx], authors}} : {}),
  }
}

function buildRawEventMeta(
  ev: RawDocumentHistoryEvent,
  {
    origin,
    streamDocumentId,
    resource,
    openTransactions,
    authors,
  }: {
    origin: LifecycleOrigin | undefined
    streamDocumentId: string
    resource: DocumentResource
    openTransactions?: Readonly<Record<string, readonly TransactionLogEventWithEffects[]>>
    authors: Readonly<Record<string, DocumentHistoryAuthor>>
  },
): HistoryEventRangeMeta | undefined {
  if (ev.type === 'publishDocumentVersion' || ev.type === 'deleteDocumentVersion') {
    return buildCloseEventMeta(ev, origin, resource)
  }
  if (ev.type === 'createLiveDocument' || ev.type === 'updateLiveDocument') {
    return buildLiveEventMeta(ev, streamDocumentId, resource)
  }
  if (ev.type === 'createDocumentVersion') {
    return buildCreateVersionMeta(ev, streamDocumentId, resource, openTransactions, authors)
  }
  return undefined
}

function attachSquashedEditMeta(
  merged: DocumentHistoryEvent,
  older: DocumentHistoryEvent,
  newer: DocumentHistoryEvent,
): void {
  const olderMeta = getHistoryEventMeta(older)
  const newerMeta = getHistoryEventMeta(newer)
  if (!newerMeta && !olderMeta) return
  const base = newerMeta ?? olderMeta!
  attachHistoryEventMeta(merged, {
    ...base,
    ...(olderMeta?.fromTransaction ? {fromTransaction: olderMeta.fromTransaction} : {}),
    ...(newerMeta?.toTransaction ? {toTransaction: newerMeta.toTransaction} : {}),
  })
}

function pickRicherMeta(
  primary: HistoryEventRangeMeta | undefined,
  secondary: HistoryEventRangeMeta | undefined,
): HistoryEventRangeMeta | undefined {
  if (!primary) return secondary
  if (!secondary) return primary
  return {
    ...secondary,
    ...primary,
    fromTransaction: primary.fromTransaction ?? secondary.fromTransaction,
    toTransaction: primary.toTransaction ?? secondary.toTransaction,
    skipCreationAtRevisionId:
      primary.skipCreationAtRevisionId ?? secondary.skipCreationAtRevisionId,
    excludeTerminalDelete: primary.excludeTerminalDelete ?? secondary.excludeTerminalDelete,
    preloaded: primary.preloaded ?? secondary.preloaded,
  }
}

function squashConsecutiveEdits(events: DocumentHistoryEvent[]): DocumentHistoryEvent[] {
  const chronological: DocumentHistoryEvent[] = []
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!
    const previous = chronological.at(-1)
    if (
      previous &&
      previous.action === 'edited' &&
      event.action === 'edited' &&
      previous.author.id === event.author.id &&
      isWithinMergeWindow(previous.timestamp, event.timestamp)
    ) {
      const merged: DocumentHistoryEvent = {...event, id: previous.id}
      const pos = streamPositionMap.get(event)
      if (pos) streamPositionMap.set(merged, pos)
      attachSquashedEditMeta(merged, previous, event)
      chronological[chronological.length - 1] = merged
      continue
    }
    chronological.push(event)
  }
  return chronological.reverse()
}

function normalizeStream(
  rawEvents: readonly RawDocumentHistoryEvent[],
  {
    streamDocumentId,
    role,
    authors,
    resource,
    fallbackReleaseId,
    openTransactions,
  }: {
    streamDocumentId: string
    role: StreamRole
    authors: Readonly<Record<string, DocumentHistoryAuthor>>
    resource?: DocumentResource
    fallbackReleaseId?: string
    openTransactions?: Readonly<Record<string, readonly TransactionLogEventWithEffects[]>>
  },
): DocumentHistoryEvent[] {
  const origins = resource ? computeCloseEventOrigins(rawEvents) : undefined
  const mapped = rawEvents.map((ev, index) => {
    const historyEvent = toHistoryEvent(ev, authors, fallbackReleaseId)
    streamPositionMap.set(historyEvent, {stream: role, index})
    if (resource) {
      const meta = buildRawEventMeta(ev, {
        origin: origins?.get(index),
        streamDocumentId,
        resource,
        openTransactions,
        authors,
      })
      if (meta) {
        attachHistoryEventMeta(historyEvent, meta)
      }
    }
    return historyEvent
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

function synthesizeOpenEditEvents(
  transactions: readonly TransactionLogEventWithEffects[] | undefined,
  {
    resource,
    targetDocumentId,
    state,
    authors,
    releaseId,
  }: {
    resource?: DocumentResource
    targetDocumentId: string
    state: DocumentHistoryState
    authors: Readonly<Record<string, DocumentHistoryAuthor>>
    releaseId?: string
  },
): DocumentHistoryEvent[] {
  if (!transactions?.length) return []

  const modified = [...transactions]
    .filter((tx) => getEffectState(tx.effects?.[targetDocumentId]) === 'modified')
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))

  if (modified.length === 0) return []

  const groups: TransactionLogEventWithEffects[][] = []
  for (const tx of modified) {
    const currentGroup = groups.at(-1)
    if (currentGroup && isWithinMergeWindow(currentGroup.at(-1)!.timestamp, tx.timestamp)) {
      currentGroup.push(tx)
    } else {
      groups.push([tx])
    }
  }

  return groups.reverse().map((group, groupIndex) => {
    const oldest = group[0]!
    const newest = group.at(-1)!
    const contributors = resolveContributors(
      [...group].reverse().map((tx) => tx.author),
      authors,
    )
    const event: DocumentHistoryEvent = {
      id: `edited:${state}:${oldest.id}`,
      action: 'edited',
      state,
      timestamp: newest.timestamp,
      author: toResolvedAuthor(newest.author, authors),
      hasChanges: false,
      ...(contributors !== undefined ? {contributors} : {}),
      ...(releaseId !== undefined ? {releaseId} : {}),
    }
    if (resource) {
      const isOpen = groupIndex === 0
      attachHistoryEventMeta(event, {
        resource,
        targetDocumentId,
        fromTransaction: oldest.id,
        ...(isOpen ? {} : {toTransaction: newest.id}),
        open: isOpen,
        isPublishedTarget: false,
        preloaded: {
          transactions: group,
          authors,
        },
      })
    }
    return event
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

function getEventReleaseId(event: DocumentHistoryEvent): string | undefined {
  return 'releaseId' in event ? event.releaseId : undefined
}

function withMergedFields(
  existing: DocumentHistoryEvent,
  {
    hasChanges,
    releaseId,
    contributors,
  }: {
    hasChanges: boolean
    releaseId: string | undefined
    contributors: DocumentHistoryAuthor[] | undefined
  },
): DocumentHistoryEvent {
  const contributorsField = contributors !== undefined ? {contributors} : {}
  if (existing.action === 'deleted') {
    return {...existing, hasChanges, ...contributorsField}
  }
  return {
    ...existing,
    hasChanges,
    ...(releaseId !== undefined ? {releaseId} : {}),
    ...contributorsField,
  }
}

function mergeEventFields(
  existing: DocumentHistoryEvent,
  incoming: DocumentHistoryEvent,
): DocumentHistoryEvent {
  const existingReleaseId = getEventReleaseId(existing)
  const releaseId = existingReleaseId ?? getEventReleaseId(incoming)
  const contributors = existing.contributors ?? incoming.contributors
  const hasChanges = existing.hasChanges || incoming.hasChanges
  if (
    releaseId === existingReleaseId &&
    contributors === existing.contributors &&
    hasChanges === existing.hasChanges
  ) {
    return existing
  }
  return withMergedFields(existing, {hasChanges, releaseId, contributors})
}

function mergeDuplicateEvent(
  existing: DocumentHistoryEvent,
  incoming: DocumentHistoryEvent,
): DocumentHistoryEvent {
  const merged = mergeEventFields(existing, incoming)
  const pos = streamPositionMap.get(existing)
  if (pos && merged !== existing) {
    streamPositionMap.set(merged, pos)
  }
  const richerMeta = pickRicherMeta(getHistoryEventMeta(existing), getHistoryEventMeta(incoming))
  return richerMeta ? attachHistoryEventMeta(merged, richerMeta) : merged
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
 * drafts when the document has no events in the requested release).
 *
 * @internal
 */
export function normalizeDocumentHistoryTimeline(
  rawByDocument: Readonly<Record<string, readonly RawDocumentHistoryEvent[]>>,
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
  {
    resource,
    mode,
    publishedId,
    draftId,
    versionId,
    releaseName,
    openTransactions,
  }: {
    resource?: DocumentResource
    mode: DocumentHistoryMode
    publishedId: string
    draftId: string
    versionId?: string
    releaseName?: string
    openTransactions?: Readonly<Record<string, readonly TransactionLogEventWithEffects[]>>
  },
): DocumentHistoryEvent[] {
  if (mode === 'liveEdit') {
    return normalizeStream(rawByDocument[publishedId] ?? [], {
      streamDocumentId: publishedId,
      role: 'published',
      authors,
      resource,
      openTransactions,
    }).sort(compareMilestones)
  }

  if (mode === 'version' && versionId) {
    const versionRaw = rawByDocument[versionId] ?? []
    const versionEvents = normalizeStream(versionRaw, {
      streamDocumentId: versionId,
      role: 'version',
      authors,
      resource,
      openTransactions,
    })
    const openEdits = synthesizeOpenEditEvents(openTransactions?.[versionId], {
      resource,
      targetDocumentId: versionId,
      state: resolveOpenVersionEditState(versionRaw[0]),
      authors,
      releaseId: resolveOpenVersionReleaseId(versionRaw[0]),
    })
    return mergeMilestones(openEdits, versionEvents)
  }

  const publishedEvents = normalizeStream(rawByDocument[publishedId] ?? [], {
    streamDocumentId: publishedId,
    role: 'published',
    authors,
    resource,
    openTransactions,
  })

  if (mode === 'release' && versionId) {
    const versionRaw = rawByDocument[versionId] ?? []
    if (versionRaw.length > 0) {
      const versionEvents = normalizeStream(versionRaw, {
        streamDocumentId: versionId,
        role: 'version',
        authors,
        resource,
        fallbackReleaseId: releaseName,
        openTransactions,
      })
      const openEdits = synthesizeOpenEditEvents(openTransactions?.[versionId], {
        resource,
        targetDocumentId: versionId,
        state: 'version',
        authors,
        releaseId: nonEmpty(releaseName),
      })
      return mergeMilestones([...openEdits, ...versionEvents], publishedEvents)
    }
  }

  const draftEvents = normalizeStream(rawByDocument[draftId] ?? [], {
    streamDocumentId: draftId,
    role: 'draft',
    authors,
    resource,
    openTransactions,
  })
  const openEdits = synthesizeOpenEditEvents(openTransactions?.[draftId], {
    resource,
    targetDocumentId: draftId,
    state: 'draft',
    authors,
  })
  return mergeMilestones([...openEdits, ...draftEvents], publishedEvents)
}
