import {type Action, type Mutation, type SanityClient} from '@sanity/client'
import {type DocumentSync} from '@sanity/document-sync'
import {DocumentId, getDraftId} from '@sanity/id-utils'
import {jsonMatch} from '@sanity/json-match'
import {type ExprNode} from 'groq-js'
import {
  catchError,
  combineLatest,
  concatMap,
  defer,
  distinctUntilChanged,
  EMPTY,
  filter,
  first,
  firstValueFrom,
  groupBy,
  map,
  mergeMap,
  Observable,
  of,
  pairwise,
  race,
  startWith,
  Subject,
  switchMap,
  tap,
  throwError,
  timer,
} from 'rxjs'

import {getClientAuthState, getConfirmedUserState, getCurrentUserState} from '../auth/authStore'
import {type ClientOptions, getClientState} from '../client/clientStore'
import {retryRead, retryWithCredential} from '../client/retry'
import {
  type DocumentHandle,
  type DocumentResource,
  isCanvasResource,
  isDatasetResource,
  isMediaLibraryResource,
} from '../config/sanityConfig'
import {
  bindActionByResource,
  type BoundResourceKey,
  type StoreAction,
} from '../store/createActionBinder'
import {type SanityInstance} from '../store/createSanityInstance'
import {createStateSourceAction, type StateSource} from '../store/createStateSourceAction'
import {defineStore, type StoreContext} from '../store/defineStore'
import {type ResolveDocument} from '../typegen/resolve'
import {type DocumentAction} from './actions'
import {DatasetAccessError} from './datasetAccessError'
import {acquireDocumentChangeSource, type DocumentChangeSource} from './documentChangeSource'
import {
  ACL_RETRY_BASE_DELAY,
  ACL_RETRY_MAX_DELAY,
  API_VERSION,
  SUBMISSION_RETRY_BASE_DELAY,
  SUBMISSION_RETRY_MAX_DELAY,
} from './documentConstants'
import {
  engineForHandle,
  engineLocalDocument,
  type EngineTransaction,
  isEngineHandle,
  subscribeToSubscriptionsAndRunEngines,
} from './engineDocuments'
import {
  type DocumentEvent,
  type DocumentTransactionSubmissionResult,
  getDocumentEvents,
} from './events'
import {listen} from './listen'
import {type JsonMatch} from './patchOperations'
import {
  calculatePermissions,
  createGrantsLookup,
  type DatasetAcl,
  type DocumentPermissionsResult,
  type Grant,
} from './permissions'
import {ActionError} from './processActions/processActions'
import {isReleaseAction} from './processActions/releaseUtil'
import {
  type AppliedTransaction,
  applyFirstQueuedTransaction,
  applyRemoteDocument,
  cleanupOutgoingTransaction,
  discardOtherUsersTransactions,
  getDocumentIdsFromHandleLikes,
  manageSubscriberIds,
  type OutgoingTransaction,
  type QueuedTransaction,
  removeQueuedTransaction,
  revertOutgoingTransaction,
  throwDocumentError,
  type UnverifiedDocumentRevision,
  UserChangedError,
} from './reducers'
import {scheduleOutgoingTransactions} from './scheduleOutgoingTransactions'
import {createFetchDocument} from './sharedListener'
import {classifySubmissionError} from './submissionErrors'

export interface DocumentStoreState {
  documentStates: {[TDocumentId in string]?: DocumentState}
  queued: QueuedTransaction[]
  applied: AppliedTransaction[]
  outgoing?: OutgoingTransaction
  grants?: Record<Grant, ExprNode>
  /**
   * The current user's identity (their user ID).
   */
  identity?: string
  error?: unknown
  aclError?: unknown
  fetchDocument: (documentId: string) => Observable<ResolveDocument | null>
  events: Subject<DocumentEvent>
  /**
   * `experimental_documentSync` prototype: one document-sync engine per subscribed document,
   * by published id.
   */
  engines: {[TPublishedId in string]?: DocumentSync}
  /** Bumped on every engine change, so selectors that read an engine run again. */
  engineChanges: number
  /**
   * The SDK action behind each engine transaction, by the engine's transaction id, for the
   * document events. Not reactive: entries are added and removed in place.
   */
  engineTransactions: Map<string, EngineTransaction>
}

export const getStoreError = ({error, aclError}: DocumentStoreState): unknown => error ?? aclError

