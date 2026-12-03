import {type SanityClient} from '@sanity/client'
import {BehaviorSubject, Observable, of, Subject, throwError} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {getClientState} from '../client/clientStore'
import {type DocumentChangeEvent, observeDocumentChanges} from '../document/documentChangeSource'
import {createSanityInstance, type SanityInstance} from '../store/createSanityInstance'
import {type StateSource} from '../store/createStateSourceAction'
import {fetchDocumentsHistoryEvents, type RawDocumentHistoryEvent} from './historyClient'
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
  observeDocumentChanges: vi.fn(),
}))

vi.mock('./historyClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./historyClient')>()),
  fetchDocumentsHistoryEvents: vi.fn(),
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

    vi.mocked(observeDocumentChanges).mockReturnValue(changes$.asObservable())
    vi.mocked(fetchDocumentsHistoryEvents).mockImplementation(() => emitEventsResponse({}))

    instance = createSanityInstance({projectId: 'proj-1', dataset: 'production'})
  })

  afterEach(() => {
    vi.useRealTimers()
    instance.dispose()
  })

  it('fetches /events for published + draft variants and resolves authors in one batch', async () => {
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

    const events = await resolveDocumentHistory(instance, BOOK)

    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(1)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledWith(expect.anything(), {
      documentIds: ['book-1', 'drafts.book-1'],
      limit: 100,
      nextCursor: undefined,
    })
    expect(userRequest).toHaveBeenCalledTimes(1)
    expect(userRequest).toHaveBeenCalledWith({
      method: 'GET',
      url: '/users/p1',
      tag: 'users.get',
    })
    expect(events).toEqual([
      {
        id: 'draft-open',
        action: 'draft',
        timestamp: '2026-12-01T20:34:14Z',
        author: {id: 'p1', name: 'User p1', avatarUrl: 'https://example.com/p1.png'},
      },
      {
        id: 'pub-1',
        action: 'published',
        timestamp: '2026-12-01T19:50:06Z',
        author: {id: 'p1', name: 'User p1', avatarUrl: 'https://example.com/p1.png'},
      },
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
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({id: 'pub-1', action: 'published'})
  })

  it('probes an archived release version when page 1 is truncated by newer draft events', async () => {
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
    expect(events).toEqual([
      {
        id: 'arch-create',
        action: 'created',
        releaseId: 'archived1',
        timestamp: '2026-06-01T10:00:00Z',
        author: {id: 'p1', name: 'User p1', avatarUrl: 'https://example.com/p1.png'},
      },
    ])
  })

  it('paginates with loadMoreDocumentHistory and updates hasMore', async () => {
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
            'drafts.book-1': [],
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
      expect(historySource.getCurrent()?.map((e) => e.id)).toEqual(['pub-2'])
    })
    expect(hasMoreSource.getCurrent()).toBe(true)

    await loadMoreDocumentHistory(instance, BOOK)

    expect(historySource.getCurrent()?.map((e) => e.id)).toEqual(['pub-2', 'pub-1'])
    expect(hasMoreSource.getCurrent()).toBe(false)
    unsub()
  })

  it('skips reloading /events for update mutations on an already-open draft, but reloads on lifecycle changes', async () => {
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
              timestamp: '2026-12-01T20:35:00Z',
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
              timestamp: '2026-12-01T20:35:00Z',
              documentId: 'book-1',
              revisionId: 'pub-1',
              versionId: 'drafts.book-1',
              publishCause: 'document.publish',
            },
          ],
        }),
      )

    const source = getDocumentHistoryState(instance, BOOK)
    const unsub = source.subscribe()
    await vi.waitFor(() => {
      expect(source.getCurrent()?.map((e) => e.action)).toEqual(['draft'])
    })
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(1)

    // Keystroke edit on already-open draft: should NOT hit /events again
    changes$.next({
      type: 'mutation',
      documentId: 'drafts.book-1',
      transactionId: 'tx-edit-1',
      transition: 'update',
      identity: 'p1',
      timestamp: '2026-12-01T20:34:15Z',
      mutations: [],
    })
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(1)

    // Publish deletes draft + updates published in same transactionId: triggers 1 coalesced reload
    changes$.next({
      type: 'mutation',
      documentId: 'drafts.book-1',
      transactionId: 'tx-publish-1',
      transition: 'disappear',
      identity: 'p1',
      timestamp: '2026-12-01T20:35:00Z',
      mutations: [],
    })
    changes$.next({
      type: 'mutation',
      documentId: 'book-1',
      transactionId: 'tx-publish-1',
      transition: 'appear',
      identity: 'p1',
      timestamp: '2026-12-01T20:35:00Z',
      mutations: [],
    })

    await vi.waitFor(() => {
      expect(source.getCurrent()?.map((e) => e.action)).toEqual(['published'])
    })
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)
    unsub()
  })

  it('surfaces non-fatal loadMore errors on error state while preserving loaded milestones', async () => {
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
      expect(historySource.getCurrent()?.map((e) => e.id)).toEqual(['rev-1'])
    })

    await expect(loadMoreDocumentHistory(instance, BOOK)).rejects.toThrow('Network error')
    expect(historySource.getCurrent()?.map((e) => e.id)).toEqual(['rev-1'])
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
      expect(source.getCurrent()?.map((e) => e.id)).toEqual(['rev-1'])
    })
    await refetchDocumentHistory(instance, BOOK)
    expect(source.getCurrent()?.map((e) => e.id)).toEqual(['pub-2', 'rev-1'])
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
      expect(source.getCurrent()?.map((e) => e.id)).toEqual(['arch-2'])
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
    expect(source.getCurrent()?.map((e) => e.id)).toEqual(['arch-2', 'arch-1'])
    unsub()
  })
})
