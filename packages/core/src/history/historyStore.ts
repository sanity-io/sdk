import {type SanityClient} from '@sanity/client'
import {type TransactionLogEventWithEffects} from '@sanity/types'
import {
  catchError,
  defer,
  distinctUntilChanged,
  EMPTY,
  filter,
  first,
  firstValueFrom,
  groupBy,
  map,
  merge,
  mergeMap,
  NEVER,
  Observable,
  of,
  pairwise,
  race,
  startWith,
  Subject,
  switchMap,
  tap,
  throttle,
  throttleTime,
  timer,
} from 'rxjs'

import {getClientAuthState} from '../auth/authStore'
import {getClientState} from '../client/clientStore'
import {retryRead} from '../client/retry'
import {type DocumentResource} from '../config/sanityConfig'
import {
  acquireDocumentChangeSource,
  type DocumentChangeEvent,
  type DocumentChangeSource,
} from '../document/documentChangeSource'
import {bindActionByResource, type BoundResourceKey} from '../store/createActionBinder'
import {type SanityInstance} from '../store/createSanityInstance'
import {
  createStateSourceAction,
  type SelectorContext,
  type StateSource,
} from '../store/createStateSourceAction'
import {type StoreState} from '../store/createStoreState'
import {defineStore, type StoreContext} from '../store/defineStore'
import {randomId} from '../utils/ids'
import {setCleanupTimeout} from '../utils/setCleanupTimeout'
import {invalidateOpenHistoryTransactions} from './documentTransactions'
import {resolveHistoryAuthors} from './historyAuthors'
import {
  fetchDocumentsHistoryEvents,
  fetchDocumentTransactions,
  HISTORY_API_VERSION,
  type RawDocumentHistoryEvent,
} from './historyClient'
import {syncOpenPreloadedEventsForDocument} from './historyEvent'
import {
  DEFAULT_HISTORY_LIMIT,
  type DocumentHistoryMode,
  type ResolvedDocumentHistoryRequest,
  resolveDocumentHistoryRequest,
} from './historyOptions'
import {mergeRawDocumentEvents, normalizeDocumentHistoryTimeline} from './normalizeHistoryEvents'
import {
  type DocumentHistoryAuthor,
  type DocumentHistoryEvent,
  type DocumentHistoryOptions,
  type ResolveDocumentHistoryOptions,
} from './types'

const HISTORY_STATE_CLEAR_DELAY = 5000
const RELOAD_HISTORY_LIMIT = 10
const LIVE_EDIT_THROTTLE_MS = 2000
const LIVE_RELOAD_THROTTLE_MS = 500

interface HistoryEntryContent {
  resource: DocumentResource
  rawByDocument: Record<string, RawDocumentHistoryEvent[]>
  openTransactions: Record<string, TransactionLogEventWithEffects[]>
  openBaselineByDoc: Record<string, string>
  authors: Record<string, DocumentHistoryAuthor>
  mode: DocumentHistoryMode
  publishedId: string
  draftId: string
  versionId?: string
  releaseName?: string
  paginationDocumentIds: string[]
}

interface HistoryEntryState {
  subscribers: string[]
  request: EntryRequestMeta
  content?: HistoryEntryContent
  nextCursor: string
  error?: unknown
  /** Bumped to restart the entry's live observation after it ended in an error. */
  generation?: number
}

interface EntryRequestMeta {
  publishedId: string
  draftId: string
  versionId?: string
  releaseName?: string
  targetDocumentIds: string[]
  mode: DocumentHistoryMode
  limit: number
}

interface HistoryStoreState {
  entries: Record<string, HistoryEntryState | undefined>
  inFlightLoadMore: Map<string, {cursor: string; promise: Promise<void>}>
  error?: unknown
}

interface OpenTransactionsSnapshot {
  openTransactions: Record<string, TransactionLogEventWithEffects[]>
  openBaselineByDoc: Record<string, string>
}

interface FetchedHistoryBatch extends OpenTransactionsSnapshot {
  rawByDocument: Record<string, RawDocumentHistoryEvent[]>
  authors: Record<string, DocumentHistoryAuthor>
  nextCursor: string
  paginationDocumentIds: string[]
}

interface BoundHistoryRequest extends EntryRequestMeta {
  resource: DocumentResource
}

interface BoundResolveHistoryRequest extends BoundHistoryRequest {
  signal?: AbortSignal
}

interface OpenStreamBaseline {
  targetDocumentId: string
  baselineRevisionId: string
}

function toHistoryEntryKey(request: EntryRequestMeta): string {
  return JSON.stringify([
    request.mode,
    request.publishedId,
    request.draftId,
    request.versionId ?? '',
    request.releaseName ?? '',
    request.limit,
  ])
}

function createEmptyEntry(request: EntryRequestMeta): HistoryEntryState {
  return {
    subscribers: [],
    request,
    nextCursor: '',
  }
}

function addEntrySubscriber(entryKey: string, request: EntryRequestMeta, subscriptionId: string) {
  return (prev: HistoryStoreState): HistoryStoreState => {
    const existing = prev.entries[entryKey] ?? createEmptyEntry(request)
    if (existing.subscribers.includes(subscriptionId)) return prev
    return {
      ...prev,
      entries: {
        ...prev.entries,
        [entryKey]: {
          ...existing,
          subscribers: [...existing.subscribers, subscriptionId],
        },
      },
    }
  }
}

function removeEntrySubscriber(entryKey: string, subscriptionId: string) {
  return (prev: HistoryStoreState): HistoryStoreState => {
    const existing = prev.entries[entryKey]
    if (!existing) return prev
    const nextSubscribers = existing.subscribers.filter((id) => id !== subscriptionId)
    if (nextSubscribers.length === 0) {
      const nextEntries = {...prev.entries}
      delete nextEntries[entryKey]
      return {...prev, entries: nextEntries}
    }
    return {
      ...prev,
      entries: {
        ...prev.entries,
        [entryKey]: {...existing, subscribers: nextSubscribers},
      },
    }
  }
}

function setEntryError(entryKey: string, error: unknown) {
  return (prev: HistoryStoreState): HistoryStoreState => {
    const existing = prev.entries[entryKey]
    if (!existing || existing.error === error) return prev
    return {
      ...prev,
      entries: {
        ...prev.entries,
        [entryKey]: {...existing, error},
      },
    }
  }
}