export interface DocumentState {
  id: string
  error?: unknown
  /**
   * the "remote" local copy that matches the server. represents the last known
   * server state. this gets updated every time we confirm remote patches
   */
  remote?: ResolveDocument | null
  /**
   * the current ephemeral working copy that includes local optimistic changes
   * that have not yet been confirmed by the server
   */
  local?: ResolveDocument | null
  /**
   * the revision that our remote document is at
   */
  remoteRev?: string | null
  /**
   * Array of subscription IDs. This document state will be deleted if there are
   * no subscribers.
   */
  subscriptions: string[]
  /**
   * An object keyed by transaction ID of revisions sent out but that have not
   * yet been verified yet. When an applied transaction is transitioned to an
   * outgoing transaction, it also adds unverified revisions for each document
   * that is part of that outgoing transaction. Transactions are submitted to
   * the server with a locally generated transaction ID. This way we can observe
   * when our transaction comes back through the shared listener. Each listener
   * event that comes back contains a `previousRev`. If we see our own
   * transaction with a different `previousRev` than expected, we can rebase our
   * local transactions on top of this new remote.
   */
  unverifiedRevisions?: {[TTransactionId in string]?: UnverifiedDocumentRevision}
  /**
   * transaction IDs recently submitted by this client for this document,
   * newest last. used to label `remote-patches` events with the correct
   * `origin` even after the corresponding `unverifiedRevisions` entry has
   * been pruned (e.g. by a sync event that raced the listener echo). capped
   * to the most recent entries.
   */
  recentOwnTransactionIds?: string[]
}

export const documentStore = defineStore<DocumentStoreState, BoundResourceKey>({
  name: 'Document',
  getInitialState: (instance, {resource}) => ({
    documentStates: {},
    // these can be emptied on refetch
    queued: [],
    applied: [],
    fetchDocument: createFetchDocument(instance, resource),
    events: new Subject(),
    engines: {},
    engineChanges: 0,
    engineTransactions: new Map(),
  }),
  initialize(context) {
    const changeSource = acquireDocumentChangeSource(context.instance, context.key.resource)
    const subscriptions = [
      subscribeToQueuedAndApplyNextTransaction(context),
      subscribeToSubscriptionsAndListenToDocuments(context, changeSource),
      subscribeToAppliedAndSubmitNextTransaction(context),
      subscribeToClientAndFetchDatasetAcl(context),
      subscribeToCurrentUserAndSetIdentity(context),
      subscribeToConfirmedUserAndDiscardOthersEdits(context),
      subscribeToSubscriptionsAndRunEngines(context, changeSource),
    ]

    return () => {
      subscriptions.forEach((subscription) => subscription.unsubscribe())
      changeSource.release()
    }
  },
})

/**
 * @beta
 * Options for specifying a document and optionally a path within it.
 */
export interface DocumentOptions<
  TPath extends string | undefined = undefined,
  TDocumentType extends string = string,
  TDataset extends string = string,
  TProjectId extends string = string,
> extends DocumentHandle<TDocumentType, TDataset, TProjectId> {
  path?: TPath
}

/** @beta */
export function getDocumentState<
  TDocumentType extends string = string,
  TDataset extends string = string,
  TProjectId extends string = string,
>(
  instance: SanityInstance,
  options: DocumentOptions<undefined, TDocumentType, TDataset, TProjectId>,
): StateSource<ResolveDocument<TDocumentType, `${TProjectId}.${TDataset}`> | undefined | null>

/** @beta */
export function getDocumentState<
  TPath extends string = string,
  TDocumentType extends string = string,
  TDataset extends string = string,
  TProjectId extends string = string,
>(
  instance: SanityInstance,
  options: DocumentOptions<TPath, TDocumentType, TDataset, TProjectId>,
): StateSource<
  JsonMatch<ResolveDocument<TDocumentType, `${TProjectId}.${TDataset}`>, TPath> | undefined
>

/** @beta */
export function getDocumentState<TData>(
  instance: SanityInstance,
  options: DocumentOptions<string | undefined>,
): StateSource<TData | undefined | null>

/** @beta */
export function getDocumentState(
  ...args: Parameters<typeof _getDocumentState>
): StateSource<unknown> {
  return _getDocumentState(...args)
}

