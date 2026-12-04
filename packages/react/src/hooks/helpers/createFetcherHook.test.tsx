import {createSanityInstance} from '@sanity/sdk'
import {defineFetcher, type Fetcher, type FetcherSnapshot} from '@sanity/sdk/_internal'
import {act, renderHook} from '@testing-library/react'
import {of, Subject, throwError} from 'rxjs'
import {beforeEach, describe, expect, it, vi} from 'vitest'

import {useSanityInstance} from '../context/useSanityInstance'
import {createFetcherHook} from './createFetcherHook'

vi.mock('../context/useSanityInstance', () => ({
  useSanityInstance: vi.fn(),
}))

const instance = createSanityInstance({projectId: 'p', dataset: 'd'})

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
    vi.mocked(useSanityInstance).mockReturnValue(instance)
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

    expect(fetcher.refetch).toHaveBeenCalledWith(instance, 'a')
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

    expect(fetcher.resolveState).toHaveBeenCalledWith(instance, 'a')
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

  // Regression: `fetcher.getState()` returns a fresh `subscribe` closure on every
  // render. Passing it straight to `useSyncExternalStore` makes React unsubscribe
  // and re-subscribe on every commit; for a `staleTime: 0` fetcher each re-subscribe
  // sees the entry as stale and starts another fetch, toggling `isFetching` and
  // triggering another render in an infinite fetch loop.
  it('does not refetch in an infinite loop for a staleTime: 0 fetcher', async () => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']})
    try {
      const fetchSpy = vi.fn(() => {
        if (fetchSpy.mock.calls.length > 10) {
          throw new Error(`infinite fetch loop: ${fetchSpy.mock.calls.length} fetches`)
        }
        return of(`DATA:${fetchSpy.mock.calls.length}`)
      })
      const fetcher = defineFetcher<[options: {id: string}], string>({
        name: `regression-stale-zero-${Math.random().toString(36).slice(2)}`,
        staleTime: 0,
        getKey: (_instance, options) => options.id,
        fetch: () => fetchSpy,
      })

      // Seed the cache via resolveState first (mirrors the Suspense resolution path).
      await fetcher.resolveState(instance, {id: 'a'})
      expect(fetchSpy).toHaveBeenCalledTimes(1)

      const useThing = createFetcherHook(fetcher)

      const {result, rerender} = renderHook(({id}: {id: string}) => useThing({id}), {
        initialProps: {id: 'a'},
      })

      // Subscribing to a staleTime: 0 entry triggers one background revalidation and then stops.
      await vi.waitFor(() => {
        expect(result.current.data).toBe('DATA:2')
        expect(result.current.isFetching).toBe(false)
      })
      expect(fetchSpy).toHaveBeenCalledTimes(2)

      // Re-rendering with a fresh inline object carrying the same values must not
      // re-subscribe or trigger another fetch.
      rerender({id: 'a'})
      await act(async () => {
        await vi.runAllTimersAsync()
      })

      expect(fetchSpy).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('switches subscriptions when params change without churn on equal params', () => {
    const changes = new Map<string, Subject<void>>()
    const subscribeSpies = new Map<string, ReturnType<typeof vi.fn<() => void>>>()
    const unsubscribeSpies = new Map<string, ReturnType<typeof vi.fn<() => void>>>()
    const values = new Map<string, string>([
      ['a', 'A1'],
      ['b', 'B1'],
    ])

    const fetcher: Fetcher<[options: {id: string}], string> = {
      getState: vi.fn((_instance, options) => ({
        subscribe: (onStoreChange?: () => void) => {
          let subSpy = subscribeSpies.get(options.id)
          if (!subSpy) {
            subSpy = vi.fn<() => void>()
            subscribeSpies.set(options.id, subSpy)
          }
          subSpy()

          let unsubSpy = unsubscribeSpies.get(options.id)
          if (!unsubSpy) {
            unsubSpy = vi.fn<() => void>()
            unsubscribeSpies.set(options.id, unsubSpy)
          }

          let subject = changes.get(options.id)
          if (!subject) {
            subject = new Subject<void>()
            changes.set(options.id, subject)
          }
          const sub = subject.subscribe(() => onStoreChange?.())
          return () => {
            unsubSpy()
            sub.unsubscribe()
          }
        },
        getCurrent: (): FetcherSnapshot<string> => ({
          status: 'success',
          data: values.get(options.id)!,
          error: undefined,
          isFetching: false,
          dataUpdatedAt: 1,
        }),
        observable: throwError(() => new Error('unexpected usage of observable')),
      })),
      resolveState: vi.fn(),
      refetch: vi.fn(),
      invalidate: vi.fn(),
      invalidateAll: vi.fn(),
    }

    const useThing = createFetcherHook(fetcher)
    const {result, rerender, unmount} = renderHook(({id}: {id: string}) => useThing({id}), {
      initialProps: {id: 'a'},
    })

    expect(result.current.data).toBe('A1')
    expect(subscribeSpies.get('a')).toHaveBeenCalledTimes(1)
    expect(unsubscribeSpies.get('a')).not.toHaveBeenCalled()

    // Re-render with a fresh inline object having the same id: stays subscribed once
    rerender({id: 'a'})
    expect(subscribeSpies.get('a')).toHaveBeenCalledTimes(1)
    expect(unsubscribeSpies.get('a')).not.toHaveBeenCalled()

    // Updates on 'a' still propagate
    act(() => {
      values.set('a', 'A2')
      changes.get('a')?.next()
    })
    expect(result.current.data).toBe('A2')
    expect(subscribeSpies.get('a')).toHaveBeenCalledTimes(1)

    // Switching to 'b' unsubscribes 'a' and subscribes 'b'
    rerender({id: 'b'})
    expect(result.current.data).toBe('B1')
    expect(unsubscribeSpies.get('a')).toHaveBeenCalledTimes(1)
    expect(subscribeSpies.get('b')).toHaveBeenCalledTimes(1)

    // Updates on 'b' propagate
    act(() => {
      values.set('b', 'B2')
      changes.get('b')?.next()
    })
    expect(result.current.data).toBe('B2')

    unmount()
    expect(unsubscribeSpies.get('b')).toHaveBeenCalledTimes(1)
  })
})