function mergeRawByDocument(
  primary: Readonly<Record<string, readonly RawDocumentHistoryEvent[]>>,
  secondary: Readonly<Record<string, readonly RawDocumentHistoryEvent[]>>,
  targetDocumentIds: readonly string[],
): Record<string, RawDocumentHistoryEvent[]> {
  const merged: Record<string, RawDocumentHistoryEvent[]> = {}
  for (const docId of targetDocumentIds) {
    merged[docId] = mergeRawDocumentEvents(primary[docId] ?? [], secondary[docId] ?? [])
  }
  return merged
}

function mergeTransactionsById(
  existing: readonly TransactionLogEventWithEffects[],
  incoming: readonly TransactionLogEventWithEffects[],
): TransactionLogEventWithEffects[] {
  if (incoming.length === 0) return Array.from(existing)
  const byId = new Map<string, TransactionLogEventWithEffects>()
  for (const tx of existing) {
    byId.set(tx.id, tx)
  }
  for (const tx of incoming) {
    byId.set(tx.id, tx)
  }
  return Array.from(byId.values())
}

function applyInitialBatch(
  entryKey: string,
  resource: DocumentResource,
  batch: FetchedHistoryBatch,
) {
  return (prev: HistoryStoreState): HistoryStoreState => {
    const existing = prev.entries[entryKey]
    if (!existing) return prev
    const {request} = existing
    return {
      ...prev,
      entries: {
        ...prev.entries,
        [entryKey]: {
          ...existing,
          content: {
            resource,
            rawByDocument: mergeRawByDocument(batch.rawByDocument, {}, request.targetDocumentIds),
            openTransactions: batch.openTransactions,
            openBaselineByDoc: batch.openBaselineByDoc,
            authors: batch.authors,
            mode: request.mode,
            publishedId: request.publishedId,
            draftId: request.draftId,
            versionId: request.versionId,
            releaseName: request.releaseName,
            paginationDocumentIds: batch.paginationDocumentIds,
          },
          nextCursor: batch.nextCursor,
          error: undefined,
        },
      },
    }
  }
}

function mergeReloadOpenTransactions(
  existingContent: HistoryEntryContent,
  batch: FetchedHistoryBatch,
): Record<string, TransactionLogEventWithEffects[]> {
  const merged: Record<string, TransactionLogEventWithEffects[]> = {}
  for (const [docId, nextTxs] of Object.entries(batch.openTransactions)) {
    const sameBaseline =
      existingContent.openBaselineByDoc[docId] !== undefined &&
      existingContent.openBaselineByDoc[docId] === batch.openBaselineByDoc[docId]
    merged[docId] = sameBaseline
      ? mergeTransactionsById(existingContent.openTransactions[docId] ?? [], nextTxs)
      : nextTxs
  }
  return merged
}

/**
 * A reload page only covers the newest events. When the stored timeline has events but the page
 * is truncated and shares none of them, more events arrived than the page holds and the ones in
 * between are not stored, so `loadMore` (which resumes from the old cursor) could never fill them.
 */
function reloadLeavesGap(content: HistoryEntryContent, batch: FetchedHistoryBatch): boolean {
  const ids = content.paginationDocumentIds
  // A cursor from a different set of streams (a release probe) says nothing about this timeline.
  const sameStreams =
    batch.paginationDocumentIds.length === ids.length &&
    batch.paginationDocumentIds.every((id) => ids.includes(id))
  if (!batch.nextCursor || !sameStreams) return false

  const streams = ids.map((id) => ({
    stored: content.rawByDocument[id] ?? [],
    fetched: batch.rawByDocument[id] ?? [],
  }))
  const overlaps = streams.some(
    ({stored, fetched}) =>
      mergeRawDocumentEvents(fetched, stored).length < fetched.length + stored.length,
  )
  return (
    !overlaps &&
    streams.some(({stored}) => stored.length > 0) &&
    streams.some(({fetched}) => fetched.length > 0)
  )
}

/**
 * Raw events after a gap reload: the fresh head page, keeping the stored release version events
 * when the page has none (the version can be quiet while the draft and published streams are busy).
 */
function replaceHeadRawByDocument(
  existing: HistoryEntryState & {content: HistoryEntryContent},
  batch: FetchedHistoryBatch,
): Record<string, RawDocumentHistoryEvent[]> {
  const raw: Record<string, RawDocumentHistoryEvent[]> = {}
  for (const docId of existing.request.targetDocumentIds) {
    const fetched = batch.rawByDocument[docId] ?? []
    const keepStored = fetched.length === 0 && docId === existing.request.versionId
    raw[docId] = keepStored ? Array.from(existing.content.rawByDocument[docId] ?? []) : fetched
  }
  return raw
}

function applyReloadBatch(
  entryKey: string,
  resource: DocumentResource,
  batch: FetchedHistoryBatch,
) {
  return (prev: HistoryStoreState): HistoryStoreState => {
    const existing = prev.entries[entryKey]
    if (!existing) return prev
    if (!existing.content) {
      return applyInitialBatch(entryKey, resource, batch)(prev)
    }
    const loaded = existing as HistoryEntryState & {content: HistoryEntryContent}
    const leavesGap = reloadLeavesGap(loaded.content, batch)

    return {
      ...prev,
      entries: {
        ...prev.entries,
        [entryKey]: {
          ...existing,
          content: {
            ...existing.content,
            rawByDocument: leavesGap
              ? replaceHeadRawByDocument(loaded, batch)
              : mergeRawByDocument(
                  batch.rawByDocument,
                  existing.content.rawByDocument,
                  existing.request.targetDocumentIds,
                ),
            openTransactions: mergeReloadOpenTransactions(existing.content, batch),
            openBaselineByDoc: batch.openBaselineByDoc,
            authors: {...existing.content.authors, ...batch.authors},
          },
          nextCursor: leavesGap ? batch.nextCursor : existing.nextCursor,
          error: undefined,
        },
      },
    }
  }
}

function applyLoadMorePage(entryKey: string, batch: FetchedHistoryBatch, fromCursor: string) {
  return (prev: HistoryStoreState): HistoryStoreState => {
    const existing = prev.entries[entryKey]
    if (!existing?.content) return prev
    // A reload replaced the head since this page was requested; its cursor chain is stale.
    if (existing.nextCursor !== fromCursor) return prev
    return {
      ...prev,
      entries: {
        ...prev.entries,
        [entryKey]: {
          ...existing,
          content: {
            ...existing.content,
            rawByDocument: mergeRawByDocument(
              existing.content.rawByDocument,
              batch.rawByDocument,
              existing.request.targetDocumentIds,
            ),
            authors: {...existing.content.authors, ...batch.authors},
          },
          nextCursor: batch.nextCursor,
          error: undefined,
        },
      },
    }
  }
}

