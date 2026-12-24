import {type SanityClient} from '@sanity/client'
import {type TransactionLogEventWithEffects} from '@sanity/types'
import {lastValueFrom, type Observable, of, repeat, Subject, throwError, toArray} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {getClientState} from '../client/clientStore'
import {createSanityInstance, type SanityInstance} from '../store/createSanityInstance'
import {type HistoryEventRange} from './historyEventMeta'
import {fetchHistoryWindow, type HistoryWindowLoadResult} from './historyWindowLoader'
import {loadHistoryWindow, observeHistoryWindow} from './historyWindowStore'

vi.mock('../client/clientStore', () => ({getClientState: vi.fn()}))

const DOCUMENT_ID = 'drafts.book-1'
const RANGE: HistoryEventRange = {
  documentId: DOCUMENT_ID,
  fromTransaction: 'tx-0',
  toTransaction: 'tx-2',
  open: false,
}

function transaction(
  index: number,
  state: 'created' | 'modified' | 'deleted' | 'noop' = 'modified',
  documentId = DOCUMENT_ID,
): TransactionLogEventWithEffects {
  return {
    id: `tx-${index}`,
    author: 'author',
    timestamp: new Date(Date.parse('2026-12-01T10:00:00Z') + index * 1000).toISOString(),
    documentIDs: [documentId],
    effects:
      state === 'noop'
        ? {}
        : {
            [documentId]: {
              apply: state === 'deleted' ? [0, null] : [1],
              revert: state === 'created' ? [0, null] : [1],
            },
          },
  }
}

function ndjson(transactions: TransactionLogEventWithEffects[]) {
  return transactions.map((entry) => JSON.stringify(entry)).join('\n')
}

function createClient(length = 3) {
  const transactions = Array.from({length}, (_, index) =>
    transaction(index, index === 0 ? 'created' : 'modified'),
  )
  const request = vi.fn(({query}: {query: Record<string, string>}): Observable<unknown> => {
    const from = transactions.findIndex((entry) => entry.id === query['fromTransaction'])
    const to = transactions.findIndex((entry) => entry.id === query['toTransaction'])
    const entries = transactions.slice(Math.max(0, from), to < 0 ? undefined : to + 1)
    if (query['reverse'] === 'true') entries.reverse()
    return of(ndjson(entries.slice(0, Number(query['limit']))))
  })
  const client = {
    getDataUrl: (_operation: string, path: string) => `/history/${path}`,
    observable: {request},
  } as unknown as SanityClient
  return {client, request, transactions}
}

let instance: SanityInstance
let instances: SanityInstance[]
let server: ReturnType<typeof createClient>

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  instance = createSanityInstance({projectId: 'project', dataset: 'production'})
  instances = [instance]
  server = createClient()
  vi.mocked(getClientState).mockImplementation(() => ({
    observable: of(server.client),
    getCurrent: () => server.client,
    subscribe: () => () => {},
  }))
})

afterEach(() => {
  for (const current of instances) current.dispose()
  vi.useRealTimers()
})

