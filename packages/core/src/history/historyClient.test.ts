import {type SanityClient} from '@sanity/client'
import {type TransactionLogEventWithEffects} from '@sanity/types'
import {lastValueFrom, of, Subject, toArray} from 'rxjs'
import {describe, expect, it, vi} from 'vitest'

import {
  fetchDocumentsHistoryEvents,
  fetchDocumentTransactions,
  getEffectState,
  type RawDocumentHistoryEvent,
  type TransactionLoadResult,
} from './historyClient'

function createMockClient(responses: unknown | unknown[]) {
  const queue = Array.isArray(responses) ? [...responses] : [responses]
  const request = vi.fn(() => of(queue.length > 1 ? queue.shift() : queue[0]))
  const getDataUrl = vi.fn((op: string, path: string) => `/data/${op}/production/${path}`)
  const client = {
    getDataUrl,
    observable: {request},
  } as unknown as SanityClient
  return {client, request, getDataUrl}
}

function makeTx(id: string, index = 0): TransactionLogEventWithEffects {
  const seconds = String(index % 60).padStart(2, '0')
  const minutes = String(Math.floor(index / 60)).padStart(2, '0')
  return {
    id,
    author: 'p1',
    timestamp: `2026-12-01T20:${minutes}:${seconds}Z`,
    documentIDs: ['drafts.book-1'],
    effects: {
      'drafts.book-1': {apply: [1, 'title', 'Updated'], revert: [1, 'title', 'Prev']},
    },
  }
}

