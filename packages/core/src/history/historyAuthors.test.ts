import {type SanityClient} from '@sanity/client'
import {firstValueFrom, of, throwError} from 'rxjs'
import {afterEach, describe, expect, it, vi} from 'vitest'

import {createSanityInstance, type SanityInstance} from '../store/createSanityInstance'
import {resolveHistoryAuthors, toResolvedAuthor} from './historyAuthors'

describe('historyAuthors', () => {
  const instances: SanityInstance[] = []
  const makeInstance = () => {
    const instance = createSanityInstance({projectId: 'proj-1', dataset: 'production'})
    instances.push(instance)
    return instance
  }

  afterEach(() => {
    for (const instance of instances.splice(0)) {
      instance.dispose()
    }
  })

  it('batch-fetches uncached authors and reuses the per-instance cache on subsequent calls', async () => {
    const instance = makeInstance()
    const request = vi.fn(() =>
      of([
        {id: 'p1', displayName: 'Maya Lin', imageUrl: 'https://cdn.example.com/maya.png'},
        {id: 'p2', displayName: 'Alex'},
      ]),
    )
    const client = {observable: {request}} as unknown as SanityClient
    const resource = {projectId: 'proj-1', dataset: 'production'}

    const first = await firstValueFrom(
      resolveHistoryAuthors(client, instance, resource, ['p1', 'p2', 'p1', '']),
    )

    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith({url: '/users/p1,p2', tag: 'history.users'})
    expect(first).toEqual({
      p1: {id: 'p1', name: 'Maya Lin', avatarUrl: 'https://cdn.example.com/maya.png'},
      p2: {id: 'p2', name: 'Alex'},
    })

    const second = await firstValueFrom(resolveHistoryAuthors(client, instance, resource, ['p1']))
    expect(request).toHaveBeenCalledTimes(1)
    expect(second).toEqual({
      p1: {id: 'p1', name: 'Maya Lin', avatarUrl: 'https://cdn.example.com/maya.png'},
    })
  })

  it('falls back to {id} without throwing when /users fails and retries on next call', async () => {
    const instance = makeInstance()
    const request = vi
      .fn()
      .mockReturnValueOnce(throwError(() => new Error('Forbidden')))
      .mockReturnValueOnce(of({id: 'p1', displayName: 'Maya Lin'}))
    const client = {observable: {request}} as unknown as SanityClient
    const resource = {projectId: 'proj-1', dataset: 'production'}

    const first = await firstValueFrom(resolveHistoryAuthors(client, instance, resource, ['p1']))
    expect(first).toEqual({p1: {id: 'p1'}})

    const second = await firstValueFrom(resolveHistoryAuthors(client, instance, resource, ['p1']))
    expect(second).toEqual({p1: {id: 'p1', name: 'Maya Lin'}})
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('skips /users requests for non-dataset resources', async () => {
    const instance = makeInstance()
    const request = vi.fn()
    const client = {observable: {request}} as unknown as SanityClient

    const resolved = await firstValueFrom(
      resolveHistoryAuthors(client, instance, {canvasId: 'canvas-1'}, ['p1']),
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