function applyOpenTailTransactions(
  entryKey: string,
  targetDocumentId: string,
  expectedBaseline: string,
  transactions: readonly TransactionLogEventWithEffects[],
  authors: Readonly<Record<string, DocumentHistoryAuthor>>,
) {
  return (prev: HistoryStoreState): HistoryStoreState => {
    const existing = prev.entries[entryKey]
    if (!existing?.content) return prev
    if (existing.content.openBaselineByDoc[targetDocumentId] !== expectedBaseline) return prev
    if (transactions.length === 0) return prev

    const prevTxs = existing.content.openTransactions[targetDocumentId] ?? []
    const mergedTxs = mergeTransactionsById(prevTxs, transactions)

    return {
      ...prev,
      entries: {
        ...prev.entries,
        [entryKey]: {
          ...existing,
          content: {
            ...existing.content,
            openTransactions: {
              ...existing.content.openTransactions,
              [targetDocumentId]: mergedTxs,
            },
            authors: {...existing.content.authors, ...authors},
          },
          error: undefined,
        },
      },
    }
  }
}

function getLatestDeleteGroupMs(
  rawEvents: readonly RawDocumentHistoryEvent[] | undefined,
): number | undefined {
  if (!rawEvents) return undefined
  let latest: number | undefined
  for (const ev of rawEvents) {
    if (ev.type !== 'deleteDocumentGroup') continue
    const parsed = Date.parse(ev.timestamp)
    if (!Number.isNaN(parsed) && (latest === undefined || parsed > latest)) {
      latest = parsed
    }
  }
  return latest
}

function getActiveOpenTargetId(
  rawByDocument: Readonly<Record<string, readonly RawDocumentHistoryEvent[]>>,
  request: EntryRequestMeta,
): string | undefined {
  if (request.mode === 'liveEdit') return undefined
  if (request.mode === 'version') return request.versionId
  if (request.mode === 'release') {
    if (request.versionId && (rawByDocument[request.versionId]?.length ?? 0) > 0) {
      return request.versionId
    }
    return request.draftId
  }
  return request.draftId
}

function isOpenStreamEvent(
  event: RawDocumentHistoryEvent | undefined,
  targetDocumentId: string,
): event is Extract<
  RawDocumentHistoryEvent,
  {type: 'createDocumentVersion' | 'unpublishDocument'}
> {
  return Boolean(
    event &&
    (event.type === 'createDocumentVersion' || event.type === 'unpublishDocument') &&
    event.versionRevisionId &&
    event.versionId === targetDocumentId,
  )
}

function isTimestampBefore(timestamp: string, cutoffMs: number | undefined): boolean {
  if (cutoffMs === undefined) return false
  const parsed = Date.parse(timestamp)
  return !Number.isNaN(parsed) && parsed < cutoffMs
}

function getOpenStreamBaseline(
  rawByDocument: Readonly<Record<string, readonly RawDocumentHistoryEvent[]>>,
  request: EntryRequestMeta,
): OpenStreamBaseline | undefined {
  const targetDocumentId = getActiveOpenTargetId(rawByDocument, request)
  if (!targetDocumentId) return undefined

  const newest = rawByDocument[targetDocumentId]?.[0]
  if (!isOpenStreamEvent(newest, targetDocumentId)) return undefined

  const latestDeleteGroupMs = getLatestDeleteGroupMs(rawByDocument[request.publishedId])
  if (isTimestampBefore(newest.timestamp, latestDeleteGroupMs)) return undefined

  return {targetDocumentId, baselineRevisionId: newest.versionRevisionId}
}

function addEventAuthors(ev: RawDocumentHistoryEvent, ids: Set<string>): void {
  if (ev.author) ids.add(ev.author)
  if (ev.type !== 'publishDocumentVersion' || !ev.contributors) return
  for (const contributor of ev.contributors) {
    if (contributor) ids.add(contributor)
  }
}

function collectAuthorIds(
  eventsByDocument: Readonly<Record<string, readonly RawDocumentHistoryEvent[]>>,
  openTransactions: Readonly<Record<string, readonly TransactionLogEventWithEffects[]>>,
): Set<string> {
  const ids = new Set<string>()
  for (const ev of Object.values(eventsByDocument).flat()) {
    addEventAuthors(ev, ids)
  }
  for (const tx of Object.values(openTransactions).flat()) {
    if (tx.author) ids.add(tx.author)
  }
  return ids
}

function resolveOpenTransactionsQuery(
  baseline: OpenStreamBaseline,
  existingOpen: OpenTransactionsSnapshot | undefined,
): {targetDocumentId: string; fromTransaction: string; skipFromCursor?: boolean} {
  const sameBaseline =
    existingOpen?.openBaselineByDoc[baseline.targetDocumentId] === baseline.baselineRevisionId
  const lastKnownTxId = sameBaseline
    ? existingOpen?.openTransactions[baseline.targetDocumentId]?.at(-1)?.id
    : undefined

  if (lastKnownTxId) {
    return {
      targetDocumentId: baseline.targetDocumentId,
      fromTransaction: lastKnownTxId,
      skipFromCursor: true,
    }
  }
  return {
    targetDocumentId: baseline.targetDocumentId,
    fromTransaction: baseline.baselineRevisionId,
  }
}

function fetchOpenTransactionsSnapshot(
  client: SanityClient,
  rawByDocument: Readonly<Record<string, readonly RawDocumentHistoryEvent[]>>,
  request: EntryRequestMeta,
  includeOpenTransactions: boolean,
  existingOpen?: OpenTransactionsSnapshot,
): Observable<OpenTransactionsSnapshot> {
  if (!includeOpenTransactions) {
    return of({openTransactions: {}, openBaselineByDoc: {}})
  }
  const baseline = getOpenStreamBaseline(rawByDocument, request)
  if (!baseline) {
    return of({openTransactions: {}, openBaselineByDoc: {}})
  }
  return fetchDocumentTransactions(
    client,
    resolveOpenTransactionsQuery(baseline, existingOpen),
  ).pipe(
    map((transactions) => ({
      openTransactions: {[baseline.targetDocumentId]: transactions},
      openBaselineByDoc: {[baseline.targetDocumentId]: baseline.baselineRevisionId},
    })),
  )
}