describe('historyClient', () => {
  describe('getEffectState', () => {
    it('classifies missing, deleted, created, and modified Mendoza effects', () => {
      expect(getEffectState(undefined)).toBe('noop')
      expect(getEffectState({apply: [0, null], revert: [0, {_id: 'a'}]})).toBe('deleted')
      expect(getEffectState({apply: [0, {_id: 'a'}], revert: [0, null]})).toBe('created')
      expect(getEffectState({apply: [1, 'title', 'New'], revert: [1, 'title', 'Old']})).toBe(
        'modified',
      )
    })
  })

  describe('fetchDocumentsHistoryEvents', () => {
    it('requests /events/documents/<encodedIds> with history.events tag and query params', async () => {
      const rawEvent: RawDocumentHistoryEvent = {
        type: 'publishDocumentVersion',
        author: 'p3q7gJsGh',
        timestamp: '2026-12-01T19:50:06Z',
        documentId: 'book-1',
        revisionId: 'pub-1',
        versionId: 'drafts.book-1',
        versionRevisionId: 'draft-rev-2',
        publishCause: 'document.publish',
      }
      const {client, request} = createMockClient({
        events: {'book-1': [rawEvent], 'drafts.book-1': []},
        nextCursor: 'cursor-2',
      })

      const result = await lastValueFrom(
        fetchDocumentsHistoryEvents(client, {
          documentIds: ['book-1', 'drafts.book-1'],
          limit: 20,
          nextCursor: 'cursor-1',
        }),
      )

      expect(request).toHaveBeenCalledWith({
        url: '/data/history/production/events/documents/book-1,drafts.book-1',
        query: {limit: '20', nextCursor: 'cursor-1'},
        tag: 'history.events',
      })
      expect(result).toEqual({
        eventsByDocument: {'book-1': [rawEvent], 'drafts.book-1': []},
        nextCursor: 'cursor-2',
      })
    })

    it('defaults missing events and nextCursor cleanly', async () => {
      const {client, request} = createMockClient({})

      const result = await lastValueFrom(
        fetchDocumentsHistoryEvents(client, {documentIds: ['book-1']}),
      )

      expect(request).toHaveBeenCalledWith({
        url: '/data/history/production/events/documents/book-1',
        query: {},
        tag: 'history.events',
      })
      expect(result).toEqual({eventsByDocument: {}, nextCursor: ''})
    })
  })

  describe('fetchDocumentTransactions', () => {
    it('parses NDJSON lines and sends expected query params and history.transactions tag', async () => {
      const tx1 = makeTx('tx-1', 1)
      const tx2 = makeTx('tx-2', 2)
      const ndjson = `${JSON.stringify(tx1)}\n\n${JSON.stringify(tx2)}\n`
      const {client, request} = createMockClient(ndjson)

      const result = await lastValueFrom(
        fetchDocumentTransactions(client, {
          targetDocumentId: 'drafts.book-1',
          fromTransaction: 'tx-1',
          toTransaction: 'tx-9',
        }),
      )

      expect(request).toHaveBeenCalledWith({
        url: '/data/history/production/transactions/drafts.book-1',
        query: {
          excludeContent: 'true',
          excludeMutations: 'true',
          includeIdentifiedDocumentsOnly: 'true',
          effectFormat: 'mendoza',
          limit: '50',
          fromTransaction: 'tx-1',
          toTransaction: 'tx-9',
        },
        tag: 'history.transactions',
      })
      expect(result).toEqual({transactions: [tx1, tx2], nextCursor: 'tx-2', complete: true})
    })

    it('handles a single pre-parsed JSON object and empty responses', async () => {
      const tx1 = makeTx('tx-1', 1)
      const {client: singleClient} = createMockClient(tx1)
      await expect(
        lastValueFrom(fetchDocumentTransactions(singleClient, {targetDocumentId: 'drafts.book-1'})),
      ).resolves.toEqual({transactions: [tx1], nextCursor: 'tx-1', complete: true})

      const {client: emptyClient} = createMockClient('')
      await expect(
        lastValueFrom(fetchDocumentTransactions(emptyClient, {targetDocumentId: 'drafts.book-1'})),
      ).resolves.toEqual({transactions: [], nextCursor: undefined, complete: true})
    })

    it('skips the leading cursor entry on page 1 when skipFromCursor is true', async () => {
      const tx1 = makeTx('tx-1', 1)
      const tx2 = makeTx('tx-2', 2)
      const {client} = createMockClient(`${JSON.stringify(tx1)}\n${JSON.stringify(tx2)}\n`)

      const result = await lastValueFrom(
        fetchDocumentTransactions(client, {
          targetDocumentId: 'drafts.book-1',
          fromTransaction: 'tx-1',
          skipFromCursor: true,
        }),
      )

      expect(result).toEqual({transactions: [tx2], nextCursor: 'tx-2', complete: true})
    })

    it('paginates forward across 50-item pages and deduplicates the boundary cursor', async () => {
      const page1Txs = Array.from({length: 50}, (_, i) => makeTx(`tx-${i}`, i))
      const page2Txs = [page1Txs[49]!, makeTx('tx-50', 50), makeTx('tx-51', 51)]
      const page1Ndjson = page1Txs.map((tx) => JSON.stringify(tx)).join('\n')
      const page2Ndjson = page2Txs.map((tx) => JSON.stringify(tx)).join('\n')

      const {client, request} = createMockClient([page1Ndjson, page2Ndjson])

      const result = await lastValueFrom(
        fetchDocumentTransactions(client, {
          targetDocumentId: 'drafts.book-1',
          fromTransaction: 'tx-0',
        }),
      )

      expect(request).toHaveBeenCalledTimes(2)
      expect(request).toHaveBeenNthCalledWith(2, {
        url: '/data/history/production/transactions/drafts.book-1',
        query: {
          excludeContent: 'true',
          excludeMutations: 'true',
          includeIdentifiedDocumentsOnly: 'true',
          effectFormat: 'mendoza',
          limit: '50',
          fromTransaction: 'tx-49',
        },
        tag: 'history.transactions',
      })
      expect(result.transactions).toHaveLength(52)
      expect(result.transactions[0]?.id).toBe('tx-0')
      expect(result.transactions[49]?.id).toBe('tx-49')
      expect(result.transactions[50]?.id).toBe('tx-50')
      expect(result.transactions[51]?.id).toBe('tx-51')
    })

    it('stops paginating when lastRawId reaches toTransaction', async () => {
      const page1Txs = Array.from({length: 50}, (_, i) => makeTx(`tx-${i}`, i))
      const page1Ndjson = page1Txs.map((tx) => JSON.stringify(tx)).join('\n')
      const {client, request} = createMockClient(page1Ndjson)

      const result = await lastValueFrom(
        fetchDocumentTransactions(client, {
          targetDocumentId: 'drafts.book-1',
          fromTransaction: 'tx-0',
          toTransaction: 'tx-49',
        }),
      )

      expect(request).toHaveBeenCalledTimes(1)
      expect(result.transactions).toHaveLength(50)
    })

    it('reports an error without completing when a stream entry contains an error payload', async () => {
      const {client: ndjsonErrClient} = createMockClient(
        `${JSON.stringify(makeTx('tx-1'))}\n${JSON.stringify({error: {description: 'Retention limit exceeded'}})}\n`,
      )
      await expect(
        lastValueFrom(
          fetchDocumentTransactions(ndjsonErrClient, {targetDocumentId: 'drafts.book-1'}),
        ),
      ).resolves.toMatchObject({
        transactions: [],
        complete: false,
        error: new Error('Retention limit exceeded'),
      })

      const {client: objErrClient} = createMockClient({error: 'Forbidden'})
      await expect(
        lastValueFrom(fetchDocumentTransactions(objErrClient, {targetDocumentId: 'drafts.book-1'})),
      ).resolves.toMatchObject({transactions: [], complete: false, error: new Error('Forbidden')})
    })
  })
})

