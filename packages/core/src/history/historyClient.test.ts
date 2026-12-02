import {type SanityClient} from '@sanity/client'
import {firstValueFrom, of} from 'rxjs'
import {describe, expect, it, vi} from 'vitest'

import {
  fetchDocumentsHistoryEvents,
  fetchHistoryUsers,
  type RawDocumentHistoryEvent,
} from './historyClient'

function createMockClient(response: unknown) {
  const request = vi.fn(() => of(response))
  const getDataUrl = vi.fn((op: string, path: string) => `/data/${op}/production/${path}`)
  const client = {
    getDataUrl,
    observable: {request},
  } as unknown as SanityClient
  return {client, request, getDataUrl}
}

describe('historyClient', () => {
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
          variantIds: ['book-1', 'drafts.book-1'],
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
        eventsByVariant: {'book-1': [rawEvent], 'drafts.book-1': []},
        nextCursor: 'cursor-2',
      })
    })

    it('defaults missing events and nextCursor cleanly', async () => {
      const {client, request} = createMockClient({})

      const result = await firstValueFrom(
        fetchDocumentsHistoryEvents(client, {variantIds: ['book-1']}),
      )

      expect(request).toHaveBeenCalledWith({
        url: '/data/history/production/events/documents/book-1',
        query: {},
        tag: 'history.events',
      })
      expect(result).toEqual({eventsByVariant: {}, nextCursor: ''})
    })
  })

  describe('fetchHistoryUsers', () => {
    it('normalizes a single-user object response from /users/<id>', async () => {
      const {client, request} = createMockClient({
        id: 'p3q7gJsGh',
        displayName: 'Maya Lin',
        imageUrl: 'https://cdn.example.com/maya.png',
      })

      const result = await firstValueFrom(fetchHistoryUsers(client, ['p3q7gJsGh']))

      expect(request).toHaveBeenCalledWith({
        url: '/users/p3q7gJsGh',
        tag: 'history.users',
      })
      expect(result).toEqual([
        {
          id: 'p3q7gJsGh',
          name: 'Maya Lin',
          avatarUrl: 'https://cdn.example.com/maya.png',
        },
      ])
    })

    it('normalizes an array response from /users/<id1>,<id2>', async () => {
      const {client, request} = createMockClient([
        {id: 'p1', displayName: 'Maya Lin', imageUrl: 'https://cdn.example.com/maya.png'},
        {id: 'p2', displayName: 'Sam'},
      ])

      const result = await firstValueFrom(fetchHistoryUsers(client, ['p1', 'p2']))

      expect(request).toHaveBeenCalledWith({
        url: '/users/p1,p2',
        tag: 'history.users',
      })
      expect(result).toEqual([
        {id: 'p1', name: 'Maya Lin', avatarUrl: 'https://cdn.example.com/maya.png'},
        {id: 'p2', name: 'Sam'},
      ])
    })
  })
})
