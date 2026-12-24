import {type TransactionLogEventWithEffects} from '@sanity/types'
import {
  defer,
  distinctUntilChanged,
  map,
  type Observable,
  of,
  scan,
  shareReplay,
  startWith,
  switchMap,
  takeWhile,
} from 'rxjs'

import {createResourceKey} from '../store/createActionBinder'
import {type SanityInstance} from '../store/createSanityInstance'
import {resolveHistoryAuthors} from './historyAuthors'
import {buildHistoryChanges, canGroupHistoryEdits} from './historyChanges'
import {
  getEffectState,
  type KnownDocumentHistoryEvent,
  type RawDocumentHistoryEvent,
} from './historyClient'
import {type HistoryOpenEdits} from './historyData'
import {
  getHistoryEventRange,
  getHistoryEventSnapshot,
  type HistoryEntrySnapshot,
  type HistoryEventRange,
} from './historyEventMeta'
import {getHistoryEventEntryState} from './historyStore'
import {type HistoryEntry} from './historyStoreState'
import {type HistoryWindowLoadResult} from './historyWindowLoader'
import {observeHistoryWindow} from './historyWindowStore'
import {
  type DocumentHistoryAuthor,
  type DocumentHistoryChanges,
  type DocumentHistoryEvent,
} from './types'

/** Shared transaction details and explicit loading progress for an event. @internal */
export interface HistoryEventTransactions extends DocumentHistoryChanges {
  /** Whether this edit group can still grow (e.g., edits against an unpublished doc) */
  open: boolean
  /** Whether all transactions in the observed range have loaded. */
  complete: boolean
  /** Whether available history ended without proving completeness. */
  exhausted: boolean
  /** A loading or live-listener failure, retaining any previously loaded effects. */
  error?: unknown
}

interface EventProgress {
  range: HistoryEventRange
  open: HistoryOpenEdits
  authors: Record<string, DocumentHistoryAuthor>
  unavailable?: boolean
  listenerError?: unknown
}

/*
 * Look inside to determine if an event is a "closing" event
 * (typically a publish / discard event) and return the range
 * information for the transactions  that closed it, if it exists.
 */
function closingRange(
  entry: HistoryEntry,
  documentId: string,
  openingTransaction: string | undefined,
  timestamp: string,
) {
  for (const candidate of entry.data ?? []) {
    if (candidate.action !== 'published' && candidate.action !== 'discarded') continue
    const range = getHistoryEventRange(candidate)
    if (range?.documentId === documentId && range.fromTransaction === openingTransaction)
      return range
  }
  return closingRangeFromStreams(entry, documentId, timestamp)
}

function isCopyClosingEvent(
  raw: RawDocumentHistoryEvent,
): raw is Extract<
  KnownDocumentHistoryEvent,
  {type: 'publishDocumentVersion' | 'deleteDocumentVersion'}
> {
  return (
    (raw.type === 'publishDocumentVersion' || raw.type === 'deleteDocumentVersion') &&
    'versionId' in raw &&
    'timestamp' in raw
  )
}

/*
 * Check for the range of transactions that closed an editing window and return it.
 */
function closingRangeFromStreams(
  entry: HistoryEntry,
  documentId: string,
  timestamp: string,
): HistoryEventRange | null | undefined {
  const closing = Object.values(entry.raw)
    .flat()
    .filter(isCopyClosingEvent)
    .filter(
      (raw) => raw.versionId === documentId && Date.parse(raw.timestamp) >= Date.parse(timestamp),
    )
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))[0]
  if (!closing) return undefined
  return 'versionRevisionId' in closing && closing.versionRevisionId
    ? {documentId, toTransaction: closing.versionRevisionId, open: false}
    : null
}

function entryError(entry: HistoryEntry | undefined): unknown {
  return entry?.error ?? entry?.listenerError
}

function unavailableProgress(
  previous: EventProgress,
  authors: EventProgress['authors'],
  listenerError: unknown,
): EventProgress {
  return {
    ...previous,
    range: {...previous.range, open: false},
    authors,
    listenerError,
    unavailable: true,
  }
}

function advanceEvent(
  previous: EventProgress,
  entry: HistoryEntry | undefined,
  event: DocumentHistoryEvent,
  openingTransaction: string | undefined,
): EventProgress {
  if (!previous.range.open) return previous
  const listenerError = entryError(entry)
  if (!entry?.data) return {...previous, listenerError}
  const authors = entry.authors
  // A milestone can arrive through the published stream
  // while the draft stream still looks open
  const closed = closingRange(entry, previous.range.documentId, openingTransaction, event.timestamp)
  if (closed) return {...previous, range: closed, authors, listenerError}
  if (closed === null) return unavailableProgress(previous, authors, listenerError)
  const current = entry.data.find((candidate) => candidate.id === event.id)
  const range = current && getHistoryEventRange(current)
  if (range) {
    return {range, open: entry.open, authors, listenerError}
  }
  // the original editing cycle is still active -- use the latest cached progress
  if (entry.open.fromTransaction === openingTransaction) {
    return {...previous, open: entry.open, authors, listenerError}
  }
  // Group deletion or a closing event without a revision cannot prove a fixed endpoint.
  return unavailableProgress(previous, authors, listenerError)
}

function editGroupTransactions(
  transactions: TransactionLogEventWithEffects[],
  range: HistoryEventRange,
): TransactionLogEventWithEffects[] {
  const start = transactions.findIndex((tx) => tx.id === range.fromTransaction)
  if (start < 0) return []
  const group: TransactionLogEventWithEffects[] = []
  for (const tx of transactions.slice(start)) {
    const state = getEffectState(tx.effects[range.documentId])
    if (state === 'noop') continue
    if (state !== 'modified') break
    if (
      group.length &&
      !canGroupHistoryEdits(group[0]!.timestamp, group.at(-1)!.timestamp, tx.timestamp)
    )
      break
    group.push(tx)
  }
  return group
}

