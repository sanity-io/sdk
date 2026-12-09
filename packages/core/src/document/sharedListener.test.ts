import {
  ClientError,
  ConnectionFailedError,
  type ListenEvent,
  type MutationEvent,
  type ReconnectEvent,
  type SanityClient,
  type WelcomeEvent,
} from '@sanity/client'
import {createDocumentLoaderFromClient} from '@sanity/mutate/_unstable_store'
import {type SanityDocument} from '@sanity/types'
import {forkJoin, lastValueFrom, of, Subject, throwError} from 'rxjs'
import {bufferTime, catchError, toArray} from 'rxjs/operators'
import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest'

import {setAuthToken} from '../auth/authStore'
import {getProjectAccessErrorDetails} from '../auth/projectAccessError'
import {getClientState} from '../client/clientStore'
import {createSanityInstance} from '../store/createSanityInstance'
import {type StateSource} from '../store/createStateSourceAction'
import {UPSTREAM_CLOSE_DELAY_MS} from '../store/createStoreInstance'
import {DocumentInaccessibleError} from './documentInaccessibleError'
import {createFetchDocument, createSharedListener} from './sharedListener'

const instance = createSanityInstance({projectId: 'p', dataset: 'd'})

vi.mock('../client/clientStore.ts', () => ({getClientState: vi.fn()}))
vi.mock('@sanity/mutate/_unstable_store', () => ({createDocumentLoaderFromClient: vi.fn()}))