/** Version wins over draft, and draft over published. Undefined until every read has arrived. */
function selectLocalDocument(
  documentStates: DocumentStoreState['documentStates'],
  documentIds: string[],
): ResolveDocument | null | undefined {
  throwDocumentError(documentStates, documentIds)
  let selected: ResolveDocument | null = null
  for (const documentId of documentIds) {
    const local = documentStates[documentId]?.local
    if (local === undefined) return undefined
    if (selected === null) selected = local
  }
  return selected
}

function hasEveryDocumentArrived(
  documentStates: DocumentStoreState['documentStates'],
  documentIds: string[],
): boolean {
  throwDocumentError(documentStates, documentIds)
  return documentIds.every((documentId) => documentStates[documentId] !== undefined)
}

const _getDocumentState = bindActionByResource(
  documentStore,
  createStateSourceAction({
    selector: ({state}, options: DocumentOptions<string | undefined>) => {
      const {path} = options
      const error = getStoreError(state)
      if (error) throw error
      const engineDocument = engineLocalDocument(state, options)
      const document =
        engineDocument !== undefined
          ? engineDocument
          : selectLocalDocument(state.documentStates, getDocumentIdsFromHandleLikes([options]))
      if (document === undefined) return undefined

      if (!path) return document
      const result = jsonMatch(document, path).next()
      if (result.done) return undefined
      const {value} = result.value
      return value
    },
    onSubscribe: (context, options: DocumentOptions<string | undefined>) =>
      manageSubscriberIds(context, [options]),
  }),
)

/** @beta */
export function resolveDocument<
  TDocumentType extends string = string,
  TDataset extends string = string,
  TProjectId extends string = string,
>(
  instance: SanityInstance,
  docHandle: DocumentHandle<TDocumentType, TDataset, TProjectId>,
): Promise<ResolveDocument<TDocumentType, `${TProjectId}.${TDataset}`> | null>
/** @beta */
export function resolveDocument<TData extends ResolveDocument>(
  instance: SanityInstance,
  docHandle: DocumentHandle<string, string, string>,
): Promise<TData | null>
/** @beta */
export function resolveDocument(
  ...args: Parameters<typeof _resolveDocument>
): Promise<ResolveDocument | null> {
  return _resolveDocument(...args)
}
const _resolveDocument = bindActionByResource(
  documentStore,
  ({instance, state}, docHandle: DocumentHandle<string, string, string>) => {
    const document$ = getDocumentState(instance, {...docHandle, path: undefined}).observable
    // With `experimental_documentSync`, it also waits for the document's engine, so a write made
    // once it resolves goes through the engine and not the transaction queue.
    const waitForEngine = !!instance.config.experimental_documentSync && isEngineHandle(docHandle)
    const engineReady$ = state.observable.pipe(
      map((s) => !waitForEngine || engineForHandle(s, docHandle) !== undefined),
      distinctUntilChanged(),
    )
    return firstValueFrom(
      combineLatest([document$, engineReady$]).pipe(
        filter(([document, ready]) => document !== undefined && ready),
        map(([document]) => document),
      ),
    ) as Promise<ResolveDocument | null>
  },
)

/** @beta */
export const getDocumentSyncStatus = bindActionByResource(
  documentStore,
  createStateSourceAction({
    selector: ({state}, doc: DocumentHandle) => {
      const error = getStoreError(state)
      if (error) throw error
      const {documentStates: documents, outgoing, applied, queued} = state
      const engine = engineForHandle(state, doc)
      if (engine) return !engine.hasPending()
      if (!hasEveryDocumentArrived(documents, getDocumentIdsFromHandleLikes([doc])))
        return undefined
      return !queued.length && !applied.length && !outgoing
    },
    onSubscribe: (context, doc: DocumentHandle) => {
      return manageSubscriberIds(context, [doc])
    },
  }),
)

type PermissionsStateOptions = {
  resource?: DocumentResource
  actions: DocumentAction[]
}

/** @beta */
export const getPermissionsState = bindActionByResource(
  documentStore,
  createStateSourceAction({
    selector: (context, options: PermissionsStateOptions) => {
      const error = getStoreError(context.state)
      if (error) throw error

      return calculatePermissions(context, options)
    },
    onSubscribe: (context, {actions}: PermissionsStateOptions) => {
      manageSubscriberIds(context, actions)
    },
  }) as StoreAction<
    DocumentStoreState,
    [PermissionsStateOptions],
    StateSource<DocumentPermissionsResult>
  >,
)