describe('closed transaction window loading', () => {
  it('fetches inclusive known bounds and proves both endpoints, preserving chronological order', async () => {
    const result = await lastValueFrom(fetchHistoryWindow(server.client, RANGE))
    expect(result).toMatchObject({
      documentId: DOCUMENT_ID,
      fromTransaction: 'tx-0',
      toTransaction: 'tx-2',
      complete: true,
      exhausted: false,
    })
    expect(result.transactions).toEqual(server.transactions)
    expect(server.request).toHaveBeenCalledWith({
      url: `/history/transactions/${DOCUMENT_ID}`,
      query: {
        excludeContent: 'true',
        excludeMutations: 'true',
        includeIdentifiedDocumentsOnly: 'true',
        effectFormat: 'mendoza',
        limit: '50',
        fromTransaction: 'tx-0',
        toTransaction: 'tx-2',
      },
      tag: 'history.transactions',
    })
  })

  it.each(['opening', 'ending', 'both'] as const)(
    'keeps a short range incomplete when %s bounds are unavailable',
    async (missing) => {
      if (missing === 'opening') server.transactions.shift()
      if (missing === 'ending') server.transactions.pop()
      if (missing === 'both') server.transactions.splice(0)
      const result = await lastValueFrom(fetchHistoryWindow(server.client, RANGE))
      expect(result.complete).toBe(false)
      expect(result.exhausted).toBe(true)
      expect(result.error).toBeUndefined()
      expect(result.transactions).toEqual(server.transactions)
    },
  )

  it('loads a single-transaction window including the creation effect', async () => {
    const result = await lastValueFrom(
      fetchHistoryWindow(server.client, {...RANGE, toTransaction: 'tx-0'}),
    )
    expect(result.complete).toBe(true)
    expect(result.transactions).toEqual([transaction(0, 'created')])
  })

  it('emits progressive pages and leaves a capped range resumable without an error', async () => {
    server = createClient(120)
    const range = {...RANGE, toTransaction: 'tx-119'}
    const first = await lastValueFrom(
      fetchHistoryWindow(server.client, range, undefined, 2).pipe(toArray()),
    )
    expect(first.map((result) => result.transactions.length)).toEqual([50, 99])
    expect(first[1]).toMatchObject({nextCursor: 'tx-98', complete: false, exhausted: false})
    expect(first[1]?.error).toBeUndefined()
    const resumed = await lastValueFrom(fetchHistoryWindow(server.client, range, first[1]))
    expect(resumed.complete).toBe(true)
    expect(resumed.transactions).toEqual(server.transactions)
    expect(server.request).toHaveBeenCalledTimes(3)
  })

  it('bounds a default load to ten pages', async () => {
    server = createClient(550)
    const result = await lastValueFrom(
      fetchHistoryWindow(server.client, {...RANGE, toTransaction: 'tx-549'}),
    )
    expect(server.request).toHaveBeenCalledTimes(10)
    expect(result.transactions).toHaveLength(491)
    expect(result).toMatchObject({complete: false, exhausted: false, nextCursor: 'tx-490'})
    expect(result.error).toBeUndefined()
  })

  it.each([false, true])(
    'completes on a full final page without an extra request (reverse: %s)',
    async (reverse) => {
      server = createClient(50)
      const result = await lastValueFrom(
        fetchHistoryWindow(server.client, {
          ...RANGE,
          fromTransaction: reverse ? undefined : 'tx-0',
          toTransaction: 'tx-49',
        }),
      )
      expect(result.complete).toBe(true)
      expect(server.request).toHaveBeenCalledOnce()
    },
  )

  it('discovers an unknown creation backward across batches without crossing into an older lifecycle', async () => {
    server = createClient(120)
    server.transactions[10] = transaction(10, 'deleted')
    server.transactions[11] = transaction(11, 'created')
    const range = {...RANGE, fromTransaction: undefined, toTransaction: 'tx-119'}
    let result = await lastValueFrom(fetchHistoryWindow(server.client, range, undefined, 1))
    expect(result).toMatchObject({nextCursor: 'tx-70', complete: false, exhausted: false})
    expect(result.transactions).toEqual(server.transactions.slice(70))
    result = await lastValueFrom(fetchHistoryWindow(server.client, range, result, 1))
    expect(result).toMatchObject({nextCursor: 'tx-21', complete: false, exhausted: false})
    result = await lastValueFrom(fetchHistoryWindow(server.client, range, result, 1))
    expect(result).toMatchObject({fromTransaction: 'tx-11', complete: true, exhausted: false})
    expect(result.transactions).toEqual(server.transactions.slice(11))
    expect(server.request).toHaveBeenLastCalledWith(
      expect.objectContaining({
        query: expect.objectContaining({reverse: 'true', toTransaction: 'tx-21'}),
      }),
    )
    expect(server.request.mock.calls[0]?.[0].query['fromTransaction']).toBeUndefined()
  })

  it('uses only creation effects on the target copy as an opening', async () => {
    server.transactions[1] = transaction(1, 'created', 'other-copy')
    const result = await lastValueFrom(
      fetchHistoryWindow(server.client, {...RANGE, fromTransaction: undefined}),
    )
    expect(result.complete).toBe(true)
    expect(result.fromTransaction).toBe('tx-0')
  })

  it('does not treat a short reverse page as proof of an unavailable creation', async () => {
    server.transactions.shift()
    const result = await lastValueFrom(
      fetchHistoryWindow(server.client, {...RANGE, fromTransaction: undefined}),
    )
    expect(result).toMatchObject({complete: false, exhausted: true})
    expect(result.fromTransaction).toBeUndefined()
    expect(result.transactions).toEqual(server.transactions)
  })

  it('stops backward discovery at a deletion instead of using an older creation', async () => {
    server.transactions[1] = transaction(1, 'deleted')
    const result = await lastValueFrom(
      fetchHistoryWindow(server.client, {...RANGE, fromTransaction: undefined}),
    )
    expect(result).toMatchObject({complete: false, exhausted: true})
    expect(result.fromTransaction).toBeUndefined()
    expect(result.transactions).toEqual([transaction(2)])
  })

  it('requires the ending revision even when backward discovery finds a creation', async () => {
    server.transactions.pop()
    const result = await lastValueFrom(
      fetchHistoryWindow(server.client, {...RANGE, fromTransaction: undefined}),
    )
    expect(result).toMatchObject({fromTransaction: 'tx-0', complete: false, exhausted: true})
  })

  it.each([false, true])(
    'preserves pages and the cursor after a continuation failure (reverse: %s)',
    async (reverse) => {
      server = createClient(80)
      const range = {
        ...RANGE,
        fromTransaction: reverse ? undefined : 'tx-0',
        toTransaction: 'tx-79',
      }
      const continuation = new Subject<unknown>()
      const failure = new Error('unavailable')
      const initialPage = reverse
        ? server.transactions.slice(30).reverse()
        : server.transactions.slice(0, 50)
      server.request.mockReturnValueOnce(of(ndjson(initialPage))).mockReturnValueOnce(continuation)
      const pending = lastValueFrom(fetchHistoryWindow(server.client, range).pipe(toArray()))
      continuation.error(failure)
      const progress = await pending
      expect(progress).toHaveLength(2)
      expect(progress[1]).toEqual({...progress[0], error: failure})
      expect(progress[1]?.nextCursor).toBe(reverse ? 'tx-30' : 'tx-49')
      const result = await lastValueFrom(fetchHistoryWindow(server.client, range, progress[1]))
      expect(result.complete).toBe(true)
      expect(result.error).toBeUndefined()
      expect(result.transactions).toEqual(server.transactions)
    },
  )

  it.each([false, true])(
    'stops repeated raw cursors with an error (reverse: %s)',
    async (reverse) => {
      server = createClient(120)
      const entries = reverse
        ? server.transactions.slice(70).reverse()
        : server.transactions.slice(0, 50)
      server.request.mockReturnValue(of(ndjson(entries)))
      const result = await lastValueFrom(
        fetchHistoryWindow(server.client, {
          ...RANGE,
          fromTransaction: reverse ? undefined : 'tx-0',
          toTransaction: 'tx-119',
        }),
      )
      expect(result.complete).toBe(false)
      expect(result.error).toEqual(new Error('History window pagination did not advance.'))
      expect(server.request).toHaveBeenCalledTimes(2)
      expect(result.transactions).toHaveLength(50)
    },
  )
})

