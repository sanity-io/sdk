import {type SanityInstance} from '@sanity/sdk'
import {of} from 'rxjs'
import {beforeEach, describe, expect, it, vi} from 'vitest'

import {forgetFailedResource, resolveOrgResource} from './resolveOrgResources'

const request = vi.fn()
vi.mock('@sanity/sdk', () => ({getClientState: () => ({observable: of({request})})}))

describe('resolveOrgResource', () => {
  let instance: SanityInstance
  beforeEach(() => {
    instance = {} as SanityInstance
    request.mockReset()
  })

  it('shares a single request across concurrent consumers and retries', async () => {
    request.mockResolvedValue({data: [{id: 'c'}]})
    const first = resolveOrgResource(instance, 'org', 'canvas')
    expect(resolveOrgResource(instance, 'org', 'canvas')).toBe(first)
    await expect(first).resolves.toEqual({canvasId: 'c'})
    expect(resolveOrgResource(instance, 'org', 'canvas')).toBe(first)
    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({url: '/canvases', query: {organizationId: 'org'}}),
    )
  })

  it('shares one retry when two consumers retry the same failure', async () => {
    request.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({data: [{id: 'c'}]})
    const failed = resolveOrgResource(instance, 'org', 'canvas')
    await expect(failed).resolves.toBeNull()
    forgetFailedResource(instance, 'org', 'canvas', failed)
    const retry = resolveOrgResource(instance, 'org', 'canvas')
    forgetFailedResource(instance, 'org', 'canvas', failed)
    expect(resolveOrgResource(instance, 'org', 'canvas')).toBe(retry)
    await expect(retry).resolves.toEqual({canvasId: 'c'})
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('isolates failures and empty results by resource and organization', async () => {
    request
      .mockRejectedValueOnce(new Error('missing'))
      .mockResolvedValueOnce({data: [{id: 'ml'}]})
      .mockResolvedValueOnce({data: []})
    await expect(resolveOrgResource(instance, 'org', 'canvas')).resolves.toBeNull()
    await expect(resolveOrgResource(instance, 'org', 'media-library')).resolves.toEqual({
      mediaLibraryId: 'ml',
    })
    expect(request).toHaveBeenLastCalledWith(
      expect.objectContaining({url: '/media-libraries', query: {organizationId: 'org'}}),
    )
    await expect(resolveOrgResource(instance, 'other', 'media-library')).resolves.toBeUndefined()
  })
})