/** @beta */
export const resolvePermissions = bindActionByResource(
  documentStore,
  ({instance}, options: PermissionsStateOptions) => {
    return firstValueFrom(
      getPermissionsState(instance, options).observable.pipe(filter((i) => i !== undefined)),
    )
  },
)

/** @beta */
export const subscribeDocumentEvents = bindActionByResource(
  documentStore,
  ({state}, options: {resource?: DocumentResource; eventHandler: (e: DocumentEvent) => void}) => {
    const {events} = state.get()
    const subscription = events.subscribe(options.eventHandler)
    return () => subscription.unsubscribe()
  },
)

function failTransactionOnUnreadableDocument({queued, documentStates}: DocumentStoreState): void {
  const transaction = queued.at(0)
  if (!transaction) return
  const ids = getDocumentIdsFromHandleLikes(transaction.actions)
  const unreadableId = ids.find((id) => documentStates[id]?.error)
  if (unreadableId === undefined) return
  const error = documentStates[unreadableId]?.error
  const actionError = new ActionError({
    message: error instanceof Error ? error.message : String(error),
    documentId: unreadableId,
    transactionId: transaction.transactionId,
  })
  actionError.cause = error
  throw actionError
}

const subscribeToQueuedAndApplyNextTransaction = ({
  state,
}: StoreContext<DocumentStoreState, BoundResourceKey>) => {
  const {events} = state.get()
  return state.observable
    .pipe(
      tap(failTransactionOnUnreadableDocument),
      map(applyFirstQueuedTransaction),
      distinctUntilChanged(),
      tap((next) => state.set('applyFirstQueuedTransaction', next)),
      catchError((error, caught) => {
        if (error instanceof ActionError) {
          state.set('removeQueuedTransaction', (prev) =>
            removeQueuedTransaction(prev, error.transactionId),
          )
          events.next({
            type: 'error',
            message: error.message,
            documentId: error.documentId,
            transactionId: error.transactionId,
            error,
          })
          return caught
        }

        throw error
      }),
    )
    .subscribe({error: (error) => state.set('setError', {error})})
}

const getErrorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Request failed'

const submitOutgoingTransaction = (client: SanityClient, outgoing: OutgoingTransaction) => {
  // liveEdit transactions route to the mutations API; everything else routes
  // to the actions API. processActions rejects transactions that mix the two,
  // and reducers won't batch across that boundary, so a batch is always
  // entirely liveEdit or entirely not.
  if (outgoing.actions.some((action) => !isReleaseAction(action) && action.liveEdit)) {
    return client.observable.mutate(outgoing.outgoingMutations as Mutation[], {
      transactionId: outgoing.transactionId,
      visibility: 'async',
      returnDocuments: false,
      returnFirst: false,
      tag: 'document.mutate',
      skipCrossDatasetReferenceValidation: true,
    })
  }

  return client.observable.action(outgoing.outgoingActions as Action[], {
    transactionId: outgoing.transactionId,
    skipCrossDatasetReferenceValidation: true,
    tag: 'document.action',
  })
}

