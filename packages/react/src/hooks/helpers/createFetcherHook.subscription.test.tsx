import {ServerError} from '@sanity/client'
import {createSanityInstance, type SanityInstance} from '@sanity/sdk'
import {defineFetcher, defineMutation} from '@sanity/sdk/_internal'
import {act, renderHook} from '@testing-library/react'
import {type Observable, of, throwError} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {useSanityInstance} from '../context/useSanityInstance'
import {createFetcherHook} from './createFetcherHook'

vi.mock('../context/useSanityInstance', () => ({useSanityInstance: vi.fn()}))

const STALE_TIME = 30_000 // the fetcher store's default
// Fires every pending timer, so a read that is only delayed shows up before a "not read" check.
// Not for an entry with a polling interval, which never runs out of timers.
const settle = () => act(() => vi.runAllTimersAsync())
const POLL_MS = 50
const later = (ms: number) => vi.setSystemTime(Date.now() + ms)

interface Options {
  id: string
  refetchInterval?: number | false
}

interface Item {
  id: string
  projectId: string | undefined
}

let run = 0
// A real fetcher on the real cache; only the read is faked. Each read answers with a new array
// holding the same content, like a list endpoint does.
const setup = () => {
  const read = vi.fn((projectId: string | undefined, options: Options): Observable<Item[]> =>
    of([{id: options.id, projectId}]),
  )
  const fetcher = defineFetcher<[options: Options], Item[]>({
    name: `fetcher-hook-subscription-${++run}`,
    // Like the user preference fetchers, the interval is not part of the key
    getKey: (instance, options) => `${instance.config.projectId}:${options.id}`,
    refetchInterval: (_instance, options) => options.refetchInterval,
    tags: () => [{type: 'fetcher-hook-item'}],
    fetch: (instance) => (options) => read(instance.config.projectId, options),
  })
  return {read, fetcher, useList: createFetcherHook(fetcher)}
}