function finalizeHistoryBatch(
  client: SanityClient,
  instance: SanityInstance,
  resource: DocumentResource,
  request: EntryRequestMeta,
  {
    eventsByDocument,
    existingRawByDocument,
    existingOpen,
    nextCursor,
    paginationDocumentIds,
    includeOpenTransactions,
  }: {
    eventsByDocument: Record<string, RawDocumentHistoryEvent[]>
    existingRawByDocument?: Readonly<Record<string, readonly RawDocumentHistoryEvent[]>>
    existingOpen?: OpenTransactionsSnapshot
    nextCursor: string
    paginationDocumentIds: string[]
    includeOpenTransactions: boolean
  },
): Observable<FetchedHistoryBatch> {
  const baselineSource = existingRawByDocument
    ? mergeRawByDocument(eventsByDocument, existingRawByDocument, request.targetDocumentIds)
    : eventsByDocument

  return fetchOpenTransactionsSnapshot(
    client,
    baselineSource,
    request,
    includeOpenTransactions,
    existingOpen,
  ).pipe(
    switchMap(({openTransactions, openBaselineByDoc}) => {
      const authorIds = collectAuthorIds(eventsByDocument, openTransactions)
      return resolveHistoryAuthors(instance, resource, authorIds).pipe(
        map((authors) => ({
          rawByDocument: eventsByDocument,
          openTransactions,
          openBaselineByDoc,
          authors,
          nextCursor,
          paginationDocumentIds,
        })),
      )
    }),
  )
}

/**
 * Fetches one page of `/events/documents/<ids>`, fetches open draft/version edit transactions
 * when loading the head page (`!nextCursor`), and resolves all author IDs in a single batch.
 *
 * For release perspective initial loads where `versionId` returned empty on a truncated page
 * (`nextCursor !== ''`), probes `[versionId]` once so archived/older releases on busy documents
 * are discovered instead of falsely falling back to drafts.
 */
function fetchHistoryBatch(
  client: SanityClient,
  instance: SanityInstance,
  resource: DocumentResource,
  request: EntryRequestMeta,
  {
    documentIds = request.targetDocumentIds,
    limit = request.limit,
    nextCursor,
    probeRelease = false,
    existingRawByDocument,
    existingOpen,
  }: {
    documentIds?: readonly string[]
    limit?: number
    nextCursor?: string
    probeRelease?: boolean
    existingRawByDocument?: Readonly<Record<string, readonly RawDocumentHistoryEvent[]>>
    existingOpen?: OpenTransactionsSnapshot
  } = {},
): Observable<FetchedHistoryBatch> {
  const includeOpenTransactions = !nextCursor

  return fetchDocumentsHistoryEvents(client, {documentIds, limit, nextCursor}).pipe(
    switchMap(({eventsByDocument, nextCursor: next}) => {
      const shouldProbeRelease =
        probeRelease &&
        request.mode === 'release' &&
        request.versionId !== undefined &&
        (eventsByDocument[request.versionId]?.length ?? 0) === 0 &&
        Boolean(next)

      if (!shouldProbeRelease || !request.versionId) {
        return finalizeHistoryBatch(client, instance, resource, request, {
          eventsByDocument,
          existingRawByDocument,
          existingOpen,
          nextCursor: next,
          paginationDocumentIds: Array.from(documentIds),
          includeOpenTransactions,
        })
      }

      const versionId = request.versionId
      return fetchDocumentsHistoryEvents(client, {
        documentIds: [versionId],
        limit,
      }).pipe(
        switchMap((probe) => {
          if ((probe.eventsByDocument[versionId]?.length ?? 0) > 0) {
            return finalizeHistoryBatch(client, instance, resource, request, {
              eventsByDocument: {
                ...eventsByDocument,
                [versionId]: probe.eventsByDocument[versionId]!,
              },
              existingRawByDocument,
              existingOpen,
              nextCursor: probe.nextCursor,
              paginationDocumentIds: [versionId],
              includeOpenTransactions,
            })
          }
          return finalizeHistoryBatch(client, instance, resource, request, {
            eventsByDocument,
            existingRawByDocument,
            existingOpen,
            nextCursor: next,
            paginationDocumentIds: Array.from(documentIds),
            includeOpenTransactions,
          })
        }),
        catchError(() =>
          finalizeHistoryBatch(client, instance, resource, request, {
            eventsByDocument,
            existingRawByDocument,
            existingOpen,
            nextCursor: next,
            paginationDocumentIds: Array.from(documentIds),
            includeOpenTransactions,
          }),
        ),
      )
    }),
  )
}

type ReloadTrigger =
  | {kind: 'resync'}
  | {kind: 'lifecycle'; id: string}
  | {kind: 'liveUpdate'; id: string}
type TailTrigger = {targetDocumentId: string; id: string}
type ClassifiedLiveEvent =
  | {channel: 'reload'; trigger: ReloadTrigger}
  | {channel: 'tail'; trigger: TailTrigger}

function classifyPublishedMutation(
  event: Extract<DocumentChangeEvent, {type: 'mutation'}>,
  request: EntryRequestMeta,
): ClassifiedLiveEvent {
  const kind =
    request.mode === 'liveEdit' && event.transition === 'update' ? 'liveUpdate' : 'lifecycle'
  return {channel: 'reload', trigger: {kind, id: event.transactionId}}
}

/** A release timeline built from version events never shows edits to the draft. */
function isIgnoredReleaseDraftUpdate(
  event: Extract<DocumentChangeEvent, {type: 'mutation'}>,
  request: EntryRequestMeta,
  entry: HistoryEntryState | undefined,
): boolean {
  if (request.mode !== 'release' || event.documentId !== request.draftId) return false
  if (event.transition !== 'update' || request.versionId === undefined) return false
  return (entry?.content?.rawByDocument[request.versionId]?.length ?? 0) > 0
}