const subscribeToAppliedAndSubmitNextTransaction = ({
  state,
  instance,
  key: {resource},
}: StoreContext<DocumentStoreState, BoundResourceKey>) => {
  const {events} = state.get()
  const clients$ = getClientState(instance, {apiVersion: API_VERSION, resource}).observable
  const credential = getClientAuthState(instance)

  return scheduleOutgoingTransactions(state)
    .pipe(
      // Wait for the initial client outside `retryWithCredential` so an empty
      // client source errors the store instead of looping in submission retry.
      concatMap((outgoing) =>
        clients$.pipe(
          first(),
          map((client) => [outgoing, client] as const),
        ),
      ),
      concatMap(([outgoing, initialClient]) => {
        let nextClient: SanityClient | undefined = initialClient

        // once the credential changes, a retry after a 401 can go right away
        // instead of waiting out the backoff
        return retryWithCredential(
          defer(() => {
            const client = nextClient
            nextClient = undefined
            return client ? of(client) : clients$.pipe(first())
          }).pipe(
            concatMap((client) =>
              sendableAs(instance, outgoing.author).pipe(
                concatMap(() => submitOutgoingTransaction(client, outgoing)),
              ),
            ),
          ),
          credential,
          (error, retryCount, credentialChanged) => {
            if (error instanceof UserChangedError) return throwError(() => error)
            if (classifySubmissionError(error) !== 'retry') return throwError(() => error)

            // keep the transaction and its optimistic local state. the
            // document stays out of sync (see `getDocumentSyncStatus`) and
            // later edits queue behind this transaction until it lands
            events.next({
              type: 'submission-failed',
              message: getErrorMessage(error),
              error,
              outgoing,
              attempt: retryCount,
            })
            const backoff = Math.min(
              SUBMISSION_RETRY_BASE_DELAY * 2 ** (retryCount - 1),
              SUBMISSION_RETRY_MAX_DELAY,
            )
            return race(timer(backoff), credentialChanged)
          },
        ).pipe(
          catchError((error: unknown) => {
            if (classifySubmissionError(error) === 'accepted') {
              // an earlier attempt was committed and only its response was
              // lost, so this is an ack
              return of({transactionId: outgoing.transactionId, documentIds: [], results: []})
            }
            state.set('revertOutgoingTransaction', revertOutgoingTransaction)
            events.next({type: 'reverted', message: getErrorMessage(error), outgoing, error})
            return EMPTY
          }),
          map((result: unknown) => ({
            result: result as DocumentTransactionSubmissionResult,
            outgoing,
          })),
        )
      }),
      tap(({outgoing, result}) => {
        state.set('cleanupOutgoingTransaction', cleanupOutgoingTransaction)
        for (const e of getDocumentEvents(outgoing)) events.next(e)
        events.next({type: 'accepted', outgoing, result})
      }),
    )
    .subscribe({error: (error) => state.set('setError', {error})})
}

const subscribeToSubscriptionsAndListenToDocuments = (
  context: StoreContext<DocumentStoreState, BoundResourceKey>,
  changeSource: DocumentChangeSource,
) => {
  const {state, instance} = context
  const {events} = state.get()
  const credential = getClientAuthState(instance)

  return state.observable
    .pipe(
      filter((s) => !!s.grants),
      map((s) => Object.keys(s.documentStates)),
      distinctUntilChanged((curr, next) => {
        if (curr.length !== next.length) return false
        const currSet = new Set(curr)
        return next.every((i) => currSet.has(i))
      }),
      startWith(new Set<string>()),
      pairwise(),
      switchMap((pair) => {
        const [curr, next] = pair.map((ids) => new Set(ids))
        const added = Array.from(next).filter((i) => !curr.has(i))
        const removed = Array.from(curr).filter((i) => !next.has(i))

        // NOTE: the order of which these go out is somewhat important
        // because that determines the order `applyRemoteDocument` is called
        // which in turn determines which document version get populated
        // first. because we prefer drafts, it's better to have those go out
        // first so that the published document doesn't flash for a frame
        const changes = [
          ...added.map((id) => ({id, add: true})),
          ...removed.map((id) => ({id, add: false})),
        ].sort((a, b) => {
          const aIsDraft = a.id === getDraftId(DocumentId(a.id))
          const bIsDraft = b.id === getDraftId(DocumentId(b.id))

          if (aIsDraft && bIsDraft) return a.id.localeCompare(b.id, 'en-US')
          if (aIsDraft) return -1
          if (bIsDraft) return 1
          return a.id.localeCompare(b.id, 'en-US')
        })

        return of<{id: string; add: boolean}[]>(...changes)
      }),
      groupBy((i) => i.id),
      mergeMap((group) =>
        group.pipe(
          switchMap((e) => {
            if (!e.add) return EMPTY
            return listen(context, changeSource, e.id).pipe(
              retryRead(credential, (error) =>
                state.set('setDocumentError', (prev) => {
                  const documentState = prev.documentStates[e.id]
                  if (!documentState) return prev
                  return {
                    ...prev,
                    documentStates: {...prev.documentStates, [e.id]: {...documentState, error}},
                  }
                }),
              ),
              tap((remote) =>
                state.set('applyRemoteDocument', (prev) =>
                  applyRemoteDocument(prev, remote, events),
                ),
              ),
            )
          }),
        ),
      ),
    )
    .subscribe({error: (error) => state.set('setError', {error})})
}

