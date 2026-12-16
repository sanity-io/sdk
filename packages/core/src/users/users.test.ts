import {ClientError, type SanityClient, ServerError} from '@sanity/client'
import {of, Subject, throwError} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest'

import {setAuthToken} from '../auth/authStore'
import {getClientState} from '../client/clientStore'
import {uninstallTestMessageBus} from '../dashboard/messageBus/__fixtures__/uninstallTestMessageBus'
import {installMessageBus} from '../dashboard/messageBus/bus'
import {createSanityInstance, type SanityInstance} from '../store/createSanityInstance'
import {type StateSource} from '../store/createStateSourceAction'
import {type SanityUser} from './types'
import {users} from './users'
import {
  DISALLOWED_USER_ID_TTL_MS,
  MAX_CONCURRENT_USER_ID_CHUNKS,
  MAX_RESOLVED_USER_CACHE_ENTRIES,
  RESOLVED_USER_CACHE_TTL_MS,
} from './usersConstants'

vi.mock('../client/clientStore')

const sanityUser = (id: string): SanityUser => ({
  sanityUserId: id,
  profile: {
    id: `profile-${id}`,
    displayName: `User ${id}`,
    email: `${id}@example.com`,
    provider: 'google',
    createdAt: '2023-01-01T00:00:00Z',
  },
  memberships: [],
})

describe('users', () => {
  let instance: SanityInstance
  const request = vi.fn()

  beforeEach(() => {
    instance = createSanityInstance({projectId: 'test', dataset: 'test'})
    request.mockReset()
    vi.mocked(getClientState).mockReturnValue({
      observable: of({observable: {request}} as unknown as SanityClient),
    } as StateSource<SanityClient>)
  })

  afterEach(() => instance.dispose())

  it("reads the first page of a project's users, a batch at a time", async () => {
    request.mockReturnValue(of({data: [sanityUser('u1')], totalCount: 2, nextCursor: 'c1'}))

    const pages = await users.resolveState(instance, {projectId: 'project1', batchSize: 1})

    expect(pages).toEqual([{data: [sanityUser('u1')], totalCount: 2, nextCursor: 'c1'}])
    expect(request).toHaveBeenCalledExactlyOnceWith({
      method: 'GET',
      url: 'access/project/project1/users',
      tag: 'users.list',
      query: {limit: '1'},
    })
  })

  it('reads the next page with the cursor the one before returned', async () => {
    request
      .mockReturnValueOnce(of({data: [sanityUser('u1')], totalCount: 2, nextCursor: 'c1'}))
      .mockReturnValueOnce(of({data: [sanityUser('u2')], totalCount: 2, nextCursor: null}))
    await users.resolveState(instance, {projectId: 'project1', batchSize: 1})

    const pages = await users.loadMore(instance, {projectId: 'project1', batchSize: 1})

    expect(pages.flatMap(({data}) => data)).toEqual([sanityUser('u1'), sanityUser('u2')])
    expect(request).toHaveBeenLastCalledWith({
      method: 'GET',
      url: 'access/project/project1/users',
      tag: 'users.list',
      query: {nextCursor: 'c1', limit: '1'},
    })
  })

  it("reads the users of the instance's project when none is given", async () => {
    request.mockReturnValue(of({data: [], totalCount: 0, nextCursor: null}))

    await users.resolveState(instance)

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({url: 'access/project/test/users', query: {limit: '100'}}),
    )
  })

  it("reads an organization's users when only its ID is given, not the instance's project", async () => {
    request.mockReturnValue(of({data: [], totalCount: 0, nextCursor: null}))

    await users.resolveState(instance, {organizationId: 'org1'})

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({url: 'access/organization/org1/users'}),
    )
  })

  it('reads an organization list against the organization the app names', async () => {
    instance.dispose()
    instance = createSanityInstance({organizationId: 'org-configured'})
    request.mockReturnValue(of({data: [], totalCount: 0, nextCursor: null}))

    await users.resolveState(instance, {resourceType: 'organization'})

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({url: 'access/organization/org-configured/users'}),
    )
  })

  it('scopes organization users to the current organization on the message bus', async () => {
    vi.stubGlobal('__SANITY_APP_ID__', 'app')
    const host = installMessageBus({appId: 'dashboard'})
    onTestFinished(() => {
      uninstallTestMessageBus()
      vi.unstubAllGlobals()
    })
    request.mockReturnValue(of({data: [], totalCount: 0, nextCursor: null}))
    host.connections.subscribe((client) =>
      client.emit('organizations.current', {id: 'oSyH1iET5', name: 'Fernway', slug: 'fernway'}),
    )

    await users.resolveState(instance, {resourceType: 'organization'})

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({url: 'access/organization/oSyH1iET5/users'}),
    )
  })

  it('reports a missing project ID right away', () => {
    instance.dispose()
    instance = createSanityInstance({})

    expect(() => users.getState(instance, {resourceType: 'project'}).getCurrent()).toThrow(
      'Project ID required for this API.',
    )
    expect(request).not.toHaveBeenCalled()
  })
})