function classifyVersionMutation(
  event: Extract<DocumentChangeEvent, {type: 'mutation'}>,
  request: EntryRequestMeta,
  entry: HistoryEntryState | undefined,
): ClassifiedLiveEvent | undefined {
  if (isIgnoredReleaseDraftUpdate(event, request, entry)) return undefined
  if (
    event.transition === 'update' &&
    Boolean(entry?.content?.openBaselineByDoc[event.documentId])
  ) {
    return {
      channel: 'tail',
      trigger: {targetDocumentId: event.documentId, id: event.transactionId},
    }
  }
  return {channel: 'reload', trigger: {kind: 'lifecycle', id: event.transactionId}}
}

function classifyLiveEvent(
  event: DocumentChangeEvent,
  request: EntryRequestMeta,
  entry: HistoryEntryState | undefined,
): ClassifiedLiveEvent | undefined {
  if (event.type === 'resync') return {channel: 'reload', trigger: {kind: 'resync'}}
  if (event.type !== 'mutation') return undefined

  if (event.documentId === request.publishedId) {
    return classifyPublishedMutation(event, request)
  }
  if (event.documentId === request.draftId || event.documentId === request.versionId) {
    return classifyVersionMutation(event, request, entry)
  }
  return undefined
}

function syncOpenEventsForUpdatedDocs(
  instance: SanityInstance,
  resource: DocumentResource,
  content: HistoryEntryContent | undefined,
  updatedDocIds: Iterable<string>,
): void {
  if (!content) return
  for (const docId of updatedDocIds) {
    const txs = content.openTransactions[docId]
    if (!txs) continue
    syncOpenPreloadedEventsForDocument(instance, resource, docId, txs, content.authors)
    invalidateOpenHistoryTransactions(instance, resource, docId)
  }
}

function getBatchUpdatedOpenDocIds(batch: FetchedHistoryBatch): string[] {
  const updated: string[] = []
  for (const [docId, txs] of Object.entries(batch.openTransactions)) {
    if (txs.length > 0) updated.push(docId)
  }
  return updated
}

function hasKnownTransaction(
  entry: HistoryEntryState | undefined,
  targetDocumentId: string,
  transactionId: string,
): boolean {
  const txs = entry?.content?.openTransactions[targetDocumentId]
  return Boolean(txs?.some((tx) => tx.id === transactionId))
}

function flushBufferedEvents(
  buffered: readonly DocumentChangeEvent[],
  request: EntryRequestMeta,
  entry: HistoryEntryState | undefined,
  reloadTriggers$: Subject<ReloadTrigger>,
  tailTriggers$: Subject<TailTrigger>,
): void {
  let reloadTrigger: ReloadTrigger | undefined
  let tailTrigger: TailTrigger | undefined

  for (const event of buffered) {
    const classified = classifyLiveEvent(event, request, entry)
    if (!classified) continue
    if (classified.channel === 'reload') {
      reloadTrigger = classified.trigger
      if (classified.trigger.kind === 'resync') break
    } else if (
      !hasKnownTransaction(entry, classified.trigger.targetDocumentId, classified.trigger.id)
    ) {
      tailTrigger = classified.trigger
    }
  }

  if (reloadTrigger !== undefined) {
    reloadTriggers$.next(reloadTrigger)
  } else if (tailTrigger !== undefined) {
    tailTriggers$.next(tailTrigger)
  }
}

function runReloadOnce({
  state,
  instance,
  resource,
  entryKey,
  request,
  clients$,
  credential,
  reloadLimit,
}: {
  state: StoreState<HistoryStoreState>
  instance: SanityInstance
  resource: DocumentResource
  entryKey: string
  request: EntryRequestMeta
  clients$: Observable<SanityClient>
  credential: ReturnType<typeof getClientAuthState>
  reloadLimit: number
}): Observable<unknown> {
  return defer(() => {
    const onError = (error: unknown) => state.set('setHistoryError', setEntryError(entryKey, error))
    const currentContent = state.get().entries[entryKey]?.content
    const hasLoadedReleaseEvents = Boolean(
      request.versionId && currentContent?.rawByDocument[request.versionId]?.length,
    )
    return clients$.pipe(
      first(),
      switchMap((client) =>
        fetchHistoryBatch(client, instance, resource, request, {
          limit: reloadLimit,
          probeRelease: request.mode === 'release' && !hasLoadedReleaseEvents,
          existingRawByDocument: currentContent?.rawByDocument,
          existingOpen: currentContent,
        }).pipe(retryRead(credential, onError)),
      ),
      tap((batch) => {
        state.set('applyReloadHistory', applyReloadBatch(entryKey, resource, batch))
        syncOpenEventsForUpdatedDocs(
          instance,
          resource,
          state.get().entries[entryKey]?.content,
          getBatchUpdatedOpenDocIds(batch),
        )
      }),
      catchError((error: unknown) => {
        onError(error)
        return EMPTY
      }),
    )
  })
}

function runTailFetchOnce({
  state,
  instance,
  resource,
  entryKey,
  targetDocumentId,
  clients$,
  credential,
}: {
  state: StoreState<HistoryStoreState>
  instance: SanityInstance
  resource: DocumentResource
  entryKey: string
  targetDocumentId: string
  clients$: Observable<SanityClient>
  credential: ReturnType<typeof getClientAuthState>
}): Observable<unknown> {
  return defer(() => {
    const entry = state.get().entries[entryKey]
    const baselineRevisionId = entry?.content?.openBaselineByDoc[targetDocumentId]
    if (!baselineRevisionId) return EMPTY

    const onError = (error: unknown) => state.set('setHistoryError', setEntryError(entryKey, error))
    const existingTxs = entry.content?.openTransactions[targetDocumentId] ?? []
    const lastKnownTxId = existingTxs.at(-1)?.id

    return clients$.pipe(
      first(),
      switchMap((client) =>
        fetchDocumentTransactions(client, {
          targetDocumentId,
          fromTransaction: lastKnownTxId ?? baselineRevisionId,
          skipFromCursor: Boolean(lastKnownTxId),
        }).pipe(retryRead(credential, onError)),
      ),
      switchMap((txs) => {
        if (txs.length === 0) return EMPTY
        const existingAuthors = state.get().entries[entryKey]?.content?.authors ?? {}
        const newAuthorIds = txs
          .map((tx) => tx.author)
          .filter((id) => Boolean(id) && !(id in existingAuthors))
        return resolveHistoryAuthors(instance, resource, newAuthorIds).pipe(
          map((authors) => ({txs, authors})),
        )
      }),
      tap(({txs, authors}) => {
        state.set(
          'appendOpenTailTransactions',
          applyOpenTailTransactions(entryKey, targetDocumentId, baselineRevisionId, txs, authors),
        )
        syncOpenEventsForUpdatedDocs(instance, resource, state.get().entries[entryKey]?.content, [
          targetDocumentId,
        ])
      }),
      catchError((error: unknown) => {
        onError(error)
        return EMPTY
      }),
    )
  })
}

