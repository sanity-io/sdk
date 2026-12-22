// Defines cached entries and manages their keys, subscribers, and delayed cleanup.

import {type BoundResourceKey} from '../store/createActionBinder'
import {UPSTREAM_CLOSE_DELAY_MS} from '../store/createStoreInstance'
import {type StoreState} from '../store/createStoreState'
import {type StoreContext} from '../store/defineStore'
import {randomId} from '../utils/ids'
import {setCleanupTimeout} from '../utils/setCleanupTimeout'
import {type HistoryOpenEdits, type HistoryStreams} from './historyData'
import {type ResolvedDocumentHistoryRequest, resolveDocumentHistoryRequest} from './historyOptions'
import {
  type DocumentHistoryAuthor,
  type DocumentHistoryEvent,
  type DocumentHistoryOptions,
} from './types'

/** One subscribed timeline and its accumulated pages. */
export interface HistoryEntry {
  request: ResolvedDocumentHistoryRequest
  subscribers: string[]
  // Keeps imperative calls alive without treating them as readers that need retries.
  imperativeSubscribers: string[]
  raw: HistoryStreams
  open: HistoryOpenEdits
  authors: Record<string, DocumentHistoryAuthor>
  data?: DocumentHistoryEvent[]
  nextCursor: string
  error?: unknown
  listenerError?: unknown
}

/** All requested timelines for a single resource. */
export interface HistoryStoreState {
  entries: Record<string, HistoryEntry | undefined>
}

/** Context for actions bound to one history resource store. */
export type HistoryStoreContext = StoreContext<HistoryStoreState, BoundResourceKey>

/** Context for utils that access one entry in the history store. */
export type HistoryEntryContext = HistoryStoreContext & {entryKey: string}

export function getHistoryEntryKey(request: ResolvedDocumentHistoryRequest): string {
  return JSON.stringify([
    request.documentId,
    request.documentType,
    request.perspective,
    request.liveEdit,
    request.mode,
    request.limit,
  ])
}

export function updateHistoryEntry(
  state: StoreState<HistoryStoreState>,
  key: string,
  update: (entry: HistoryEntry) => HistoryEntry,
): void {
  state.set('updateHistoryEntry', (previous) => {
    const entry = previous.entries[key]
    if (!entry) return previous
    return {entries: {...previous.entries, [key]: update(entry)}}
  })
}

export function currentEntry({state, entryKey}: HistoryEntryContext): HistoryEntry {
  return state.get().entries[entryKey]!
}

export function setEntryError({state, entryKey}: HistoryEntryContext, error: unknown): void {
  updateHistoryEntry(state, entryKey, (previous) => ({...previous, error}))
}

export function subscribeHistoryEntry(
  {state, instance}: HistoryStoreContext,
  options: DocumentHistoryOptions,
  kind: 'reader' | 'imperative' = 'reader',
): () => void {
  const request = resolveDocumentHistoryRequest(instance, options)
  const entryKey = getHistoryEntryKey(request)
  const id = randomId(16)
  const subscriberKey = kind === 'imperative' ? 'imperativeSubscribers' : 'subscribers'
  state.set('addHistorySubscriber', (previous) => {
    const entry = previous.entries[entryKey] ?? {
      request,
      subscribers: [],
      imperativeSubscribers: [],
      raw: {},
      open: {transactions: {}, complete: false},
      authors: {},
      nextCursor: '',
    }
    return {
      entries: {
        ...previous.entries,
        [entryKey]: {...entry, [subscriberKey]: [...entry[subscriberKey], id]},
      },
    }
  })
  return () => {
    // keeps an unused history entry for one second to allow immediate remounts
    setCleanupTimeout(() => {
      state.set('removeHistorySubscriber', (previous) => {
        const entry = previous.entries[entryKey]
        if (!entry?.[subscriberKey].includes(id)) return previous
        const updated = {
          ...entry,
          [subscriberKey]: entry[subscriberKey].filter((subscriber) => subscriber !== id),
        }
        const entries = {...previous.entries}
        if (updated.subscribers.length || updated.imperativeSubscribers.length) {
          entries[entryKey] = updated
        } else delete entries[entryKey]
        return {entries}
      })
    }, UPSTREAM_CLOSE_DELAY_MS)
  }
}
