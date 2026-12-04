import {type SanityClient} from '@sanity/client'
import {type TransactionLogEventWithEffects} from '@sanity/types'
import {BehaviorSubject, Observable, of, Subject, throwError} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {getClientState} from '../client/clientStore'
import {
  acquireDocumentChangeSource,
  type DocumentChangeEvent,
} from '../document/documentChangeSource'
import {createSanityInstance, type SanityInstance} from '../store/createSanityInstance'
import {type StateSource} from '../store/createStateSourceAction'
import {
  fetchDocumentsHistoryEvents,
  fetchDocumentTransactions,
  type RawDocumentHistoryEvent,
} from './historyClient'
import {
  getDocumentHistoryErrorState,
  getDocumentHistoryHasMoreState,
  getDocumentHistoryState,
  loadMoreDocumentHistory,
  refetchDocumentHistory,
  resolveDocumentHistory,
} from './historyStore'

vi.mock('../client/clientStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../client/clientStore')>()),
  getClientState: vi.fn(),
}))

vi.mock('../document/documentChangeSource', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../document/documentChangeSource')>()),
  acquireDocumentChangeSource: vi.fn(),
}))

vi.mock('./historyClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./historyClient')>()),
  fetchDocumentsHistoryEvents: vi.fn(),
  fetchDocumentTransactions: vi.fn(),
}))

const BOOK = {documentId: 'book-1', documentType: 'book'}

function emitEventsResponse(
  eventsByDocument: Record<string, RawDocumentHistoryEvent[]>,
  nextCursor = '',
) {
  return new Observable<{
    eventsByDocument: Record<string, RawDocumentHistoryEvent[]>
    nextCursor: string
  }>((sub) => {
    sub.next({eventsByDocument, nextCursor})
    sub.complete()
  })
}

function makeTx(
  id: string,
  targetDocumentId: string,
  timestamp: string,
  author: string,
  kind: 'created' | 'modified' = 'modified',
): TransactionLogEventWithEffects {
  return {
    id,
    author,
    timestamp,
    documentIDs: [targetDocumentId],
    effects: {
      [targetDocumentId]:
        kind === 'created'
          ? {apply: [0, {_id: targetDocumentId}], revert: [0, null]}
          : {apply: [1, 'title', 'Updated'], revert: [1, 'title', 'Prev']},
    },
  }
}