function deriveTransactions(
  transactions: TransactionLogEventWithEffects[],
  event: DocumentHistoryEvent,
  range: HistoryEventRange,
  snapshot: HistoryEntrySnapshot | undefined,
  authors: Record<string, DocumentHistoryAuthor>,
): DocumentHistoryChanges {
  const opening = snapshot?.raw[range.documentId]?.find(
    (raw) =>
      raw.type === 'unpublishDocument' &&
      'versionRevisionId' in raw &&
      raw.versionRevisionId === range.fromTransaction,
  )
  return buildHistoryChanges(
    transactions,
    {
      targetDocumentId: range.documentId,
      isPublishedTarget:
        range.documentId === snapshot?.resolvedOptions.publishedId ||
        ((event.action === 'edited' || event.action === 'created') && event.state === 'published'),
      ...(opening
        ? {
            openingEvent: {
              action: 'unpublished',
              revision: {documentId: range.documentId, id: range.fromTransaction!},
            } as const,
          }
        : {}),
      ...(event.action === 'published' || event.action === 'discarded'
        ? {closingEvent: event}
        : {}),
    },
    authors,
  )
}

/*
 * Loads transactions through a specific ending revision and turns them into details for
 * the selected event (including authors et al). Essentially a slim wrapper for observeHistoryWindow,
 *  which fetches, shares, resumes, and retains transactions for a given range
 */
function observeFixedWindow(
  instance: SanityInstance,
  event: DocumentHistoryEvent,
  original: HistoryEventRange,
  progress: EventProgress,
  snapshot: HistoryEntrySnapshot | undefined,
): Observable<HistoryEventTransactions> {
  const {range, open, authors} = progress
  const preloaded = open.transactions[range.documentId]
  return observeHistoryWindow(instance, {
    resource: snapshot?.resolvedOptions.resource ?? event.resource,
    range: {...range, open: false},
    ...(preloaded ? {preloaded: {...open, transactions: preloaded}} : {}),
  }).pipe(
    switchMap((result: HistoryWindowLoadResult) => {
      const transactions =
        original.open && event.action === 'edited'
          ? editGroupTransactions(result.transactions, original)
          : result.transactions
      const ids = [...new Set(transactions.map((tx) => tx.author).filter(Boolean))].sort()
      const resource = createResourceKey(
        instance,
        snapshot?.resolvedOptions.resource ?? event.resource,
      ).resource
      const missing = ids.filter((id) => !authors[id])
      return (
        missing.length
          ? resolveHistoryAuthors(instance, resource, missing).pipe(startWith({}))
          : of({})
      ).pipe(
        map((resolved) => ({
          ...deriveTransactions(transactions, event, range, snapshot, {...authors, ...resolved}),
          open: range.open,
          complete: result.complete && (transactions.length > 0 || !original.open),
          exhausted:
            result.exhausted || (result.complete && transactions.length === 0 && original.open),
          error: result.error ?? progress.listenerError,
        })),
      )
    }),
  )
}

/**
 * Shares an event's cached transactions and authors.
 * Closed lifecycles finish their fixed transaction window
 * and keep the completed window retained while observed.
 * This is the store primitive for the future historyEvent reader.
 * @internal
 */
export function observeHistoryEventTransactions(
  instance: SanityInstance,
  event: DocumentHistoryEvent,
): Observable<HistoryEventTransactions> {
  return defer(() => {
    const range = getHistoryEventRange(event)
    if (!range) return of({changes: [], effects: [], open: false, complete: true, exhausted: false})
    const snapshot = getHistoryEventSnapshot(event)
    const initial: EventProgress = {
      range,
      open: snapshot?.open ?? {transactions: {}, complete: false},
      authors: snapshot?.authors ?? {},
    }
    const progress =
      // if, as far as we know, this is still an open event
      // check for any closing events or new changes via advanceEvent
      range.open && snapshot
        ? getHistoryEventEntryState(instance, {
            resource: snapshot.resolvedOptions.resource,
            snapshot,
          }).observable.pipe(
            scan(
              (previous, entry) =>
                advanceEvent(previous, entry, event, snapshot.open.fromTransaction),
              initial,
            ),
            startWith(initial),
            distinctUntilChanged(
              (a, b) =>
                a.range === b.range &&
                a.open === b.open &&
                a.authors === b.authors &&
                a.listenerError === b.listenerError,
            ),
            takeWhile((current) => current.range.open, true),
          )
        : of(initial) // otherwise, it's closed and we don't need to worry about it
    return progress.pipe(
      switchMap((current) => {
        const cached = current.open.transactions[current.range.documentId]
        if ((current.range.open && cached) || current.unavailable) {
          const transactions =
            event.action === 'edited' ? editGroupTransactions(cached ?? [], range) : (cached ?? [])
          return of({
            // create changes from the current stream of transaction
            ...deriveTransactions(transactions, event, current.range, snapshot, current.authors),
            open: current.range.open,
            complete: !current.unavailable && current.open.complete,
            exhausted: Boolean(current.unavailable),
            error: current.open.error ?? current.listenerError,
          })
        }
        return observeFixedWindow(instance, event, range, current, snapshot)
      }),
    )
  }).pipe(shareReplay({bufferSize: 1, refCount: true}))
}