describe('createSharedListener', () => {
  let fakeListenSubject: Subject<ListenEvent<SanityDocument>>
  let fakeClient: SanityClient

  beforeEach(() => {
    // Create a subject to simulate the events coming from client.listen.
    fakeListenSubject = new Subject()
    // Create a fake client whose listen() method returns our subject's observable.
    fakeClient = {
      listen: vi.fn(() => fakeListenSubject.asObservable()),
    } as unknown as SanityClient
    // Make getSubscribableClient return an observable that immediately emits fakeClient.
    vi.mocked(getClientState).mockReturnValue({
      observable: of(fakeClient),
    } as StateSource<SanityClient>)
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('should call client.listen with the expected parameters', () => {
    createSharedListener(instance).events.subscribe()
    expect(fakeClient.listen).toHaveBeenCalledTimes(1)
    expect(fakeClient.listen).toHaveBeenCalledWith(
      '*',
      {},
      {
        events: ['mutation', 'welcome', 'welcomeback', 'reconnect', 'reset'],
        enableResume: true,
        includeResult: false,
        includeAllVersions: true,
        tag: 'document-listener',
      },
    )
  })

  it('should merge welcome and other events (mutation/reconnect) in order', async () => {
    // Prepare some fake events.
    const welcomeEvent: WelcomeEvent = {type: 'welcome', listenerName: 'listener'}
    const mutationEvent: MutationEvent = {type: 'mutation'} as MutationEvent
    const reconnectEvent: ReconnectEvent = {type: 'reconnect'} as ReconnectEvent

    const sharedListener = createSharedListener(instance)
    // Start collecting the emitted events.
    const eventsPromise = lastValueFrom(sharedListener.events.pipe(toArray()))

    // Emit events in order.
    fakeListenSubject.next(welcomeEvent)
    fakeListenSubject.next(mutationEvent)
    fakeListenSubject.next(reconnectEvent)
    fakeListenSubject.complete()

    const events = await eventsPromise
    // Expect the merged stream to emit welcome, then mutation and reconnect.
    expect(events).toEqual([welcomeEvent, mutationEvent, reconnectEvent])
  })

  it('should replay the welcome event for new subscribers', async () => {
    const welcomeEvent: WelcomeEvent = {type: 'welcome', listenerName: 'listener'}

    const sharedListener = createSharedListener(instance)
    // First subscription: emit welcome and complete.
    const firstPromise = lastValueFrom(sharedListener.events.pipe(toArray()))
    fakeListenSubject.next(welcomeEvent)
    fakeListenSubject.complete()
    const firstEvents = await firstPromise
    expect(firstEvents).toEqual([welcomeEvent])

    // New subscriber should immediately receive the replayed welcome event.
    const secondEvents = await lastValueFrom(sharedListener.events.pipe(toArray()))
    expect(secondEvents).toEqual([welcomeEvent])
  })

  it('closes the listener after the last subscriber leaves and reopens it on resubscribe', () => {
    vi.useFakeTimers()
    try {
      const sharedListener = createSharedListener(instance)
      const subscription = sharedListener.events.subscribe()
      fakeListenSubject.next({type: 'welcome', listenerName: 'listener'} as WelcomeEvent)
      subscription.unsubscribe()

      vi.advanceTimersByTime(UPSTREAM_CLOSE_DELAY_MS - 1)
      expect(fakeListenSubject.observed).toBe(true)
      vi.advanceTimersByTime(1)
      expect(fakeListenSubject.observed).toBe(false)

      const received: ListenEvent<SanityDocument>[] = []
      sharedListener.events.subscribe((event) => received.push(event))
      expect(fakeListenSubject.observed).toBe(true)
      expect(fakeClient.listen).toHaveBeenCalledTimes(2)
      // The old connection's welcome must not stand in for the new one's
      expect(received).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  it('should propagate non-welcome events (e.g. mutation and reconnect) without replay', async () => {
    const mutationEvent = {type: 'mutation'} as MutationEvent
    const reconnectEvent = {type: 'reconnect'} as ReconnectEvent

    const sharedListener = createSharedListener(instance)
    const eventsPromise = lastValueFrom(sharedListener.events.pipe(toArray()))
    fakeListenSubject.next(mutationEvent)
    fakeListenSubject.next(reconnectEvent)
    fakeListenSubject.complete()
    const events = await eventsPromise
    expect(events).toEqual([mutationEvent, reconnectEvent])
  })

  it('should multicast events to multiple subscribers concurrently', async () => {
    const welcomeEvent = {type: 'welcome'} as WelcomeEvent
    const mutationEvent = {type: 'mutation'} as MutationEvent

    const sharedListener = createSharedListener(instance)

    // Subscribe two observers concurrently.
    const subscriber1 = sharedListener.events.pipe(bufferTime(0))
    const subscriber2 = sharedListener.events.pipe(bufferTime(0))
    const combined = forkJoin([subscriber1, subscriber2])

    const result = lastValueFrom(combined)

    // Emit events.
    fakeListenSubject.next(welcomeEvent)
    fakeListenSubject.next(mutationEvent)
    fakeListenSubject.complete()

    const [results1, results2] = await result

    // Both subscribers should receive the same sequence.
    expect(results1).toEqual([welcomeEvent, mutationEvent])
    expect(results2).toEqual([welcomeEvent, mutationEvent])
  })

  it('should propagate errors from the underlying client.listen observable', async () => {
    const errorMessage = 'Test error'
    const sharedListener = createSharedListener(instance)

    const error$ = sharedListener.events.pipe(
      toArray(),
      catchError((err) => of(err)),
    )

    fakeListenSubject.error(new Error(errorMessage))
    const result = await lastValueFrom(error$)
    expect(result).toBeInstanceOf(Error)
    expect(result.message).toBe(errorMessage)
  })

  it('should stop emitting events after calling dispose', async () => {
    const welcomeEvent: WelcomeEvent = {type: 'welcome', listenerName: 'listener'}
    const mutationEvent: MutationEvent = {type: 'mutation'} as MutationEvent
    const sharedListener = createSharedListener(instance)

    const events: ListenEvent<SanityDocument>[] = []
    const subscription = sharedListener.events.subscribe((event) => {
      events.push(event)
    })

    fakeListenSubject.next(welcomeEvent)
    sharedListener.dispose()
    fakeListenSubject.next(mutationEvent)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(events).toEqual([welcomeEvent])
    subscription.unsubscribe()
  })
})

describe('createSharedListener when the listener is rejected with a 401', () => {
  const resource = {projectId: 'p', dataset: 'd'}
  let rejection: ConnectionFailedError
  let accessCheck: Subject<unknown>
  let fetch: Mock

  const apiError = (statusCode: number, body: unknown) =>
    new ClientError({
      statusCode,
      headers: {},
      body,
      url: 'https://p.api.sanity.io/v2025-05-06/data/query/d',
      method: 'GET',
    } as ConstructorParameters<typeof ClientError>[0])
  const notAMember = (projectID: string) =>
    apiError(401, {
      error: {
        type: 'projectUserNotFoundError',
        description: `project user not found for user ID "gUser" in project "${projectID}"`,
        projectID,
        userID: 'gUser',
      },
    })

  const errorOf = (sharedListener: ReturnType<typeof createSharedListener>) => {
    let error: unknown
    const subscription = sharedListener.events.subscribe({error: (e) => (error = e)})
    return {get: () => error, unsubscribe: () => subscription.unsubscribe()}
  }

  beforeEach(() => {
    rejection = new ConnectionFailedError('EventSource connection failed', {status: 401})
    accessCheck = new Subject()
    fetch = vi.fn(() => accessCheck.asObservable())
    vi.mocked(getClientState).mockReturnValue({
      observable: of({
        listen: vi.fn(() => throwError(() => rejection)),
        observable: {fetch},
      } as unknown as SanityClient),
    } as StateSource<SanityClient>)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it("reports the project's access error when the user isn't a member", () => {
    const received = errorOf(createSharedListener(instance, resource))

    accessCheck.error(notAMember('p'))

    expect(getProjectAccessErrorDetails(received.get())?.projectId).toBe('p')
    expect(fetch).toHaveBeenCalledWith(
      'count(*[false])',
      {},
      {tag: 'document-listener.access-check'},
    )
  })

  it.each([
    ['names another project', notAMember('other')],
    ['is a session error', apiError(401, {message: 'Session not found'})],
    ['is another status', apiError(500, {message: 'Internal error'})],
  ])('keeps the rejection when the access check %s', (_, checkError) => {
    const received = errorOf(createSharedListener(instance, resource))

    accessCheck.error(checkError)

    expect(received.get()).toBe(rejection)
  })

  it('keeps the rejection when the access check succeeds', () => {
    const received = errorOf(createSharedListener(instance, resource))

    accessCheck.next({result: 0})
    accessCheck.complete()

    expect(received.get()).toBe(rejection)
  })

  it('keeps the rejection when the access check takes too long', async () => {
    vi.useFakeTimers()
    const received = errorOf(createSharedListener(instance, resource))

    await vi.advanceTimersByTimeAsync(4_999)
    expect(received.get()).toBeUndefined()

    await vi.advanceTimersByTimeAsync(1)
    expect(received.get()).toBe(rejection)
    expect(accessCheck.observed).toBe(false)
  })

  it('keeps the rejection and drops the access check when the credential changes', () => {
    const received = errorOf(createSharedListener(instance, resource))
    expect(accessCheck.observed).toBe(true)

    setAuthToken(instance, 'renewed-token')

    expect(received.get()).toBe(rejection)
    expect(accessCheck.observed).toBe(false)
    accessCheck.error(notAMember('p'))
    expect(received.get()).toBe(rejection)
  })

  it('runs one access check per rejected connection, whatever the number of subscribers', () => {
    const sharedListener = createSharedListener(instance, resource)
    const first = errorOf(sharedListener)
    const second = errorOf(sharedListener)

    accessCheck.error(notAMember('p'))

    expect(fetch).toHaveBeenCalledTimes(1)
    expect(getProjectAccessErrorDetails(first.get())?.projectId).toBe('p')
    expect(getProjectAccessErrorDetails(second.get())?.projectId).toBe('p')
  })

  it('checks again for each rejected connection, so a refusal never stands in for a later session error', () => {
    const checks: Subject<unknown>[] = []
    fetch.mockImplementation(() => {
      const check = new Subject<unknown>()
      checks.push(check)
      return check
    })
    const sharedListener = createSharedListener(instance, resource)

    const first = errorOf(sharedListener)
    checks[0].error(notAMember('p'))
    expect(getProjectAccessErrorDetails(first.get())?.projectId).toBe('p')

    const second = errorOf(sharedListener)
    expect(fetch).toHaveBeenCalledTimes(2)
    checks[1].error(apiError(401, {message: 'Session not found'}))
    expect(second.get()).toBe(rejection)
  })

  it('stops the access check once the listener closes after the last subscriber leaves', () => {
    vi.useFakeTimers()
    const received = errorOf(createSharedListener(instance, resource))
    expect(accessCheck.observed).toBe(true)

    received.unsubscribe()
    vi.advanceTimersByTime(UPSTREAM_CLOSE_DELAY_MS)

    expect(accessCheck.observed).toBe(false)
  })

  it.each([
    ['another status', new ConnectionFailedError('EventSource connection failed', {status: 403})],
    ['no status', new ConnectionFailedError('EventSource connection failed')],
  ])('makes no access check for a rejection with %s', (_, listenerError) => {
    vi.mocked(getClientState).mockReturnValue({
      observable: of({
        listen: vi.fn(() => throwError(() => listenerError)),
        observable: {fetch},
      } as unknown as SanityClient),
    } as StateSource<SanityClient>)

    const received = errorOf(createSharedListener(instance, resource))

    expect(received.get()).toBe(listenerError)
    expect(fetch).not.toHaveBeenCalled()
  })

  it("makes no access check for a resource that isn't a project's dataset", () => {
    const received = errorOf(createSharedListener(instance, {mediaLibraryId: 'ml'}))

    expect(received.get()).toBe(rejection)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('createFetchDocument', () => {
  let fakeClient: SanityClient
  let fakeLoadDocument: Mock

  beforeEach(() => {
    // Create a fake client.
    fakeClient = {fetch: vi.fn()} as unknown as SanityClient

    vi.mocked(getClientState).mockReturnValue({
      observable: of(fakeClient),
    } as StateSource<SanityClient>)

    // createDocumentLoaderFromClient returns a function (the "loader")
    fakeLoadDocument = vi.fn()
    vi.mocked(createDocumentLoaderFromClient).mockReturnValue(fakeLoadDocument)
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('should call createDocumentLoaderFromClient with the fetched client', async () => {
    const fetchDocument = createFetchDocument(instance)
    const accessibleResult = {
      id: 'doc1',
      document: {_id: 'doc1', _rev: 'rev1'},
      accessible: true,
    }
    fakeLoadDocument.mockReturnValue(of(accessibleResult))
    await lastValueFrom(fetchDocument('doc1'))

    expect(createDocumentLoaderFromClient).toHaveBeenCalledTimes(1)
    expect(createDocumentLoaderFromClient).toHaveBeenCalledWith(fakeClient)
  })

  it('should return the document when it is accessible', async () => {
    const fetchDocument = createFetchDocument(instance)
    const accessibleResult = {
      id: 'doc1',
      document: {_id: 'doc1', _rev: 'rev1', title: 'Test Document'},
      accessible: true,
    }
    fakeLoadDocument.mockReturnValue(of(accessibleResult))

    const doc = await lastValueFrom(fetchDocument('doc1'))
    expect(doc).toEqual(accessibleResult.document)
  })

  it('should return null when the document is inaccessible due to existence', async () => {
    const fetchDocument = createFetchDocument(instance)
    const inaccessibleResult = {
      accessible: false,
      id: 'doc1',
      reason: 'existence',
    }
    fakeLoadDocument.mockReturnValue(of(inaccessibleResult))

    const doc = await lastValueFrom(fetchDocument('doc1'))
    expect(doc).toBeNull()
  })

  it('should throw an error when the document is inaccessible due to permissions', async () => {
    const fetchDocument = createFetchDocument(instance)
    const inaccessibleResult = {
      accessible: false,
      id: 'doc1',
      reason: 'permissions',
    }
    fakeLoadDocument.mockReturnValue(of(inaccessibleResult))

    await expect(lastValueFrom(fetchDocument('doc1'))).rejects.toThrow(DocumentInaccessibleError)
  })

  it('should propagate errors from the loadDocument observable', async () => {
    const fetchDocument = createFetchDocument(instance)
    const errorMessage = 'Load document failed'
    fakeLoadDocument.mockReturnValue(throwError(() => new Error(errorMessage)))

    await expect(lastValueFrom(fetchDocument('doc1'))).rejects.toThrow(errorMessage)
  })
})