describe('bounded transaction paging', () => {
  function fullPage(start: number): string {
    return Array.from({length: 50}, (_, i) => JSON.stringify(makeTx(`tx-${start + i}`))).join('\n')
  }

  it('stops after ten pages by default and reports more to load', async () => {
    const {client, request} = createMockClient(Array.from({length: 11}, (_, i) => fullPage(i * 49)))
    const result = await lastValueFrom(
      fetchDocumentTransactions(client, {targetDocumentId: 'drafts.book-1'}),
    )
    expect(request).toHaveBeenCalledTimes(10)
    expect(result.complete).toBe(false)
    expect(result.transactions).toHaveLength(491)
    expect(result.transactions.at(-1)?.id).toBe('tx-490')
  })

  it('honors a custom cap without fetching another page', async () => {
    const {client, request} = createMockClient([fullPage(0), fullPage(49), fullPage(98)])
    const result = await lastValueFrom(
      fetchDocumentTransactions(client, {targetDocumentId: 'drafts.book-1', maxPages: 2}),
    )
    expect(request).toHaveBeenCalledTimes(2)
    expect(result.complete).toBe(false)
    expect(result.transactions).toHaveLength(99)
  })

  it('completes when the final allowed page reaches the requested endpoint', async () => {
    const {client, request} = createMockClient(fullPage(0))
    const result = await lastValueFrom(
      fetchDocumentTransactions(client, {
        targetDocumentId: 'drafts.book-1',
        maxPages: 1,
        toTransaction: 'tx-49',
      }),
    )
    expect(request).toHaveBeenCalledTimes(1)
    expect(result.complete).toBe(true)
  })

  it('completes when the final allowed page is short', async () => {
    const {client} = createMockClient([fullPage(0), JSON.stringify(makeTx('tx-49'))])
    const result = await lastValueFrom(
      fetchDocumentTransactions(client, {targetDocumentId: 'drafts.book-1', maxPages: 2}),
    )
    expect(result.complete).toBe(true)
    expect(result.transactions).toHaveLength(50)
  })

  it('stops when the cursor does not advance', async () => {
    const {client, request} = createMockClient(fullPage(0))
    const result = await lastValueFrom(
      fetchDocumentTransactions(client, {
        targetDocumentId: 'drafts.book-1',
        fromTransaction: 'tx-49',
      }),
    )
    expect(request).toHaveBeenCalledTimes(1)
    expect(result.complete).toBe(false)
    expect(result.nextCursor).toBe('tx-49')
    expect(result.error).toEqual(new Error('History transaction pagination did not advance.'))
  })

  it('emits each page and preserves progress when a later request fails, ready for retry', async () => {
    const {client, request} = createMockClient(fullPage(0))
    const continuation = new Subject<unknown>()
    request.mockReturnValueOnce(of(fullPage(0))).mockReturnValueOnce(continuation)
    const progress: TransactionLoadResult[] = []
    const done = vi.fn()
    fetchDocumentTransactions(client, {targetDocumentId: 'drafts.book-1'}).subscribe({
      next: (result) => progress.push(result),
      complete: done,
    })
    expect(progress).toHaveLength(1)
    expect(progress[0]).toMatchObject({nextCursor: 'tx-49', complete: false})
    expect(done).not.toHaveBeenCalled()
    const failure = new Error('unavailable')
    continuation.error(failure)
    expect(done).toHaveBeenCalledOnce()
    expect(progress).toHaveLength(2)
    expect(progress[1]).toEqual({...progress[0], error: failure})
    request.mockReturnValueOnce(of(JSON.stringify(makeTx('tx-50'))))
    const retried = await lastValueFrom(
      fetchDocumentTransactions(client, {
        targetDocumentId: 'drafts.book-1',
        fromTransaction: progress[1]!.nextCursor,
        skipFromCursor: true,
      }),
    )
    expect(retried).toEqual({transactions: [makeTx('tx-50')], nextCursor: 'tx-50', complete: true})
    expect(request).toHaveBeenLastCalledWith(
      expect.objectContaining({
        query: expect.objectContaining({fromTransaction: 'tx-49'}),
      }),
    )
  })

  it('cancels an in-flight page without mutating previously emitted progress', () => {
    const {client, request} = createMockClient(fullPage(0))
    const continuation = new Subject<unknown>()
    request.mockReturnValueOnce(of(fullPage(0))).mockReturnValueOnce(continuation)
    const progress: TransactionLoadResult[] = []
    const subscription = fetchDocumentTransactions(client, {
      targetDocumentId: 'drafts.book-1',
    }).subscribe((result) => progress.push(result))
    subscription.unsubscribe()
    expect(continuation.observed).toBe(false)
    continuation.next(fullPage(49))
    expect(progress).toHaveLength(1)
    expect(progress[0]?.transactions).toHaveLength(50)
    expect(progress[0]?.nextCursor).toBe('tx-49')
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('resumes a bounded batch without duplicating overlapping transactions', async () => {
    const {client, request} = createMockClient([fullPage(0), fullPage(49)])
    const first = await lastValueFrom(
      fetchDocumentTransactions(client, {
        targetDocumentId: 'drafts.book-1',
        maxPages: 1,
      }),
    )
    expect(first).toMatchObject({nextCursor: 'tx-49', complete: false})
    expect(first.error).toBeUndefined()
    const second = await lastValueFrom(
      fetchDocumentTransactions(client, {
        targetDocumentId: 'drafts.book-1',
        maxPages: 1,
        fromTransaction: first.nextCursor,
        skipFromCursor: true,
      }),
    )
    expect(request).toHaveBeenCalledTimes(2)
    expect(second.nextCursor).toBe('tx-98')
    expect(second.complete).toBe(false)
    expect(second.error).toBeUndefined()
    expect([...first.transactions, ...second.transactions]).toHaveLength(99)
    expect(second.transactions[0]?.id).toBe('tx-50')
  })

  it('stops cursor cycles and keeps the last successful cursor', async () => {
    const {client, request} = createMockClient([fullPage(0), fullPage(49), fullPage(0)])
    const progress = await lastValueFrom(
      fetchDocumentTransactions(client, {
        targetDocumentId: 'drafts.book-1',
      }).pipe(toArray()),
    )
    expect(request).toHaveBeenCalledTimes(3)
    expect(progress.map((result) => result.nextCursor)).toEqual(['tx-49', 'tx-98', 'tx-98'])
    expect(progress.at(-1)).toMatchObject({
      complete: false,
      error: new Error('History transaction pagination did not advance.'),
    })
    expect(progress.at(-1)?.transactions).toHaveLength(99)
  })

  it('retains the cursor when caught up with an empty response', async () => {
    const {client} = createMockClient('')
    await expect(
      lastValueFrom(
        fetchDocumentTransactions(client, {
          targetDocumentId: 'drafts.book-1',
          fromTransaction: 'tx-49',
          skipFromCursor: true,
        }),
      ),
    ).resolves.toEqual({transactions: [], nextCursor: 'tx-49', complete: true})
  })

  it.each([0, -1, 1.5, Infinity, NaN])('rejects invalid maxPages %s', (maxPages) => {
    const {client, request} = createMockClient('')
    expect(() =>
      fetchDocumentTransactions(client, {targetDocumentId: 'drafts.book-1', maxPages}),
    ).toThrow(RangeError)
    expect(request).not.toHaveBeenCalled()
  })

  it('passes unknown event types through the client for the normalizer to handle', async () => {
    const unknown: RawDocumentHistoryEvent = {type: 'futureHistoryEvent'}
    const {client} = createMockClient({events: {'book-1': [unknown]}})
    await expect(
      lastValueFrom(fetchDocumentsHistoryEvents(client, {documentIds: ['book-1']})),
    ).resolves.toEqual({
      eventsByDocument: {'book-1': [unknown]},
      nextCursor: '',
    })
  })
})