function observeHistoryEntry(
  {state, instance, key}: StoreContext<HistoryStoreState, BoundResourceKey>,
  changeSource: DocumentChangeSource,
  entryKey: string,
): Observable<unknown> {
  const initialEntry = state.get().entries[entryKey]
  if (!initialEntry) return EMPTY

  const {request} = initialEntry
  const reloadLimit = Math.min(
    DEFAULT_HISTORY_LIMIT,
    Math.max(RELOAD_HISTORY_LIMIT, request.targetDocumentIds.length * 4),
  )
  const clients$ = getClientState(instance, {
    apiVersion: HISTORY_API_VERSION,
    resource: key.resource,
  }).observable
  const credential = getClientAuthState(instance)
  const onError = (error: unknown) => state.set('setHistoryError', setEntryError(entryKey, error))

  return defer(() => {
    const bufferedDuringInitial: DocumentChangeEvent[] = []
    let initialLoaded = Boolean(state.get().entries[entryKey]?.content)
    const reloadTriggers$ = new Subject<ReloadTrigger>()
    const tailTriggers$ = new Subject<TailTrigger>()

    // Each resubscription after a listener error replays `connected`, so a second one means
    // mutations may have been missed while the listener was down.
    let hasConnected = false
    const liveChanges$ = changeSource.observe(request.targetDocumentIds).pipe(
      retryRead(credential, onError),
      map((event): DocumentChangeEvent => {
        if (event.type !== 'connected') return event
        if (hasConnected) return {type: 'resync'}
        hasConnected = true
        return event
      }),
      tap((event) => {
        if (!initialLoaded) {
          if (event.type !== 'connected') {
            bufferedDuringInitial.push(event)
          }
          return
        }
        const classified = classifyLiveEvent(event, request, state.get().entries[entryKey])
        if (classified?.channel === 'reload') {
          reloadTriggers$.next(classified.trigger)
        } else if (classified?.channel === 'tail') {
          tailTriggers$.next(classified.trigger)
        }
      }),
    )

    const initialLoad$ = initialLoaded
      ? EMPTY
      : clients$.pipe(
          first(),
          switchMap((client) =>
            fetchHistoryBatch(client, instance, key.resource, request, {
              probeRelease: request.mode === 'release',
            }).pipe(retryRead(credential, onError)),
          ),
          tap((batch) => {
            state.set('setInitialHistory', applyInitialBatch(entryKey, key.resource, batch))
            initialLoaded = true
            flushBufferedEvents(
              bufferedDuringInitial,
              request,
              state.get().entries[entryKey],
              reloadTriggers$,
              tailTriggers$,
            )
            bufferedDuringInitial.length = 0
          }),
        )

    const reloads$ = reloadTriggers$.pipe(
      distinctUntilChanged(
        (prev, next) => prev.kind !== 'resync' && next.kind !== 'resync' && prev.id === next.id,
      ),
      throttle(
        (trigger) =>
          timer(trigger.kind === 'liveUpdate' ? LIVE_EDIT_THROTTLE_MS : LIVE_RELOAD_THROTTLE_MS),
        {leading: true, trailing: true},
      ),
      switchMap(() =>
        runReloadOnce({
          state,
          instance,
          resource: key.resource,
          entryKey,
          request,
          clients$,
          credential,
          reloadLimit,
        }),
      ),
    )

    const tailFetches$ = tailTriggers$.pipe(
      distinctUntilChanged(
        (prev, next) => prev.targetDocumentId === next.targetDocumentId && prev.id === next.id,
      ),
      throttleTime(LIVE_EDIT_THROTTLE_MS, undefined, {leading: true, trailing: true}),
      filter(
        (trigger) =>
          !hasKnownTransaction(state.get().entries[entryKey], trigger.targetDocumentId, trigger.id),
      ),
      switchMap((trigger) =>
        runTailFetchOnce({
          state,
          instance,
          resource: key.resource,
          entryKey,
          targetDocumentId: trigger.targetDocumentId,
          clients$,
          credential,
        }),
      ),
    )

    return merge(liveChanges$, initialLoad$, reloads$, tailFetches$).pipe(
      catchError((error: unknown) => {
        onError(error)
        return EMPTY
      }),
    )
  })
}

function watchSubscribedHistoryEntries(
  context: StoreContext<HistoryStoreState, BoundResourceKey>,
  changeSource: DocumentChangeSource,
) {
  return context.state.observable
    .pipe(
      map(
        (current) =>
          new Map(
            Object.entries(current.entries).map(([id, entry]) => [id, entry?.generation ?? 0]),
          ),
      ),
      distinctUntilChanged(
        (prev, next) =>
          prev.size === next.size && Array.from(next).every(([id, gen]) => prev.get(id) === gen),
      ),
      startWith(new Map<string, number>()),
      pairwise(),
      mergeMap(([prev, next]) => [
        ...Array.from(next)
          .filter(([id, gen]) => prev.get(id) !== gen)
          .map(([id]) => ({entryKey: id, active: true})),
        ...Array.from(prev.keys())
          .filter((id) => !next.has(id))
          .map((id) => ({entryKey: id, active: false})),
      ]),
      groupBy((change) => change.entryKey),
      mergeMap((group$) =>
        group$.pipe(
          switchMap((change) =>
            change.active ? observeHistoryEntry(context, changeSource, change.entryKey) : EMPTY,
          ),
        ),
      ),
    )
    .subscribe({error: (error: unknown) => context.state.set('setError', {error})})
}

const historyStore = defineStore<HistoryStoreState, BoundResourceKey>({
  name: 'History',
  getInitialState: () => ({
    entries: {},
    inFlightLoadMore: new Map(),
  }),
  initialize: (context) => {
    const changeSource = acquireDocumentChangeSource(context.instance, context.key.resource)
    const subscription = watchSubscribedHistoryEntries(context, changeSource)
    return () => {
      subscription.unsubscribe()
      changeSource.release()
    }
  },
})

const timelineCache = new WeakMap<HistoryEntryContent, DocumentHistoryEvent[]>()

