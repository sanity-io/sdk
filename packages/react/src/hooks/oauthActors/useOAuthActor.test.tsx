import {type OAuthActor, oauthActor, type StateSource} from '@sanity/sdk'
import {type FetcherSnapshot} from '@sanity/sdk/_internal'
import {type Observable} from 'rxjs'
import {beforeEach, describe, expect, it, vi} from 'vitest'

import {renderHook} from '../../../test/test-utils'
import {useOAuthActor} from './useOAuthActor'

vi.mock('@sanity/sdk', async (importOriginal) => {
  const original = await importOriginal<typeof import('@sanity/sdk')>()
  return {...original, oauthActor: {getState: vi.fn(), resolveState: vi.fn()}}
})

const CLIENT: OAuthActor = {
  id: 'urn:io.sanity:oauth-client:oc-fefad2f88476',
  type: 'oauth-client',
  displayName: 'Sanity MCP Server',
  imageUrl: null,
  verified: true,
}

const stateSource = (
  current: OAuthActor | null,
): StateSource<FetcherSnapshot<OAuthActor | null>> => {
  // Cache the snapshot: useSyncExternalStore requires a referentially stable current value.
  const snapshot = {
    status: 'success',
    data: current,
    error: undefined,
    isFetching: false,
    dataUpdatedAt: 1,
  } as const
  return {
    getCurrent: vi.fn(() => snapshot),
    subscribe: vi.fn(() => () => {}),
    get observable(): Observable<unknown> {
      throw new Error('Not implemented')
    },
  } as unknown as StateSource<FetcherSnapshot<OAuthActor | null>>
}

describe('useOAuthActor', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns the client it is asked for', () => {
    vi.mocked(oauthActor.getState).mockReturnValue(stateSource(CLIENT))

    const {result} = renderHook(() => useOAuthActor('urn:io.sanity:oauth-client:oc-fefad2f88476'))

    expect(oauthActor.getState).toHaveBeenCalledWith(
      expect.anything(),
      'urn:io.sanity:oauth-client:oc-fefad2f88476',
    )
    expect(result.current.data).toEqual(CLIENT)
  })

  it('returns null for a client that cannot be resolved', () => {
    vi.mocked(oauthActor.getState).mockReturnValue(stateSource(null))

    const {result} = renderHook(() => useOAuthActor('urn:io.sanity:oauth-client:oc-000000000001'))

    expect(result.current.data).toBeNull()
  })
})
