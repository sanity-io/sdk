import {ClientError, type SanityClient, ServerError} from '@sanity/client'
import {BehaviorSubject, of, throwError} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {getClientState} from '../client/clientStore'
import {OUT_OF_SYNC_RETRY_MAX_DELAY} from '../document/documentConstants'
import {createSanityInstance, type SanityInstance} from '../store/createSanityInstance'
import {type StateSource} from '../store/createStateSourceAction'
import {oauthActor} from './oauthActor'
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

/** How long lookups wait before their batch is sent. Matches the fetcher. */
const BATCH_DELAY_MS = 50

const MCP = 'urn:io.sanity:oauth-client:oc-fefad2f88476'
const GONE = 'urn:io.sanity:oauth-client:oc-000000000001'
const MISSING = 'urn:io.sanity:oauth-client:oc-000000000002'

function actor(id: string, displayName = `Client ${id}`): OAuthActor {
  return {id, type: 'oauth-client', displayName, imageUrl: null, verified: true}
}

describe('oauthActor', () => {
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
    const ids = [MCP, GONE, MISSING]
    request.mockImplementation(({body}: {body: {ids: string[]}}) =>
      of({data: body.ids.map((id) => actor(id)), omitted: []}),
    )

    const lookups = ids.map((id) => oauthActor.resolveState(instance, id))
    await vi.advanceTimersByTimeAsync(BATCH_DELAY_MS)

    expect(await Promise.all(lookups)).toEqual(ids.map((id) => actor(id)))
    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith({
      method: 'POST',
      url: '/auth/oauth/clients/batch',
      body: {ids},
      tag: 'oauth.clients.get',
    })
  })

  it('pins the lookup to the dated API version and the global scope', async () => {
    request.mockReturnValue(of({data: [actor(MCP)], omitted: []}))

    const lookup = oauthActor.resolveState(instance, MCP)
    await vi.advanceTimersByTimeAsync(BATCH_DELAY_MS)
    await lookup

    expect(getClientState).toHaveBeenCalledWith(instance, {
      apiVersion: 'v2026-11-25',
      scope: 'global',
    })
  })

  it('reads a batch response: null for a missing or deleted client, and an error for an invalid id', async () => {
    const invalid = 'not-a-urn'
    request.mockReturnValue(
      of({
        data: [
          {
            id: MCP,
            type: 'oauth-client',
            displayName: 'Sanity MCP Server',
            verified: true,
          },
        ],
        omitted: [
          {id: GONE, reason: 'gone'},
          {id: MISSING, reason: 'not_found'},
          {id: invalid, reason: 'invalid'},
          {id: 'urn:io.sanity:user:user-1', reason: 'unsupported'},
        ],
      }),
    )

    const lookups = Promise.all([
      oauthActor.resolveState(instance, MCP),
      oauthActor.resolveState(instance, GONE),
      oauthActor.resolveState(instance, MISSING),
      oauthActor.resolveState(instance, invalid).catch((error) => error),
      oauthActor.resolveState(instance, 'urn:io.sanity:user:user-1').catch((error) => error),
    ])
    await vi.advanceTimersByTimeAsync(BATCH_DELAY_MS)

    const [present, gone, missing, refused, unsupported] = await lookups
    expect(present).toEqual({
      id: MCP,
      type: 'oauth-client',
      displayName: 'Sanity MCP Server',
      imageUrl: null,
      verified: true,
    })
    expect(gone).toBeNull()
    expect(missing).toBeNull()
    expect(refused).toEqual(expect.any(Error))
    expect(unsupported).toEqual(expect.any(Error))
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('asks for a client once when a refetch queues it twice', async () => {
    request.mockImplementation(({body}: {body: {ids: string[]}}) =>
      of({data: body.ids.map((id) => actor(id)), omitted: []}),
    )

    const first = oauthActor.refetch(instance, MCP)
    void oauthActor.refetch(instance, MCP)
    await vi.advanceTimersByTimeAsync(BATCH_DELAY_MS)

    expect(await first).toEqual(actor(MCP))
    expect(request.mock.calls[0][0].body.ids).toEqual([MCP])
  })

  it('splits more lookups than one request carries', async () => {
    request.mockImplementation(({body}: {body: {ids: string[]}}) =>
      of({data: body.ids.map((id) => actor(id)), omitted: []}),
    )
    const ids = Array.from({length: 101}, (_, index) => `urn:io.sanity:oauth-client:oc-${index}`)

    const lookups = ids.map((id) => oauthActor.resolveState(instance, id))
    await vi.advanceTimersByTimeAsync(BATCH_DELAY_MS)
    await Promise.all(lookups)

    expect(request).toHaveBeenCalledTimes(2)
    expect(request.mock.calls[0][0].body.ids).toHaveLength(100)
    expect(request.mock.calls[1][0].body.ids).toEqual([ids[100]])
  })

  it('fails a lookup the API refuses', async () => {
    const refusal = new ClientError({statusCode: 400, headers: {}, body: {}})
    request.mockReturnValue(throwError(() => refusal))

    const lookup = oauthActor.resolveState(instance, MCP).catch((error) => error)
    await vi.advanceTimersByTimeAsync(BATCH_DELAY_MS)

    expect(await lookup).toBe(refusal)
  })

  it('fails an actor the response does not mention', async () => {
    request.mockReturnValue(of({data: [actor(GONE)], omitted: []}))

    const lookup = oauthActor.resolveState(instance, MCP).catch((error) => error)
    await vi.advanceTimersByTimeAsync(BATCH_DELAY_MS)

    expect(await lookup).toEqual(expect.any(Error))
  })

  it('fails when the response has no list of actors', async () => {
    request.mockReturnValue(of({}))

    const lookup = oauthActor.resolveState(instance, MCP).catch((error) => error)
    await vi.advanceTimersByTimeAsync(BATCH_DELAY_MS)

    expect(await lookup).toEqual(expect.any(Error))
  })

  it('retries a lookup the server fails', async () => {
    request
      .mockReturnValueOnce(
        throwError(() => new ServerError({statusCode: 500, headers: {}, body: {}})),
      )
      .mockReturnValue(of({data: [actor(MCP)], omitted: []}))

    // A subscriber keeps the retry alive. With none, the fetcher stops an
    // unwatched retry and the lookup never recovers.
    const source = oauthActor.getState(instance, MCP)
    const unsubscribe = source.subscribe(() => {})
    await vi.advanceTimersByTimeAsync(BATCH_DELAY_MS)
    expect(request).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(OUT_OF_SYNC_RETRY_MAX_DELAY)
    // The retry opens a batch of its own, so that window has to pass too.
    await vi.advanceTimersByTimeAsync(BATCH_DELAY_MS)

    expect(source.getCurrent()).toMatchObject({
      status: 'success',
      data: actor(MCP),
    })
    expect(request).toHaveBeenCalledTimes(2)
    unsubscribe()
  })

  it('fails every lookup in a batch that fails for good', async () => {
    const failure = new Error('batch failed')
    request.mockReturnValue(throwError(() => failure))

    const first = oauthActor.resolveState(instance, MCP).catch((error) => error)
    const second = oauthActor.resolveState(instance, GONE).catch((error) => error)
    await vi.advanceTimersByTimeAsync(BATCH_DELAY_MS)

    expect(await first).toBe(failure)
    expect(await second).toBe(failure)
  })

  it('keeps a client it has looked up in the cache', async () => {
    request.mockReturnValue(of({data: [actor(MCP)], omitted: []}))

    // A subscriber keeps the entry alive; without one it is collected once its
    // gc time passes, and the next read fetches again.
    const unsubscribe = oauthActor.getState(instance, MCP).subscribe(() => {})
    await vi.advanceTimersByTimeAsync(BATCH_DELAY_MS)

    expect(oauthActor.getState(instance, MCP).getCurrent()).toMatchObject({
      status: 'success',
      data: actor(MCP),
    })
    expect(request).toHaveBeenCalledTimes(1)
    unsubscribe()
  })

  it('reuses an actor another SDK instance already looked up', async () => {
    const other = createSanityInstance({projectId: 'p', dataset: 'd'})
    request.mockReturnValue(of({data: [actor(MCP)], omitted: []}))

    const unsubscribe = oauthActor.getState(instance, MCP).subscribe(() => {})
    await vi.advanceTimersByTimeAsync(BATCH_DELAY_MS)

    expect(await oauthActor.resolveState(other, MCP)).toEqual(actor(MCP))
    expect(request).toHaveBeenCalledTimes(1)
    unsubscribe()
    other.dispose()
  })
})
