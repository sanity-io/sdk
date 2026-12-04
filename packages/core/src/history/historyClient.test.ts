import {type SanityClient} from '@sanity/client'
import {type TransactionLogEventWithEffects} from '@sanity/types'
import {firstValueFrom, of} from 'rxjs'
import {describe, expect, it, vi} from 'vitest'

import {
  fetchDocumentsHistoryEvents,
  fetchDocumentTransactions,
  fetchLifecycleTransactionsReverse,
  getEffectState,
  type RawDocumentHistoryEvent,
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

function makeTx(
  id: string,
  index = 0,
  kind: 'created' | 'modified' | 'deleted' = 'modified',
): TransactionLogEventWithEffects {
  const seconds = String(index % 60).padStart(2, '0')
  const minutes = String(Math.floor(index / 60)).padStart(2, '0')
  const effect =
    kind === 'created'
      ? {apply: [0, {_id: 'drafts.book-1'}], revert: [0, null]}
      : kind === 'deleted'
        ? {apply: [0, null], revert: [0, {_id: 'drafts.book-1'}]}
        : {apply: [1, 'title', 'Updated'], revert: [1, 'title', 'Prev']}
  return {
    id,
    author: 'p1',
    timestamp: `2026-12-01T20:${minutes}:${seconds}Z`,
    documentIDs: ['drafts.book-1'],
    effects: {
      'drafts.book-1': effect,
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

      const result = await firstValueFrom(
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

      const result = await firstValueFrom(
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

      const result = await firstValueFrom(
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
      expect(result).toEqual([tx1, tx2])
    })

    it('handles a single pre-parsed JSON object and empty responses', async () => {
      const tx1 = makeTx('tx-1', 1)
      const {client: singleClient} = createMockClient(tx1)
      await expect(
        firstValueFrom(
          fetchDocumentTransactions(singleClient, {targetDocumentId: 'drafts.book-1'}),
        ),
      ).resolves.toEqual([tx1])

      const {client: emptyClient} = createMockClient('')
      await expect(
        firstValueFrom(fetchDocumentTransactions(emptyClient, {targetDocumentId: 'drafts.book-1'})),
      ).resolves.toEqual([])
    })

    it('skips the leading cursor entry on page 1 when skipFromCursor is true', async () => {
      const tx1 = makeTx('tx-1', 1)
      const tx2 = makeTx('tx-2', 2)
      const {client} = createMockClient(`${JSON.stringify(tx1)}\n${JSON.stringify(tx2)}\n`)

      const result = await firstValueFrom(
        fetchDocumentTransactions(client, {
          targetDocumentId: 'drafts.book-1',
          fromTransaction: 'tx-1',
          skipFromCursor: true,
        }),
      )

      expect(result).toEqual([tx2])
    })

    it('paginates forward across 50-item pages and deduplicates the boundary cursor', async () => {
      const page1Txs = Array.from({length: 50}, (_, i) => makeTx(`tx-${i}`, i))
      const page2Txs = [page1Txs[49]!, makeTx('tx-50', 50), makeTx('tx-51', 51)]
      const page1Ndjson = page1Txs.map((tx) => JSON.stringify(tx)).join('\n')
      const page2Ndjson = page2Txs.map((tx) => JSON.stringify(tx)).join('\n')

      const {client, request} = createMockClient([page1Ndjson, page2Ndjson])

      const result = await firstValueFrom(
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
      expect(result).toHaveLength(52)
      expect(result[0]?.id).toBe('tx-0')
      expect(result[49]?.id).toBe('tx-49')
      expect(result[50]?.id).toBe('tx-50')
      expect(result[51]?.id).toBe('tx-51')
    })

    it('stops paginating when lastRawId reaches toTransaction', async () => {
      const page1Txs = Array.from({length: 50}, (_, i) => makeTx(`tx-${i}`, i))
      const page1Ndjson = page1Txs.map((tx) => JSON.stringify(tx)).join('\n')
      const {client, request} = createMockClient(page1Ndjson)

      const result = await firstValueFrom(
        fetchDocumentTransactions(client, {
          targetDocumentId: 'drafts.book-1',
          fromTransaction: 'tx-0',
          toTransaction: 'tx-49',
        }),
      )

      expect(request).toHaveBeenCalledTimes(1)
      expect(result).toHaveLength(50)
    })

    it('throws an Error when a stream entry contains an error payload', async () => {
      const {client: ndjsonErrClient} = createMockClient(
        `${JSON.stringify(makeTx('tx-1'))}\n${JSON.stringify({error: {description: 'Retention limit exceeded'}})}\n`,
      )
      await expect(
        firstValueFrom(
          fetchDocumentTransactions(ndjsonErrClient, {targetDocumentId: 'drafts.book-1'}),
        ),
      ).rejects.toThrow('Retention limit exceeded')

      const {client: objErrClient} = createMockClient({error: 'Forbidden'})
      await expect(
        firstValueFrom(
          fetchDocumentTransactions(objErrClient, {targetDocumentId: 'drafts.book-1'}),
        ),
      ).rejects.toThrow('Forbidden')
    })
  })

  describe('fetchLifecycleTransactionsReverse', () => {
    it('scans backwards from toTransaction, includes terminal delete and creation, and returns chronological order', async () => {
      const olderCreate = makeTx('tx-old-create', 0, 'created')
      const olderDel = makeTx('tx-old-del', 1, 'deleted')
      const createTx = makeTx('tx-create', 2, 'created')
      const editTx = makeTx('tx-edit', 3, 'modified')
      const terminalDel = makeTx('tx-del', 4, 'deleted')

      const ndjson = [terminalDel, editTx, createTx, olderDel, olderCreate]
        .map((tx) => JSON.stringify(tx))
        .join('\n')
      const {client, request} = createMockClient(ndjson)

      const result = await firstValueFrom(
        fetchLifecycleTransactionsReverse(client, {
          targetDocumentId: 'drafts.book-1',
          toTransaction: 'tx-del',
        }),
      )

      expect(request).toHaveBeenCalledTimes(1)
      expect(request).toHaveBeenCalledWith({
        url: '/data/history/production/transactions/drafts.book-1',
        query: {
          excludeContent: 'true',
          excludeMutations: 'true',
          includeIdentifiedDocumentsOnly: 'true',
          effectFormat: 'mendoza',
          reverse: 'true',
          limit: '50',
          toTransaction: 'tx-del',
          toInclusive: 'true',
        },
        tag: 'history.transactions',
      })
      expect(result.map((tx) => tx.id)).toEqual(['tx-create', 'tx-edit', 'tx-del'])
    })

    it('stops before a prior lifecycle delete when no creation transaction is present', async () => {
      const priorDel = makeTx('tx-prior-del', 1, 'deleted')
      const edit1 = makeTx('tx-edit-1', 2, 'modified')
      const edit2 = makeTx('tx-edit-2', 3, 'modified')

      const {client} = createMockClient(
        [edit2, edit1, priorDel].map((tx) => JSON.stringify(tx)).join('\n'),
      )

      const result = await firstValueFrom(
        fetchLifecycleTransactionsReverse(client, {
          targetDocumentId: 'drafts.book-1',
          toTransaction: 'tx-edit-2',
        }),
      )

      expect(result.map((tx) => tx.id)).toEqual(['tx-edit-1', 'tx-edit-2'])
    })

    it('paginates backwards with toInclusive: false on subsequent pages until the lifecycle boundary', async () => {
      const pages = Array.from({length: 12}, (_page, pageIdx) =>
        Array.from({length: 50}, (_item, itemIdx) => {
          const globalReverseIdx = pageIdx * 50 + itemIdx
          return makeTx(
            `tx-${600 - globalReverseIdx}`,
            600 - globalReverseIdx,
            globalReverseIdx === 599 ? 'created' : 'modified',
          )
        })
          .map((tx) => JSON.stringify(tx))
          .join('\n'),
      )
      const {client, request} = createMockClient(pages)

      const result = await firstValueFrom(
        fetchLifecycleTransactionsReverse(client, {
          targetDocumentId: 'drafts.book-1',
          toTransaction: 'tx-600',
        }),
      )

      expect(request).toHaveBeenCalledTimes(12)
      expect(request).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          query: expect.objectContaining({
            reverse: 'true',
            toTransaction: 'tx-600',
            toInclusive: 'true',
          }),
        }),
      )
      expect(request).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          query: expect.objectContaining({
            reverse: 'true',
            toTransaction: 'tx-551',
            toInclusive: 'false',
          }),
        }),
      )
      expect(result).toHaveLength(600)
      expect(result[0]?.id).toBe('tx-1')
      expect(result.at(-1)?.id).toBe('tx-600')
    })
  })
})
