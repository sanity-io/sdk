import {ClientError, type SanityClient} from '@sanity/client'
import {firstValueFrom, of, throwError} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {getClientState} from '../client/clientStore'
import {createSanityInstance, type SanityInstance} from '../store/createSanityInstance'
import {type StateSource} from '../store/createStateSourceAction'
import {users} from '../users/users'
import {resolveHistoryAuthors, toResolvedAuthor} from './historyAuthors'

vi.mock('../client/clientStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../client/clientStore')>()),
  getClientState: vi.fn(),
}))

const legacyUser = (
  id: string,
  overrides: Partial<{displayName: string; imageUrl: string | null; sanityUserId: string}> = {},
) => ({
  id,
  displayName: `User ${id}`,
  email: `${id}@example.com`,
  imageUrl: null,
  provider: 'google',
  createdAt: '2023-01-01T00:00:00Z',
  ...overrides,
})

describe('historyAuthors', () => {
  const instances: SanityInstance[] = []
  const request = vi.fn()

  const makeInstance = () => {
    const instance = createSanityInstance({projectId: 'proj-1', dataset: 'production'})
    instances.push(instance)
    return instance
  }

  beforeEach(() => {
    request.mockReset()
    vi.mocked(getClientState).mockClear()
    vi.mocked(getClientState).mockReturnValue({
      observable: of({observable: {request}} as unknown as SanityClient),
    } as StateSource<SanityClient>)
  })

  afterEach(() => {
    for (const instance of instances.splice(0)) {
      instance.dispose()
    }
  })

  it('batch-fetches uncached authors through the shared users cache and reuses it on subset calls', async () => {
    const instance = makeInstance()
    request.mockReturnValue(
      of([
        legacyUser('p1', {displayName: 'Maya Lin', imageUrl: 'https://cdn.example.com/maya.png'}),
        legacyUser('p2', {displayName: 'Alex'}),
      ]),
    )
    const resource = {projectId: 'proj-1', dataset: 'production'}

    const first = await firstValueFrom(
      resolveHistoryAuthors(instance, resource, ['p1', 'p2', 'p1', '']),
    )

    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith({
      method: 'GET',
      url: '/users/p1,p2',
      tag: 'users.get',
    })
    expect(first).toEqual({
      p1: {id: 'p1', name: 'Maya Lin', avatarUrl: 'https://cdn.example.com/maya.png'},
      p2: {id: 'p2', name: 'Alex'},
    })

    const second = await firstValueFrom(resolveHistoryAuthors(instance, resource, ['p1']))
    expect(request).toHaveBeenCalledTimes(1)
    expect(second).toEqual({
      p1: {id: 'p1', name: 'Maya Lin', avatarUrl: 'https://cdn.example.com/maya.png'},
    })
  })

  it('shares the cache with users.resolveState in both directions', async () => {
    const instance = makeInstance()
    const resource = {projectId: 'proj-1', dataset: 'production'}
    request.mockReturnValueOnce(
      of([
        legacyUser('gGlobal1', {
          displayName: 'Maya Lin',
          imageUrl: 'https://cdn.example.com/maya.png',
        }),
        legacyUser('pProj1', {displayName: 'Alex', sanityUserId: 'gLinked1'}),
      ]),
    )

    // Populate via history author resolution, then read via users fetcher
    await firstValueFrom(resolveHistoryAuthors(instance, resource, ['pProj1', 'gGlobal1']))
    const fromUsers = await users.resolveState(instance, {
      projectId: 'proj-1',
      userIds: ['gGlobal1'],
    })

    expect(request).toHaveBeenCalledTimes(1)
    expect(fromUsers[0]?.data.map((u) => u.profile.displayName)).toEqual(['Maya Lin'])

    // Populate via users fetcher, then read via history author resolution
    request.mockReturnValueOnce(of([legacyUser('pNew', {displayName: 'Sam'})]))
    await users.resolveState(instance, {projectId: 'proj-1', userIds: ['pNew']})
    const fromHistory = await firstValueFrom(resolveHistoryAuthors(instance, resource, ['pNew']))

    expect(request).toHaveBeenCalledTimes(2)
    expect(fromHistory).toEqual({pNew: {id: 'pNew', name: 'Sam'}})
  })

  it('strips disallowed robot IDs via readUsersByIds while resolving valid authors', async () => {
    const instance = makeInstance()
    const resource = {projectId: 'proj-1', dataset: 'production'}
    request
      .mockReturnValueOnce(
        throwError(
          () =>
            new ClientError({
              statusCode: 403,
              headers: {},
              body: {
                statusCode: 403,
                error: 'Forbidden',
                message: 'Not allowed to fetch user with ID g-robot1',
              },
            }),
        ),
      )
      .mockReturnValueOnce(of([legacyUser('p1', {displayName: 'Maya Lin'})]))

    const resolved = await firstValueFrom(
      resolveHistoryAuthors(instance, resource, ['g-robot1', 'p1', '<system>']),
    )

    expect(resolved).toEqual({
      'g-robot1': {id: 'g-robot1'},
      'p1': {id: 'p1', name: 'Maya Lin'},
      '<system>': {id: '<system>'},
    })
  })

  it('falls back to {id} without throwing when /users fails and retries on next call', async () => {
    const instance = makeInstance()
    request
      .mockReturnValueOnce(throwError(() => new Error('Forbidden')))
      .mockReturnValueOnce(of(legacyUser('p1', {displayName: 'Maya Lin'})))
    const resource = {projectId: 'proj-1', dataset: 'production'}

    const first = await firstValueFrom(resolveHistoryAuthors(instance, resource, ['p1']))
    expect(first).toEqual({p1: {id: 'p1'}})

    const second = await firstValueFrom(resolveHistoryAuthors(instance, resource, ['p1']))
    expect(second).toEqual({p1: {id: 'p1', name: 'Maya Lin'}})
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('skips /users requests for non-dataset resources', async () => {
    const instance = makeInstance()

    const resolved = await firstValueFrom(
      resolveHistoryAuthors(instance, {canvasId: 'canvas-1'}, ['p1']),
    )
    expect(request).not.toHaveBeenCalled()
    expect(resolved).toEqual({p1: {id: 'p1'}})
  })

  it('toResolvedAuthor falls back to {id} for unknown IDs', () => {
    expect(toResolvedAuthor('p1', {p1: {id: 'p1', name: 'Maya'}})).toEqual({
      id: 'p1',
      name: 'Maya',
    })
    expect(toResolvedAuthor('missing', {})).toEqual({id: 'missing'})
  })
})
