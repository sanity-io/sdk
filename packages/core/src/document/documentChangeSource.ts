import {type ListenEvent, type MutationEvent, type SanityDocument} from '@sanity/client'
import {type Mutation} from '@sanity/types'
import {filter, map, type Observable, scan} from 'rxjs'

import {type DocumentResource} from '../config/sanityConfig'
import {createResourceKey} from '../store/createActionBinder'
import {type SanityInstance} from '../store/createSanityInstance'
import {createSharedListener, type SharedListener} from './sharedListener'

/**
 * A document mutation delivered by the shared per-resource document change source.
 *
 * Events are already deduplicated across resumed connections and grouped so
 * multi-document transactions arrive contiguously.
 *
 * @internal
 */
export interface DocumentMutationChangeEvent {
  type: 'mutation'
  documentId: string
  transactionId: string
  transition: MutationEvent['transition']
  timestamp: string
  identity: string
  previousRev?: string
  resultRev?: string
  mutations: Mutation[]
  /**
   * Content Lake's mendoza effects for this mutation, when the listener asked for them. Applying
   * them gives exactly the document Content Lake stored.
   */
  effects?: MutationEvent['effects']
}

/**
 * High-level events emitted by the shared per-resource document change source.
 *
 * Raw transport events (`welcome`, `welcomeback`, `reconnect`, `reset`) are
 * normalized into semantic lifecycle signals so consumers do not need to handle
 * listener protocol details:
 * - `connected`: initial connection is established (replayed once for late subscribers).
 * - `resync`: the connection could not resume cleanly (a `reset` or a post-connect
 *   `welcome`) and missed mutations are possible; consumers should refetch.
 * - `mutation`: a document changed in the resource.
 *
 * @internal
 */
export type DocumentChangeEvent =
  | {type: 'connected'}
  | {type: 'resync'}
  | DocumentMutationChangeEvent

/**
 * A leased handle to the shared per-resource document change source.
 *
 * @internal
 */
export interface DocumentChangeSource {
  /**
   * Observes normalized document change and lifecycle events for this resource.
   *
   * @param documentIds - Optional set of document IDs to restrict emitted `mutation` events to.
   *   Lifecycle events (`connected`, `resync`) are always forwarded.
   */
  observe: (documentIds?: Iterable<string>) => Observable<DocumentChangeEvent>
  /**
   * Releases this store's lease on the shared listener. When the last lease for
   * the resource is released, the underlying listener is disposed.
   */
  release: () => void
}

interface SharedChangeSourceEntry {
  sharedListener: SharedListener
  refCount: number
}

interface NormalizationState {
  hasConnected: boolean
  emitted?: DocumentChangeEvent
}

const changeSourceRegistry = new Map<string, SharedChangeSourceEntry>()

function toDocumentMutationEvent(
  event: MutationEvent<SanityDocument>,
): DocumentMutationChangeEvent {
  return {
    type: 'mutation',
    documentId: event.documentId,
    transactionId: event.transactionId,
    transition: event.transition,
    timestamp: event.timestamp,
    identity: event.identity,
    previousRev: event.previousRev,
    resultRev: event.resultRev,
    mutations: event.mutations as Mutation[],
    ...(event.effects && {effects: event.effects}),
  }
}

function normalizeDocumentChangeEvents(
  events$: Observable<ListenEvent<SanityDocument>>,
  documentIds?: Iterable<string>,
): Observable<DocumentChangeEvent> {
  const watchedIds = documentIds ? new Set(documentIds) : undefined

  return events$.pipe(
    scan(
      (acc: NormalizationState, event: ListenEvent<SanityDocument>): NormalizationState => {
        if (event.type === 'welcome') {
          return {
            hasConnected: true,
            emitted: acc.hasConnected ? {type: 'resync'} : {type: 'connected'},
          }
        }
        if (event.type === 'reset') {
          return {
            hasConnected: acc.hasConnected,
            emitted: {type: 'resync'},
          }
        }
        if (event.type === 'mutation') {
          if (watchedIds && !watchedIds.has(event.documentId)) {
            return {hasConnected: acc.hasConnected}
          }
          return {
            hasConnected: acc.hasConnected,
            emitted: toDocumentMutationEvent(event),
          }
        }
        // `welcomeback` and `reconnect` are transport-level resume/retry signals
        return {hasConnected: acc.hasConnected}
      },
      {hasConnected: false},
    ),
    map((acc) => acc.emitted),
    filter((event): event is DocumentChangeEvent => event !== undefined),
  )
}

/**
 * Acquires a reference-counted lease on the shared per-resource document change
 * source.
 *
 * Backed by a single shared Content Lake listener per resource so independent
 * stores (such as `documentStore`, `historyStore`, and future multi-document
 * hooks) share one connection without coupling to one another.
 *
 * Consumers should acquire a lease in their store `initialize` and call
 * `release()` in its cleanup so the listener stays open for the lifetime of
 * every owning store rather than a single `SanityInstance`.
 *
 * @internal
 */
export function acquireDocumentChangeSource(
  instance: SanityInstance,
  resource?: DocumentResource,
): DocumentChangeSource {
  const key = createResourceKey(instance, resource)
  let entry = changeSourceRegistry.get(key.name)
  if (!entry) {
    entry = {
      sharedListener: createSharedListener(instance, key.resource),
      refCount: 0,
    }
    changeSourceRegistry.set(key.name, entry)
  }
  entry.refCount += 1

  const leasedEntry = entry
  let released = false

  return {
    observe: (documentIds?: Iterable<string>) =>
      normalizeDocumentChangeEvents(leasedEntry.sharedListener.events, documentIds),
    release: () => {
      if (released) return
      released = true
      leasedEntry.refCount -= 1
      if (leasedEntry.refCount === 0 && changeSourceRegistry.get(key.name) === leasedEntry) {
        changeSourceRegistry.delete(key.name)
        leasedEntry.sharedListener.dispose()
      }
    },
  }
}