function selectCachedTimeline(content: HistoryEntryContent): DocumentHistoryEvent[] {
  const cached = timelineCache.get(content)
  if (cached) return cached

  const timeline = normalizeDocumentHistoryTimeline(content.rawByDocument, content.authors, {
    resource: content.resource,
    mode: content.mode,
    publishedId: content.publishedId,
    draftId: content.draftId,
    versionId: content.versionId,
    releaseName: content.releaseName,
    openTransactions: content.openTransactions,
  })
  timelineCache.set(content, timeline)
  return timeline
}

function selectHistoryEvents(
  {state}: SelectorContext<HistoryStoreState>,
  request: BoundHistoryRequest,
): DocumentHistoryEvent[] | undefined {
  if (state.error) throw state.error

  const entry = state.entries[toHistoryEntryKey(request)]
  if (entry?.error && !entry.content) throw entry.error
  if (!entry?.content) return undefined

  return selectCachedTimeline(entry.content)
}

function subscribeToHistoryEntry(
  state: StoreState<HistoryStoreState>,
  request: EntryRequestMeta,
): () => void {
  const entryKey = toHistoryEntryKey(request)
  const subscriptionId = randomId(16)
  state.set('addHistorySubscriber', addEntrySubscriber(entryKey, request, subscriptionId))
  return () => {
    setCleanupTimeout(
      () => state.set('removeHistorySubscriber', removeEntrySubscriber(entryKey, subscriptionId)),
      HISTORY_STATE_CLEAR_DELAY,
    )
  }
}

const historyStateAction = createStateSourceAction({
  selector: selectHistoryEvents,
  onSubscribe: ({state}, request: BoundHistoryRequest) => subscribeToHistoryEntry(state, request),
})

const historyHasMoreStateAction = createStateSourceAction(
  ({state}: SelectorContext<HistoryStoreState>, request: BoundHistoryRequest) =>
    Boolean(state.entries[toHistoryEntryKey(request)]?.nextCursor),
)

const historyErrorStateAction = createStateSourceAction(
  ({state}: SelectorContext<HistoryStoreState>, request: BoundHistoryRequest) => {
    const entry = state.entries[toHistoryEntryKey(request)]
    return entry?.content ? entry.error : undefined
  },
)

const boundGetHistoryState = bindActionByResource(
  historyStore,
  (context: StoreContext<HistoryStoreState, BoundResourceKey>, request: BoundHistoryRequest) =>
    historyStateAction(context, request),
)

const boundGetHistoryHasMoreState = bindActionByResource(
  historyStore,
  (context: StoreContext<HistoryStoreState, BoundResourceKey>, request: BoundHistoryRequest) =>
    historyHasMoreStateAction(context, request),
)

const boundGetHistoryErrorState = bindActionByResource(
  historyStore,
  (context: StoreContext<HistoryStoreState, BoundResourceKey>, request: BoundHistoryRequest) =>
    historyErrorStateAction(context, request),
)

function toBoundRequest(resolved: ResolvedDocumentHistoryRequest): BoundHistoryRequest {
  return {
    resource: resolved.resource,
    publishedId: resolved.publishedId,
    draftId: resolved.draftId,
    versionId: resolved.versionId,
    releaseName: resolved.releaseName,
    targetDocumentIds: resolved.targetDocumentIds,
    mode: resolved.mode,
    limit: resolved.limit,
  }
}

/**
 * Reactive state source emitting the history timeline for a document ordered newest first, or
 * `undefined` until the initial snapshot has loaded.
 *
 * Fetches lifecycle events from the Content Lake `/events` endpoint, automatically fetches open
 * draft or version edit transactions from `/transactions` when an unpublished draft or version is
 * active, and resolves author profiles in batches.
 *
 * @internal
 */
export function getDocumentHistoryState(
  instance: SanityInstance,
  options: DocumentHistoryOptions,
): StateSource<DocumentHistoryEvent[] | undefined> {
  return boundGetHistoryState(
    instance,
    toBoundRequest(resolveDocumentHistoryRequest(instance, options)),
  )
}

/**
 * Reactive state source emitting `true` when older pages of history events can be fetched via
 * {@link loadMoreDocumentHistory}.
 *
 * @internal
 */
export function getDocumentHistoryHasMoreState(
  instance: SanityInstance,
  options: DocumentHistoryOptions,
): StateSource<boolean> {
  return boundGetHistoryHasMoreState(
    instance,
    toBoundRequest(resolveDocumentHistoryRequest(instance, options)),
  )
}

/**
 * Reactive state source emitting any non-fatal error encountered during pagination or live
 * reloads after the initial timeline has loaded.
 *
 * @internal
 */
export function getDocumentHistoryErrorState(
  instance: SanityInstance,
  options: DocumentHistoryOptions,
): StateSource<unknown> {
  return boundGetHistoryErrorState(
    instance,
    toBoundRequest(resolveDocumentHistoryRequest(instance, options)),
  )
}

function createAbortStream(
  signal: AbortSignal | undefined,
  onAbort: () => void,
): Observable<never> {
  if (!signal) return NEVER
  return new Observable<never>((observer) => {
    const fail = () => {
      onAbort()
      observer.error(new DOMException('The operation was aborted.', 'AbortError'))
    }
    if (signal.aborted) {
      fail()
      return undefined
    }
    signal.addEventListener('abort', fail)
    return () => signal.removeEventListener('abort', fail)
  })
}

const boundResolveHistory = bindActionByResource(
  historyStore,
  (
    context: StoreContext<HistoryStoreState, BoundResourceKey>,
    {signal, ...request}: BoundResolveHistoryRequest,
  ): Promise<DocumentHistoryEvent[]> => {
    if (signal?.aborted) {
      return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'))
    }

    const entryKey = toHistoryEntryKey(request)
    const {getCurrent} = historyStateAction(context, request)

    const subscriptionId = randomId(16)
    context.state.set('addHistorySubscriber', addEntrySubscriber(entryKey, request, subscriptionId))
    const releaseNow = () =>
      context.state.set('removeHistorySubscriber', removeEntrySubscriber(entryKey, subscriptionId))

    const aborted$ = createAbortStream(signal, releaseNow)
    const resolved$ = context.state.observable.pipe(
      map(() => getCurrent()),
      first((events): events is DocumentHistoryEvent[] => events !== undefined),
    )

    const promise = firstValueFrom(race([aborted$, resolved$]))
    const releaseLater = () => setCleanupTimeout(releaseNow, HISTORY_STATE_CLEAR_DELAY)
    promise.then(releaseLater, releaseLater)
    return promise
  },
)

