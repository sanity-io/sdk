import {ClientError, type SanityClient, ServerError} from '@sanity/client'
import {BehaviorSubject, of, throwError} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {getClientState} from '../client/clientStore'
import {OUT_OF_SYNC_RETRY_MAX_DELAY} from '../document/documentConstants'
import {createSanityInstance, type SanityInstance} from '../store/createSanityInstance'
import {type StateSource} from '../store/createStateSourceAction'
import {MAX_OAUTH_ACTORS_PER_REQUEST} from './constants'
import {oauthActors} from './oauthActors'
import {type OAuthActor} from './types'

vi.mock('../client/clientStore')

vi.mock('../auth/authStore', async (importOriginal) => {
  const original = await importOriginal<typeof import('../auth/authStore')>()
  return {
    ...original,
    getClientAuthState: vi.fn(() => {
      const credentials = new BehaviorSubject<unknown>(undefined)
      return {getCurrent: () => credentials.value, observable: credentials}
    }),
  }
})

function oauthActor(id: string): OAuthActor {
  return {id, type: 'client', displayName: `Client ${id}`, imageUrl: null, verified: true}
}

describe('oauthActors', () => {
  let instance: SanityInstance
  let request: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.useFakeTimers()
    instance = createSanityInstance({projectId: 'p', dataset: 'd'})
    request = vi.fn()
    const mockClient = {
      observable: {request} as unknown as SanityClient['observable'],
    } as SanityClient
    vi.mocked(getClientState).mockReturnValue({
      observable: of(mockClient),
    } as StateSource<SanityClient>)
  })

  afterEach(() => {
    instance.dispose()
    vi.useRealTimers()
  })

  it('sends lookups from the same tick as one batch request', async () => {
    request.mockImplementation(({body}: {body: {ids: string[]}}) =>
      of({data: body.ids.map(oauthActor)}),
    )

    const lookups = ['client-1', 'client-2', 'client-3'].map((id) =>
      oauthActors.resolveState(instance, id),
    )
    await vi.advanceTimersByTimeAsync(0)

    expect(await Promise.all(lookups)).toEqual([
      oauthActor('client-1'),
      oauthActor('client-2'),
      oauthActor('client-3'),
    ])
    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith({
      method: 'POST',
      url: '/auth/oauth/clients/batch',
      body: {ids: ['client-1', 'client-2', 'client-3']},
      tag: 'oauth.clients.get',
    })
  })

  it('pins the lookup to the dated API version and the global scope', async () => {
    request.mockReturnValue(of({data: []}))

    const lookup = oauthActors.resolveState(instance, 'client-1')
    await vi.advanceTimersByTimeAsync(0)
    await lookup

    expect(getClientState).toHaveBeenCalledWith(instance, {
      apiVersion: 'v2026-11-25',
      scope: 'global',
    })
  })

  it('resolves a client the response leaves out to null', async () => {
    request.mockReturnValue(of({data: [oauthActor('client-1')]}))

    const lookups = Promise.all([
      oauthActors.resolveState(instance, 'client-1'),
      oauthActors.resolveState(instance, 'client-gone'),
    ])
    await vi.advanceTimersByTimeAsync(0)

    expect(await lookups).toEqual([oauthActor('client-1'), null])
  })

  it('asks for a client once when a refetch queues it twice', async () => {
    request.mockImplementation(({body}: {body: {ids: string[]}}) =>
      of({data: body.ids.map(oauthActor)}),
    )

    const first = oauthActors.refetch(instance, 'client-1')
    void oauthActors.refetch(instance, 'client-1')
    await vi.advanceTimersByTimeAsync(0)

    expect(await first).toEqual(oauthActor('client-1'))
    expect(request.mock.calls[0][0].body.ids).toEqual(['client-1'])
  })

  it('splits more lookups than one request carries', async () => {
    request.mockImplementation(({body}: {body: {ids: string[]}}) =>
      of({data: body.ids.map(oauthActor)}),
    )
    const ids = Array.from(
      {length: MAX_OAUTH_ACTORS_PER_REQUEST + 1},
      (_, index) => `client-${index}`,
    )

    const lookups = ids.map((id) => oauthActors.resolveState(instance, id))
    await vi.advanceTimersByTimeAsync(0)
    await Promise.all(lookups)

    expect(request).toHaveBeenCalledTimes(2)
    expect(request.mock.calls[0][0].body.ids).toHaveLength(MAX_OAUTH_ACTORS_PER_REQUEST)
    expect(request.mock.calls[1][0].body.ids).toEqual([ids[MAX_OAUTH_ACTORS_PER_REQUEST]])
  })

  it('fails a lookup the API refuses', async () => {
    const refusal = new ClientError({statusCode: 400, headers: {}, body: {}})
    request.mockReturnValue(throwError(() => refusal))

    const lookup = oauthActors.resolveState(instance, 'client-1').catch((error) => error)
    await vi.advanceTimersByTimeAsync(0)

    expect(await lookup).toBe(refusal)
  })

  it('fails when the response names none of the requested actors', async () => {
    request.mockReturnValue(of({data: [oauthActor('other-client')]}))

    const lookup = oauthActors.resolveState(instance, 'client-1').catch((error) => error)
    await vi.advanceTimersByTimeAsync(0)

    expect(await lookup).toEqual(expect.any(Error))
  })

  it('fails when the response has no list of actors', async () => {
    request.mockReturnValue(of({}))

    const lookup = oauthActors.resolveState(instance, 'client-1').catch((error) => error)
    await vi.advanceTimersByTimeAsync(0)

    expect(await lookup).toEqual(expect.any(Error))
  })

  it('retries a lookup the server fails', async () => {
    request
      .mockReturnValueOnce(
        throwError(() => new ServerError({statusCode: 500, headers: {}, body: {}})),
      )
      .mockReturnValue(of({data: [oauthActor('client-1')]}))

    // A subscriber keeps the retry alive. With none, the fetcher stops an
    // unwatched retry and the lookup never recovers.
    const source = oauthActors.getState(instance, 'client-1')
    const unsubscribe = source.subscribe(() => {})
    await vi.advanceTimersByTimeAsync(0)
    expect(request).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(OUT_OF_SYNC_RETRY_MAX_DELAY)
    // The retry queues its batch on a timer of its own, so that one has to fire too.
    await vi.advanceTimersByTimeAsync(0)

    expect(source.getCurrent()).toMatchObject({
      status: 'success',
      data: oauthActor('client-1'),
    })
    expect(request).toHaveBeenCalledTimes(2)
    unsubscribe()
  })

  it('fails every lookup in a batch that fails for good', async () => {
    const failure = new Error('batch failed')
    request.mockReturnValue(throwError(() => failure))

    const first = oauthActors.resolveState(instance, 'client-1').catch((error) => error)
    const second = oauthActors.resolveState(instance, 'client-2').catch((error) => error)
    await vi.advanceTimersByTimeAsync(0)

    expect(await first).toBe(failure)
    expect(await second).toBe(failure)
  })

  it('keeps a client it has looked up in the cache', async () => {
    request.mockReturnValue(of({data: [oauthActor('client-1')]}))

    // A subscriber keeps the entry alive; without one it is collected once its
    // gc time passes, and the next read fetches again.
    const unsubscribe = oauthActors.getState(instance, 'client-1').subscribe(() => {})
    await vi.advanceTimersByTimeAsync(0)

    expect(oauthActors.getState(instance, 'client-1').getCurrent()).toMatchObject({
      status: 'success',
      data: oauthActor('client-1'),
    })
    expect(request).toHaveBeenCalledTimes(1)
    unsubscribe()
  })

  it('does not reuse a lookup made for another SDK instance', async () => {
    const other = createSanityInstance({projectId: 'p', dataset: 'd'})
    request
      .mockReturnValueOnce(of({data: []}))
      .mockReturnValueOnce(of({data: [oauthActor('client-1')]}))

    const unsubscribe = oauthActors.getState(instance, 'client-1').subscribe(() => {})
    await vi.advanceTimersByTimeAsync(0)
    const lookup = oauthActors.resolveState(other, 'client-1')
    await vi.advanceTimersByTimeAsync(0)

    expect(oauthActors.getState(instance, 'client-1').getCurrent()).toMatchObject({data: null})
    expect(await lookup).toEqual(oauthActor('client-1'))
    expect(request).toHaveBeenCalledTimes(2)
    unsubscribe()
    other.dispose()
  })
})