describe('historyStore', () => {
  let instance: SanityInstance
  let changes$: Subject<DocumentChangeEvent>
  let client$: BehaviorSubject<SanityClient>
  const userRequest = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    changes$ = new Subject<DocumentChangeEvent>()
    userRequest.mockImplementation(({url}: {url: string}) => {
      const ids = url.replace('/users/', '').split(',')
      return of(
        ids.map((id) => ({
          id,
          displayName: `User ${id}`,
          imageUrl: `https://example.com/${id}.png`,
          createdAt: '2023-01-01T00:00:00Z',
        })),
      )
    })
    const mockClient = {observable: {request: userRequest}} as unknown as SanityClient
    client$ = new BehaviorSubject<SanityClient>(mockClient)

    vi.mocked(getClientState).mockReturnValue({
      observable: client$,
      getCurrent: () => mockClient,
      subscribe: () => () => {},
    } as StateSource<SanityClient>)

    vi.mocked(acquireDocumentChangeSource).mockReturnValue({
      observe: () => changes$.asObservable(),
      release: vi.fn(),
    })
    vi.mocked(fetchDocumentsHistoryEvents).mockImplementation(() => emitEventsResponse({}))
    vi.mocked(fetchDocumentTransactions).mockImplementation(() => of([]))

    instance = createSanityInstance({projectId: 'proj-1', dataset: 'production'})
  })

  afterEach(() => {
    vi.useRealTimers()
    instance.dispose()
  })

  it('fetches /events and open draft /transactions and resolves all authors (including tx and contributors) in one batch', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      emitEventsResponse({
        'book-1': [
          {
            type: 'publishDocumentVersion',
            author: 'p1',
            timestamp: '2026-12-01T19:50:06Z',
            documentId: 'book-1',
            revisionId: 'pub-1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'draft-rev-2',
            publishCause: 'document.publish',
            contributors: ['p1', 'p2'],
          },
        ],
        'drafts.book-1': [
          {
            type: 'createDocumentVersion',
            author: 'p1',
            timestamp: '2026-12-01T20:34:14Z',
            documentId: 'book-1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'draft-open',
          },
          {
            type: 'publishDocumentVersion',
            author: 'p1',
            timestamp: '2026-12-01T19:50:06Z',
            documentId: 'book-1',
            revisionId: 'pub-1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'draft-rev-2',
            publishCause: 'document.publish',
          },
          {
            type: 'createDocumentVersion',
            author: 'p1',
            timestamp: '2026-12-01T19:41:12Z',
            documentId: 'book-1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'draft-create-1',
          },
        ],
      }),
    )
    vi.mocked(fetchDocumentTransactions).mockReturnValueOnce(
      of([
        makeTx('draft-open', 'drafts.book-1', '2026-12-01T20:34:14Z', 'p1', 'created'),
        makeTx('tx-edit-1', 'drafts.book-1', '2026-12-01T20:36:00Z', 'p3', 'modified'),
      ]),
    )

    const events = await resolveDocumentHistory(instance, BOOK)

    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(1)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledWith(expect.anything(), {
      documentIds: ['book-1', 'drafts.book-1'],
      limit: 100,
      nextCursor: undefined,
    })
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(1)
    expect(fetchDocumentTransactions).toHaveBeenCalledWith(expect.anything(), {
      targetDocumentId: 'drafts.book-1',
      fromTransaction: 'draft-open',
    })
    expect(userRequest).toHaveBeenCalledTimes(1)
    expect(userRequest).toHaveBeenCalledWith({
      method: 'GET',
      url: '/users/p1,p2,p3',
      tag: 'users.get',
    })
    expect(events).toEqual([
      {
        id: 'edited:draft:tx-edit-1',
        action: 'edited',
        state: 'draft',
        timestamp: '2026-12-01T20:36:00Z',
        author: {id: 'p3', name: 'User p3', avatarUrl: 'https://example.com/p3.png'},
        hasChanges: false,
        contributors: [{id: 'p3', name: 'User p3', avatarUrl: 'https://example.com/p3.png'}],
      },
      {
        id: 'created:draft:draft-open',
        action: 'created',
        state: 'draft',
        timestamp: '2026-12-01T20:34:14Z',
        author: {id: 'p1', name: 'User p1', avatarUrl: 'https://example.com/p1.png'},
        hasChanges: false,
      },
      {
        id: 'published:pub-1',
        action: 'published',
        timestamp: '2026-12-01T19:50:06Z',
        author: {id: 'p1', name: 'User p1', avatarUrl: 'https://example.com/p1.png'},
        hasChanges: true,
        contributors: [
          {id: 'p1', name: 'User p1', avatarUrl: 'https://example.com/p1.png'},
          {id: 'p2', name: 'User p2', avatarUrl: 'https://example.com/p2.png'},
        ],
      },
      {
        id: 'created:draft:draft-create-1',
        action: 'created',
        state: 'draft',
        timestamp: '2026-12-01T19:41:12Z',
        author: {id: 'p1', name: 'User p1', avatarUrl: 'https://example.com/p1.png'},
        hasChanges: false,
      },
    ])
  })

  it('makes zero /transactions calls when there is no open draft (latest event is published)', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      emitEventsResponse({
        'book-1': [
          {
            type: 'publishDocumentVersion',
            author: 'p1',
            timestamp: '2026-12-01T19:50:06Z',
            documentId: 'book-1',
            revisionId: 'pub-1',
            versionId: 'drafts.book-1',
            publishCause: 'document.publish',
          },
        ],
        'drafts.book-1': [
          {
            type: 'publishDocumentVersion',
            author: 'p1',
            timestamp: '2026-12-01T19:50:06Z',
            documentId: 'book-1',
            revisionId: 'pub-1',
            versionId: 'drafts.book-1',
            publishCause: 'document.publish',
          },
        ],
      }),
    )

    const events = await resolveDocumentHistory(instance, BOOK)

    expect(fetchDocumentTransactions).not.toHaveBeenCalled()
    expect(
      events.map((e) => ({
        id: e.id,
        action: e.action,
        ...('state' in e ? {state: e.state} : {}),
      })),
    ).toEqual([{id: 'published:pub-1', action: 'published'}])
  })

  it('unifies [publishedId, draftId] even when perspective: published is passed', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      emitEventsResponse({
        'book-1': [
          {
            type: 'publishDocumentVersion',
            author: 'p1',
            timestamp: '2026-12-01T19:50:06Z',
            documentId: 'book-1',
            revisionId: 'pub-1',
            versionId: 'drafts.book-1',
            publishCause: 'document.publish',
          },
        ],
        'drafts.book-1': [
          {
            type: 'createDocumentVersion',
            author: 'p1',
            timestamp: '2026-12-01T20:00:00Z',
            documentId: 'book-1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'draft-open',
          },
        ],
      }),
    )

    const events = await resolveDocumentHistory(instance, {...BOOK, perspective: 'published'})

    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledWith(expect.anything(), {
      documentIds: ['book-1', 'drafts.book-1'],
      limit: 100,
      nextCursor: undefined,
    })
    expect(
      events.map((e) => ({
        id: e.id,
        action: e.action,
        ...('state' in e ? {state: e.state} : {}),
      })),
    ).toEqual([
      {id: 'created:draft:draft-open', action: 'created', state: 'draft'},
      {id: 'published:pub-1', action: 'published'},
    ])
  })

  it('supports release perspectives and falls back to drafts when the doc is not in the release', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      emitEventsResponse({
        'versions.r5WVF9hmL.book-1': [],
        'book-1': [
          {
            type: 'publishDocumentVersion',
            author: 'p1',
            timestamp: '2026-12-01T19:50:06Z',
            documentId: 'book-1',
            revisionId: 'pub-1',
            versionId: 'drafts.book-1',
            publishCause: 'document.publish',
          },
        ],
        'drafts.book-1': [],
      }),
    )

    const events = await resolveDocumentHistory(instance, {
      ...BOOK,
      perspective: {releaseName: 'r5WVF9hmL'},
    })

    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(1)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledWith(expect.anything(), {
      documentIds: ['versions.r5WVF9hmL.book-1', 'book-1', 'drafts.book-1'],
      limit: 100,
      nextCursor: undefined,
    })
    expect(fetchDocumentTransactions).not.toHaveBeenCalled()
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({id: 'published:pub-1', action: 'published'})
  })

  it('probes an archived release version when page 1 is truncated by newer draft events and merges with published history', async () => {
    vi.mocked(fetchDocumentsHistoryEvents)
      .mockReturnValueOnce(
        emitEventsResponse(
          {
            'versions.archived1.book-1': [],
            'book-1': [
              {
                type: 'publishDocumentVersion',
                author: 'p1',
                timestamp: '2026-12-01T19:50:06Z',
                documentId: 'book-1',
                revisionId: 'pub-recent',
                versionId: 'drafts.book-1',
                publishCause: 'document.publish',
              },
            ],
            'drafts.book-1': [],
          },
          'cursor-more',
        ),
      )
      .mockReturnValueOnce(
        emitEventsResponse({
          'versions.archived1.book-1': [
            {
              type: 'createDocumentVersion',
              author: 'p1',
              timestamp: '2026-06-01T10:00:00Z',
              documentId: 'book-1',
              releaseId: 'archived1',
              versionId: 'versions.archived1.book-1',
              versionRevisionId: 'arch-create',
            },
          ],
        }),
      )

    const events = await resolveDocumentHistory(instance, {
      ...BOOK,
      perspective: {releaseName: 'archived1'},
    })

    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)
    expect(fetchDocumentTransactions).toHaveBeenCalledWith(expect.anything(), {
      targetDocumentId: 'versions.archived1.book-1',
      fromTransaction: 'arch-create',
    })
    expect(events).toEqual([
      {
        id: 'published:pub-recent',
        action: 'published',
        timestamp: '2026-12-01T19:50:06Z',
        author: {id: 'p1', name: 'User p1', avatarUrl: 'https://example.com/p1.png'},
        hasChanges: false,
      },
      {
        id: 'created:version:arch-create',
        action: 'created',
        state: 'version',
        releaseId: 'archived1',
        timestamp: '2026-06-01T10:00:00Z',
        author: {id: 'p1', name: 'User p1', avatarUrl: 'https://example.com/p1.png'},
        hasChanges: false,
      },
    ])
  })

  it('paginates with loadMoreDocumentHistory without calling /transactions and updates hasMore', async () => {
    vi.mocked(fetchDocumentsHistoryEvents)
      .mockReturnValueOnce(
        emitEventsResponse(
          {
            'book-1': [
              {
                type: 'publishDocumentVersion',
                author: 'p1',
                timestamp: '2026-12-01T20:00:00Z',
                documentId: 'book-1',
                revisionId: 'pub-2',
                versionId: 'drafts.book-1',
                publishCause: 'document.publish',
              },
            ],
            'drafts.book-1': [
              {
                type: 'createDocumentVersion',
                author: 'p1',
                timestamp: '2026-12-01T20:10:00Z',
                documentId: 'book-1',
                versionId: 'drafts.book-1',
                versionRevisionId: 'draft-open',
              },
            ],
          },
          'cursor-page-2',
        ),
      )
      .mockReturnValueOnce(
        emitEventsResponse({
          'book-1': [
            {
              type: 'publishDocumentVersion',
              author: 'p2',
              timestamp: '2026-12-01T19:00:00Z',
              documentId: 'book-1',
              revisionId: 'pub-1',
              versionId: 'drafts.book-1',
              publishCause: 'document.publish',
            },
          ],
          'drafts.book-1': [],
        }),
      )

    const historySource = getDocumentHistoryState(instance, BOOK)
    const hasMoreSource = getDocumentHistoryHasMoreState(instance, BOOK)
    const unsub = historySource.subscribe()

    await vi.waitFor(() => {
      expect(historySource.getCurrent()?.map((e) => e.id)).toEqual([
        'created:draft:draft-open',
        'published:pub-2',
      ])
    })
    expect(hasMoreSource.getCurrent()).toBe(true)
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(1)

    await loadMoreDocumentHistory(instance, BOOK)

    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(1)
    expect(historySource.getCurrent()?.map((e) => e.id)).toEqual([
      'created:draft:draft-open',
      'published:pub-2',
      'published:pub-1',
    ])
    expect(hasMoreSource.getCurrent()).toBe(false)
    unsub()
  })

  it('incrementally fetches tail /transactions on live draft updates without refetching /events, and clears open edits on publish', async () => {
    vi.mocked(fetchDocumentsHistoryEvents)
      .mockReturnValueOnce(
        emitEventsResponse({
          'book-1': [],
          'drafts.book-1': [
            {
              type: 'createDocumentVersion',
              author: 'p1',
              timestamp: '2026-12-01T20:34:14Z',
              documentId: 'book-1',
              versionId: 'drafts.book-1',
              versionRevisionId: 'draft-open',
            },
          ],
        }),
      )
      .mockReturnValueOnce(
        emitEventsResponse({
          'book-1': [
            {
              type: 'publishDocumentVersion',
              author: 'p1',
              timestamp: '2026-12-01T20:36:00Z',
              documentId: 'book-1',
              revisionId: 'pub-1',
              versionId: 'drafts.book-1',
              publishCause: 'document.publish',
            },
          ],
          'drafts.book-1': [
            {
              type: 'publishDocumentVersion',
              author: 'p1',
              timestamp: '2026-12-01T20:36:00Z',
              documentId: 'book-1',
              revisionId: 'pub-1',
              versionId: 'drafts.book-1',
              publishCause: 'document.publish',
            },
          ],
        }),
      )

    vi.mocked(fetchDocumentTransactions)
      // Initial open draft transactions (only creation so far)
      .mockReturnValueOnce(
        of([makeTx('draft-open', 'drafts.book-1', '2026-12-01T20:34:14Z', 'p1', 'created')]),
      )
      // Tail fetch after live update mutation from author p2
      .mockReturnValueOnce(
        of([makeTx('tx-edit-1', 'drafts.book-1', '2026-12-01T20:35:00Z', 'p2', 'modified')]),
      )

    const source = getDocumentHistoryState(instance, BOOK)
    const unsub = source.subscribe()
    await vi.waitFor(() => {
      expect(source.getCurrent()?.map((e) => ({id: e.id, action: e.action}))).toEqual([
        {id: 'created:draft:draft-open', action: 'created'},
      ])
    })
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(1)
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(1)

    // Keystroke edit on open draft: fetches tail /transactions with skipFromCursor, NOT /events
    changes$.next({
      type: 'mutation',
      documentId: 'drafts.book-1',
      transactionId: 'tx-edit-1',
      transition: 'update',
      identity: 'p2',
      timestamp: '2026-12-01T20:35:00Z',
      mutations: [],
    })

    await vi.waitFor(() => {
      expect(
        source.getCurrent()?.map((e) => ({id: e.id, action: e.action, author: e.author.id})),
      ).toEqual([
        {id: 'edited:draft:tx-edit-1', action: 'edited', author: 'p2'},
        {id: 'created:draft:draft-open', action: 'created', author: 'p1'},
      ])
    })
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(1)
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(2)
    expect(fetchDocumentTransactions).toHaveBeenLastCalledWith(expect.anything(), {
      targetDocumentId: 'drafts.book-1',
      fromTransaction: 'draft-open',
      skipFromCursor: true,
    })

    // Publish deletes draft + updates published in same transactionId: triggers 1 coalesced reload and clears open edits
    changes$.next({
      type: 'mutation',
      documentId: 'drafts.book-1',
      transactionId: 'tx-publish-1',
      transition: 'disappear',
      identity: 'p1',
      timestamp: '2026-12-01T20:36:00Z',
      mutations: [],
    })
    changes$.next({
      type: 'mutation',
      documentId: 'book-1',
      transactionId: 'tx-publish-1',
      transition: 'appear',
      identity: 'p1',
      timestamp: '2026-12-01T20:36:00Z',
      mutations: [],
    })

    await vi.waitFor(() => {
      expect(
        source.getCurrent()?.map((e) => ({
          id: e.id,
          action: e.action,
          ...('state' in e ? {state: e.state} : {}),
        })),
      ).toEqual([
        {id: 'published:pub-1', action: 'published'},
        {id: 'created:draft:draft-open', action: 'created', state: 'draft'},
      ])
    })
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(2)
    unsub()
  })

  it('triggers a tail transaction fetch for update mutations buffered during initial load', async () => {
    const initialEvents$ = new Subject<{
      eventsByDocument: Record<string, RawDocumentHistoryEvent[]>
      nextCursor: string
    }>()
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(initialEvents$.asObservable())
    vi.mocked(fetchDocumentTransactions)
      .mockReturnValueOnce(
        of([makeTx('draft-open', 'drafts.book-1', '2026-12-01T20:34:14Z', 'p1', 'created')]),
      )
      .mockReturnValueOnce(
        of([makeTx('tx-buffered', 'drafts.book-1', '2026-12-01T20:34:30Z', 'p1', 'modified')]),
      )

    const source = getDocumentHistoryState(instance, BOOK)
    const unsub = source.subscribe()

    // Mutation arrives before initialLoad$ finishes
    changes$.next({
      type: 'mutation',
      documentId: 'drafts.book-1',
      transactionId: 'tx-buffered',
      transition: 'update',
      identity: 'p1',
      timestamp: '2026-12-01T20:34:30Z',
      mutations: [],
    })

    initialEvents$.next({
      eventsByDocument: {
        'book-1': [],
        'drafts.book-1': [
          {
            type: 'createDocumentVersion',
            author: 'p1',
            timestamp: '2026-12-01T20:34:14Z',
            documentId: 'book-1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'draft-open',
          },
        ],
      },
      nextCursor: '',
    })
    initialEvents$.complete()

    await vi.waitFor(() => {
      expect(source.getCurrent()?.map((e) => e.id)).toEqual([
        'edited:draft:tx-buffered',
        'created:draft:draft-open',
      ])
    })
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(2)
    unsub()
  })

  it('does not fetch open draft transactions when a newer deleteDocumentGroup exists on publishedId', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      emitEventsResponse({
        'book-1': [
          {
            type: 'deleteDocumentGroup',
            author: 'p1',
            timestamp: '2026-12-01T21:00:00Z',
            documentId: 'book-1',
          },
        ],
        'drafts.book-1': [
          {
            type: 'createDocumentVersion',
            author: 'p1',
            timestamp: '2026-12-01T20:00:00Z',
            documentId: 'book-1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'draft-1',
          },
        ],
      }),
    )

    const events = await resolveDocumentHistory(instance, BOOK)

    expect(fetchDocumentTransactions).not.toHaveBeenCalled()
    expect(
      events.map((e) => ({
        action: e.action,
        ...('state' in e ? {state: e.state} : {}),
      })),
    ).toEqual([{action: 'deleted'}, {action: 'created', state: 'draft'}])
  })

  it('surfaces non-fatal loadMore errors on error state while preserving loaded events', async () => {
    const loadMoreError = new Error('Network error')
    vi.mocked(fetchDocumentsHistoryEvents)
      .mockReturnValueOnce(
        emitEventsResponse(
          {
            'book-1': [
              {
                type: 'createLiveDocument',
                author: 'p1',
                timestamp: '2026-12-01T20:00:00Z',
                documentId: 'book-1',
                revisionId: 'rev-1',
              },
            ],
            'drafts.book-1': [],
          },
          'cursor-2',
        ),
      )
      .mockReturnValueOnce(throwError(() => loadMoreError))

    const historySource = getDocumentHistoryState(instance, BOOK)
    const errorSource = getDocumentHistoryErrorState(instance, BOOK)
    const unsub = historySource.subscribe()

    await vi.waitFor(() => {
      expect(historySource.getCurrent()?.map((e) => e.id)).toEqual(['created:published:rev-1'])
    })

    await expect(loadMoreDocumentHistory(instance, BOOK)).rejects.toThrow('Network error')
    expect(historySource.getCurrent()?.map((e) => e.id)).toEqual(['created:published:rev-1'])
    expect(errorSource.getCurrent()).toBe(loadMoreError)
    unsub()
  })

  it('supports manual refetchDocumentHistory and AbortSignal cancellation', async () => {
    vi.mocked(fetchDocumentsHistoryEvents)
      .mockReturnValueOnce(
        emitEventsResponse({
          'book-1': [
            {
              type: 'createLiveDocument',
              author: 'p1',
              timestamp: '2026-12-01T19:00:00Z',
              documentId: 'book-1',
              revisionId: 'rev-1',
            },
          ],
          'drafts.book-1': [],
        }),
      )
      .mockReturnValueOnce(
        emitEventsResponse({
          'book-1': [
            {
              type: 'publishDocumentVersion',
              author: 'p1',
              timestamp: '2026-12-01T20:00:00Z',
              documentId: 'book-1',
              revisionId: 'pub-2',
              versionId: 'drafts.book-1',
              publishCause: 'document.publish',
            },
          ],
          'drafts.book-1': [],
        }),
      )

    const source = getDocumentHistoryState(instance, BOOK)
    const unsub = source.subscribe()
    await vi.waitFor(() => {
      expect(source.getCurrent()?.map((e) => e.id)).toEqual(['created:published:rev-1'])
    })
    await refetchDocumentHistory(instance, BOOK)
    expect(source.getCurrent()?.map((e) => e.id)).toEqual([
      'published:pub-2',
      'created:published:rev-1',
    ])
    unsub()

    const controller = new AbortController()
    controller.abort()
    await expect(
      resolveDocumentHistory(instance, {
        documentId: 'book-2',
        documentType: 'book',
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({name: 'AbortError'})
  })

  it('preserves paginationDocumentIds across live reloads so loadMore continues with the original stream', async () => {
    vi.mocked(fetchDocumentsHistoryEvents)
      // Initial load: truncated page with no release events
      .mockReturnValueOnce(
        emitEventsResponse(
          {
            'versions.archived1.book-1': [],
            'book-1': [
              {
                type: 'publishDocumentVersion',
                author: 'p1',
                timestamp: '2026-12-01T20:00:00Z',
                documentId: 'book-1',
                revisionId: 'pub-recent',
                versionId: 'drafts.book-1',
                publishCause: 'document.publish',
              },
            ],
            'drafts.book-1': [],
          },
          'cursor-all',
        ),
      )
      // Release probe finds archived release events with its own cursor
      .mockReturnValueOnce(
        emitEventsResponse(
          {
            'versions.archived1.book-1': [
              {
                type: 'createDocumentVersion',
                author: 'p1',
                timestamp: '2026-06-01T10:00:00Z',
                documentId: 'book-1',
                releaseId: 'archived1',
                versionId: 'versions.archived1.book-1',
                versionRevisionId: 'arch-2',
              },
            ],
          },
          'cursor-release-page-2',
        ),
      )
      // Live reload from base doc mutation returns truncated 12-item page without release events
      .mockReturnValueOnce(
        emitEventsResponse(
          {
            'versions.archived1.book-1': [],
            'book-1': [
              {
                type: 'publishDocumentVersion',
                author: 'p1',
                timestamp: '2026-12-01T21:00:00Z',
                documentId: 'book-1',
                revisionId: 'pub-newer',
                versionId: 'drafts.book-1',
                publishCause: 'document.publish',
              },
            ],
            'drafts.book-1': [],
          },
          'cursor-reload',
        ),
      )
      // loadMore must still paginate ['versions.archived1.book-1'] with 'cursor-release-page-2'
      .mockReturnValueOnce(
        emitEventsResponse({
          'versions.archived1.book-1': [
            {
              type: 'deleteDocumentVersion',
              author: 'p1',
              timestamp: '2026-05-01T10:00:00Z',
              documentId: 'book-1',
              releaseId: 'archived1',
              versionId: 'versions.archived1.book-1',
              versionRevisionId: 'arch-1',
            },
          ],
        }),
      )

    const releaseOpts = {...BOOK, perspective: {releaseName: 'archived1'}}
    const source = getDocumentHistoryState(instance, releaseOpts)
    const unsub = source.subscribe()

    await vi.waitFor(() => {
      expect(source.getCurrent()?.map((e) => e.id)).toEqual([
        'published:pub-recent',
        'created:version:arch-2',
      ])
    })

    // Trigger live reload on published doc
    changes$.next({
      type: 'mutation',
      documentId: 'book-1',
      transactionId: 'tx-pub-newer',
      transition: 'update',
      identity: 'p1',
      timestamp: '2026-12-01T21:00:00Z',
      mutations: [],
    })

    await vi.waitFor(() => {
      expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(3)
    })

    await loadMoreDocumentHistory(instance, releaseOpts)

    expect(fetchDocumentsHistoryEvents).toHaveBeenLastCalledWith(expect.anything(), {
      documentIds: ['versions.archived1.book-1'],
      limit: 100,
      nextCursor: 'cursor-release-page-2',
    })
    expect(source.getCurrent()?.map((e) => e.id)).toEqual([
      'published:pub-newer',
      'published:pub-recent',
      'created:version:arch-2',
      'discarded:version:arch-1',
    ])
    unsub()
  })

  it('throttles bursts of live draft updates into leading and trailing incremental tail fetches', async () => {
    vi.useFakeTimers()

    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      emitEventsResponse({
        'book-1': [],
        'drafts.book-1': [
          {
            type: 'createDocumentVersion',
            author: 'p1',
            timestamp: '2026-12-01T20:34:14Z',
            documentId: 'book-1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'draft-open',
          },
        ],
      }),
    )

    vi.mocked(fetchDocumentTransactions)
      .mockReturnValueOnce(
        of([makeTx('draft-open', 'drafts.book-1', '2026-12-01T20:34:14Z', 'p1', 'created')]),
      )
      .mockReturnValueOnce(
        of([makeTx('tx-1', 'drafts.book-1', '2026-12-01T20:35:01Z', 'p1', 'modified')]),
      )
      .mockReturnValueOnce(
        of([
          makeTx('tx-2', 'drafts.book-1', '2026-12-01T20:35:02Z', 'p1', 'modified'),
          makeTx('tx-3', 'drafts.book-1', '2026-12-01T20:35:03Z', 'p1', 'modified'),
          makeTx('tx-4', 'drafts.book-1', '2026-12-01T20:35:04Z', 'p1', 'modified'),
        ]),
      )

    const source = getDocumentHistoryState(instance, BOOK)
    const unsub = source.subscribe()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(1)

    // First edit fires immediately (leading edge)
    changes$.next({
      type: 'mutation',
      documentId: 'drafts.book-1',
      transactionId: 'tx-1',
      transition: 'update',
      identity: 'p1',
      timestamp: '2026-12-01T20:35:01Z',
      mutations: [],
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(2)
    expect(source.getCurrent()?.[0]).toMatchObject({
      id: 'edited:draft:tx-1',
      timestamp: '2026-12-01T20:35:01Z',
    })

    // Rapid burst during the 2000ms throttle window does not fire extra requests
    for (const id of ['tx-2', 'tx-3', 'tx-4']) {
      changes$.next({
        type: 'mutation',
        documentId: 'drafts.book-1',
        transactionId: id,
        transition: 'update',
        identity: 'p1',
        timestamp: '2026-12-01T20:35:04Z',
        mutations: [],
      })
    }
    await vi.advanceTimersByTimeAsync(1999)
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(2)

    // Trailing edge catches up all 3 buffered edits in a single request from tx-1
    await vi.advanceTimersByTimeAsync(1)
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(3)
    expect(fetchDocumentTransactions).toHaveBeenLastCalledWith(expect.anything(), {
      targetDocumentId: 'drafts.book-1',
      fromTransaction: 'tx-1',
      skipFromCursor: true,
    })
    expect(source.getCurrent()?.[0]).toMatchObject({
      id: 'edited:draft:tx-1',
      timestamp: '2026-12-01T20:35:04Z',
    })
    unsub()
  })

  it('throttles bursts of liveEdit document updates into leading and trailing head reloads', async () => {
    vi.useFakeTimers()
    const liveBook = {...BOOK, liveEdit: true}

    vi.mocked(fetchDocumentsHistoryEvents)
      .mockReturnValueOnce(
        emitEventsResponse({
          'book-1': [
            {
              type: 'createLiveDocument',
              author: 'p1',
              timestamp: '2026-12-01T20:00:00Z',
              documentId: 'book-1',
              revisionId: 'rev-0',
            },
          ],
        }),
      )
      .mockReturnValueOnce(
        emitEventsResponse({
          'book-1': [
            {
              type: 'updateLiveDocument',
              author: 'p1',
              timestamp: '2026-12-01T20:01:00Z',
              documentId: 'book-1',
              revisionId: 'rev-1',
            },
          ],
        }),
      )
      .mockReturnValueOnce(
        emitEventsResponse({
          'book-1': [
            {
              type: 'updateLiveDocument',
              author: 'p1',
              timestamp: '2026-12-01T20:01:03Z',
              documentId: 'book-1',
              revisionId: 'rev-3',
            },
          ],
        }),
      )

    const source = getDocumentHistoryState(instance, liveBook)
    const unsub = source.subscribe()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(1)

    // Leading liveEdit update reloads immediately
    changes$.next({
      type: 'mutation',
      documentId: 'book-1',
      transactionId: 'rev-1',
      transition: 'update',
      identity: 'p1',
      timestamp: '2026-12-01T20:01:00Z',
      mutations: [],
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)

    // Rapid liveEdit updates within the throttle window coalesce into one trailing reload
    changes$.next({
      type: 'mutation',
      documentId: 'book-1',
      transactionId: 'rev-2',
      transition: 'update',
      identity: 'p1',
      timestamp: '2026-12-01T20:01:01Z',
      mutations: [],
    })
    changes$.next({
      type: 'mutation',
      documentId: 'book-1',
      transactionId: 'rev-3',
      transition: 'update',
      identity: 'p1',
      timestamp: '2026-12-01T20:01:03Z',
      mutations: [],
    })
    await vi.advanceTimersByTimeAsync(1999)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(1)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(3)
    expect(source.getCurrent()?.[0]).toMatchObject({
      id: 'edited:published:rev-1',
      timestamp: '2026-12-01T20:01:03Z',
    })
    unsub()
  })

  it('resumes open transactions incrementally from lastKnownTxId during live reloads on the same baseline', async () => {
    vi.useFakeTimers()

    const draftCreateEvent: RawDocumentHistoryEvent = {
      type: 'createDocumentVersion',
      author: 'p1',
      timestamp: '2026-12-01T20:34:14Z',
      documentId: 'book-1',
      versionId: 'drafts.book-1',
      versionRevisionId: 'draft-open',
    }
    vi.mocked(fetchDocumentsHistoryEvents)
      .mockReturnValueOnce(emitEventsResponse({'book-1': [], 'drafts.book-1': [draftCreateEvent]}))
      .mockReturnValueOnce(emitEventsResponse({'book-1': [], 'drafts.book-1': [draftCreateEvent]}))
      .mockReturnValueOnce(emitEventsResponse({'book-1': [], 'drafts.book-1': [draftCreateEvent]}))

    vi.mocked(fetchDocumentTransactions)
      // Initial load: draft-open + tx-1
      .mockReturnValueOnce(
        of([
          makeTx('draft-open', 'drafts.book-1', '2026-12-01T20:34:14Z', 'p1', 'created'),
          makeTx('tx-1', 'drafts.book-1', '2026-12-01T20:35:00Z', 'p1', 'modified'),
        ]),
      )
      // Resync reload: incremental from tx-1 returns tx-2
      .mockReturnValueOnce(
        of([makeTx('tx-2', 'drafts.book-1', '2026-12-01T20:35:10Z', 'p1', 'modified')]),
      )
      // Manual refetchDocumentHistory: full fetch from draft-open
      .mockReturnValueOnce(
        of([
          makeTx('draft-open', 'drafts.book-1', '2026-12-01T20:34:14Z', 'p1', 'created'),
          makeTx('tx-1', 'drafts.book-1', '2026-12-01T20:35:00Z', 'p1', 'modified'),
          makeTx('tx-2', 'drafts.book-1', '2026-12-01T20:35:10Z', 'p1', 'modified'),
        ]),
      )

    const source = getDocumentHistoryState(instance, BOOK)
    const unsub = source.subscribe()
    await vi.advanceTimersByTimeAsync(0)
    expect(source.getCurrent()?.map((e) => e.id)).toEqual([
      'edited:draft:tx-1',
      'created:draft:draft-open',
    ])

    // Queue a throttled tail trigger for tx-2, then trigger resync which already fetches tx-2
    changes$.next({
      type: 'mutation',
      documentId: 'drafts.book-1',
      transactionId: 'tx-1',
      transition: 'update',
      identity: 'p1',
      timestamp: '2026-12-01T20:35:00Z',
      mutations: [],
    })
    changes$.next({
      type: 'mutation',
      documentId: 'drafts.book-1',
      transactionId: 'tx-2',
      transition: 'update',
      identity: 'p1',
      timestamp: '2026-12-01T20:35:10Z',
      mutations: [],
    })
    changes$.next({type: 'resync'})
    await vi.advanceTimersByTimeAsync(0)

    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(2)
    expect(fetchDocumentTransactions).toHaveBeenLastCalledWith(expect.anything(), {
      targetDocumentId: 'drafts.book-1',
      fromTransaction: 'tx-1',
      skipFromCursor: true,
    })
    expect(source.getCurrent()?.map((e) => ({id: e.id, timestamp: e.timestamp}))).toEqual([
      {id: 'edited:draft:tx-1', timestamp: '2026-12-01T20:35:10Z'},
      {id: 'created:draft:draft-open', timestamp: '2026-12-01T20:34:14Z'},
    ])

    // When the trailing tail trigger for tx-2 fires, tx-2 is already known so no extra fetch occurs
    await vi.advanceTimersByTimeAsync(2000)
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(2)

    // Manual refetchDocumentHistory still performs a full fetch from baselineRevisionId
    await refetchDocumentHistory(instance, BOOK)
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(3)
    expect(fetchDocumentTransactions).toHaveBeenLastCalledWith(expect.anything(), {
      targetDocumentId: 'drafts.book-1',
      fromTransaction: 'draft-open',
    })
    unsub()
  })

  it('does not fetch /transactions on a published variant when newest event is unpublishDocument pointing to a different versionId', async () => {
    const varPubId = 'versions.zthJbPD6qUVgqGqk.book-1'
    const varDraftId = 'versions.6jcXGpLSqfVvqzVC.book-1'

    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      emitEventsResponse({
        [varPubId]: [
          {
            type: 'unpublishDocument',
            author: 'p1',
            timestamp: '2026-12-03T03:00:00Z',
            documentId: varPubId,
            versionId: varDraftId,
            versionRevisionId: 'unpub-rev-1',
          },
        ],
      }),
    )

    const events = await resolveDocumentHistory(instance, {
      documentId: varPubId,
      documentType: 'book',
    })

    expect(fetchDocumentTransactions).not.toHaveBeenCalled()
    expect(events).toEqual([
      {
        id: 'unpublished:unpub-rev-1:2026-12-03T03:00:00Z',
        action: 'unpublished',
        timestamp: '2026-12-03T03:00:00Z',
        author: {id: 'p1', name: 'User p1', avatarUrl: 'https://example.com/p1.png'},
        hasChanges: false,
      },
    ])
  })

  it('replaces the stored head and cursor when a reload page does not overlap it', async () => {
    const publish = (revisionId: string, timestamp: string): RawDocumentHistoryEvent => ({
      type: 'publishDocumentVersion',
      author: 'p1',
      timestamp,
      documentId: 'book-1',
      revisionId,
      versionId: 'drafts.book-1',
      publishCause: 'document.publish',
    })
    vi.mocked(fetchDocumentsHistoryEvents)
      .mockReturnValueOnce(
        emitEventsResponse(
          {'book-1': [publish('pub-1', '2026-12-01T10:00:00Z')], 'drafts.book-1': []},
          'cursor-old',
        ),
      )
      .mockReturnValueOnce(
        emitEventsResponse(
          {
            'book-1': [
              publish('pub-9', '2026-12-01T19:00:00Z'),
              publish('pub-8', '2026-12-01T18:00:00Z'),
            ],
            'drafts.book-1': [],
          },
          'cursor-new',
        ),
      )
      .mockReturnValueOnce(emitEventsResponse({'book-1': [], 'drafts.book-1': []}))

    const source = getDocumentHistoryState(instance, BOOK)
    const unsub = source.subscribe()
    await vi.waitFor(() => {
      expect(source.getCurrent()?.map((e) => e.id)).toEqual(['published:pub-1'])
    })

    changes$.next({
      type: 'mutation',
      documentId: 'book-1',
      transactionId: 'tx-1',
      transition: 'update',
      identity: 'p1',
      timestamp: '2026-12-01T19:00:00Z',
      mutations: [],
    })
    await vi.waitFor(() => {
      expect(source.getCurrent()?.map((e) => e.id)).toEqual(['published:pub-9', 'published:pub-8'])
    })

    await loadMoreDocumentHistory(instance, BOOK)
    expect(fetchDocumentsHistoryEvents).toHaveBeenLastCalledWith(expect.anything(), {
      documentIds: ['book-1', 'drafts.book-1'],
      limit: 100,
      nextCursor: 'cursor-new',
    })
    unsub()
  })

  it('ignores draft edits in a release timeline that is built from version events', async () => {
    vi.useFakeTimers()
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      emitEventsResponse({
        'versions.r1.book-1': [
          {
            type: 'createDocumentVersion',
            author: 'p1',
            timestamp: '2026-12-01T10:00:00Z',
            documentId: 'book-1',
            releaseId: 'r1',
            versionId: 'versions.r1.book-1',
            versionRevisionId: 'ver-1',
          },
        ],
        'book-1': [],
        'drafts.book-1': [],
      }),
    )

    const source = getDocumentHistoryState(instance, {...BOOK, perspective: {releaseName: 'r1'}})
    const unsub = source.subscribe()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(1)

    changes$.next({
      type: 'mutation',
      documentId: 'drafts.book-1',
      transactionId: 'tx-draft',
      transition: 'update',
      identity: 'p1',
      timestamp: '2026-12-01T11:00:00Z',
      mutations: [],
    })
    await vi.advanceTimersByTimeAsync(5000)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(1)
    unsub()
  })

  it('reloads when the listener reconnects after an error and replays connected', async () => {
    vi.mocked(fetchDocumentsHistoryEvents)
      .mockReturnValueOnce(
        emitEventsResponse({
          'book-1': [
            {
              type: 'createLiveDocument',
              author: 'p1',
              timestamp: '2026-12-01T10:00:00Z',
              documentId: 'book-1',
              revisionId: 'rev-1',
            },
          ],
          'drafts.book-1': [],
        }),
      )
      .mockReturnValueOnce(
        emitEventsResponse({
          'book-1': [
            {
              type: 'updateLiveDocument',
              author: 'p1',
              timestamp: '2026-12-01T11:00:00Z',
              documentId: 'book-1',
              revisionId: 'rev-2',
            },
          ],
          'drafts.book-1': [],
        }),
      )

    const source = getDocumentHistoryState(instance, BOOK)
    const unsub = source.subscribe()
    await vi.waitFor(() => {
      expect(source.getCurrent()).toHaveLength(1)
    })

    changes$.next({type: 'connected'})
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(1)

    changes$.next({type: 'connected'})
    await vi.waitFor(() => {
      expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)
    })
    unsub()
  })

  it('refetches a failed initial load instead of re-throwing the stored error', async () => {
    vi.mocked(fetchDocumentsHistoryEvents)
      .mockReturnValueOnce(throwError(() => new Error('boom')))
      .mockReturnValueOnce(
        emitEventsResponse({
          'book-1': [
            {
              type: 'createLiveDocument',
              author: 'p1',
              timestamp: '2026-12-01T10:00:00Z',
              documentId: 'book-1',
              revisionId: 'rev-1',
            },
          ],
          'drafts.book-1': [],
        }),
      )

    const source = getDocumentHistoryState(instance, BOOK)
    const unsub = source.subscribe()
    await vi.waitFor(() => {
      expect(() => source.getCurrent()).toThrow('boom')
    })

    await refetchDocumentHistory(instance, BOOK)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)
    expect(source.getCurrent()?.map((e) => e.id)).toEqual(['created:published:rev-1'])

    // Live observation resumes: a later mutation reloads the head again
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      emitEventsResponse({
        'book-1': [
          {
            type: 'updateLiveDocument',
            author: 'p1',
            timestamp: '2026-12-01T11:00:00Z',
            documentId: 'book-1',
            revisionId: 'rev-2',
          },
        ],
        'drafts.book-1': [],
      }),
    )
    changes$.next({
      type: 'mutation',
      documentId: 'book-1',
      transactionId: 'tx-after-retry',
      transition: 'update',
      identity: 'p1',
      timestamp: '2026-12-01T11:00:00Z',
      mutations: [],
    })
    await vi.waitFor(() => {
      expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(3)
    })
    unsub()
  })

  it('treats a truncated reload whose events sit on a previously empty stream as a gap', async () => {
    vi.mocked(fetchDocumentsHistoryEvents)
      .mockReturnValueOnce(
        emitEventsResponse(
          {
            'book-1': [
              {
                type: 'publishDocumentVersion',
                author: 'p1',
                timestamp: '2026-12-01T10:00:00Z',
                documentId: 'book-1',
                revisionId: 'pub-1',
                versionId: 'drafts.book-1',
                publishCause: 'document.publish',
              },
            ],
            'drafts.book-1': [],
          },
          'cursor-old',
        ),
      )
      .mockReturnValueOnce(
        emitEventsResponse(
          {
            'book-1': [],
            'drafts.book-1': [
              {
                type: 'createDocumentVersion',
                author: 'p1',
                timestamp: '2026-12-01T19:00:00Z',
                documentId: 'book-1',
                versionId: 'drafts.book-1',
                versionRevisionId: 'draft-1',
              },
            ],
          },
          'cursor-new',
        ),
      )
      .mockReturnValueOnce(emitEventsResponse({'book-1': [], 'drafts.book-1': []}))

    const source = getDocumentHistoryState(instance, BOOK)
    const unsub = source.subscribe()
    await vi.waitFor(() => {
      expect(source.getCurrent()?.map((e) => e.id)).toEqual(['published:pub-1'])
    })

    changes$.next({
      type: 'mutation',
      documentId: 'book-1',
      transactionId: 'tx-1',
      transition: 'update',
      identity: 'p1',
      timestamp: '2026-12-01T19:00:00Z',
      mutations: [],
    })
    await vi.waitFor(() => {
      expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)
    })
    await vi.waitFor(() => {
      expect(source.getCurrent()?.some((e) => e.id === 'published:pub-1')).toBe(false)
    })

    await loadMoreDocumentHistory(instance, BOOK)
    expect(fetchDocumentsHistoryEvents).toHaveBeenLastCalledWith(expect.anything(), {
      documentIds: ['book-1', 'drafts.book-1'],
      limit: 100,
      nextCursor: 'cursor-new',
    })
    unsub()
  })

  it('keeps stored release version events when a gap reload only returns draft and published events', async () => {
    vi.mocked(fetchDocumentsHistoryEvents)
      .mockReturnValueOnce(
        emitEventsResponse({
          'versions.r1.book-1': [
            {
              type: 'createDocumentVersion',
              author: 'p1',
              timestamp: '2026-12-01T10:00:00Z',
              documentId: 'book-1',
              releaseId: 'r1',
              versionId: 'versions.r1.book-1',
              versionRevisionId: 'ver-1',
            },
          ],
          'book-1': [],
          'drafts.book-1': [],
        }),
      )
      .mockReturnValueOnce(
        emitEventsResponse(
          {
            'versions.r1.book-1': [],
            'book-1': [
              {
                type: 'publishDocumentVersion',
                author: 'p1',
                timestamp: '2026-12-01T19:00:00Z',
                documentId: 'book-1',
                revisionId: 'pub-9',
                versionId: 'drafts.book-1',
                publishCause: 'document.publish',
              },
            ],
            'drafts.book-1': [],
          },
          'cursor-new',
        ),
      )

    const options = {...BOOK, perspective: {releaseName: 'r1'}}
    const source = getDocumentHistoryState(instance, options)
    const hasMore = getDocumentHistoryHasMoreState(instance, options)
    const unsub = source.subscribe()
    await vi.waitFor(() => {
      expect(source.getCurrent()?.map((e) => e.id)).toEqual(['created:version:ver-1'])
    })

    changes$.next({
      type: 'mutation',
      documentId: 'book-1',
      transactionId: 'tx-1',
      transition: 'update',
      identity: 'p1',
      timestamp: '2026-12-01T19:00:00Z',
      mutations: [],
    })
    await vi.waitFor(() => {
      expect(source.getCurrent()?.map((e) => e.id)).toContain('published:pub-9')
    })
    expect(source.getCurrent()?.map((e) => e.id)).toContain('created:version:ver-1')
    expect(hasMore.getCurrent()).toBe(true)
    unsub()
  })

  it('ignores a loadMore page that was requested before a reload replaced the head', async () => {
    const stalePage = new Subject<{
      eventsByDocument: Record<string, RawDocumentHistoryEvent[]>
      nextCursor: string
    }>()
    const publish = (revisionId: string, timestamp: string): RawDocumentHistoryEvent => ({
      type: 'publishDocumentVersion',
      author: 'p1',
      timestamp,
      documentId: 'book-1',
      revisionId,
      versionId: 'drafts.book-1',
      publishCause: 'document.publish',
    })
    vi.mocked(fetchDocumentsHistoryEvents)
      .mockReturnValueOnce(
        emitEventsResponse(
          {'book-1': [publish('pub-5', '2026-12-01T10:00:00Z')], 'drafts.book-1': []},
          'cursor-old',
        ),
      )
      .mockReturnValueOnce(stalePage.asObservable())
      .mockReturnValueOnce(
        emitEventsResponse(
          {'book-1': [publish('pub-9', '2026-12-01T19:00:00Z')], 'drafts.book-1': []},
          'cursor-new',
        ),
      )

    const source = getDocumentHistoryState(instance, BOOK)
    const hasMore = getDocumentHistoryHasMoreState(instance, BOOK)
    const unsub = source.subscribe()
    await vi.waitFor(() => {
      expect(source.getCurrent()).toHaveLength(1)
    })

    const pending = loadMoreDocumentHistory(instance, BOOK)
    changes$.next({
      type: 'mutation',
      documentId: 'book-1',
      transactionId: 'tx-1',
      transition: 'update',
      identity: 'p1',
      timestamp: '2026-12-01T19:00:00Z',
      mutations: [],
    })
    await vi.waitFor(() => {
      expect(source.getCurrent()?.map((e) => e.id)).toEqual(['published:pub-9'])
    })

    stalePage.next({
      eventsByDocument: {'book-1': [publish('pub-1', '2026-11-01T10:00:00Z')], 'drafts.book-1': []},
      nextCursor: '',
    })
    stalePage.complete()
    await pending

    expect(source.getCurrent()?.map((e) => e.id)).toEqual(['published:pub-9'])
    expect(hasMore.getCurrent()).toBe(true)
    unsub()
  })
})