describe('closed transaction window cache', () => {
  it('continues subscribed windows across batches and retains them until the last reader leaves', async () => {
    server = createClient(120)
    const options = {range: {...RANGE, toTransaction: 'tx-119'}, maxPages: 1}
    const progress: HistoryWindowLoadResult[] = []
    const stop = observeHistoryWindow(instance, options).subscribe((result) =>
      progress.push(result),
    )
    expect(progress.map((result) => result.transactions.length)).toEqual([50])
    await vi.advanceTimersByTimeAsync(1)
    expect(progress.at(-1)?.complete).toBe(true)
    expect(progress.map((result) => result.transactions.length)).toEqual([50, 99, 120])
    await vi.advanceTimersByTimeAsync(600_000)
    await lastValueFrom(loadHistoryWindow(instance, options))
    expect(server.request).toHaveBeenCalledTimes(3)
    stop.unsubscribe()
    await vi.advanceTimersByTimeAsync(300_000)
    await lastValueFrom(loadHistoryWindow(instance, options))
    expect(server.request).toHaveBeenCalledTimes(4)
  })

  it('cancels a queued continuation and resumes its retained cursor on a later subscription', async () => {
    server = createClient(120)
    const options = {range: {...RANGE, toTransaction: 'tx-119'}, maxPages: 1}
    const stop = observeHistoryWindow(instance, options).subscribe()
    stop.unsubscribe()
    await vi.advanceTimersByTimeAsync(1)
    expect(server.request).toHaveBeenCalledOnce()
    const progress: HistoryWindowLoadResult[] = []
    const resumed = observeHistoryWindow(instance, options).subscribe((result) =>
      progress.push(result),
    )
    expect(progress[0]?.transactions).toHaveLength(50)
    await vi.advanceTimersByTimeAsync(1)
    expect(progress.at(-1)?.complete).toBe(true)
    expect(server.request.mock.calls[1]?.[0].query['fromTransaction']).toBe('tx-49')
    resumed.unsubscribe()
  })

  it('keeps failed observers synchronized with a separate retry without retrying in a loop', async () => {
    const failure = new Error('offline')
    server.request.mockReturnValueOnce(throwError(() => failure))
    const progress: HistoryWindowLoadResult[] = []
    const stop = observeHistoryWindow(instance, {range: RANGE}).subscribe((result) =>
      progress.push(result),
    )
    expect(progress.at(-1)?.error).toBe(failure)
    await vi.advanceTimersByTimeAsync(600_000)
    expect(server.request).toHaveBeenCalledOnce()
    await lastValueFrom(loadHistoryWindow(instance, {range: RANGE}))
    expect(progress.at(-1)?.complete).toBe(true)
    expect(progress.at(-1)?.error).toBeUndefined()
    stop.unsubscribe()
  })

  it('does not automatically restart an exhausted incomplete window', async () => {
    server.transactions.shift()
    const progress: HistoryWindowLoadResult[] = []
    const stop = observeHistoryWindow(instance, {range: RANGE}).subscribe((result) =>
      progress.push(result),
    )
    expect(progress.at(-1)).toMatchObject({complete: false, exhausted: true})
    await vi.advanceTimersByTimeAsync(600_000)
    expect(server.request).toHaveBeenCalledOnce()
    stop.unsubscribe()
  })

  it('seeds fixed windows from contiguous open progress and fetches only their missing tail', async () => {
    const result = await lastValueFrom(
      loadHistoryWindow(instance, {
        range: RANGE,
        preloaded: {
          transactions: server.transactions.slice(0, 2),
          nextCursor: 'tx-1',
          complete: true,
        },
      }),
    )
    expect(result.complete).toBe(true)
    expect(result.transactions).toEqual(server.transactions)
    expect(server.request.mock.calls[0]?.[0].query['fromTransaction']).toBe('tx-1')
  })

  it('reuses fully cached subranges without including effects outside the bounds', async () => {
    const result = await lastValueFrom(
      loadHistoryWindow(instance, {
        range: {...RANGE, fromTransaction: 'tx-1', toTransaction: 'tx-1'},
        preloaded: {transactions: server.transactions, nextCursor: 'tx-2', complete: true},
      }),
    )
    expect(result.complete).toBe(true)
    expect(result.transactions).toEqual([transaction(1)])
    expect(server.request).not.toHaveBeenCalled()
  })

  it('detects a cursor cycle across separate bounded loads', async () => {
    server = createClient(120)
    const range = {...RANGE, toTransaction: 'tx-119'}
    let result = await lastValueFrom(fetchHistoryWindow(server.client, range, undefined, 1))
    result = await lastValueFrom(fetchHistoryWindow(server.client, range, result, 1))
    server.request.mockReturnValueOnce(of(ndjson(server.transactions.slice(0, 50))))
    result = await lastValueFrom(fetchHistoryWindow(server.client, range, result, 1))
    expect(result.error).toEqual(new Error('History window pagination did not advance.'))
    expect(result.nextCursor).toBe('tx-98')
    expect(result.transactions).toHaveLength(99)
  })

  it('reuses a proven-complete result without requesting a client or revalidating', async () => {
    const result = await lastValueFrom(loadHistoryWindow(instance, {range: RANGE}))
    await vi.advanceTimersByTimeAsync(299_999)
    expect(await lastValueFrom(loadHistoryWindow(instance, {range: {...RANGE}}))).toBe(result)
    await vi.advanceTimersByTimeAsync(299_999)
    expect(await lastValueFrom(loadHistoryWindow(instance, {range: RANGE}))).toBe(result)
    expect(server.request).toHaveBeenCalledOnce()
    expect(getClientState).toHaveBeenCalledOnce()
  })

  it('collects unused windows and cancels cleanup when reused', async () => {
    await lastValueFrom(loadHistoryWindow(instance, {range: RANGE}))
    await vi.advanceTimersByTimeAsync(300_000)
    await lastValueFrom(loadHistoryWindow(instance, {range: RANGE}))
    expect(server.request).toHaveBeenCalledTimes(2)
  })

  it('does not cache incomplete results as permanently fresh and resumes capped batches', async () => {
    server = createClient(120)
    const options = {range: {...RANGE, toTransaction: 'tx-119'}, maxPages: 1}
    const first = await lastValueFrom(loadHistoryWindow(instance, options))
    expect(first.complete).toBe(false)
    const second = await lastValueFrom(loadHistoryWindow(instance, options))
    expect(second).toMatchObject({nextCursor: 'tx-98', complete: false})
    const third = await lastValueFrom(loadHistoryWindow(instance, options))
    expect(third.complete).toBe(true)
    expect(third.transactions).toEqual(server.transactions)
    expect(await lastValueFrom(loadHistoryWindow(instance, options))).toBe(third)
    expect(server.request).toHaveBeenCalledTimes(3)
  })

  it('supports immediate continuation after a bounded batch completes', async () => {
    server = createClient(120)
    const progress = await lastValueFrom(
      loadHistoryWindow(instance, {
        range: {...RANGE, toTransaction: 'tx-119'},
        maxPages: 1,
      }).pipe(repeat(3), toArray()),
    )
    expect(progress.map((result) => result.transactions.length)).toEqual([50, 99, 120])
    expect(progress.at(-1)?.complete).toBe(true)
    expect(server.request).toHaveBeenCalledTimes(3)
  })

  it('restarts exhausted ranges at their original bounds when history becomes available', async () => {
    server.transactions.shift()
    const first = await lastValueFrom(loadHistoryWindow(instance, {range: RANGE}))
    expect(first.complete).toBe(false)
    server.transactions.unshift(transaction(0, 'created'))
    const second = await lastValueFrom(loadHistoryWindow(instance, {range: RANGE}))
    expect(second.complete).toBe(true)
    expect(second.transactions).toEqual(server.transactions)
    expect(server.request).toHaveBeenLastCalledWith(
      expect.objectContaining({
        query: expect.objectContaining({fromTransaction: 'tx-0', toTransaction: 'tx-2'}),
      }),
    )
  })

  it('preserves exhausted progress when acquiring a client fails before retrying', async () => {
    server.transactions.shift()
    const partial = await lastValueFrom(loadHistoryWindow(instance, {range: RANGE}))
    const failure = new Error('client unavailable')
    vi.mocked(getClientState).mockImplementationOnce(() => {
      throw failure
    })
    const failed = await lastValueFrom(loadHistoryWindow(instance, {range: RANGE}))
    expect(failed).toEqual({...partial, error: failure})
    server.transactions.unshift(transaction(0, 'created'))
    const result = await lastValueFrom(loadHistoryWindow(instance, {range: RANGE}))
    expect(result.complete).toBe(true)
    expect(result.transactions).toEqual(server.transactions)
  })

  it('reuses discovered complete windows when the opening becomes known', async () => {
    const result = await lastValueFrom(
      loadHistoryWindow(instance, {range: {...RANGE, fromTransaction: undefined}}),
    )
    expect(result.fromTransaction).toBe('tx-0')
    expect(await lastValueFrom(loadHistoryWindow(instance, {range: RANGE}))).toBe(result)
    expect(server.request).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(300_000)
    await lastValueFrom(loadHistoryWindow(instance, {range: RANGE}))
    expect(server.request).toHaveBeenCalledTimes(2)
  })

  it('isolates cache entries by resource, document copy, and both bounds', async () => {
    const resource = {projectId: 'project', dataset: 'other'}
    for (const options of [
      {range: RANGE},
      {range: {...RANGE, fromTransaction: 'tx-1'}},
      {range: {...RANGE, toTransaction: 'tx-1'}},
      {range: {...RANGE, documentId: 'versions.release.book-1'}},
      {range: RANGE, resource},
    ])
      await lastValueFrom(loadHistoryWindow(instance, options))
    expect(server.request).toHaveBeenCalledTimes(5)
    await lastValueFrom(loadHistoryWindow(instance, {range: RANGE, resource: {...resource}}))
    expect(server.request).toHaveBeenCalledTimes(5)
  })

  it('shares in-flight pages between subscribers and keeps fetching when one leaves', () => {
    server = createClient(60)
    const firstPage = new Subject<unknown>()
    const secondPage = new Subject<unknown>()
    server.request.mockReturnValueOnce(firstPage).mockReturnValueOnce(secondPage)
    const options = {range: {...RANGE, toTransaction: 'tx-59'}}
    const first: HistoryWindowLoadResult[] = []
    const second: HistoryWindowLoadResult[] = []
    const stopFirst = loadHistoryWindow(instance, options).subscribe((result) => first.push(result))
    const stopSecond = loadHistoryWindow(instance, options).subscribe((result) =>
      second.push(result),
    )
    expect(server.request).toHaveBeenCalledOnce()
    firstPage.next(ndjson(server.transactions.slice(0, 50)))
    firstPage.complete()
    expect(first).toHaveLength(1)
    expect(second).toHaveLength(1)
    stopFirst.unsubscribe()
    expect(secondPage.observed).toBe(true)
    secondPage.next(ndjson(server.transactions.slice(49)))
    secondPage.complete()
    expect(second.at(-1)?.transactions).toEqual(server.transactions)
    expect(second.at(-1)?.complete).toBe(true)
    stopSecond.unsubscribe()
  })

  it('preserves emitted progress when the last subscriber cancels an in-flight page', async () => {
    server = createClient(60)
    const continuation = new Subject<unknown>()
    server.request
      .mockReturnValueOnce(of(ndjson(server.transactions.slice(0, 50))))
      .mockReturnValueOnce(continuation)
    const options = {range: {...RANGE, toTransaction: 'tx-59'}}
    const stop = loadHistoryWindow(instance, options).subscribe()
    stop.unsubscribe()
    expect(continuation.observed).toBe(false)
    const result = await lastValueFrom(loadHistoryWindow(instance, options))
    expect(result.complete).toBe(true)
    expect(result.transactions).toEqual(server.transactions)
    expect(server.request.mock.calls[2]?.[0].query['fromTransaction']).toBe('tx-49')
  })

  it('retains failed progress and clears the error on a successful retry', async () => {
    server = createClient(60)
    const failure = new Error('unavailable')
    server.request
      .mockReturnValueOnce(of(ndjson(server.transactions.slice(0, 50))))
      .mockReturnValueOnce(throwError(() => failure))
    const options = {range: {...RANGE, toTransaction: 'tx-59'}}
    const failed = await lastValueFrom(loadHistoryWindow(instance, options))
    expect(failed).toMatchObject({complete: false, nextCursor: 'tx-49', error: failure})
    expect(failed.transactions).toHaveLength(50)
    const result = await lastValueFrom(loadHistoryWindow(instance, options))
    expect(result.complete).toBe(true)
    expect(result.error).toBeUndefined()
    expect(result.transactions).toEqual(server.transactions)
  })

  it('shares cached windows across instances with the same resource', async () => {
    const other = createSanityInstance({resource: {projectId: 'project', dataset: 'production'}})
    instances.push(other)
    const result = await lastValueFrom(loadHistoryWindow(instance, {range: RANGE}))
    expect(await lastValueFrom(loadHistoryWindow(other, {range: RANGE}))).toBe(result)
    instance.dispose()
    expect(await lastValueFrom(loadHistoryWindow(other, {range: RANGE}))).toBe(result)
    expect(server.request).toHaveBeenCalledOnce()
  })

  it('cancels in-flight requests when the owning instance is disposed', () => {
    const pending = new Subject<unknown>()
    server.request.mockReturnValue(pending)
    loadHistoryWindow(instance, {range: RANGE}).subscribe()
    expect(pending.observed).toBe(true)
    instance.dispose()
    expect(pending.observed).toBe(false)
  })

  it('rejects open windows before fetching', () => {
    expect(() => loadHistoryWindow(instance, {range: {...RANGE, open: true}})).toThrow(
      'closed range',
    )
    expect(server.request).not.toHaveBeenCalled()
  })

  it.each([0, -1, 1.5, Infinity, NaN])('rejects invalid batch size %s', (maxPages) => {
    expect(() => loadHistoryWindow(instance, {range: RANGE, maxPages})).toThrow(RangeError)
    expect(server.request).not.toHaveBeenCalled()
  })
})