/**
 * Resolves once the initial history timeline has loaded. Holds a temporary subscription while
 * resolving so suspended renders participate in normal cleanup.
 *
 * @internal
 */
export function resolveDocumentHistory(
  instance: SanityInstance,
  options: ResolveDocumentHistoryOptions,
): Promise<DocumentHistoryEvent[]> {
  return boundResolveHistory(instance, {
    ...toBoundRequest(resolveDocumentHistoryRequest(instance, options)),
    signal: options.signal,
  })
}

function getLoadedHistoryEntry(
  state: StoreState<HistoryStoreState>,
  request: BoundHistoryRequest,
): {entryKey: string; entry: HistoryEntryState & {content: HistoryEntryContent}} | undefined {
  const entryKey = toHistoryEntryKey(request)
  const entry = state.get().entries[entryKey]
  if (!entry?.content) return undefined
  return {entryKey, entry: entry as HistoryEntryState & {content: HistoryEntryContent}}
}

const boundLoadMoreHistory = bindActionByResource(
  historyStore,
  (
    {state, instance, key}: StoreContext<HistoryStoreState, BoundResourceKey>,
    request: BoundHistoryRequest,
  ): Promise<void> => {
    const loaded = getLoadedHistoryEntry(state, request)
    if (!loaded || !loaded.entry.nextCursor) {
      return Promise.resolve()
    }

    const {entryKey, entry} = loaded
    const cursor = entry.nextCursor
    const inFlightMap = state.get().inFlightLoadMore
    const existingInFlight = inFlightMap.get(entryKey)
    if (existingInFlight?.cursor === cursor) {
      return existingInFlight.promise
    }

    const promise = firstValueFrom(
      getClientState(instance, {
        apiVersion: HISTORY_API_VERSION,
        resource: key.resource,
      }).observable.pipe(
        first(),
        switchMap((client) =>
          fetchHistoryBatch(client, instance, key.resource, entry.request, {
            documentIds: entry.content.paginationDocumentIds,
            limit: entry.request.limit,
            nextCursor: cursor,
          }),
        ),
      ),
    )
      .then((batch) => {
        state.set('appendHistoryPage', applyLoadMorePage(entryKey, batch, cursor))
      })
      .catch((error: unknown) => {
        state.set('setHistoryError', setEntryError(entryKey, error))
        throw error
      })
      .finally(() => {
        if (inFlightMap.get(entryKey)?.cursor === cursor) {
          inFlightMap.delete(entryKey)
        }
      })

    inFlightMap.set(entryKey, {cursor, promise})
    return promise
  },
)

/**
 * Fetches the next page of older history events using the stored `nextCursor`. Preserves
 * existing events and `nextCursor` if the request fails.
 *
 * @internal
 */
export function loadMoreDocumentHistory(
  instance: SanityInstance,
  options: DocumentHistoryOptions,
): Promise<void> {
  return boundLoadMoreHistory(
    instance,
    toBoundRequest(resolveDocumentHistoryRequest(instance, options)),
  )
}

function refetchFailedEntry(
  {state, instance, key}: StoreContext<HistoryStoreState, BoundResourceKey>,
  failed: HistoryEntryState,
  request: BoundHistoryRequest,
): Promise<void> {
  const entryKey = toHistoryEntryKey(request)
  return firstValueFrom(
    getClientState(instance, {
      apiVersion: HISTORY_API_VERSION,
      resource: key.resource,
    }).observable.pipe(
      first(),
      switchMap((client) =>
        fetchHistoryBatch(client, instance, key.resource, failed.request, {
          probeRelease: failed.request.mode === 'release',
        }),
      ),
    ),
  )
    .then((batch) => {
      state.set('refetchHistory', (prev) => {
        const next = applyInitialBatch(entryKey, key.resource, batch)(prev)
        const entry = next.entries[entryKey]
        if (!entry?.content) return next
        // The failed load ended the entry's observation, so start it again.
        return {
          ...next,
          entries: {
            ...next.entries,
            [entryKey]: {...entry, generation: (entry.generation ?? 0) + 1},
          },
        }
      })
    })
    .catch((error: unknown) => {
      state.set('setHistoryError', setEntryError(entryKey, error))
      throw error
    })
}

const boundRefetchHistory = bindActionByResource(
  historyStore,
  (
    context: StoreContext<HistoryStoreState, BoundResourceKey>,
    request: BoundHistoryRequest,
  ): Promise<void> => {
    const {state, instance, key} = context
    const loaded = getLoadedHistoryEntry(state, request)
    if (!loaded) {
      const failed = state.get().entries[toHistoryEntryKey(request)]
      // A failed initial load never retries on its own, so fetch it again instead of
      // re-reading the stored error.
      return failed?.error
        ? refetchFailedEntry(context, failed, request)
        : boundResolveHistory(instance, request).then(() => {})
    }

    const {entryKey, entry} = loaded
    return firstValueFrom(
      getClientState(instance, {
        apiVersion: HISTORY_API_VERSION,
        resource: key.resource,
      }).observable.pipe(
        first(),
        switchMap((client) =>
          fetchHistoryBatch(client, instance, key.resource, entry.request, {
            limit: entry.request.limit,
            probeRelease: entry.request.mode === 'release',
            existingRawByDocument: entry.content.rawByDocument,
          }),
        ),
      ),
    )
      .then((batch) => {
        state.set('refetchHistory', applyReloadBatch(entryKey, key.resource, batch))
        syncOpenEventsForUpdatedDocs(
          instance,
          key.resource,
          state.get().entries[entryKey]?.content,
          getBatchUpdatedOpenDocIds(batch),
        )
      })
      .catch((error: unknown) => {
        state.set('setHistoryError', setEntryError(entryKey, error))
        throw error
      })
  },
)

/**
 * Reloads the latest history events from Content Lake while preserving any pagination cursor
 * already loaded.
 *
 * @internal
 */
export function refetchDocumentHistory(
  instance: SanityInstance,
  options: DocumentHistoryOptions,
): Promise<void> {
  return boundRefetchHistory(
    instance,
    toBoundRequest(resolveDocumentHistoryRequest(instance, options)),
  )
}
