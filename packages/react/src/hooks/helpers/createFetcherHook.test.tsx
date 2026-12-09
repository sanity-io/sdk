import {ServerError} from '@sanity/client'
import {createSanityInstance, type SanityInstance} from '@sanity/sdk'
import {
  defineFetcher,
  defineMutation,
  type Fetcher,
  type FetcherSnapshot,
} from '@sanity/sdk/_internal'
import {act, renderHook} from '@testing-library/react'
import {type Observable, of, throwError} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {useSanityInstance} from '../context/useSanityInstance'
import {createFetcherHook} from './createFetcherHook'

vi.mock('../context/useSanityInstance', () => ({
  useSanityInstance: vi.fn(),
}))

const mockInstance = createSanityInstance({projectId: 'p', dataset: 'd'})

const makeFetcher = (snapshot: FetcherSnapshot<string>): Fetcher<[id: string], string> => {
  const fetcher = {
    getState: vi.fn(() => ({
      subscribe: vi.fn(() => () => {}),
      getCurrent: () => snapshot,
      observable: throwError(() => new Error('unexpected usage of observable')),
    })),
    resolveState: vi.fn(() => Promise.resolve('resolved')),
    refetch: vi.fn(() => Promise.resolve('refetched')),
    invalidate: vi.fn(),
    invalidateAll: vi.fn(),
  }
  return fetcher as unknown as Fetcher<[id: string], string>
}

const success: FetcherSnapshot<string> = {
  status: 'success',
  data: 'DATA',
  error: undefined,
  isFetching: false,
  dataUpdatedAt: 1,
}

describe('createFetcherHook', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(useSanityInstance).mockReturnValue(mockInstance)
  })

  it('returns {data, isFetching, error, refetch} from a success snapshot', () => {
    const fetcher = makeFetcher(success)
    const useThing = createFetcherHook(fetcher)
    const {result} = renderHook(() => useThing('a'))

    expect(result.current.data).toBe('DATA')
    expect(result.current.isFetching).toBe(false)
    expect(result.current.error).toBeUndefined()
    expect(typeof result.current.refetch).toBe('function')
  })

  it('surfaces isFetching and the background error on the success arm', () => {
    const boom = new Error('background')
    const fetcher = makeFetcher({...success, isFetching: true, error: boom})
    const useThing = createFetcherHook(fetcher)
    const {result} = renderHook(() => useThing('a'))

    expect(result.current.isFetching).toBe(true)
    expect(result.current.error).toBe(boom)
  })

  it('refetch() calls the fetcher with the instance and params', () => {
    const fetcher = makeFetcher(success)
    const useThing = createFetcherHook(fetcher)
    const {result} = renderHook(() => useThing('a'))

    const returned = result.current.refetch()

    expect(fetcher.refetch).toHaveBeenCalledWith(mockInstance, 'a')
    expect(returned).toBeInstanceOf(Promise)
  })

  it('suspends on a pending snapshot by throwing resolveState', () => {
    const fetcher = makeFetcher({
      status: 'pending',
      data: undefined,
      error: undefined,
      isFetching: true,
      dataUpdatedAt: undefined,
    })
    const useThing = createFetcherHook(fetcher)
    const {result} = renderHook(() => {
      try {
        return useThing('a')
      } catch (thrown) {
        return thrown
      }
    })

    expect(fetcher.resolveState).toHaveBeenCalledWith(mockInstance, 'a')
    expect(result.current).toBe(vi.mocked(fetcher.resolveState).mock.results[0]!.value)
  })

  it('throws the error arm to the error boundary', () => {
    const boom = new Error('fatal')
    const fetcher = makeFetcher({
      status: 'error',
      data: undefined,
      error: boom,
      isFetching: false,
      dataUpdatedAt: undefined,
    })
    const useThing = createFetcherHook(fetcher)
    const {result} = renderHook(() => {
      try {
        return useThing('a')
      } catch (thrown) {
        return thrown
      }
    })

    expect(result.current).toBe(boom)
  })

  // Regression: the mocked fetcher above can never reproduce the real bug — its
  // `getCurrent` returns a fixed snapshot object. A real fetcher store replaces
  // the cache entry on every (un)subscribe, so `getCurrent` yields a new snapshot
  // reference each time. Feeding that straight through `useSyncExternalStore`
  // makes React see the store "change" on every commit and re-render forever
  // ("Maximum update depth exceeded", React #185).
  it('does not re-render forever over a real fetcher store (SDK-1448)', () => {
    const fetcher = defineFetcher<[id: string], string>({
      name: `regression-loop-${Math.random().toString(36).slice(2)}`,
      getKey: (_instance, id) => id,
      // A success entry from the start, so the hook skips Suspense and lands in useSyncExternalStore
      initialData: (_instance, id) => ({data: `DATA:${id}`, dataUpdatedAt: Date.now()}),
      fetch: () => (id) => of(`DATA:${id}`),
    })

    const useThing = createFetcherHook(fetcher)

    let renders = 0
    const {result} = renderHook(() => {
      renders += 1
      if (renders > 25) throw new Error(`infinite render loop: ${renders} renders`)
      return useThing('a')
    })

    expect(result.current.data).toBe('DATA:a')
    expect(renders).toBeLessThan(25)
  })

  // The realistic case: `data` is an object, not a primitive. The store hands
  // back a fresh snapshot object on every (un)subscribe, so the dedup must keep
  // returning the *same* `data` reference while the entry is unchanged —
  // otherwise consumers that key off `data` identity (memo deps, effects)
  // re-render on every commit even though nothing changed. This is the property
  // the snapshot-equality check guards.
  it('keeps a stable object data reference across re-renders (SDK-1448)', () => {
    const data = {id: 'a', title: 'Thing', tags: ['x', 'y']}
    const fetcher = defineFetcher<[id: string], typeof data>({
      name: `regression-object-${Math.random().toString(36).slice(2)}`,
      getKey: (_instance, id) => id,
      initialData: () => ({data, dataUpdatedAt: Date.now()}),
      fetch: () => () => of(data),
    })

    const useThing = createFetcherHook(fetcher)

    let renders = 0
    const seen: unknown[] = []
    const {result} = renderHook(() => {
      renders += 1
      if (renders > 25) throw new Error(`infinite render loop: ${renders} renders`)
      const value = useThing('a')
      seen.push(value.data)
      return value
    })

    expect(result.current.data).toBe(data)
    expect(renders).toBeLessThan(25)
    // Every commit observed the identical object — no churn from fresh snapshots.
    expect(seen.every((d) => d === data)).toBe(true)
  })
})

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

    it('on its polling interval while it re-renders with equal params in another key order', async () => {
      const {read, fetcher, useList} = setup()
      await fetcher.resolveState(instance, {id: 'a', refetchInterval: POLL_MS})
      let flip = false
      const {result, rerender} = renderHook(() =>
        useList(flip ? {refetchInterval: POLL_MS, id: 'a'} : {id: 'a', refetchInterval: POLL_MS}),
      )

      changeOnServer(read)
      let arrived: number | undefined
      for (let elapsed = 5; elapsed <= 4 * POLL_MS && arrived === undefined; elapsed += 5) {
        await act(() => vi.advanceTimersByTimeAsync(5))
        flip = !flip
        rerender()
        if (result.current.data[0]?.id === 'a2') arrived = elapsed
      }
      expect(arrived).toBe(POLL_MS)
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
