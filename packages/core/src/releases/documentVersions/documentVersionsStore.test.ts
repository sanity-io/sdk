import {ClientError, type SanityClient} from '@sanity/client'
import {NEVER, of, throwError} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest'

import {getClientState} from '../../client/clientStore'
import {createSanityInstance, type SanityInstance} from '../../store/createSanityInstance'
import {type StateSource} from '../../store/createStateSourceAction'
import {getDocumentVersionsState} from './getDocumentVersionsState'

// The real query store runs here, so a failed query keeps its error the way it does in an app.
// Only the client is replaced.
vi.mock('../../client/clientStore', () => ({getClientState: vi.fn()}))

describe('documentVersionsStore with the query store', () => {
  let instance: SanityInstance
  let fetch: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.useFakeTimers()
    fetch = vi.fn()
    vi.mocked(getClientState).mockReturnValue({
      observable: of({
        config: () => ({token: 'token'}),
        live: {events: () => NEVER},
        observable: {fetch},
      } as unknown as SanityClient),
    } as StateSource<SanityClient>)
    instance = createSanityInstance({projectId: 'p', dataset: 'd'})
  })

  afterEach(() => {
    instance.dispose()
    vi.useRealTimers()
  })

  it('fetches again for a subscriber that comes after the failed document left the batch', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => consoleError.mockRestore())
    const badRequest = new ClientError({
      statusCode: 400,
      headers: {},
      body: {error: 'Bad Request', message: 'failed'},
    })
    fetch
      .mockReturnValueOnce(throwError(() => badRequest))
      .mockReturnValue(of({result: [[{_id: 'a', _updatedAt: '1'}]], syncTags: []}))
    const a = getDocumentVersionsState(instance, {documentId: 'a', documentType: 'book'})
    const errors: unknown[] = []

    // The error ends the subscription, the way it unmounts a component into an error boundary
    a.observable.subscribe({error: (error: unknown) => errors.push(error)})
    await vi.advanceTimersByTimeAsync(50)
    expect(errors).toHaveLength(1)
    expect(() => a.getCurrent()).toThrow('failed')

    // Within the delay the error stays and nothing is fetched, as with getQueryState
    await vi.advanceTimersByTimeAsync(500)
    expect(() => a.getCurrent()).toThrow('failed')

    await vi.advanceTimersByTimeAsync(500)
    expect(a.getCurrent()).toBeUndefined()

    a.subscribe(() => {})
    await vi.advanceTimersByTimeAsync(50)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(a.getCurrent()).toEqual({published: {_id: 'a', _updatedAt: '1'}, versions: []})
  })
})