const subscribeToClientAndFetchDatasetAcl = ({
  instance,
  state,
  key: {resource},
}: StoreContext<DocumentStoreState, BoundResourceKey>) => {
  const clientOptions: ClientOptions = {apiVersion: API_VERSION, resource}

  let url: string
  if (resource && isDatasetResource(resource)) {
    url = `/projects/${resource.projectId}/datasets/${resource.dataset}/acl`
  } else if (resource && isMediaLibraryResource(resource)) {
    url = `/media-libraries/${resource.mediaLibraryId}/acl`
  } else if (resource && isCanvasResource(resource)) {
    url = `/canvases/${resource.canvasId}/acl`
  } else {
    throw new Error(`Received invalid resource: ${JSON.stringify(resource)}`)
  }

  const clients$ = getClientState(instance, clientOptions).observable

  return clients$
    .pipe(
      switchMap((client) => client.observable.request<DatasetAcl>({url, tag: 'acl.get'})),
      map((datasetAcl) => {
        // An empty ACL grants nothing, so a listener would only be rejected with an
        // untyped 401. Failing here gives readers an error that says what is wrong.
        // Media library ACL requests already return 401 to users who can't read the
        // library, so an empty ACL doesn't happen there. Canvas ACLs can be empty
        // too, but DatasetAccessError only describes a dataset.
        if (datasetAcl.length === 0 && isDatasetResource(resource)) {
          throw new DatasetAccessError(resource)
        }

        return datasetAcl
      }),
      retryRead(getClientAuthState(instance), (aclError) => state.set('setAclError', {aclError}), {
        baseDelay: ACL_RETRY_BASE_DELAY,
        maxDelay: ACL_RETRY_MAX_DELAY,
      }),
      tap((datasetAcl) => state.set('setGrants', {grants: createGrantsLookup(datasetAcl)})),
    )
    .subscribe({
      error: (error) => state.set('setError', {error}),
    })
}

/**
 * Waits until the user for the current token is confirmed, then fails with `UserChangedError` when
 * it is not `author`. After a token change the previous user is still cached until `/users/me`
 * answers for the new token, so a write waits rather than going out as whoever holds it.
 */
function sendableAs(instance: SanityInstance, author: string | undefined): Observable<void> {
  return getConfirmedUserState(instance).observable.pipe(
    first((user) => user !== undefined),
    map((user) => {
      if (user && author && user.id !== author) throw new UserChangedError()
    }),
  )
}

/**
 * When a user is confirmed, binds unattributed pending transactions to them and discards the ones
 * another user made, reporting each as `reverted`. A user's unsent edits are never sent as, or
 * kept for, the next user.
 */
const subscribeToConfirmedUserAndDiscardOthersEdits = ({
  instance,
  state,
}: StoreContext<DocumentStoreState, BoundResourceKey>) =>
  getConfirmedUserState(instance)
    .observable.pipe(
      map((user) => user?.id),
      filter((id): id is string => !!id),
    )
    .subscribe((userId) => {
      let discarded: QueuedTransaction[] = []
      state.set('discardOtherUsersTransactions', (prev) => {
        const result = discardOtherUsersTransactions(prev, userId)
        discarded = result.discarded
        return result.state
      })
      const {events} = state.get()
      const error = new UserChangedError()
      for (const transaction of discarded) {
        events.next({
          type: 'reverted',
          message: error.message,
          error,
          outgoing: asOutgoing(transaction),
        })
      }
    })

/** A pending transaction in the shape `reverted` carries. */
function asOutgoing(transaction: QueuedTransaction): OutgoingTransaction {
  return {
    working: {},
    previous: {},
    base: {},
    previousRevs: {},
    timestamp: new Date().toISOString(),
    outgoingActions: [],
    outgoingMutations: [],
    ...transaction,
    disableBatching: !!transaction.disableBatching,
    batchedTransactionIds: [transaction.transactionId],
  }
}

const subscribeToCurrentUserAndSetIdentity = ({
  instance,
  state,
}: StoreContext<DocumentStoreState, BoundResourceKey>) =>
  getCurrentUserState(instance).observable.subscribe({
    next: (currentUser) => state.set('setIdentity', {identity: currentUser?.id}),
    // A transient identity-fetch failure (network blip, expired token, or a
    // normal logout/re-login transition) should not brick all document
    // operations. Reset the identity to `undefined` and keep going — GROQ's
    // `identity()` then evaluates to null, matching the unauthenticated state.
    error: () => state.set('setIdentity', {identity: undefined}),
  })
