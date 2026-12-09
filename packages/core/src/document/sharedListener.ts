import {ConnectionFailedError, type ListenEvent, type SanityDocument} from '@sanity/client'
import {createDocumentLoaderFromClient} from '@sanity/mutate/_unstable_store'
import {
  catchError,
  concatWith,
  EMPTY,
  filter,
  first,
  ignoreElements,
  map,
  merge,
  Observable,
  partition,
  ReplaySubject,
  share,
  Subject,
  switchMap,
  take,
  takeUntil,
  throwError,
  timeout,
} from 'rxjs'

import {getClientAuthState} from '../auth/authStore'
import {getProjectAccessErrorProjectId, withProjectAccessMessage} from '../auth/projectAccessError'
import {getClientState} from '../client/clientStore'
import {type DocumentResource, isDatasetResource} from '../config/sanityConfig'
import {type SanityInstance} from '../store/createSanityInstance'
import {UPSTREAM_CLOSE_DELAY_MS} from '../store/createStoreInstance'
import {cleanupTimer} from '../utils/setCleanupTimeout'
import {DocumentInaccessibleError} from './documentInaccessibleError'
import {dedupeListenerEvents, groupTransactionEvents} from './listenerEventOperators'

const API_VERSION = 'v2025-05-06'

// How long a rejected listener waits for the access check before it reports
// the rejection as it is
const ACCESS_CHECK_TIMEOUT_MS = 5_000

export interface SharedListener {
  events: Observable<ListenEvent<SanityDocument>>
  dispose: () => void
}

/**
 * A listener connection rejected with a 401 carries only the status, so it
 * can't tell a missing project membership from an expired session. A query on
 * the same client returns the API's typed error, so a rejection for a user who
 * isn't a member of the project is reported as that error, which the access
 * screen recognises.
 *
 * Anything else keeps the original rejection: a check that succeeds, fails in
 * another way, names another project, times out, or is overtaken by a new
 * credential.
 */
function explainRejectedListener(instance: SanityInstance, resource?: DocumentResource) {
  return (error: unknown): Observable<never> => {
    const projectId = resource && isDatasetResource(resource) ? resource.projectId : undefined
    const isUnauthorized = error instanceof ConnectionFailedError && error.status === 401
    if (!isUnauthorized || !projectId) {
      return throwError(() => error)
    }

    const credential = getClientAuthState(instance)
    const rejectedCredential = credential.getCurrent()
    const credentialChanged = credential.observable.pipe(
      filter((current) => current !== rejectedCredential),
      take(1),
    )

    return getClientState(instance, {apiVersion: API_VERSION, resource}).observable.pipe(
      first(),
      switchMap((client) =>
        client.observable.fetch('count(*[false])', {}, {tag: 'document-listener.access-check'}),
      ),
      timeout(ACCESS_CHECK_TIMEOUT_MS),
      takeUntil(credentialChanged),
      ignoreElements(),
      catchError((checkError: unknown) => {
        if (getProjectAccessErrorProjectId(checkError) !== projectId) {
          return EMPTY
        }

        return throwError(() => withProjectAccessMessage(instance, checkError))
      }),
      concatWith(throwError(() => error)),
    )
  }
}

export function createSharedListener(
  instance: SanityInstance,
  resource?: DocumentResource,
): SharedListener {
  const dispose$ = new Subject<void>()
  const events$ = getClientState(instance, {
    apiVersion: API_VERSION,
    resource,
  }).observable.pipe(
    switchMap((client) =>
      // TODO: it seems like the client.listen method is not emitting disconnected
      // events. this is important to ensure we have an up to date version of the
      // doc. probably should introduce our own events for when the user goes offline
      client.listen(
        '*',
        {},
        {
          // with `enableResume`, a reconnect replays the events missed while
          // offline (emitting `welcomeback`) instead of forcing a refetch of
          // every subscribed document. when the backend cannot resume, it
          // emits `welcome` or `reset`, both of which trigger a refetch
          events: ['mutation', 'welcome', 'welcomeback', 'reconnect', 'reset'],
          enableResume: true,
          includeResult: false,
          // the document store handles version documents, so we need to include all versions
          includeAllVersions: true,
          tag: 'document-listener',
          // // from manual testing, it seems like mendoza patches may be
          // // causing some ambiguity/wonkiness
          // includeMutations: false,
          // effectFormat: 'mendoza',
        },
      ),
    ),
    catchError(explainRejectedListener(instance, resource)),
    // resumed events are delivered at-least-once, so drop replayed duplicates
    dedupeListenerEvents(),
    // hold multi-document transactions (e.g. publish) until complete so
    // per-document processing never observes half a transaction
    groupTransactionEvents(),
    takeUntil(dispose$),
    share(),
  )

  const [welcome$, mutation$] = partition(events$, (e) => e.type === 'welcome')

  return {
    events: merge(
      // we replay the welcome event because that event kicks off fetching the document.
      // Resets once no document listens, so the connection can close instead of staying open
      // for the page. The delay stops a quick resubscribe from reconnecting.
      welcome$.pipe(
        share({
          connector: () => new ReplaySubject(1),
          resetOnComplete: false,
          resetOnRefCountZero: () => cleanupTimer(UPSTREAM_CLOSE_DELAY_MS),
        }),
      ),
      mutation$,
    ),
    dispose: () => dispose$.next(),
  }
}

export function createFetchDocument(instance: SanityInstance, resource?: DocumentResource) {
  return function (documentId: string): Observable<SanityDocument | null> {
    return getClientState(instance, {
      apiVersion: API_VERSION,
      resource,
    }).observable.pipe(
      switchMap((client) => {
        // creates a observable request to the /doc/{documentId} endpoint for a given document id
        // should work across all kinds of document IDs (drafts.**, version.**., etc.)
        const loadDocument = createDocumentLoaderFromClient(client)
        return loadDocument(documentId)
      }),
      map((result) => {
        if (!result.accessible) {
          if (result.reason === 'existence') return null
          throw new DocumentInaccessibleError(documentId)
        }
        return result.document as SanityDocument
      }),
      first(),
    )
  }
}
