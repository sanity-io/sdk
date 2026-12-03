import {toResolvedAuthor} from './historyAuthors'
import {type RawDocumentHistoryEvent} from './historyClient'
import {type DocumentHistoryMode} from './historyOptions'
import {
  type DocumentHistoryAction,
  type DocumentHistoryAuthor,
  type DocumentHistoryEvent,
} from './types'

const MERGE_WINDOW_MS = 5 * 60 * 1000

const ACTION_SORT_RANK: Record<DocumentHistoryAction, number> = {
  draft: 0,
  deleted: 1,
  unpublished: 2,
  published: 3,
  discarded: 4,
  edited: 5,
  created: 6,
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

const RAW_TO_DEFAULT_ACTION: Record<RawDocumentHistoryEvent['type'], DocumentHistoryAction> = {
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

/**
 * Computes a deterministic deduplication key for a raw Content Lake history event.
 * Matches `publishDocumentVersion` on `revisionId` and `createDocumentVersion` on
 * `versionRevisionId`.
 *
 * @internal
 */
export function getRawEventKey(event: RawDocumentHistoryEvent): string {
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

function isLifecycleClose(event: RawDocumentHistoryEvent): boolean {
  return event.type === 'publishDocumentVersion' || event.type === 'deleteDocumentVersion'
}

function isLifecycleBoundary(event: RawDocumentHistoryEvent): boolean {
  return (
    isLifecycleClose(event) ||
    event.type === 'unpublishDocument' ||
    event.type === 'deleteDocumentGroup'
  )
}

function findConsumedCreationIndices(rawEvents: readonly RawDocumentHistoryEvent[]): Set<number> {
  const consumed = new Set<number>()
  for (let i = 0; i < rawEvents.length; i++) {
    if (!isLifecycleClose(rawEvents[i]!)) continue
    for (let j = i + 1; j < rawEvents.length; j++) {
      const older = rawEvents[j]!
      if (older.type === 'createDocumentVersion') {
        consumed.add(j)
        break
      }
      if (isLifecycleBoundary(older)) {
        break
      }
    }
  }
  return consumed
}

function toMilestone(
  event: RawDocumentHistoryEvent,
  action: DocumentHistoryAction,
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
  fallbackReleaseId?: string,
): DocumentHistoryEvent {
  const rawReleaseId = 'releaseId' in event ? nonEmpty(event.releaseId) : undefined
  const releaseId = rawReleaseId ?? nonEmpty(fallbackReleaseId)
  return {
    id: getCanonicalEventId(event),
    action,
    timestamp: event.timestamp,
    author: toResolvedAuthor(event.author, authors),
    ...(releaseId !== undefined ? {releaseId} : {}),
  }
}

function getLatestDeleteGroupMs(rawEvents: readonly RawDocumentHistoryEvent[]): number | undefined {
  for (const ev of rawEvents) {
    if (ev.type === 'deleteDocumentGroup') {
      const parsed = Date.parse(ev.timestamp)
      if (!Number.isNaN(parsed)) return parsed
    }
  }
  return undefined
}

function isBeforeDeleteGroup(timestamp: string, deletedAtMs: number | undefined): boolean {
  if (deletedAtMs === undefined) return false
  const evMs = Date.parse(timestamp)
  return !Number.isNaN(evMs) && evMs <= deletedAtMs
}

function mapCreateVersionEvent(
  ev: Extract<RawDocumentHistoryEvent, {type: 'createDocumentVersion'}>,
  {
    isVersion,
    releaseName,
    deletedAtMs,
    seenLifecycleClose,
    authors,
  }: {
    isVersion: boolean
    releaseName?: string
    deletedAtMs?: number
    seenLifecycleClose: boolean
    authors: Readonly<Record<string, DocumentHistoryAuthor>>
  },
): DocumentHistoryEvent | undefined {
  if (isVersion && (releaseName !== undefined || nonEmpty(ev.releaseId) !== undefined)) {
    return toMilestone(ev, 'created', authors, releaseName)
  }
  if (isBeforeDeleteGroup(ev.timestamp, deletedAtMs)) {
    return undefined
  }
  return toMilestone(ev, seenLifecycleClose ? 'created' : 'draft', authors)
}

function normalizeVersionStream(
  rawEvents: readonly RawDocumentHistoryEvent[],
  {
    isVersion,
    releaseName,
    deletedAtMs,
    authors,
  }: {
    isVersion: boolean
    releaseName?: string
    deletedAtMs?: number
    authors: Readonly<Record<string, DocumentHistoryAuthor>>
  },
): DocumentHistoryEvent[] {
  const consumed = findConsumedCreationIndices(rawEvents)
  const result: DocumentHistoryEvent[] = []
  let seenLifecycleClose = false

  for (let i = 0; i < rawEvents.length; i++) {
    const ev = rawEvents[i]!
    const closedBefore = seenLifecycleClose
    if (isLifecycleClose(ev)) seenLifecycleClose = true
    if (consumed.has(i)) continue

    const milestone =
      ev.type === 'createDocumentVersion'
        ? mapCreateVersionEvent(ev, {
            isVersion,
            releaseName,
            deletedAtMs,
            seenLifecycleClose: closedBefore,
            authors,
          })
        : toMilestone(
            ev,
            RAW_TO_DEFAULT_ACTION[ev.type],
            authors,
            isVersion ? releaseName : undefined,
          )

    if (milestone) result.push(milestone)
  }

  return squashConsecutiveEdits(result)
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

function normalizePublishedStream(
  rawEvents: readonly RawDocumentHistoryEvent[],
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
): DocumentHistoryEvent[] {
  const milestones = rawEvents.map((ev) => toMilestone(ev, RAW_TO_DEFAULT_ACTION[ev.type], authors))
  return squashConsecutiveEdits(milestones)
}

function compareMilestones(a: DocumentHistoryEvent, b: DocumentHistoryEvent): number {
  const timeDiff = Date.parse(b.timestamp) - Date.parse(a.timestamp)
  if (timeDiff !== 0) return timeDiff
  const rankDiff = ACTION_SORT_RANK[a.action] - ACTION_SORT_RANK[b.action]
  if (rankDiff !== 0) return rankDiff
  return a.id.localeCompare(b.id)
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
    if (!existing) {
      byId.set(event.id, event)
      continue
    }
    if (!existing.releaseId && event.releaseId) {
      byId.set(event.id, {...existing, releaseId: event.releaseId})
    }
  }
  return Array.from(byId.values()).sort(compareMilestones)
}

/**
 * Translates raw per-document `/events/documents` responses into a single clean milestone timeline
 * for a document, hiding storage IDs, folding completed draft/version creations into their
 * closing milestone, marking an active unpublished draft as `'draft'`, deduplicating shared
 * publish/unpublish/delete events, and applying release-to-drafts fallback when a document has
 * no version in the requested release.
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
  }: {
    mode: DocumentHistoryMode
    publishedId: string
    draftId: string
    versionId?: string
    releaseName?: string
  },
): DocumentHistoryEvent[] {
  if (mode === 'published') {
    return normalizePublishedStream(rawByDocument[publishedId] ?? [], authors)
  }

  if (mode === 'version' && versionId) {
    return normalizeVersionStream(rawByDocument[versionId] ?? [], {
      isVersion: true,
      authors,
    })
  }

  if (mode === 'release' && versionId) {
    const versionRaw = rawByDocument[versionId] ?? []
    if (versionRaw.length > 0) {
      return normalizeVersionStream(versionRaw, {
        isVersion: true,
        releaseName,
        authors,
      })
    }
  }

  const publishedRaw = rawByDocument[publishedId] ?? []
  const draftRaw = rawByDocument[draftId] ?? []
  const deletedAtMs = getLatestDeleteGroupMs(publishedRaw)
  const draftMilestones = normalizeVersionStream(draftRaw, {
    isVersion: false,
    deletedAtMs,
    authors,
  })
  const publishedMilestones = normalizePublishedStream(publishedRaw, authors)

  return mergeMilestones(draftMilestones, publishedMilestones)
}
