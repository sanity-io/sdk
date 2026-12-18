import {
  ConnectionFailedError,
  CorsOriginError,
  DisconnectError,
  type LiveEvent,
  type LiveEventMessage,
  type SanityClient,
} from '@sanity/client'
import {of, Subject} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {setAuthToken} from '../auth/authStore'
import {createSanityInstance, type SanityInstance} from '../store/createSanityInstance'
import {type StateSource} from '../store/createStateSourceAction'
import {getClientState} from './clientStore'
import {LIVE_EVENTS_RETRY_DELAY, observeLiveEvents} from './liveEvents'

vi.mock('./clientStore', () => ({getClientState: vi.fn()}))

describe('observeLiveEvents', () => {
  let instance: SanityInstance
  let liveEventSubjects: Subject<LiveEvent>[]
  let events: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.clearAllMocks()
    instance = createSanityInstance({projectId: 'test', dataset: 'test'})

    liveEventSubjects = []
    events = vi.fn().mockImplementation(() => {
      const subject = new Subject<LiveEvent>()
      liveEventSubjects.push(subject)
      return subject
    })

    vi.mocked(getClientState).mockReturnValue({
      // an OAuth app's client, which follows the token through `auth`
      observable: of({
        config: vi.fn().mockReturnValue({auth: of(Promise.resolve(undefined))}),
        live: {events},
      } as unknown as SanityClient),
    } as StateSource<SanityClient>)
  })

  afterEach(() => {
    instance.dispose()
  })

  it('emits only message events', () => {
    const messages: LiveEventMessage[] = []
    const subscription = observeLiveEvents(instance, {onCorsError: vi.fn()}).subscribe((message) =>
      messages.push(message),
    )

    liveEventSubjects[0].next({type: 'welcome'} as LiveEvent)
    liveEventSubjects[0].next({type: 'message', id: 'e1', tags: ['s1:a']} as LiveEvent)

    expect(messages).toEqual([{type: 'message', id: 'e1', tags: ['s1:a']}])
    subscription.unsubscribe()
  })

  it('connects once per client outside OAuth apps, with drafts when the client has a token', () => {
    const clients = new Subject<SanityClient>()
    vi.mocked(getClientState).mockReturnValue({
      observable: clients,
    } as unknown as StateSource<SanityClient>)
    const subscription = observeLiveEvents(instance, {onCorsError: vi.fn()}).subscribe()

    // the client store rebuilds its clients before anything else hears of the token
    clients.next({config: () => ({token: 'token-1'}), live: {events}} as unknown as SanityClient)
    setAuthToken(instance, 'token-1')

    expect(events).toHaveBeenCalledTimes(1)
    expect(events).toHaveBeenLastCalledWith(expect.objectContaining({includeDrafts: true}))
    subscription.unsubscribe()
  })

  it('reconnects to include drafts when a token appears, but not when it is refreshed', () => {
    const subscription = observeLiveEvents(instance, {onCorsError: vi.fn()}).subscribe()
    expect(events).toHaveBeenLastCalledWith(expect.objectContaining({includeDrafts: false}))

    setAuthToken(instance, 'token-1')
    expect(events).toHaveBeenLastCalledWith(expect.objectContaining({includeDrafts: true}))

    setAuthToken(instance, 'token-2')
    expect(events).toHaveBeenCalledTimes(2)
    subscription.unsubscribe()
  })

  it('reports CORS errors through onCorsError without erroring', () => {
    const onCorsError = vi.fn()
    const error = vi.fn()
    observeLiveEvents(instance, {onCorsError}).subscribe({error})

    const corsError = new CorsOriginError({projectId: 'test'})
    liveEventSubjects[0].error(corsError)

    expect(onCorsError).toHaveBeenCalledWith(corsError)
    expect(error).not.toHaveBeenCalled()
  })

  it('stops without retrying on DisconnectError', async () => {
    vi.useFakeTimers()
    try {
      const error = vi.fn()
      observeLiveEvents(instance, {onCorsError: vi.fn()}).subscribe({error})

      liveEventSubjects[0].error(new DisconnectError('Server disconnected client'))
      await vi.advanceTimersByTimeAsync(LIVE_EVENTS_RETRY_DELAY * 5)

      expect(error).not.toHaveBeenCalled()
      expect(events).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops without retrying on a 4xx connection rejection', async () => {
    vi.useFakeTimers()
    try {
      const error = vi.fn()
      observeLiveEvents(instance, {onCorsError: vi.fn()}).subscribe({error})

      // The server rejected the connection with a 401 (e.g. expired token) —
      // it will keep rejecting, so retrying would reconnect once per second
      // forever
      liveEventSubjects[0].error(
        new ConnectionFailedError('EventSource connection failed', {status: 401}),
      )
      await vi.advanceTimersByTimeAsync(LIVE_EVENTS_RETRY_DELAY * 5)

      expect(error).not.toHaveBeenCalled()
      expect(events).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('reconnects after a 4xx rejection once the credential changes', () => {
    setAuthToken(instance, 'expired-token')
    const error = vi.fn()
    const subscription = observeLiveEvents(instance, {onCorsError: vi.fn()}).subscribe({error})
    liveEventSubjects[0].error(
      new ConnectionFailedError('EventSource connection failed', {status: 401}),
    )
    expect(events).toHaveBeenCalledTimes(1)

    setAuthToken(instance, 'renewed-token')

    expect(events).toHaveBeenCalledTimes(2)
    expect(events).toHaveBeenLastCalledWith(expect.objectContaining({includeDrafts: true}))
    expect(error).not.toHaveBeenCalled()
    subscription.unsubscribe()
  })

  it('reconnects at once after a 4xx rejection when the credential changed while connected', () => {
    setAuthToken(instance, 'token-1')
    const subscription = observeLiveEvents(instance, {onCorsError: vi.fn()}).subscribe()
    setAuthToken(instance, 'token-2')
    expect(events).toHaveBeenCalledTimes(1)

    liveEventSubjects[0].error(
      new ConnectionFailedError('EventSource connection failed', {status: 401}),
    )

    expect(events).toHaveBeenCalledTimes(2)
    subscription.unsubscribe()
  })

  it('retries a connection failure without a status (transient network failure)', async () => {
    vi.useFakeTimers()
    try {
      const error = vi.fn()
      const subscription = observeLiveEvents(instance, {onCorsError: vi.fn()}).subscribe({error})

      // No status means the failure could be transient (native EventSource
      // exposes no status) — reconnecting is correct here
      liveEventSubjects[0].error(new ConnectionFailedError('EventSource connection failed'))
      await vi.advanceTimersByTimeAsync(LIVE_EVENTS_RETRY_DELAY)

      expect(events).toHaveBeenCalledTimes(2)
      expect(error).not.toHaveBeenCalled()
      subscription.unsubscribe()
    } finally {
      vi.useRealTimers()
    }
  })

  it('retries the connection after server-initiated errors', async () => {
    vi.useFakeTimers()
    try {
      const error = vi.fn()
      const subscription = observeLiveEvents(instance, {onCorsError: vi.fn()}).subscribe({error})
      expect(events).toHaveBeenCalledTimes(1)

      liveEventSubjects[0].error(new Error('ChannelError'))
      await vi.advanceTimersByTimeAsync(LIVE_EVENTS_RETRY_DELAY)

      expect(events).toHaveBeenCalledTimes(2)
      expect(error).not.toHaveBeenCalled()
      subscription.unsubscribe()
    } finally {
      vi.useRealTimers()
    }
  })

  it('reports the connection state from welcome, reconnect, restart and goaway events', () => {
    const states: string[] = []
    const subscription = observeLiveEvents(instance, {
      onCorsError: vi.fn(),
      onConnectionState: (state) => states.push(state),
    }).subscribe()

    for (const event of [
      {type: 'welcome'},
      {type: 'message', id: 'e1', tags: []},
      {type: 'reconnect'},
      {type: 'restart', id: 'e2'},
      {type: 'goaway', id: 'e3', reason: 'capacity'},
    ]) {
      liveEventSubjects[0].next(event as LiveEvent)
    }

    expect(states).toEqual(['connecting', 'connected', 'reconnecting', 'connected', 'unavailable'])
    subscription.unsubscribe()
  })

  it('reports a retried error as reconnecting and a final one as unavailable', async () => {
    vi.useFakeTimers()
    const states: string[] = []
    const subscription = observeLiveEvents(instance, {
      onCorsError: vi.fn(),
      onConnectionState: (state) => states.push(state),
    }).subscribe()

    liveEventSubjects[0].error(new ConnectionFailedError('dropped'))
    expect(states).toEqual(['connecting', 'reconnecting'])
    await vi.advanceTimersByTimeAsync(LIVE_EVENTS_RETRY_DELAY)
    liveEventSubjects[1].error(new DisconnectError('stop'))
    expect(states).toEqual(['connecting', 'reconnecting', 'unavailable'])

    subscription.unsubscribe()
    vi.useRealTimers()
  })

  it('reports connecting again for each new connection', () => {
    const states: string[] = []
    const subscription = observeLiveEvents(instance, {
      onCorsError: vi.fn(),
      onConnectionState: (state) => states.push(state),
    }).subscribe()
    liveEventSubjects[0].next({type: 'welcome'} as LiveEvent)

    setAuthToken(instance, 'token-1')
    expect(states).toEqual(['connecting', 'connected', 'connecting'])
    subscription.unsubscribe()
  })

  it('reports a restart with its ID before the connection state', () => {
    const calls: string[] = []
    const subscription = observeLiveEvents(instance, {
      onCorsError: vi.fn(),
      onConnectionState: (state) => calls.push(state),
      onRestart: (id) => calls.push(`restart ${id}`),
    }).subscribe()

    liveEventSubjects[0].next({type: 'restart', id: 'e1'} as LiveEvent)

    expect(calls).toEqual(['connecting', 'restart e1', 'connected'])
    subscription.unsubscribe()
  })
})
