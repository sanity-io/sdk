import {
  ClientError,
  ConnectionFailedError,
  CorsOriginError,
  DisconnectError,
  type LiveEvent,
  type SanityClient,
  ServerError,
  type SyncTag,
} from '@sanity/client'
import {
  BehaviorSubject,
  delay,
  filter,
  firstValueFrom,
  Observable,
  of,
  Subject,
  throwError,
} from 'rxjs'
import {beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest'

import {setAuthToken} from '../auth/authStore'
import {getClientState} from '../client/clientStore'
import {LIVE_EVENTS_RETRY_DELAY} from '../client/liveEvents'
import {isCanvasResource} from '../config/sanityConfig'
import {
  OUT_OF_SYNC_RETRY_BASE_DELAY,
  OUT_OF_SYNC_RETRY_MAX_DELAY,
} from '../document/documentConstants'
import {createSanityInstance, type SanityInstance} from '../store/createSanityInstance'
import {type StateSource} from '../store/createStateSourceAction'
import {UPSTREAM_CLOSE_DELAY_MS} from '../store/createStoreInstance'
import {getQueryState, getQueryStatus, resolveQuery, retryQuery} from './queryStore'
import {QUERY_STATE_CLEAR_DELAY} from './queryStoreConstants'

vi.mock('../client/clientStore', () => ({
  getClientState: vi.fn(),
}))

// Avoid initializing releases store/perspectives in these tests to prevent
// side-effect queries (e.g. releases::all()) that would duplicate fetch calls
vi.mock('../releases/getPerspectiveState', async () => {
  const actual = await vi.importActual('../releases/getPerspectiveState')
  return {
    ...actual,
    getPerspectiveState: vi.fn(
      (_instance, options?: {perspective?: unknown}) =>
        ({
          subscribe: () => () => {},
          getCurrent: () => (options?.perspective ?? 'drafts') as unknown,
          observable: of((options?.perspective ?? 'drafts') as unknown),
        }) as unknown as StateSource<unknown>,
    ),
  }
})

// With fake timers, an emission gated on a pending rxjs delay or cleanup
// timeout never arrives on its own: create the promise first, advance the
// clock, then await it.
const badRequest = (message: string) =>
  new ClientError({statusCode: 400, headers: {}, body: {error: 'Bad Request', message}})

const projectUserNotFound = () =>
  new ClientError({
    statusCode: 401,
    headers: {},
    body: {
      error: {
        type: 'projectUserNotFoundError',
        description: 'project user not found for user ID "gUser123" in project "test"',
        projectID: 'test',
        userID: 'gUser123',
      },
    },
    url: 'https://test.api.sanity.io/v2025-01-01/data/query/test',
    method: 'GET',
  } as ConstructorParameters<typeof ClientError>[0])

async function advanceAndAwait<T>(promise: Promise<T>, ms = 0): Promise<T> {
  await vi.advanceTimersByTimeAsync(ms)
  return promise
}

describe('queryStore', () => {
  let instance: SanityInstance
  let liveEvents: Subject<LiveEvent>
  let fetch: SanityClient['observable']['fetch']
  let listen: SanityClient['observable']['listen']
  // Mock data for testing
  const mockData = {
    movies: [
      {_id: 'movie1', _type: 'movie', title: 'Movie 1'},
      {_id: 'movie2', _type: 'movie', title: 'Movie 2'},
    ],
  }

  beforeEach(() => {
    vi.useFakeTimers()
    instance = createSanityInstance({projectId: 'test', dataset: 'test'})

    fetch = vi
      .fn()
      .mockReturnValue(
        of({result: mockData.movies, syncTags: []}).pipe(delay(0)),
      ) as SanityClient['observable']['fetch']

    listen = vi.fn().mockReturnValue(of(mockData.movies))

    liveEvents = new Subject<LiveEvent>()

    const events = vi.fn().mockReturnValue(liveEvents) as SanityClient['live']['events']

    const config = vi.fn().mockReturnValue({token: 'token'}) as SanityClient['config']

    vi.mocked(getClientState).mockReturnValue({
      observable: of({
        config,
        live: {events},
        observable: {fetch, listen},
      } as SanityClient),
    } as StateSource<SanityClient>)
  })

  afterEach(() => {
    vi.mocked(getClientState).mockClear()
    instance.dispose()
    vi.useRealTimers()
  })

  it('initializes query state and cleans up after unsubscribe', async () => {
    const query = '*[_type == "movie"]'
    const state = getQueryState(instance, {query})

    // Initially undefined before subscription
    expect(state.getCurrent()).toBeUndefined()

    // Subscribe to start fetching
    const unsubscribe = state.subscribe()

    // Wait for data to be fetched
    await advanceAndAwait(firstValueFrom(state.observable.pipe(filter((i) => i !== undefined))))

    // Verify data is present
    expect(state.getCurrent()).toEqual([
      {_id: 'movie1', _type: 'movie', title: 'Movie 1'},
      {_id: 'movie2', _type: 'movie', title: 'Movie 2'},
    ])

    // Unsubscribe to trigger cleanup
    unsubscribe()

    // Wait for the cleanup delay
    await vi.advanceTimersByTimeAsync(QUERY_STATE_CLEAR_DELAY)

    // Verify state is cleared
    expect(state.getCurrent()).toBeUndefined()
  })

  it('maintains state when multiple subscribers exist', async () => {
    const query = '*[_type == "movie"]'
    const state = getQueryState(instance, {query})

    // Add two subscribers
    const unsubscribe1 = state.subscribe()
    const unsubscribe2 = state.subscribe()

    // Wait for data to be fetched
    await advanceAndAwait(firstValueFrom(state.observable.pipe(filter((i) => i !== undefined))))

    // Verify data is present
    expect(state.getCurrent()).toEqual([
      {_id: 'movie1', _type: 'movie', title: 'Movie 1'},
      {_id: 'movie2', _type: 'movie', title: 'Movie 2'},
    ])

    // Remove first subscriber
    unsubscribe1()

    // Data should still be present due to second subscriber
    expect(state.getCurrent()).toEqual([
      {_id: 'movie1', _type: 'movie', title: 'Movie 1'},
      {_id: 'movie2', _type: 'movie', title: 'Movie 2'},
    ])

    // Remove second subscriber
    unsubscribe2()

    // Wait for cleanup delay
    await vi.advanceTimersByTimeAsync(QUERY_STATE_CLEAR_DELAY)

    // Verify state is cleared after all subscribers are gone
    expect(state.getCurrent()).toBeUndefined()
  })

  it('resolveQuery works without affecting subscriber cleanup', async () => {
    const query = '*[_type == "movie"]'

    const state = getQueryState(instance, {query})

    // Check that getQueryState starts undefined
    expect(state.getCurrent()).toBeUndefined()

    // resolveQuery holds only a temporary subscriber (released after the
    // clear delay once the promise settles)
    const result = await advanceAndAwait(resolveQuery(instance, {query}))
    expect(result).toEqual([
      {_id: 'movie1', _type: 'movie', title: 'Movie 1'},
      {_id: 'movie2', _type: 'movie', title: 'Movie 2'},
    ])

    // Check that getQueryState is resolved now. This behavior is important
    // for supporting suspense: the resolved state must remain readable while
    // React re-renders and attaches a lasting subscriber
    expect(state.getCurrent()).toEqual([
      {_id: 'movie1', _type: 'movie', title: 'Movie 1'},
      {_id: 'movie2', _type: 'movie', title: 'Movie 2'},
    ])

    // Subscribing and unsubscribing should nuke the state now
    const unsubscribe = state.subscribe()
    unsubscribe()
    await vi.advanceTimersByTimeAsync(QUERY_STATE_CLEAR_DELAY)
    expect(state.getCurrent()).toBeUndefined()
  })

  it('handles abort signal in resolveQuery', async () => {
    const query = '*[_type == "movie"]'
    const abortController = new AbortController()

    // Create a promise that will reject when aborted
    const queryPromise = resolveQuery(instance, {query, signal: abortController.signal})

    // Abort the request
    abortController.abort()

    // Verify the promise rejects with AbortError
    await expect(queryPromise).rejects.toThrow('The operation was aborted.')

    // Verify state is cleared after abort
    expect(getQueryState(instance, {query}).getCurrent()).toBeUndefined()

    // The key must be removed immediately (not after the clear delay): a new
    // resolveQuery re-adds it, which only triggers a fresh fetch if the abort
    // actually released the previous temporary subscriber
    const callsBefore = vi.mocked(fetch).mock.calls.length
    await expect(advanceAndAwait(resolveQuery(instance, {query}))).resolves.toEqual(mockData.movies)
    expect(vi.mocked(fetch).mock.calls.length).toBe(callsBefore + 1)
  })

  it('refetches query when receiving live event with matching sync tag', async () => {
    const mockSyncTags: SyncTag[] = ['s1:movies']
    const updatedMovie = {_id: 'movie3', _type: 'movie', title: 'Movie 3'}

    // First fetch returns initial data with sync tags
    vi.mocked(fetch).mockReturnValueOnce(
      of({result: mockData.movies, syncTags: mockSyncTags, ms: 0}).pipe(delay(0)),
    )
    // Second fetch returns updated data
    vi.mocked(fetch).mockReturnValueOnce(
      of({result: [...mockData.movies, updatedMovie], syncTags: mockSyncTags, ms: 0}).pipe(
        delay(0),
      ),
    )

    const query = '*[_type == "movie"]'
    const state = getQueryState<{_id: string; _type: string; title: string}[]>(instance, {query})

    const unsubscribe = state.subscribe()
    await advanceAndAwait(firstValueFrom(state.observable.pipe(filter((i) => i !== undefined))))

    // Emit live event with matching sync tag
    liveEvents.next({
      type: 'message',
      id: 'event1',
      tags: mockSyncTags,
      documentId: 'movie3',
      event: 'created',
    } as LiveEvent)

    // Wait for updated data
    const result = await advanceAndAwait(
      firstValueFrom(state.observable.pipe(filter((data) => data?.length === 3))),
    )

    expect(fetch).toHaveBeenCalledTimes(2)
    expect(vi.mocked(fetch).mock.calls[1][2]?.lastLiveEventId).toBe('event1')
    expect(result).toContainEqual(updatedMovie)

    unsubscribe()
  })

  it('does not refetch for non-matching sync tags', async () => {
    const mockSyncTags: SyncTag[] = ['s1:movies']
    vi.mocked(fetch).mockReturnValueOnce(
      of({result: mockData.movies, syncTags: mockSyncTags, ms: 0}).pipe(delay(0)),
    )

    const query = '*[_type == "movie"]'
    const state = getQueryState(instance, {query})

    const unsubscribe = state.subscribe()
    await advanceAndAwait(firstValueFrom(state.observable.pipe(filter((i) => i !== undefined))))

    // Emit event with different tag
    liveEvents.next({
      type: 'message',
      id: 'event1',
      tags: ['s1:other'],
      documentId: 'movie3',
      event: 'created',
    } as LiveEvent)

    await vi.advanceTimersByTimeAsync(50) // Allow time for potential refetch
    expect(fetch).toHaveBeenCalledTimes(1)

    unsubscribe()
  })

  it('handles multiple live events with same sync tag', async () => {
    const mockSyncTags: SyncTag[] = ['s1:movies']
    vi.mocked(fetch).mockReturnValueOnce(
      of({result: mockData.movies, syncTags: mockSyncTags, ms: 0}).pipe(delay(0)),
    )
    vi.mocked(fetch).mockReturnValueOnce(
      of({result: mockData.movies, syncTags: mockSyncTags, ms: 0}).pipe(delay(0)),
    )
    vi.mocked(fetch).mockReturnValueOnce(
      of({result: mockData.movies, syncTags: mockSyncTags, ms: 0}).pipe(delay(0)),
    )

    const query = '*[_type == "movie"]'
    const state = getQueryState(instance, {query})

    const unsubscribe = state.subscribe()
    await advanceAndAwait(firstValueFrom(state.observable.pipe(filter((i) => i !== undefined))))

    // Emit two events with same tag
    liveEvents.next({
      type: 'message',
      id: 'event1',
      tags: mockSyncTags,
    })

    liveEvents.next({
      type: 'message',
      id: 'event2',
      tags: mockSyncTags,
    })

    await vi.advanceTimersByTimeAsync(0)
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(vi.mocked(fetch).mock.calls[1][2]?.lastLiveEventId).toBe('event1')
    expect(vi.mocked(fetch).mock.calls[2][2]?.lastLiveEventId).toBe('event2')

    unsubscribe()
  })

  it('handles errors in query fetching', async () => {
    const errorMessage = 'Query failed'

    // Override fetch to simulate error
    vi.mocked(fetch).mockReturnValueOnce(
      new Observable((observer) => {
        observer.error(badRequest(errorMessage))
      }),
    )

    const query = '*[_type == "movie"]'
    const state = getQueryState(instance, {query})
    const unsubscribe = state.subscribe()

    // Verify error is thrown when accessing state
    expect(() => state.getCurrent()).toThrow(errorMessage)

    unsubscribe()
  })

  it('retries a transient failure without surfacing it', async () => {
    vi.mocked(fetch).mockReturnValueOnce(
      throwError(() => new ServerError({statusCode: 503, headers: {}, body: {}})),
    )

    const state = getQueryState(instance, {query: '*[_type == "movie"]'})
    const unsubscribe = state.subscribe()
    expect(state.getCurrent()).toBeUndefined()

    const result = await advanceAndAwait(
      firstValueFrom(state.observable.pipe(filter((i) => i !== undefined))),
      OUT_OF_SYNC_RETRY_MAX_DELAY,
    )
    expect(result).toEqual(mockData.movies)

    unsubscribe()
  })

  it('throws a read that fails without a token, then retries it once the user signs in', async () => {
    vi.stubGlobal('window', new EventTarget())
    vi.stubGlobal('document', Object.assign(new EventTarget(), {hidden: false}))
    onTestFinished(() => void vi.unstubAllGlobals())
    // Without a token the browser blocks a read as a CORS failure, which fetch reports this way
    vi.mocked(fetch).mockReturnValueOnce(throwError(() => new TypeError('Failed to fetch')))
    const state = getQueryState(instance, {query: '*[_type == "movie"]'})
    const unsubscribe = state.subscribe()
    expect(() => state.getCurrent()).toThrow('Failed to fetch')

    // stays under QUERY_STATE_CLEAR_DELAY, which drops the errored key
    await vi.advanceTimersByTimeAsync(QUERY_STATE_CLEAR_DELAY - 1)
    expect(fetch).toHaveBeenCalledTimes(1)

    setAuthToken(instance, 'renewed-token')
    await vi.advanceTimersByTimeAsync(0)
    expect(state.getCurrent()).toEqual(mockData.movies)

    unsubscribe()
  })

  it('stops throwing a 401 and refetches the query once the token changes', async () => {
    const sessionExpired = new ClientError({
      statusCode: 401,
      headers: {},
      body: {error: 'Unauthorized', message: 'Session not found'},
    })
    vi.mocked(fetch).mockReturnValueOnce(throwError(() => sessionExpired))

    const state = getQueryState(instance, {query: '*[_type == "movie"]'})
    const unsubscribe = state.subscribe()
    expect(() => state.getCurrent()).toThrow('Session not found')

    // stays under QUERY_STATE_CLEAR_DELAY, which drops the errored key
    await vi.advanceTimersByTimeAsync(QUERY_STATE_CLEAR_DELAY - 1)
    expect(fetch).toHaveBeenCalledTimes(1)

    setAuthToken(instance, 'renewed-token')
    expect(state.getCurrent()).toBeUndefined()
    await vi.advanceTimersByTimeAsync(0)

    expect(fetch).toHaveBeenCalledTimes(2)
    expect(state.getCurrent()).toEqual(mockData.movies)

    unsubscribe()
  })

  it('rewrites a projectUserNotFoundError message before hooks throw it', async () => {
    vi.mocked(fetch).mockReturnValueOnce(
      new Observable((observer) => {
        observer.error(projectUserNotFound())
      }),
    )

    const state = getQueryState(instance, {query: '*[_type == "movie"]'})
    const unsubscribe = state.subscribe()

    let thrown: unknown
    try {
      state.getCurrent()
    } catch (error) {
      thrown = error
    }
    expect(thrown).toBeInstanceOf(ClientError)
    expect((thrown as ClientError).statusCode).toBe(401)
    expect((thrown as ClientError).message).toMatch(
      /^Your Sanity account isn't a member of project test\. Each sign-in method/,
    )

    unsubscribe()
  })

  it('refetches when a query key is re-added after an error', async () => {
    // First fetch fails
    vi.mocked(fetch).mockReturnValueOnce(
      new Observable((observer) => {
        observer.error(badRequest('rejected query'))
      }),
    )

    const query = '*[_type == "movie"]'
    const state1 = getQueryState(instance, {query})
    const unsub1 = state1.subscribe()
    expect(() => state1.getCurrent()).toThrow('rejected query')
    unsub1()

    // Wait for the clear delay so the key is fully removed from state
    await vi.advanceTimersByTimeAsync(QUERY_STATE_CLEAR_DELAY)

    // Retry with the same key — must trigger a fresh fetch
    const state2 = getQueryState(instance, {query})
    const unsub2 = state2.subscribe()

    await vi.advanceTimersByTimeAsync(0)
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2)

    const result = await advanceAndAwait(
      firstValueFrom(state2.observable.pipe(filter((i) => i !== undefined))),
    )
    expect(result).toEqual(mockData.movies)
    unsub2()
  })

  it('releases an errored key created by resolveQuery so a retry can refetch', async () => {
    vi.mocked(fetch).mockReturnValueOnce(
      new Observable((observer) => {
        observer.error(badRequest('rejected query'))
      }),
    )

    const query = '*[_type == "movie"]'
    // This is how React drives a suspended query: resolveQuery creates the
    // key without any subscriber (the component never commits when it throws)
    await expect(resolveQuery(instance, {query})).rejects.toThrow('rejected query')

    // While the errored key exists, the error surfaces to error boundaries
    const state = getQueryState(instance, {query})
    expect(() => state.getCurrent()).toThrow('rejected query')

    // After the clear delay, the errored key must be released — otherwise it
    // has no subscribers, nothing ever removes it, and every future mount
    // rethrows the stored error without ever fetching
    await vi.advanceTimersByTimeAsync(QUERY_STATE_CLEAR_DELAY)
    expect(state.getCurrent()).toBeUndefined()

    // A retry now creates a fresh key and fetches
    await expect(advanceAndAwait(resolveQuery(instance, {query}))).resolves.toEqual(mockData.movies)
  })

  it('stops live updates without retrying or erroring on a 4xx connection rejection', async () => {
    const query = '*[_type == "movie"]'
    const state = getQueryState(instance, {query})
    const unsub = state.subscribe()
    await advanceAndAwait(firstValueFrom(state.observable.pipe(filter((i) => i !== undefined))))

    const clientState = vi.mocked(getClientState).mock.results[0]
      ?.value as StateSource<SanityClient>
    const client = await firstValueFrom(clientState.observable)
    const eventsMock = vi.mocked(client.live.events)
    const callsBefore = eventsMock.mock.calls.length

    // The server rejected the connection with a 401 (e.g. expired token). The
    // client surfaces this as a fatal ConnectionFailedError with the status —
    // retrying would reconnect once per second forever against a server that
    // keeps rejecting
    liveEvents.error(new ConnectionFailedError('EventSource connection failed', {status: 401}))
    await vi.advanceTimersByTimeAsync(LIVE_EVENTS_RETRY_DELAY * 5)

    expect(() => state.getCurrent()).not.toThrow()
    expect(eventsMock.mock.calls.length).toBe(callsBefore)
    unsub()
  })

  it('retries a connection failure without a status (transient network failure)', async () => {
    const query = '*[_type == "movie"]'
    const state = getQueryState(instance, {query})
    const unsub = state.subscribe()
    await advanceAndAwait(firstValueFrom(state.observable.pipe(filter((i) => i !== undefined))))

    const clientState = vi.mocked(getClientState).mock.results[0]
      ?.value as StateSource<SanityClient>
    const client = await firstValueFrom(clientState.observable)
    const eventsMock = vi.mocked(client.live.events)
    const callsBefore = eventsMock.mock.calls.length

    // No status means the failure could be transient (native EventSource
    // exposes no status) — reconnecting is correct here
    liveEvents.error(new ConnectionFailedError('EventSource connection failed'))
    await vi.advanceTimersByTimeAsync(LIVE_EVENTS_RETRY_DELAY * 2)

    expect(() => state.getCurrent()).not.toThrow()
    expect(eventsMock.mock.calls.length).toBeGreaterThan(callsBefore)
    unsub()
  })

  it('surfaces CORS errors on the live connection as a store-wide error', async () => {
    const query = '*[_type == "movie"]'
    const state = getQueryState(instance, {query})
    const unsub = state.subscribe()
    await advanceAndAwait(firstValueFrom(state.observable.pipe(filter((i) => i !== undefined))))

    liveEvents.error(new CorsOriginError({projectId: 'test'}))
    await vi.advanceTimersByTimeAsync(0)

    // the swallowed CORS error is recorded as store state so the query
    // selector rethrows it (handled by the Cors Error component)
    expect(() => state.getCurrent()).toThrow(CorsOriginError)
    unsub()
  })

  it('stops live updates without retrying or erroring on DisconnectError', async () => {
    const query = '*[_type == "movie"]'
    const state = getQueryState(instance, {query})
    const unsub = state.subscribe()
    await advanceAndAwait(firstValueFrom(state.observable.pipe(filter((i) => i !== undefined))))

    // Grab the live events factory from the client the store is subscribed to
    const clientState = vi.mocked(getClientState).mock.results[0]
      ?.value as StateSource<SanityClient>
    const client = await firstValueFrom(clientState.observable)
    const eventsMock = vi.mocked(client.live.events)
    const callsBefore = eventsMock.mock.calls.length

    // The server instructed the client to stop reconnecting
    liveEvents.error(new DisconnectError('Server disconnected client'))
    // Advance past several retry delays
    await vi.advanceTimersByTimeAsync(LIVE_EVENTS_RETRY_DELAY * 5)

    // No store-wide error, and no reconnect attempts (a retry would call
    // live.events again)
    expect(() => state.getCurrent()).not.toThrow()
    expect(eventsMock.mock.calls.length).toBe(callsBefore)
    unsub()
  })

  it('keeps queries working after the live events connection errors', async () => {
    const query = '*[_type == "movie"]'
    const state = getQueryState(instance, {query})
    const unsub = state.subscribe()
    await advanceAndAwait(firstValueFrom(state.observable.pipe(filter((i) => i !== undefined))))

    // The live connection drops (e.g. network goes offline)
    liveEvents.error(new Error('live connection lost'))
    await vi.advanceTimersByTimeAsync(0)

    // Existing query state must remain readable — a lost live connection must
    // not poison the whole store
    expect(() => state.getCurrent()).not.toThrow()
    expect(state.getCurrent()).toEqual(mockData.movies)
    unsub()

    // Wait for the clear delay so the key is fully removed, then re-add it —
    // fetching must still work
    await vi.advanceTimersByTimeAsync(QUERY_STATE_CLEAR_DELAY)
    const state2 = getQueryState(instance, {query})
    const unsub2 = state2.subscribe()
    const result = await advanceAndAwait(
      firstValueFrom(state2.observable.pipe(filter((i) => i !== undefined))),
    )
    expect(result).toEqual(mockData.movies)
    unsub2()
  })

  it('delays query state removal after unsubscribe', async () => {
    const query = '*[_type == "movie"]'
    const state = getQueryState(instance, {query})
    const unsubscribe = state.subscribe()

    await advanceAndAwait(firstValueFrom(state.observable.pipe(filter((i) => i !== undefined))))

    unsubscribe()
    // Immediately after unsubscription, state should still be present due to delay
    expect(state.getCurrent()).not.toBeUndefined()

    // Wait for the cleanup delay and then state should be removed
    await vi.advanceTimersByTimeAsync(QUERY_STATE_CLEAR_DELAY)
    expect(state.getCurrent()).toBeUndefined()
  })

  it('preserves query state if a new subscriber subscribes before cleanup delay', async () => {
    const query = '*[_type == "movie"]'
    const state = getQueryState(instance, {query})
    const unsubscribe1 = state.subscribe()

    await advanceAndAwait(firstValueFrom(state.observable.pipe(filter((i) => i !== undefined))))
    expect(state.getCurrent()).toEqual([
      {_id: 'movie1', _type: 'movie', title: 'Movie 1'},
      {_id: 'movie2', _type: 'movie', title: 'Movie 2'},
    ])

    unsubscribe1()
    // Wait less than the cleanup delay
    await vi.advanceTimersByTimeAsync(QUERY_STATE_CLEAR_DELAY / 2)

    // Subscribe again before cleanup occurs
    const unsubscribe2 = state.subscribe()

    // Wait for cleanup delay to pass
    await vi.advanceTimersByTimeAsync(QUERY_STATE_CLEAR_DELAY)

    // Since a subscriber now exists, state should still be present
    expect(state.getCurrent()).toEqual([
      {_id: 'movie1', _type: 'movie', title: 'Movie 1'},
      {_id: 'movie2', _type: 'movie', title: 'Movie 2'},
    ])
    unsubscribe2()
  })

  it('closes the live connection after the last subscriber leaves and reopens it on resubscribe', async () => {
    const state = getQueryState(instance, {query: '*[_type == "movie"]'})
    const unsubscribe = state.subscribe()
    await advanceAndAwait(firstValueFrom(state.observable.pipe(filter((i) => i !== undefined))))
    expect(liveEvents.observed).toBe(true)

    unsubscribe()
    await vi.advanceTimersByTimeAsync(UPSTREAM_CLOSE_DELAY_MS - 1)
    expect(liveEvents.observed).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(liveEvents.observed).toBe(false)

    const unsubscribeAgain = state.subscribe()
    expect(liveEvents.observed).toBe(true)
    unsubscribeAgain()
  })

  it('separates cache entries by implicit perspective (instance.config)', async () => {
    // Mock fetch to return different results based on perspective option
    vi.mocked(fetch).mockImplementation(((_q, _p, options) => {
      const perspective = (options as {perspective?: unknown})?.perspective
      const result = perspective === 'published' ? [{_id: 'pub'}] : [{_id: 'drafts'}]
      return of({result, syncTags: []}).pipe(delay(0)) as unknown as ReturnType<
        SanityClient['observable']['fetch']
      >
    }) as SanityClient['observable']['fetch'])

    const draftsInstance = createSanityInstance({
      projectId: 'test',
      dataset: 'test',
      perspective: 'drafts',
    })
    const publishedInstance = createSanityInstance({
      projectId: 'test',
      dataset: 'test',
      perspective: 'published',
    })

    // Same query/options, different implicit perspectives via instance.config
    const sDrafts = getQueryState<{_id: string}[]>(draftsInstance, {query: '*[_type == "movie"]'})
    const sPublished = getQueryState<{_id: string}[]>(publishedInstance, {
      query: '*[_type == "movie"]',
    })

    const unsubDrafts = sDrafts.subscribe()
    const unsubPublished = sPublished.subscribe()

    const draftsResult = await advanceAndAwait(
      firstValueFrom(sDrafts.observable.pipe(filter((i) => i !== undefined))),
    )
    const publishedResult = await advanceAndAwait(
      firstValueFrom(sPublished.observable.pipe(filter((i) => i !== undefined))),
    )

    expect(draftsResult).toEqual([{_id: 'drafts'}])
    expect(publishedResult).toEqual([{_id: 'pub'}])

    unsubDrafts()
    unsubPublished()

    draftsInstance.dispose()
    publishedInstance.dispose()
  })

  it('separates cache entries by explicit perspective in options', async () => {
    vi.mocked(fetch).mockImplementation(((_q, _p, options) => {
      const perspective = (options as {perspective?: unknown})?.perspective
      const result = perspective === 'published' ? [{_id: 'pub'}] : [{_id: 'drafts'}]
      return of({result, syncTags: []}).pipe(delay(0)) as unknown as ReturnType<
        SanityClient['observable']['fetch']
      >
    }) as SanityClient['observable']['fetch'])

    const base = createSanityInstance({projectId: 'test', dataset: 'test'})

    const sDrafts = getQueryState<{_id: string}[]>(base, {
      query: '*[_type == "movie"]',
      perspective: 'drafts',
    })
    const sPublished = getQueryState<{_id: string}[]>(base, {
      query: '*[_type == "movie"]',
      perspective: 'published',
    })

    const unsubDrafts = sDrafts.subscribe()
    const unsubPublished = sPublished.subscribe()

    const draftsResult = await advanceAndAwait(
      firstValueFrom(sDrafts.observable.pipe(filter((i) => i !== undefined))),
    )
    const publishedResult = await advanceAndAwait(
      firstValueFrom(sPublished.observable.pipe(filter((i) => i !== undefined))),
    )

    expect(draftsResult).toEqual([{_id: 'drafts'}])
    expect(publishedResult).toEqual([{_id: 'pub'}])

    unsubDrafts()
    unsubPublished()

    base.dispose()
  })

  it('uses resource from params when passed in query options (listenForNewSubscribersAndFetch)', async () => {
    const query = '*[_type == "movie"]'
    const mediaLibrarySource = {mediaLibraryId: 'ml123'}

    const state = getQueryState(instance, {query, resource: mediaLibrarySource})
    const unsubscribe = state.subscribe()

    await advanceAndAwait(firstValueFrom(state.observable.pipe(filter((i) => i !== undefined))))

    // Verify getClientState was called with the resource from params in listenForNewSubscribersAndFetch
    // This call includes projectId, dataset, and resource
    expect(getClientState).toHaveBeenCalledWith(
      instance,
      expect.objectContaining({
        resource: expect.objectContaining({
          mediaLibraryId: 'ml123',
        }),
      }),
    )

    unsubscribe()
  })

  it('uses resource from store context key when not a dataset resource (listenToLiveClientAndSetLastLiveEventIds)', async () => {
    const query = '*[_type == "movie"]'
    const canvasSource = {canvasId: 'canvas456'}

    const state = getQueryState(instance, {query, resource: canvasSource})
    const unsubscribe = state.subscribe()

    await advanceAndAwait(firstValueFrom(state.observable.pipe(filter((i) => i !== undefined))))

    // Verify getClientState was called with the canvas resource for live events
    // The resource is extracted from the store key and passed when it's not a dataset resource
    // This call only has apiVersion and resource (no projectId/dataset)
    const calls = vi.mocked(getClientState).mock.calls
    const liveClientCall = calls.find(
      ([_instance, options]) =>
        isCanvasResource(options.resource!) && options.resource.canvasId === 'canvas456',
    )
    expect(liveClientCall).toBeDefined()

    unsubscribe()
  })

  describe('existing getQueryState behavior next to getQueryStatus', () => {
    const unavailable = () => new ServerError({statusCode: 503, headers: {}, body: {}})

    it('hides a failing refetch for five retries on the same backoff, then throws at the sixth', async () => {
      vi.setSystemTime(0)
      let failing = false
      const fetchedAt: number[] = []
      vi.mocked(fetch).mockImplementation(() => {
        fetchedAt.push(Date.now())
        return failing
          ? throwError(unavailable)
          : of({result: mockData.movies, syncTags: ['s1:movies'] as SyncTag[], ms: 0})
      })
      const state = getQueryState(instance, {query: '*[_type == "movie"]'})
      const unsubscribe = state.subscribe()
      await vi.advanceTimersByTimeAsync(0)

      failing = true
      liveEvents.next({type: 'message', id: 'e1', tags: ['s1:movies']} as LiveEvent)
      await vi.advanceTimersByTimeAsync(15_499)
      expect(state.getCurrent()).toEqual(mockData.movies)

      await vi.advanceTimersByTimeAsync(1)
      expect(() => state.getCurrent()).toThrow()
      // 500 ms doubling: the first refetch, then retries after 0.5, 1.5, 3.5, 7.5 and 15.5 s
      expect(fetchedAt).toEqual([0, 0, 500, 1500, 3500, 7500, 15_500])

      unsubscribe()
    })

    it('does not refetch or re-emit a query read only through getQueryState on welcome, reconnect or restart', async () => {
      const state = getQueryState(instance, {query: '*[_type == "movie"]'})
      const values: unknown[] = []
      const subscription = state.observable.subscribe((value) => values.push(value))
      await vi.advanceTimersByTimeAsync(0)

      liveEvents.next({type: 'welcome'} as LiveEvent)
      liveEvents.next({type: 'reconnect'} as LiveEvent)
      liveEvents.next({type: 'welcome'} as LiveEvent)
      liveEvents.next({type: 'restart', id: 'r1'} as LiveEvent)
      await vi.runAllTimersAsync()

      expect(fetch).toHaveBeenCalledTimes(1)
      expect(values).toEqual([undefined, mockData.movies])
      subscription.unsubscribe()
    })
  })

  describe('getQueryStatus', () => {
    const query = '*[_type == "movie"]'

    it('reports each failed refetch next to the last result, and never errors', async () => {
      vi.setSystemTime(0)
      let failing = false
      vi.mocked(fetch).mockImplementation(() =>
        failing
          ? throwError(() => new TypeError('Failed to fetch'))
          : of({result: mockData.movies, syncTags: ['s1:movies'] as SyncTag[], ms: 0}),
      )
      const status = getQueryStatus(instance, {query})
      const observableError = vi.fn()
      const subscription = status.observable.subscribe({error: observableError})
      await vi.advanceTimersByTimeAsync(0)
      expect(status.getCurrent()).toMatchObject({
        data: mockData.movies,
        error: undefined,
        retryCount: 0,
        retrying: false,
        throwing: false,
      })

      failing = true
      liveEvents.next({type: 'message', id: 'e1', tags: ['s1:movies']} as LiveEvent)
      expect(status.getCurrent()).toMatchObject({
        data: mockData.movies,
        error: expect.any(TypeError),
        failure: 'transient',
        retryCount: 1,
        retrying: true,
        throwing: false,
        nextRetryAt: 500,
      })

      // The sixth failure is the one getQueryState throws
      await vi.advanceTimersByTimeAsync(15_500)
      expect(status.getCurrent()).toMatchObject({
        data: mockData.movies,
        retryCount: 6,
        retrying: true,
        throwing: true,
      })
      expect(() => getQueryState(instance, {query}).getCurrent()).toThrow('Failed to fetch')

      const seen: unknown[] = []
      const watch = status.observable.subscribe((value) => seen.push(value))
      failing = false
      await vi.advanceTimersByTimeAsync(10_000)
      // Recovery clears the failure in one update, with no state in between
      expect(seen.at(-1)).toMatchObject({error: undefined, retryCount: 0, throwing: false})
      expect(
        seen.filter((value) => (value as {throwing: boolean}).throwing === false),
      ).toHaveLength(1)
      expect(observableError).not.toHaveBeenCalled()

      watch.unsubscribe()
      subscription.unsubscribe()
    })

    it('reports the error getQueryState throws, and keeps a hidden retry after it', async () => {
      vi.mocked(fetch)
        .mockReturnValueOnce(throwError(() => projectUserNotFound()))
        .mockReturnValueOnce(throwError(() => new TypeError('Failed to fetch')))
      const status = getQueryStatus(instance, {query})
      const unsubscribe = status.subscribe()
      await vi.advanceTimersByTimeAsync(0)
      expect(status.getCurrent()).toMatchObject({failure: 'access', throwing: true})
      expect((status.getCurrent().error as Error).message).toMatch(
        /^Your Sanity account isn't a member of project test\./,
      )

      // The access error is cleared for a transient failure that isn't shown yet
      await vi.advanceTimersByTimeAsync(OUT_OF_SYNC_RETRY_BASE_DELAY)
      expect(status.getCurrent()).toMatchObject({
        error: expect.any(TypeError),
        failure: 'transient',
        retryCount: 2,
        retrying: true,
        throwing: false,
      })
      unsubscribe()
    })

    it('returns the same snapshot from getCurrent while the status is unchanged', async () => {
      const status = getQueryStatus(instance, {query})
      const unsubscribe = status.subscribe()
      await vi.advanceTimersByTimeAsync(0)

      expect(status.getCurrent()).toBe(status.getCurrent())
      unsubscribe()
    })

    it('reports the live connection state', async () => {
      const status = getQueryStatus(instance, {query})
      const unsubscribe = status.subscribe()
      await vi.advanceTimersByTimeAsync(0)
      expect(status.getCurrent().live).toBe('connecting')

      liveEvents.next({type: 'welcome'} as LiveEvent)
      expect(status.getCurrent().live).toBe('connected')
      liveEvents.next({type: 'reconnect'} as LiveEvent)
      expect(status.getCurrent().live).toBe('reconnecting')
      liveEvents.error(new DisconnectError('stop'))
      expect(status.getCurrent().live).toBe('unavailable')

      unsubscribe()
    })

    it('reports connecting again when the live connection reopens', async () => {
      const status = getQueryStatus(instance, {query})
      const unsubscribe = status.subscribe()
      await vi.advanceTimersByTimeAsync(0)
      liveEvents.next({type: 'welcome'} as LiveEvent)
      expect(status.getCurrent().live).toBe('connected')

      unsubscribe()
      await vi.advanceTimersByTimeAsync(UPSTREAM_CLOSE_DELAY_MS)
      expect(liveEvents.observed).toBe(false)

      const unsubscribeAgain = status.subscribe()
      await vi.advanceTimersByTimeAsync(0)
      expect(status.getCurrent().live).toBe('connecting')

      // A restart before the reopened connection's welcome refetches nothing
      liveEvents.next({type: 'restart', id: 'r1'} as LiveEvent)
      await vi.runAllTimersAsync()
      expect(vi.mocked(fetch).mock.calls.map(([, , o]) => o?.lastLiveEventId)).not.toContain('r1')
      unsubscribeAgain()
    })

    it('ignores a restart before the welcome of a connection opened for a new client', async () => {
      const client = (await firstValueFrom(
        vi.mocked(getClientState)(instance, {apiVersion: 'x'}).observable,
      )) as SanityClient
      const clients = new BehaviorSubject(client)
      vi.mocked(getClientState).mockReturnValue({
        observable: clients,
      } as unknown as StateSource<SanityClient>)
      const status = getQueryStatus(instance, {query})
      const unsubscribe = status.subscribe()
      await vi.advanceTimersByTimeAsync(0)
      liveEvents.next({type: 'welcome'} as LiveEvent)

      clients.next({...client} as SanityClient)
      expect(status.getCurrent().live).toBe('connecting')
      liveEvents.next({type: 'restart', id: 'r1'} as LiveEvent)
      await vi.runAllTimersAsync()

      expect(vi.mocked(fetch).mock.calls.map(([, , o]) => o?.lastLiveEventId)).not.toContain('r1')
      unsubscribe()
    })

    it('refetches on a restart after the first welcome, and keeps the result meanwhile', async () => {
      const status = getQueryStatus(instance, {query: 'watched'})
      const plain = getQueryState(instance, {query: 'plain'})
      const data: unknown[] = []
      const subscription = status.observable.subscribe((value) => data.push(value.data))
      const unsubscribePlain = plain.subscribe()
      await vi.advanceTimersByTimeAsync(0)
      const fetched = () => vi.mocked(fetch).mock.calls.map(([q, , o]) => [q, o?.lastLiveEventId])

      // A restart on the first connection is ignored: the queries were just fetched
      liveEvents.next({type: 'restart', id: 'r0'} as LiveEvent)
      liveEvents.next({type: 'welcome'} as LiveEvent)
      liveEvents.next({type: 'restart', id: 'r1'} as LiveEvent)
      await vi.advanceTimersByTimeAsync(0)

      expect(fetched()).toEqual([
        ['watched', undefined],
        ['plain', undefined],
        ['watched', 'r1'],
      ])
      expect(data.slice(1).every((value) => value !== undefined)).toBe(true)

      unsubscribePlain()
      subscription.unsubscribe()
    })
  })

  describe('retryQuery', () => {
    const query = '*[_type == "movie"]'

    it('refetches a query whose fetch failed with an error that is not retried', async () => {
      vi.mocked(fetch).mockReturnValueOnce(throwError(() => badRequest('bad query')))
      const status = getQueryStatus(instance, {query})
      const unsubscribe = status.subscribe()
      await vi.runAllTimersAsync()
      expect(status.getCurrent()).toMatchObject({
        failure: 'terminal',
        retrying: false,
        throwing: true,
      })
      expect(fetch).toHaveBeenCalledTimes(1)

      retryQuery(instance, {query})
      await vi.advanceTimersByTimeAsync(0)

      expect(fetch).toHaveBeenCalledTimes(2)
      expect(status.getCurrent()).toMatchObject({
        data: mockData.movies,
        throwing: false,
        retryCount: 0,
      })
      expect(getQueryState(instance, {query}).getCurrent()).toEqual(mockData.movies)
      unsubscribe()
    })

    it('reports retrying until the retried fetch settles', async () => {
      const response = new Subject<{result: unknown; syncTags: SyncTag[]; ms: number}>()
      vi.mocked(fetch)
        .mockReturnValueOnce(throwError(() => badRequest('bad query')))
        .mockReturnValueOnce(response as never)
      const status = getQueryStatus(instance, {query})
      const unsubscribe = status.subscribe()
      await vi.runAllTimersAsync()
      expect(status.getCurrent()).toMatchObject({failure: 'terminal', retrying: false})

      retryQuery(instance, {query})
      await vi.advanceTimersByTimeAsync(0)
      expect(fetch).toHaveBeenCalledTimes(2)
      expect(status.getCurrent()).toMatchObject({failure: undefined, retrying: true})

      response.next({result: mockData.movies, syncTags: [], ms: 0})
      expect(status.getCurrent()).toMatchObject({
        data: mockData.movies,
        error: undefined,
        retrying: false,
        throwing: false,
      })
      unsubscribe()
    })

    it('fetches right away during a backoff and starts the count again', async () => {
      vi.mocked(fetch)
        .mockReturnValueOnce(throwError(() => new TypeError('Failed to fetch')))
        .mockReturnValueOnce(throwError(() => new TypeError('Failed to fetch')))
      const status = getQueryStatus(instance, {query})
      const unsubscribe = status.subscribe()
      await vi.advanceTimersByTimeAsync(500)
      expect(status.getCurrent()).toMatchObject({retryCount: 2, retrying: true})

      retryQuery(instance, {query})
      await vi.advanceTimersByTimeAsync(0)

      expect(fetch).toHaveBeenCalledTimes(3)
      expect(status.getCurrent()).toMatchObject({data: mockData.movies, retryCount: 0})
      // The dropped backoff sends nothing later
      await vi.advanceTimersByTimeAsync(OUT_OF_SYNC_RETRY_MAX_DELAY)
      expect(fetch).toHaveBeenCalledTimes(3)
      unsubscribe()
    })

    it('clears the shown error, so a hidden failure of the new fetch does not keep it', async () => {
      vi.mocked(fetch)
        .mockReturnValueOnce(throwError(() => projectUserNotFound()))
        .mockReturnValueOnce(throwError(() => new TypeError('Failed to fetch')))
      const state = getQueryState(instance, {query})
      const status = getQueryStatus(instance, {query})
      const unsubscribe = status.subscribe()
      await vi.advanceTimersByTimeAsync(0)
      expect(() => state.getCurrent()).toThrow()

      retryQuery(instance, {query})
      await vi.advanceTimersByTimeAsync(0)

      expect(fetch).toHaveBeenCalledTimes(2)
      expect(state.getCurrent()).toBeUndefined()
      expect(status.getCurrent()).toMatchObject({
        failure: 'transient',
        retryCount: 1,
        retrying: true,
        throwing: false,
      })
      unsubscribe()
    })

    it('does nothing for a query with no subscribers', () => {
      retryQuery(instance, {query})
      expect(fetch).not.toHaveBeenCalled()
    })
  })
})