describe('users with a userId', () => {
  let instance: SanityInstance
  const request = vi.fn()

  beforeEach(() => {
    instance = createSanityInstance({projectId: 'test', dataset: 'test'})
    request.mockReset()
    vi.mocked(getClientState).mockReturnValue({
      observable: of({observable: {request}} as unknown as SanityClient),
    } as StateSource<SanityClient>)
  })

  afterEach(() => instance.dispose())

  it("reads a project user from the project's API, as the only user in the list", async () => {
    request.mockReturnValue(
      of({
        id: 'p12345',
        sanityUserId: 'p12345',
        displayName: 'Project User',
        createdAt: '2023-01-01T00:00:00Z',
        updatedAt: '2023-01-01T00:00:00Z',
        isCurrentUser: false,
        projectId: 'project1',
        familyName: null,
        givenName: null,
        middleName: null,
        imageUrl: null,
        email: 'project@example.com',
        provider: 'google',
      }),
    )

    const pages = await users.resolveState(instance, {userId: 'p12345', projectId: 'project1'})

    expect(getClientState).toHaveBeenCalledWith(
      instance,
      expect.objectContaining({projectId: 'project1'}),
    )
    expect(request).toHaveBeenCalledWith({method: 'GET', url: '/users/p12345', tag: 'users.get'})
    expect(pages).toEqual([
      {
        data: [
          {
            sanityUserId: 'p12345',
            profile: {
              id: 'p12345',
              displayName: 'Project User',
              familyName: undefined,
              givenName: undefined,
              middleName: undefined,
              imageUrl: undefined,
              createdAt: '2023-01-01T00:00:00Z',
              updatedAt: '2023-01-01T00:00:00Z',
              isCurrentUser: false,
              email: 'project@example.com',
              provider: 'google',
            },
            memberships: [],
          },
        ],
        totalCount: 1,
        nextCursor: null,
      },
    ])
  })

  it('reads a global user from the access API of the resource it belongs to', async () => {
    request.mockReturnValue(of(sanityUser('g12345')))

    const pages = await users.resolveState(instance, {userId: 'g12345', projectId: 'project1'})

    expect(pages).toEqual([{data: [sanityUser('g12345')], totalCount: 1, nextCursor: null}])
    expect(getClientState).toHaveBeenCalledWith(
      instance,
      expect.objectContaining({scope: 'global'}),
    )
    expect(request).toHaveBeenCalledWith({
      method: 'GET',
      url: 'access/project/project1/users/g12345',
      tag: 'users.get',
    })
  })

  it("reads an organization's user from the organization's access API", async () => {
    request.mockReturnValue(of(sanityUser('g1')))

    await users.resolveState(instance, {
      userId: 'g1',
      resourceType: 'organization',
      organizationId: 'org1',
    })

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({url: 'access/organization/org1/users/g1'}),
    )
  })

  it('reports a missing resource ID for a user right away', () => {
    instance.dispose()
    instance = createSanityInstance({})

    expect(() => users.getState(instance, {userId: 'gUser1'}).getCurrent()).toThrow(
      'An organizationId or a projectId is required',
    )
    expect(request).not.toHaveBeenCalled()
  })
})