describe('createFetcherHook subscription', () => {
  let instance: SanityInstance

  beforeEach(() => {
    // React's scheduler runs on setImmediate, so it stays real
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    })
    instance = createSanityInstance({projectId: 'p', dataset: 'd'})
    vi.mocked(useSanityInstance).mockReturnValue(instance)
  })

  afterEach(() => {
    instance.dispose()
    vi.useRealTimers()
  })

  it('does not refetch when it re-renders with new but equal params after the data goes stale', async () => {
    const {read, fetcher, useList} = setup()
    await fetcher.resolveState(instance, {id: 'a'})
    const {rerender} = renderHook(() => useList({id: 'a'}))
    await settle()

    for (const step of [STALE_TIME, STALE_TIME, 10 * STALE_TIME]) {
      later(step)
      rerender()
      await settle()
    }

    expect(read).toHaveBeenCalledTimes(1)
  })

  it('fetches when the params change', async () => {
    const {read, fetcher, useList} = setup()
    await fetcher.resolveState(instance, {id: 'a'})
    const {result, rerender} = renderHook(({id}) => useList({id}), {initialProps: {id: 'a'}})
    await settle()

    await act(() => fetcher.resolveState(instance, {id: 'b'}))
    rerender({id: 'b'})

    expect(read).toHaveBeenLastCalledWith('p', {id: 'b'})
    await vi.waitFor(() => expect(result.current.data).toEqual([{id: 'b', projectId: 'p'}]))
  })

  it('follows a new instance', async () => {
    const {fetcher, useList} = setup()
    await fetcher.resolveState(instance, {id: 'a'})
    const {result, rerender} = renderHook(() => useList({id: 'a'}))
    await settle()
    expect(result.current.data).toEqual([{id: 'a', projectId: 'p'}])

    const other = createSanityInstance({projectId: 'p2', dataset: 'd'})
    try {
      await act(() => fetcher.resolveState(other, {id: 'a'}))
      vi.mocked(useSanityInstance).mockReturnValue(other)
      rerender()
      await vi.waitFor(() => expect(result.current.data).toEqual([{id: 'a', projectId: 'p2'}]))
    } finally {
      other.dispose()
    }
  })

  it('applies a changed polling interval that is not part of the key', async () => {
    const {read, fetcher, useList} = setup()
    await fetcher.resolveState(instance, {id: 'a'})
    const {rerender} = renderHook(
      ({refetchInterval}: {refetchInterval: number | false}) => useList({id: 'a', refetchInterval}),
      {initialProps: {refetchInterval: false}},
    )
    await settle()
    expect(read).toHaveBeenCalledTimes(1)

    rerender({refetchInterval: 20})
    await vi.waitFor(() => expect(read.mock.calls.length).toBeGreaterThanOrEqual(3), {
      timeout: 1000,
    })
  })

  it('still refetches stale data when it mounts again', async () => {
    const {read, fetcher, useList} = setup()
    await fetcher.resolveState(instance, {id: 'a'})
    const first = renderHook(() => useList({id: 'a'}))
    await settle()
    first.unmount()

    later(STALE_TIME)
    renderHook(() => useList({id: 'a'}))

    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  })

  it('still refetches when the entry is invalidated', async () => {
    const {read, fetcher, useList} = setup()
    await fetcher.resolveState(instance, {id: 'a'})
    renderHook(() => useList({id: 'a'}))
    await settle()

    act(() => fetcher.invalidate(instance, {id: 'a'}))

    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  })

  it('still refetches stale data when the tab becomes visible again', async () => {
    const {read, fetcher, useList} = setup()
    await fetcher.resolveState(instance, {id: 'a'})
    renderHook(() => useList({id: 'a'}))
    await settle()

    later(STALE_TIME)
    act(() => void document.dispatchEvent(new Event('visibilitychange')))

    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  })

  it('still retries a failed refetch while mounted', async () => {
    const {read, fetcher, useList} = setup()
    await fetcher.resolveState(instance, {id: 'a'})
    const {result} = renderHook(() => useList({id: 'a'}))
    await settle()

    // A 503 is retried after a backoff
    read.mockImplementationOnce(() =>
      throwError(() => new ServerError({statusCode: 503, headers: {}, body: {}})),
    )
    act(() => fetcher.invalidate(instance, {id: 'a'}))

    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(3), {timeout: 5000})
    await vi.waitFor(() => expect(result.current.error).toBeUndefined())
  })

  describe('a change on the server still reaches a mounted consumer', () => {
    // The server's list changes from 'a' to 'a2' after the first read
    const changeOnServer = (read: ReturnType<typeof setup>['read']) =>
      read.mockImplementation((projectId, options) => of([{id: `${options.id}2`, projectId}]))

    it('when a mutation invalidates it, with no re-render', async () => {
      const {read, fetcher, useList} = setup()
      await fetcher.resolveState(instance, {id: 'a'})
      const {result} = renderHook(() => useList({id: 'a'}))
      await settle()

      changeOnServer(read)
      const started = performance.now()
      const {invalidated} = await act(() =>
        defineMutation<void, null>({
          name: `fetcher-hook-change-${run}`,
          mutationFn: () => () => of(null),
          invalidates: () => [{type: 'fetcher-hook-item'}],
        })(instance, undefined),
      )
      await act(() => invalidated)
      await vi.waitFor(() => expect(result.current.data).toEqual([{id: 'a2', projectId: 'p'}]))
      expect(performance.now() - started).toBeLessThan(100)
    })

    it('on its polling interval, with no re-render', async () => {
      const {read, fetcher, useList} = setup()
      await fetcher.resolveState(instance, {id: 'a', refetchInterval: POLL_MS})
      const {result} = renderHook(() => useList({id: 'a', refetchInterval: POLL_MS}))

      changeOnServer(read)
      const started = performance.now()
      await vi.waitFor(() => expect(result.current.data[0]?.id).toBe('a2'), {timeout: 1000})
      expect(performance.now() - started).toBeLessThan(200)
    })

    it('on its polling interval while it re-renders with new but equal params', async () => {
      const {read, fetcher, useList} = setup()
      await fetcher.resolveState(instance, {id: 'a', refetchInterval: POLL_MS})
      const {result, rerender} = renderHook(() => useList({id: 'a', refetchInterval: POLL_MS}))

      changeOnServer(read)
      const started = performance.now()
      await vi.waitFor(
        () => {
          rerender()
          expect(result.current.data[0]?.id).toBe('a2')
        },
        {timeout: 1000, interval: 5},
      )
      expect(performance.now() - started).toBeLessThan(200)
    })
  })
})