describe('users with userIds', () => {
  let instance: SanityInstance
  const request = vi.fn()

  const legacyUser = (
    id: string,
    overrides: Partial<{
      sanityUserId: string
      displayName: string
      email: string | null
      provider: string | null
      imageUrl: string | null
    }> = {},
  ) => ({
    id,
    displayName: `User ${id}`,
    email: `${id}@example.com`,
    familyName: null,
    givenName: null,
    middleName: null,
    imageUrl: null,
    provider: 'google',
    createdAt: '2023-01-01T00:00:00Z',
    updatedAt: '2023-01-01T00:00:00Z',
    isCurrentUser: false,
    ...overrides,
  })

  const clientError = (statusCode: number, message: string) =>
    new ClientError({statusCode, headers: {}, body: {statusCode, error: 'Error', message}})

  beforeEach(() => {
    instance = createSanityInstance({projectId: 'test', dataset: 'test'})
    request.mockReset()
    vi.mocked(getClientState).mockClear()
    vi.mocked(getClientState).mockReturnValue({
      observable: of({observable: {request}} as unknown as SanityClient),
    } as StateSource<SanityClient>)
  })

  afterEach(() => instance.dispose())

  it('fetches multiple mixed project, global, and external IDs in a single project-scoped request', async () => {
    request.mockReturnValue(
      of([
        legacyUser('e-ext1', {provider: null}),
        legacyUser('gGlobal1'),
        legacyUser('pProj1', {sanityUserId: 'gLinked1'}),
      ]),
    )

    const pages = await users.resolveState(instance, {
      userIds: ['pProj1', 'gGlobal1', 'e-ext1'],
      projectId: 'project1',
    })

    expect(getClientState).toHaveBeenCalledWith(
      instance,
      expect.objectContaining({projectId: 'project1', apiVersion: '2025-07-18'}),
    )
    expect(request).toHaveBeenCalledExactlyOnceWith({
      method: 'GET',
      url: '/users/e-ext1,gGlobal1,pProj1',
      tag: 'users.get',
    })
    expect(pages).toEqual([
      {
        data: [
          expect.objectContaining({
            sanityUserId: 'e-ext1',
            profile: expect.objectContaining({id: 'e-ext1', provider: ''}),
            memberships: [],
          }),
          expect.objectContaining({
            sanityUserId: 'gGlobal1',
            profile: expect.objectContaining({id: 'gGlobal1'}),
            memberships: [],
          }),
          expect.objectContaining({
            sanityUserId: 'gLinked1',
            profile: expect.objectContaining({id: 'pProj1'}),
            memberships: [],
          }),
        ],
        totalCount: 3,
        nextCursor: null,
      },
    ])
  })

  it('handles a single user ID when the legacy API returns an object instead of an array', async () => {
    request.mockReturnValue(of(legacyUser('pOnly1', {sanityUserId: 'gOnly1', email: null})))

    const pages = await users.resolveState(instance, {userIds: ['pOnly1']})

    expect(request).toHaveBeenCalledExactlyOnceWith({
      method: 'GET',
      url: '/users/pOnly1',
      tag: 'users.get',
    })
    expect(pages[0]?.data).toEqual([
      expect.objectContaining({
        sanityUserId: 'gOnly1',
        profile: expect.objectContaining({id: 'pOnly1', email: ''}),
      }),
    ])
    expect(pages[0]?.totalCount).toBe(1)
    expect(pages[0]?.nextCursor).toBeNull()
  })

  it('uses the global client for organization-scoped or project-less instances and omits e* IDs', async () => {
    instance.dispose()
    instance = createSanityInstance({})
    request.mockReturnValue(of([legacyUser('g1'), legacyUser('p1', {sanityUserId: 'g2'})]))

    await users.resolveState(instance, {userIds: ['p1', 'g1', 'e-external']})

    expect(getClientState).toHaveBeenCalledWith(
      instance,
      expect.objectContaining({scope: 'global', apiVersion: '2025-07-18'}),
    )
    expect(request).toHaveBeenCalledExactlyOnceWith({
      method: 'GET',
      url: '/users/g1,p1',
      tag: 'users.get',
    })
  })

  it('deduplicates, filters invalid IDs, and shares the cache regardless of order', async () => {
    request.mockReturnValue(of([legacyUser('g1'), legacyUser('p1', {sanityUserId: 'g2'})]))

    await users.resolveState(instance, {userIds: ['p1', '<system>', 'g1', 'p1', 'invalid!']})
    await users.resolveState(instance, {userIds: ['g1', 'p1']})

    expect(request).toHaveBeenCalledExactlyOnceWith({
      method: 'GET',
      url: '/users/g1,p1',
      tag: 'users.get',
    })
  })

  it('returns an empty result without making a request when no valid user IDs are provided', async () => {
    const emptyPages = await users.resolveState(instance, {userIds: []})
    const invalidPages = await users.resolveState(instance, {userIds: ['<system>', 'not-valid']})

    expect(emptyPages).toEqual([{data: [], totalCount: 0, nextCursor: null}])
    expect(invalidPages).toEqual([{data: [], totalCount: 0, nextCursor: null}])
    expect(request).not.toHaveBeenCalled()
  })

  it('chunks large user ID lists into batches of 100', async () => {
    const ids = Array.from({length: 105}, (_, i) => `pUser${String(i).padStart(3, '0')}`)
    request
      .mockReturnValueOnce(of(ids.slice(0, 100).map((id) => legacyUser(id))))
      .mockReturnValueOnce(of(ids.slice(100).map((id) => legacyUser(id))))

    const pages = await users.resolveState(instance, {userIds: ids})

    expect(request).toHaveBeenCalledTimes(2)
    expect(request).toHaveBeenNthCalledWith(1, {
      method: 'GET',
      url: `/users/${ids.slice(0, 100).join(',')}`,
      tag: 'users.get',
    })
    expect(request).toHaveBeenNthCalledWith(2, {
      method: 'GET',
      url: `/users/${ids.slice(100).join(',')}`,
      tag: 'users.get',
    })
    expect(pages[0]?.data).toHaveLength(105)
    expect(pages[0]?.totalCount).toBe(105)
  })

  it('strips disallowed or robot IDs on 403 and resolves the remaining users', async () => {
    request
      .mockReturnValueOnce(
        throwError(() => clientError(403, 'Not allowed to fetch user with ID g-mlRobot1')),
      )
      .mockReturnValueOnce(
        throwError(() => clientError(403, 'Not allowed to fetch user with ID gUnknown')),
      )
      .mockReturnValueOnce(of([legacyUser('gAlice'), legacyUser('pBob', {sanityUserId: 'gBob'})]))

    const pages = await users.resolveState(instance, {
      userIds: ['gAlice', 'pBob', 'g-mlRobot1', 'gUnknown'],
    })

    expect(request).toHaveBeenCalledTimes(3)
    expect(request).toHaveBeenLastCalledWith({
      method: 'GET',
      url: '/users/gAlice,pBob',
      tag: 'users.get',
    })
    expect(pages[0]?.data.map((u) => u.profile.id)).toEqual(['gAlice', 'pBob'])
    expect(pages[0]?.totalCount).toBe(2)
  })

  it('returns an empty result without throwing on 404 or a generic 403', async () => {
    request.mockReturnValueOnce(throwError(() => clientError(404, 'User not found')))
    const notFound = await users.resolveState(instance, {userIds: ['pMissing']})

    request.mockReturnValueOnce(throwError(() => clientError(403, 'Forbidden')))
    const forbidden = await users.resolveState(instance, {userIds: ['pNoAccess1', 'pNoAccess2']})

    expect(notFound).toEqual([{data: [], totalCount: 0, nextCursor: null}])
    expect(forbidden).toEqual([{data: [], totalCount: 0, nextCursor: null}])
  })

  it('bisects chunks after linear 403 retries so many disallowed IDs never drop valid users', async () => {
    const denied = Array.from({length: 15}, (_, i) => `g-robot${String(i).padStart(2, '0')}`)
    const valid = Array.from({length: 10}, (_, i) => `gUser${String(i).padStart(2, '0')}`)
    const deniedSet = new Set(denied)

    request.mockImplementation(({url}: {url: string}) => {
      const requested = url.replace('/users/', '').split(',')
      const blocked = requested.find((id) => deniedSet.has(id))
      if (blocked) {
        return throwError(() => clientError(403, `Not allowed to fetch user with ID ${blocked}`))
      }
      return of(requested.map((id) => legacyUser(id)))
    })

    const pages = await users.resolveState(instance, {userIds: [...denied, ...valid]})

    expect(pages[0]?.data.map((u) => u.profile.id)).toEqual(valid)
    expect(pages[0]?.totalCount).toBe(valid.length)
    // After the 4th 403, remaining IDs split so the valid right half resolves in one call
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({url: `/users/${valid.join(',')}`}),
    )
  })

  it('still fetches the last remaining valid ID when linear 403 retries exhaust with one ID left', async () => {
    const denied = ['g-d1', 'g-d2', 'g-d3', 'g-d4']
    const deniedSet = new Set(denied)

    request.mockImplementation(({url}: {url: string}) => {
      const requested = url.replace('/users/', '').split(',')
      const blocked = requested.find((id) => deniedSet.has(id))
      if (blocked) {
        return throwError(() => clientError(403, `Not allowed to fetch user with ID ${blocked}`))
      }
      return of(legacyUser(requested[0]!))
    })

    const pages = await users.resolveState(instance, {userIds: [...denied, 'gValid']})

    expect(pages[0]?.data.map((u) => u.profile.id)).toEqual(['gValid'])
    expect(pages[0]?.totalCount).toBe(1)
  })

  it('caps 403 retries at leaf sub-chunks when every ID in a 100-ID chunk is disallowed', async () => {
    const ids = Array.from({length: 100}, (_, i) => `gDenied${String(i).padStart(3, '0')}`)
    request.mockImplementation(({url}: {url: string}) => {
      const firstId = url.replace('/users/', '').split(',')[0]
      return throwError(() => clientError(403, `Not allowed to fetch user with ID ${firstId}`))
    })

    const pages = await users.resolveState(instance, {userIds: ids})

    // 1 initial + 3 linear + 2 first-level splits + 4 leaves * (1 + 2 retries) = 18 requests
    expect(request).toHaveBeenCalledTimes(18)
    expect(pages).toEqual([{data: [], totalCount: 0, nextCursor: null}])
  })

  it('bounds concurrent chunk requests and preserves chunk order when chunks settle out of order', async () => {
    const ids = Array.from({length: 350}, (_, i) => `pUser${String(i).padStart(3, '0')}`)
    let inFlight = 0
    let maxInFlight = 0
    const pending: Array<{ids: string[]; subject: Subject<ReturnType<typeof legacyUser>[]>}> = []

    request.mockImplementation(({url}: {url: string}) => {
      const requested = url.replace('/users/', '').split(',')
      const subject = new Subject<ReturnType<typeof legacyUser>[]>()
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      pending.push({ids: requested, subject})
      return subject.asObservable()
    })

    const promise = users.resolveState(instance, {userIds: ids})

    await vi.waitFor(() => expect(pending).toHaveLength(MAX_CONCURRENT_USER_ID_CHUNKS))
    expect(maxInFlight).toBe(MAX_CONCURRENT_USER_ID_CHUNKS)

    // Complete chunk 1 before chunk 0 to verify deterministic ordering
    const finish = (index: number) => {
      const entry = pending[index]!
      inFlight--
      entry.subject.next(entry.ids.map((id) => legacyUser(id)))
      entry.subject.complete()
    }

    finish(1)
    expect(pending).toHaveLength(3)
    expect(maxInFlight).toBe(MAX_CONCURRENT_USER_ID_CHUNKS)

    finish(0)
    expect(pending).toHaveLength(4)
    expect(maxInFlight).toBe(MAX_CONCURRENT_USER_ID_CHUNKS)

    finish(3)
    finish(2)

    const pages = await promise
    expect(pages[0]?.data.map((u) => u.profile.id)).toEqual(ids)
    expect(pages[0]?.totalCount).toBe(ids.length)
  })

  it('remembers disallowed IDs across transient retries, revalidations, TTL expiry, and auth changes', async () => {
    vi.useFakeTimers()
    onTestFinished(() => {
      vi.useRealTimers()
    })

    // 1. 403 discovers g-robot1, then transient 503 forces retryRead to replay readUsersByIds
    request
      .mockReturnValueOnce(
        throwError(() => clientError(403, 'Not allowed to fetch user with ID g-robot1')),
      )
      .mockReturnValueOnce(
        throwError(
          () =>
            new ServerError({
              statusCode: 503,
              headers: {},
              body: {statusCode: 503, error: 'Service Unavailable', message: 'Try again'},
            }),
        ),
      )
      .mockReturnValueOnce(of([legacyUser('gAlice')]))

    const pending = users.resolveState(instance, {userIds: ['g-robot1', 'gAlice']})
    await vi.advanceTimersByTimeAsync(1_000)
    const first = await pending

    expect(first[0]?.data.map((u) => u.profile.id)).toEqual(['gAlice'])
    // Retry skips g-robot1 instead of replaying its 403
    expect(request).toHaveBeenCalledTimes(3)
    expect(request).toHaveBeenNthCalledWith(3, {
      method: 'GET',
      url: '/users/gAlice',
      tag: 'users.get',
    })

    // 2. Subsequent refetch within TTL skips g-robot1 without triggering a 403
    request.mockClear()
    request.mockReturnValueOnce(of([legacyUser('gAlice')]))
    await users.refetch(instance, {userIds: ['g-robot1', 'gAlice']})
    expect(request).toHaveBeenCalledExactlyOnceWith({
      method: 'GET',
      url: '/users/gAlice',
      tag: 'users.get',
    })

    // 3. Another project scope is not affected by the disallowed cache for project 'test'
    request.mockClear()
    request.mockReturnValueOnce(of([legacyUser('g-robot1'), legacyUser('gAlice')]))
    await users.resolveState(instance, {
      projectId: 'other-project',
      userIds: ['g-robot1', 'gAlice'],
    })
    expect(request).toHaveBeenCalledExactlyOnceWith({
      method: 'GET',
      url: '/users/g-robot1,gAlice',
      tag: 'users.get',
    })

    // 4. Credential change clears remembered disallowed IDs so newly permitted users resolve
    request.mockClear()
    setAuthToken(instance, 'renewed-token')
    request.mockReturnValueOnce(
      throwError(() => clientError(403, 'Not allowed to fetch user with ID g-robot1')),
    )
    request.mockReturnValueOnce(of([legacyUser('gAlice')]))
    await users.refetch(instance, {userIds: ['g-robot1', 'gAlice']})
    expect(request).toHaveBeenNthCalledWith(1, {
      method: 'GET',
      url: '/users/g-robot1,gAlice',
      tag: 'users.get',
    })

    // 5. After TTL expires, g-robot1 is probed again
    request.mockClear()
    await vi.advanceTimersByTimeAsync(DISALLOWED_USER_ID_TTL_MS + 1)
    request.mockReturnValueOnce(of([legacyUser('g-robot1'), legacyUser('gAlice')]))
    const afterTtl = await users.refetch(instance, {userIds: ['g-robot1', 'gAlice']})
    expect(request).toHaveBeenCalledExactlyOnceWith({
      method: 'GET',
      url: '/users/g-robot1,gAlice',
      tag: 'users.get',
    })
    expect(afterTtl[0]?.data.map((u) => u.profile.id)).toEqual(['g-robot1', 'gAlice'])
  })

  it('skips network requests entirely when every requested ID is already remembered as disallowed', async () => {
    request.mockReturnValueOnce(
      throwError(() => clientError(403, 'Not allowed to fetch user with ID gDeniedOnly')),
    )

    const first = await users.resolveState(instance, {userIds: ['gDeniedOnly']})
    expect(first).toEqual([{data: [], totalCount: 0, nextCursor: null}])
    expect(request).toHaveBeenCalledTimes(1)

    request.mockClear()
    const second = await users.refetch(instance, {userIds: ['gDeniedOnly']})
    expect(second).toEqual([{data: [], totalCount: 0, nextCursor: null}])
    expect(request).not.toHaveBeenCalled()
  })

  it('propagates non-403/404 errors like 400 Bad Request and non-ClientError failures', async () => {
    const failure = clientError(400, 'Bad Request')
    request.mockReturnValueOnce(throwError(() => failure))

    await expect(users.resolveState(instance, {userIds: ['p1']})).rejects.toBe(failure)

    const networkError = new Error('network down')
    request.mockReturnValueOnce(throwError(() => networkError))

    await expect(users.resolveState(instance, {userIds: ['p2']})).rejects.toBe(networkError)
  })

  it('reuses cached individual users for subset userIds reads until TTL expires or auth changes', async () => {
    vi.useFakeTimers()
    onTestFinished(() => {
      vi.useRealTimers()
    })

    request.mockReturnValueOnce(of([legacyUser('g1'), legacyUser('p1', {sanityUserId: 'g2'})]))
    await users.resolveState(instance, {userIds: ['g1', 'p1']})
    expect(request).toHaveBeenCalledTimes(1)

    // Subset read hits the shared per-user cache without a network request
    const subset = await users.resolveState(instance, {userIds: ['p1']})
    expect(request).toHaveBeenCalledTimes(1)
    expect(subset[0]?.data.map((u) => u.profile.id)).toEqual(['p1'])

    // Credential change clears the per-user cache for new subset keys
    setAuthToken(instance, 'next-token')
    request.mockReturnValueOnce(of([legacyUser('g1'), legacyUser('g2')]))
    const afterAuth = await users.resolveState(instance, {userIds: ['g1', 'g2']})
    expect(request).toHaveBeenCalledTimes(2)
    expect(afterAuth[0]?.data.map((u) => u.profile.id)).toEqual(['g1', 'g2'])

    // After TTL expires, a new subset key of already-cached IDs fetches from the network again
    await vi.advanceTimersByTimeAsync(RESOLVED_USER_CACHE_TTL_MS + 1)
    request.mockReturnValueOnce(of([legacyUser('g2')]))
    const afterTtl = await users.resolveState(instance, {userIds: ['g2']})
    expect(request).toHaveBeenCalledTimes(3)
    expect(afterTtl[0]?.data.map((u) => u.profile.id)).toEqual(['g2'])
  })

  it('does not leak an in-flight readUsersByIds response into the next credential cache', async () => {
    const inflight = new Subject<ReturnType<typeof legacyUser>[]>()
    request.mockReturnValueOnce(inflight.asObservable())

    const firstRead = users.resolveState(instance, {userIds: ['g1', 'g2']})
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1))

    setAuthToken(instance, 'next-token')
    inflight.next([legacyUser('g1', {displayName: 'Old Cred'}), legacyUser('g2')])
    inflight.complete()
    await firstRead

    request.mockReturnValueOnce(of([legacyUser('g1', {displayName: 'New Cred'})]))
    const subset = await users.resolveState(instance, {userIds: ['g1']})
    expect(request).toHaveBeenCalledTimes(2)
    expect(subset[0]?.data[0]?.profile.displayName).toBe('New Cred')
  })

  it('does not let an earlier slower response overwrite a fresher overlapping user', async () => {
    const slow = new Subject<ReturnType<typeof legacyUser>[]>()
    request
      .mockReturnValueOnce(slow.asObservable())
      .mockReturnValueOnce(of([legacyUser('g1', {displayName: 'Fresh Name'})]))

    const slowRead = users.resolveState(instance, {userIds: ['g1', 'g2', 'g3']})
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1))

    await users.resolveState(instance, {userIds: ['g1']})
    expect(request).toHaveBeenCalledTimes(2)

    slow.next([legacyUser('g1', {displayName: 'Stale Name'}), legacyUser('g2'), legacyUser('g3')])
    slow.complete()
    await slowRead

    // A fresh subset key reads from the per-user cache and preserves the fresher g1 profile
    const subset = await users.resolveState(instance, {userIds: ['g1', 'g2']})
    expect(request).toHaveBeenCalledTimes(2)
    expect(subset[0]?.data.map((u) => [u.profile.id, u.profile.displayName])).toEqual([
      ['g1', 'Fresh Name'],
      ['g2', 'User g2'],
    ])
  })

  it('does not let an earlier slower response overwrite a fresher user even after cache eviction', async () => {
    const slow = new Subject<ReturnType<typeof legacyUser>[]>()
    const fillerIds = Array.from(
      {length: MAX_RESOLVED_USER_CACHE_ENTRIES},
      (_, i) => `gFill${String(i).padStart(4, '0')}`,
    )

    request
      .mockReturnValueOnce(slow.asObservable())
      .mockReturnValueOnce(of([legacyUser('g1', {displayName: 'Fresh Name'})]))
      .mockImplementation(({url}: {url: string}) => {
        const ids = url.replace('/users/', '').split(',')
        return of(ids.map((id) => legacyUser(id, {displayName: `Fetched ${id}`})))
      })

    const slowRead = users.resolveState(instance, {userIds: ['g1', 'g2']})
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1))

    // Fresher response caches g1, then enough other users resolve to evict it
    await users.resolveState(instance, {userIds: ['g1']})
    await users.resolveState(instance, {userIds: fillerIds})

    // Older slower response finishes after g1 was evicted — must not re-insert stale data
    slow.next([legacyUser('g1', {displayName: 'Stale Name'}), legacyUser('g2')])
    slow.complete()
    await slowRead

    const callsBeforeSubset = request.mock.calls.length
    const subset = await users.resolveState(instance, {
      userIds: ['g1', fillerIds[fillerIds.length - 1]!],
    })
    expect(request).toHaveBeenCalledTimes(callsBeforeSubset + 1)
    expect(subset[0]?.data.find((u) => u.profile.id === 'g1')?.profile.displayName).toBe(
      'Fetched g1',
    )
  })

  it('does not negative-cache IDs from abandoned 403 or 404 chunks as nonexistent', async () => {
    request.mockReturnValueOnce(throwError(() => clientError(403, 'Forbidden')))
    const abandoned = await users.resolveState(instance, {userIds: ['g1', 'g2']})
    expect(abandoned).toEqual([{data: [], totalCount: 0, nextCursor: null}])
    expect(request).toHaveBeenCalledTimes(1)

    // Subsequent subset read for an ID from the abandoned 403 chunk still hits the network
    request.mockReturnValueOnce(of([legacyUser('g1')]))
    const recovered = await users.resolveState(instance, {userIds: ['g1']})
    expect(request).toHaveBeenCalledTimes(2)
    expect(recovered[0]?.data.map((u) => u.profile.id)).toEqual(['g1'])

    // A batch 404 also does not negative-cache every ID in the chunk
    request.mockReturnValueOnce(throwError(() => clientError(404, 'Not found')))
    const notFound = await users.resolveState(instance, {userIds: ['g3', 'g4']})
    expect(notFound).toEqual([{data: [], totalCount: 0, nextCursor: null}])
    expect(request).toHaveBeenCalledTimes(3)

    request.mockReturnValueOnce(of([legacyUser('g3')]))
    const recoveredAfter404 = await users.resolveState(instance, {userIds: ['g3']})
    expect(request).toHaveBeenCalledTimes(4)
    expect(recoveredAfter404[0]?.data.map((u) => u.profile.id)).toEqual(['g3'])
  })
})
