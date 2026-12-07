import {type SanityClient} from '@sanity/client'
import {type TransactionLogEventWithEffects} from '@sanity/types'
import {BehaviorSubject, NEVER, Observable, of, Subject} from 'rxjs'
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
  fetchLifecycleTransactionsReverse,
  type RawDocumentHistoryEvent,
} from './historyClient'
import {historyEvent, syncOpenPreloadedEventsForDocument} from './historyEvent'
import {attachHistoryEventMeta} from './historyEventMeta'
import {getDocumentHistoryState, resolveDocumentHistory} from './historyStore'
import {type DocumentHistoryEvent} from './types'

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
  fetchLifecycleTransactionsReverse: vi.fn(),
}))

const BOOK = {documentId: 'book-1', documentType: 'book'}

function emitEventsResponse(eventsByDocument: Record<string, RawDocumentHistoryEvent[]>) {
  return new Observable<{
    eventsByDocument: Record<string, RawDocumentHistoryEvent[]>
    nextCursor: string
  }>((sub) => {
    sub.next({eventsByDocument, nextCursor: ''})
    sub.complete()
  })
}

describe('historyEvent', () => {
  let instance: SanityInstance
  let changes$: Subject<DocumentChangeEvent>
  const userRequest = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    changes$ = new Subject<DocumentChangeEvent>()
    userRequest.mockImplementation(({url}: {url: string}) => {
      const ids = url.replace('/users/', '').split(',')
      return of(
        ids.map((id) => ({
          id,
          displayName: id === 'p3q7gJsGh' ? 'Maya Lin' : `User ${id}`,
          imageUrl: `https://cdn.example.com/${id}.png`,
          createdAt: '2023-01-01T00:00:00Z',
        })),
      )
    })
    const mockClient = {observable: {request: userRequest}} as unknown as SanityClient
    const client$ = new BehaviorSubject<SanityClient>(mockClient)

    vi.mocked(getClientState).mockReturnValue({
      observable: client$,
      getCurrent: () => mockClient,
      subscribe: () => () => {},
    } as StateSource<SanityClient>)
    vi.mocked(acquireDocumentChangeSource).mockReturnValue({
      observe: () => changes$.asObservable(),
      release: vi.fn(),
    })

    instance = createSanityInstance({projectId: 'proj-1', dataset: 'production'})
  })

  afterEach(() => {
    instance.dispose()
  })

  it('serves preloaded open edits without extra /transactions calls and lazily caches closed milestones', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      emitEventsResponse({
        'book-1': [
          {
            type: 'publishDocumentVersion',
            author: 'p3q7gJsGh',
            timestamp: '2026-12-01T19:50:06Z',
            documentId: 'book-1',
            revisionId: 'evt_publish_1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'c486',
            publishCause: 'document.publish',
          },
        ],
        'drafts.book-1': [
          {
            type: 'createDocumentVersion',
            author: 'p3q7gJsGh',
            timestamp: '2026-12-01T20:34:14Z',
            documentId: 'book-1',
            versionId: 'drafts.book-1',
            versionRevisionId: '041c',
          },
          {
            type: 'publishDocumentVersion',
            author: 'p3q7gJsGh',
            timestamp: '2026-12-01T19:50:06Z',
            documentId: 'book-1',
            revisionId: 'evt_publish_1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'c486',
            publishCause: 'document.publish',
          },
          {
            type: 'createDocumentVersion',
            author: 'p3q7gJsGh',
            timestamp: '2026-12-01T19:41:12Z',
            documentId: 'book-1',
            versionId: 'drafts.book-1',
            versionRevisionId: '7b3f',
          },
        ],
      }),
    )

    // Initial history load automatically fetches open draft transactions from 041c
    const draftTxs: TransactionLogEventWithEffects[] = [
      {
        id: '041c',
        author: 'p3q7gJsGh',
        timestamp: '2026-12-01T20:34:14Z',
        documentIDs: ['drafts.book-1'],
        effects: {
          'drafts.book-1': {
            apply: [
              0,
              {_id: 'drafts.book-1', _system: {base: {id: 'book-1', rev: 'evt_publish_1'}}},
            ],
            revert: [0, null],
          },
        },
      },
      {
        id: 'edit-1',
        author: 'p3q7gJsGh',
        timestamp: '2026-12-01T20:34:15.265045Z',
        documentIDs: ['drafts.book-1'],
        effects: {'drafts.book-1': {apply: [11, 4, ' '], revert: [11, 4]}},
      },
      {
        id: 'edit-2',
        author: 'p3q7gJsGh',
        timestamp: '2026-12-01T20:34:16.313728Z',
        documentIDs: ['drafts.book-1'],
        effects: {'drafts.book-1': {apply: [11, 5, 'sd'], revert: [11, 5]}},
      },
    ]
    vi.mocked(fetchDocumentTransactions).mockReturnValueOnce(of(draftTxs))

    const events = await resolveDocumentHistory(instance, BOOK)
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(1)
    expect(fetchDocumentTransactions).toHaveBeenCalledWith(expect.anything(), {
      targetDocumentId: 'drafts.book-1',
      fromTransaction: '041c',
    })
    expect(
      events.map((e) => ({
        id: e.id,
        action: e.action,
        ...('state' in e ? {state: e.state} : {}),
      })),
    ).toEqual([
      {id: 'edited:draft:edit-1', action: 'edited', state: 'draft'},
      {id: 'created:draft:041c', action: 'created', state: 'draft'},
      {id: 'published:evt_publish_1', action: 'published'},
      {id: 'created:draft:7b3f', action: 'created', state: 'draft'},
    ])

    // Hydrate open edited event (events[0]) — resolves immediately from preloaded open transactions
    const syncSnapshot = historyEvent.getState(instance, events[0]!).getCurrent()
    expect(syncSnapshot.status).toBe('success')
    const draftEditDetail = await historyEvent.resolveState(instance, events[0]!)
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(1)
    expect(userRequest).toHaveBeenCalledTimes(1)
    expect(draftEditDetail).toMatchObject({
      action: 'edited',
      state: 'draft',
      timestamp: '2026-12-01T20:34:16.313728Z',
    })
    expect(draftEditDetail.changes).toHaveLength(1)
    expect(draftEditDetail.changes[0]?.action).toBe('edited')
    expect(draftEditDetail.changes[0]?.effects).toHaveLength(2)

    // Preloaded clone creation (events[1]) resolves immediately with changes: []
    const draftCreateDetail = await historyEvent.resolveState(instance, events[1]!)
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(1)
    expect(draftCreateDetail.changes).toEqual([])

    // Hydrate past publish (events[2]) — lazily fetched and cached immutably
    const publishTxs: TransactionLogEventWithEffects[] = [
      {
        id: '7b3f',
        author: 'p3q7gJsGh',
        timestamp: '2026-12-01T19:41:12.204219Z',
        documentIDs: ['drafts.book-1'],
        effects: {
          'drafts.book-1': {
            apply: [0, {_id: 'drafts.book-1', _type: 'book', title: 'Foo'}],
            revert: [0, null],
          },
        },
      },
      {
        id: 'c486',
        author: 'p3q7gJsGh',
        timestamp: '2026-12-01T19:41:18.591094Z',
        documentIDs: ['drafts.book-1'],
        effects: {'drafts.book-1': {apply: [17, 'A Book', 'title'], revert: [17, 'Foo', 'title']}},
      },
    ]
    vi.mocked(fetchDocumentTransactions).mockReturnValueOnce(of(publishTxs))

    const publishDetail = await historyEvent.resolveState(instance, events[2]!)
    expect(fetchDocumentTransactions).toHaveBeenLastCalledWith(expect.anything(), {
      targetDocumentId: 'drafts.book-1',
      fromTransaction: '7b3f',
      toTransaction: 'c486',
    })
    expect(publishDetail.timestamp).toBe('2026-12-01T19:50:06Z')
    expect(publishDetail.changes.map((c) => c.action)).toEqual(['edited', 'created'])

    // Second read hits immutable cache without fetching again
    const cachedPublishDetail = await historyEvent.resolveState(instance, events[2]!)
    expect(cachedPublishDetail).toEqual(publishDetail)
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(2)
  })

  it('hydrates a release clone with 0 edits as changes: [] from preloaded transactions', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      emitEventsResponse({
        'versions.r5WVF9hmL.book-1': [
          {
            type: 'createDocumentVersion',
            author: 'p3q7gJsGh',
            timestamp: '2026-12-01T20:35:08Z',
            documentId: 'book-1',
            releaseId: 'r5WVF9hmL',
            versionId: 'versions.r5WVF9hmL.book-1',
            versionRevisionId: 'rel-clone',
          },
        ],
        'book-1': [],
        'drafts.book-1': [],
      }),
    )
    vi.mocked(fetchDocumentTransactions).mockReturnValueOnce(
      of([
        {
          id: 'rel-clone',
          author: 'p3q7gJsGh',
          timestamp: '2026-12-01T20:35:08Z',
          documentIDs: ['versions.r5WVF9hmL.book-1'],
          effects: {
            'versions.r5WVF9hmL.book-1': {
              apply: [
                0,
                {
                  _id: 'versions.r5WVF9hmL.book-1',
                  _system: {base: {id: 'book-1', rev: 'evt_publish_1'}},
                },
              ],
              revert: [0, null],
            },
          },
        },
      ]),
    )

    const releaseEvents = await resolveDocumentHistory(instance, {
      ...BOOK,
      perspective: {releaseName: 'r5WVF9hmL'},
    })
    expect(releaseEvents).toHaveLength(1)
    expect(releaseEvents[0]).toMatchObject({
      id: 'created:version:rel-clone',
      action: 'created',
      state: 'version',
      releaseId: 'r5WVF9hmL',
    })

    const detail = await historyEvent.resolveState(instance, releaseEvents[0]!)
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(1)
    expect(detail).toEqual({
      ...releaseEvents[0],
      changes: [],
    })
  })

  it('uses reverse scan when hydrating a cross-page published event whose opening create is not loaded', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      emitEventsResponse({
        'book-1': [
          {
            type: 'publishDocumentVersion',
            author: 'p3q7gJsGh',
            timestamp: '2026-12-01T19:50:06Z',
            documentId: 'book-1',
            revisionId: 'evt_publish_1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'c486',
            publishCause: 'document.publish',
          },
        ],
        'drafts.book-1': [
          {
            type: 'publishDocumentVersion',
            author: 'p3q7gJsGh',
            timestamp: '2026-12-01T19:50:06Z',
            documentId: 'book-1',
            revisionId: 'evt_publish_1',
            versionId: 'drafts.book-1',
            versionRevisionId: 'c486',
            publishCause: 'document.publish',
          },
        ],
      }),
    )

    const events = await resolveDocumentHistory(instance, BOOK)
    expect(fetchDocumentTransactions).not.toHaveBeenCalled()
    vi.mocked(fetchLifecycleTransactionsReverse).mockReturnValueOnce(
      of([
        {
          id: 'c486',
          author: 'p3q7gJsGh',
          timestamp: '2026-12-01T19:41:18Z',
          documentIDs: ['drafts.book-1'],
          effects: {
            'drafts.book-1': {apply: [17, 'A Book', 'title'], revert: [17, 'Foo', 'title']},
          },
        },
      ]),
    )

    const detail = await historyEvent.resolveState(instance, events[0]!)
    expect(fetchLifecycleTransactionsReverse).toHaveBeenCalledWith(expect.anything(), {
      targetDocumentId: 'drafts.book-1',
      toTransaction: 'c486',
    })
    expect(detail.changes).toHaveLength(1)
  })

  it('resolves synchronously to changes: [] for events with no range metadata', async () => {
    const plainEvent: DocumentHistoryEvent = {
      id: 'deleted-2026-12-01T21:00:00Z',
      action: 'deleted',
      timestamp: '2026-12-01T21:00:00Z',
      author: {id: 'p3q7gJsGh', name: 'Maya Lin'},
      hasChanges: false,
    }

    const source = historyEvent.getState(instance, plainEvent)
    expect(source.getCurrent()).toMatchObject({
      status: 'success',
      data: {...plainEvent, changes: []},
      isFetching: false,
    })
    expect(await historyEvent.resolveState(instance, plainEvent)).toEqual({
      ...plainEvent,
      changes: [],
    })
    expect(fetchDocumentTransactions).not.toHaveBeenCalled()
  })

  it('updates top-level open edited events on live mutations and supports explicit refetch / invalidation', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      emitEventsResponse({
        'book-1': [],
        'drafts.book-1': [
          {
            type: 'createDocumentVersion',
            author: 'p3q7gJsGh',
            timestamp: '2026-12-01T20:34:14Z',
            documentId: 'book-1',
            versionId: 'drafts.book-1',
            versionRevisionId: '041c',
          },
        ],
      }),
    )

    const edit1Tx: TransactionLogEventWithEffects = {
      id: 'edit-1',
      author: 'p3q7gJsGh',
      timestamp: '2026-12-01T20:34:15Z',
      documentIDs: ['drafts.book-1'],
      effects: {'drafts.book-1': {apply: [1], revert: [0]}},
    }
    const edit2Tx: TransactionLogEventWithEffects = {
      id: 'edit-2',
      author: 'p3q7gJsGh',
      timestamp: '2026-12-01T20:34:16Z',
      documentIDs: ['drafts.book-1'],
      effects: {'drafts.book-1': {apply: [2], revert: [1]}},
    }

    vi.mocked(fetchDocumentTransactions)
      // Initial open draft fetch by historyStore
      .mockReturnValueOnce(
        of([
          {
            id: '041c',
            author: 'p3q7gJsGh',
            timestamp: '2026-12-01T20:34:14Z',
            documentIDs: ['drafts.book-1'],
            effects: {
              'drafts.book-1': {
                apply: [0, {_id: 'drafts.book-1', _system: {base: {id: 'book-1', rev: 'pub-1'}}}],
                revert: [0, null],
              },
            },
          },
          edit1Tx,
        ]),
      )
      // Tail fetch triggered by live update mutation
      .mockReturnValueOnce(of([edit2Tx]))
      // Explicit historyEvent.refetch() bypasses preloaded transactions
      .mockReturnValueOnce(of([edit1Tx, edit2Tx]))

    const historySource = getDocumentHistoryState(instance, BOOK)
    const unsubHistory = historySource.subscribe()
    await vi.waitFor(() => {
      expect(historySource.getCurrent()?.map((e) => e.id)).toEqual([
        'edited:draft:edit-1',
        'created:draft:041c',
      ])
    })

    const initialEdit = historySource.getCurrent()![0]!
    const initialSnap = historyEvent.getState(instance, initialEdit).getCurrent()
    expect(initialSnap.status).toBe('success')
    if (initialSnap.status === 'success') {
      expect(initialSnap.data.changes[0]?.effects).toHaveLength(1)
    }

    // Live edit on open draft triggers tail fetch and emits updated top-level edited event
    changes$.next({
      type: 'mutation',
      documentId: 'drafts.book-1',
      transactionId: 'edit-2',
      transition: 'update',
      identity: 'p3q7gJsGh',
      timestamp: '2026-12-01T20:34:16Z',
      mutations: [],
    })

    await vi.waitFor(() => {
      expect(historySource.getCurrent()?.[0]).toMatchObject({
        id: 'edited:draft:edit-1',
        action: 'edited',
        state: 'draft',
        timestamp: '2026-12-01T20:34:16Z',
      })
    })

    const updatedEdit = historySource.getCurrent()![0]!
    const detailSource = historyEvent.getState(instance, updatedEdit)
    const unsubDetail = detailSource.subscribe()
    const preloadedSnap = detailSource.getCurrent()
    expect(preloadedSnap.status).toBe('success')
    if (preloadedSnap.status === 'success') {
      expect(preloadedSnap.data.changes[0]?.effects).toHaveLength(2)
    }
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(2)

    // Explicit refetch bypasses preloaded transactions and hits openHistoryTransactions unbounded
    const refetched = await historyEvent.refetch(instance, updatedEdit)
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(3)
    expect(fetchDocumentTransactions).toHaveBeenLastCalledWith(expect.anything(), {
      targetDocumentId: 'drafts.book-1',
      fromTransaction: 'edit-1',
      toTransaction: undefined,
    })
    expect(refetched.changes[0]?.effects).toHaveLength(2)

    unsubDetail()
    unsubHistory()
  })

  it('does not immediately refetch an open edit when subscribed right after resolveState', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
        emitEventsResponse({
          'book-1': [],
          'drafts.book-1': [
            {
              type: 'createDocumentVersion',
              author: 'p3q7gJsGh',
              timestamp: '2026-12-01T20:34:14Z',
              documentId: 'book-1',
              versionId: 'drafts.book-1',
              versionRevisionId: '041c',
            },
          ],
        }),
      )
      vi.mocked(fetchDocumentTransactions).mockReturnValue(
        of([
          {
            id: 'edit-1',
            author: 'p3q7gJsGh',
            timestamp: '2026-12-01T20:34:15Z',
            documentIDs: ['drafts.book-1'],
            effects: {'drafts.book-1': {apply: [1], revert: [0]}},
          },
        ]),
      )

      const events = await resolveDocumentHistory(instance, BOOK)
      expect(fetchDocumentTransactions).toHaveBeenCalledTimes(1)

      // Force openHistoryTransactions path by invalidating the preloaded event first.
      historyEvent.invalidate(instance, events[0]!)
      await historyEvent.resolveState(instance, events[0]!)
      expect(fetchDocumentTransactions).toHaveBeenCalledTimes(2)

      // Mirrors Suspense unsuspending and immediately subscribing in `useSyncExternalStore`.
      const unsubscribe = historyEvent.getState(instance, events[0]!).subscribe()
      await vi.runAllTimersAsync()
      expect(fetchDocumentTransactions).toHaveBeenCalledTimes(2)

      unsubscribe()
    } finally {
      vi.useRealTimers()
    }
  })

  it('hydrates squashed live-edit milestones on a standalone published Content Variant', async () => {
    const publishedVariantId = 'versions.zthJbPD6qUVgqGqk.book-1'
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      emitEventsResponse({
        [publishedVariantId]: [
          {
            type: 'updateLiveDocument',
            author: 'p3q7gJsGh',
            timestamp: '2026-12-03T03:04:00Z',
            documentId: publishedVariantId,
            revisionId: 'vpub-3',
          },
          {
            type: 'updateLiveDocument',
            author: 'p3q7gJsGh',
            timestamp: '2026-12-03T03:01:00Z',
            documentId: publishedVariantId,
            revisionId: 'vpub-2',
          },
        ],
      }),
    )

    const events = await resolveDocumentHistory(instance, {
      documentId: publishedVariantId,
      documentType: 'book',
    })
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      id: 'edited:published:vpub-2',
      action: 'edited',
      state: 'published',
    })
    expect('releaseId' in events[0]! ? events[0].releaseId : undefined).toBeUndefined()

    vi.mocked(fetchDocumentTransactions).mockReturnValueOnce(
      of([
        {
          id: 'vpub-2',
          author: 'p3q7gJsGh',
          timestamp: '2026-12-03T03:01:00Z',
          documentIDs: [publishedVariantId],
          effects: {[publishedVariantId]: {apply: [1], revert: [0]}},
        },
        {
          id: 'vpub-3',
          author: 'p3q7gJsGh',
          timestamp: '2026-12-03T03:04:00Z',
          documentIDs: [publishedVariantId],
          effects: {[publishedVariantId]: {apply: [2], revert: [1]}},
        },
      ]),
    )

    const detail = await historyEvent.resolveState(instance, events[0]!)
    expect(fetchDocumentTransactions).toHaveBeenCalledWith(expect.anything(), {
      targetDocumentId: publishedVariantId,
      fromTransaction: 'vpub-2',
      toTransaction: 'vpub-3',
    })
    expect(detail.changes).toHaveLength(1)
    expect(detail.changes[0]?.effects).toHaveLength(2)
  })

  it('syncs subscribed preloaded open events on live tail updates without a parallel /transactions fetch', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      emitEventsResponse({
        'book-1': [],
        'drafts.book-1': [
          {
            type: 'createDocumentVersion',
            author: 'p3q7gJsGh',
            timestamp: '2026-12-01T20:34:14Z',
            documentId: 'book-1',
            versionId: 'drafts.book-1',
            versionRevisionId: '041c',
          },
        ],
      }),
    )

    const edit1Tx: TransactionLogEventWithEffects = {
      id: 'edit-1',
      author: 'p3q7gJsGh',
      timestamp: '2026-12-01T20:34:15Z',
      documentIDs: ['drafts.book-1'],
      effects: {'drafts.book-1': {apply: [1], revert: [0]}},
    }
    const edit2Tx: TransactionLogEventWithEffects = {
      id: 'edit-2',
      author: 'p3q7gJsGh',
      timestamp: '2026-12-01T20:34:16Z',
      documentIDs: ['drafts.book-1'],
      effects: {'drafts.book-1': {apply: [2], revert: [1]}},
    }

    vi.mocked(fetchDocumentTransactions)
      .mockReturnValueOnce(
        of([
          {
            id: '041c',
            author: 'p3q7gJsGh',
            timestamp: '2026-12-01T20:34:14Z',
            documentIDs: ['drafts.book-1'],
            effects: {
              'drafts.book-1': {
                apply: [0, {_id: 'drafts.book-1', _system: {base: {id: 'book-1', rev: 'pub-1'}}}],
                revert: [0, null],
              },
            },
          },
          edit1Tx,
        ]),
      )
      .mockReturnValueOnce(of([edit2Tx]))

    const historySource = getDocumentHistoryState(instance, BOOK)
    const unsubHistory = historySource.subscribe()
    await vi.waitFor(() => {
      expect(historySource.getCurrent()?.map((e) => e.id)).toEqual([
        'edited:draft:edit-1',
        'created:draft:041c',
      ])
    })

    // Subscribe two consumers to the initial preloaded open edit event BEFORE the live mutation
    const initialEdit = historySource.getCurrent()![0]!
    const detailSource = historyEvent.getState(instance, initialEdit)
    const onChangeA = vi.fn()
    const onChangeB = vi.fn()
    const unsubDetailA = detailSource.subscribe(onChangeA)
    const unsubDetailB = detailSource.subscribe(onChangeB)

    const beforeSnap = detailSource.getCurrent()
    expect(beforeSnap.status).toBe('success')
    if (beforeSnap.status === 'success') {
      expect(beforeSnap.data.changes[0]?.id).toBe('drafts.book-1:edit-1')
      expect(beforeSnap.data.changes[0]?.effects).toHaveLength(1)
    }

    // Emit live update mutation — only historyStore's incremental tail fetch should run (no parallel openHistoryTransactions fetch)
    changes$.next({
      type: 'mutation',
      documentId: 'drafts.book-1',
      transactionId: 'edit-2',
      transition: 'update',
      identity: 'p3q7gJsGh',
      timestamp: '2026-12-01T20:34:16Z',
      mutations: [],
    })

    await vi.waitFor(() => {
      expect(onChangeA).toHaveBeenCalledTimes(1)
      expect(onChangeB).toHaveBeenCalledTimes(1)
    })

    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(2)
    expect(fetchDocumentTransactions).toHaveBeenLastCalledWith(expect.anything(), {
      targetDocumentId: 'drafts.book-1',
      fromTransaction: 'edit-1',
      skipFromCursor: true,
    })

    const afterSnap = detailSource.getCurrent()
    expect(afterSnap.status).toBe('success')
    if (afterSnap.status === 'success') {
      expect(afterSnap.data.timestamp).toBe('2026-12-01T20:34:16Z')
      expect(afterSnap.data.changes[0]?.id).toBe('drafts.book-1:edit-1')
      expect(afterSnap.data.changes[0]?.effects).toHaveLength(2)
    }

    unsubDetailA()
    unsubDetailB()
    unsubHistory()
  })

  describe('preloaded open edit events', () => {
    const resource = {projectId: 'proj-1', dataset: 'production'}
    const makeTx = (id: string, timestamp: string): TransactionLogEventWithEffects => ({
      id,
      author: 'p3q7gJsGh',
      timestamp,
      documentIDs: ['drafts.book-1'],
      effects: {'drafts.book-1': {apply: [1, 'title', id], revert: [1, 'title', 'Prev']}},
    })
    const makeOpenEvent = (first: TransactionLogEventWithEffects): DocumentHistoryEvent =>
      attachHistoryEventMeta(
        {
          id: 'edited:draft:edit-1',
          action: 'edited',
          state: 'draft',
          timestamp: first.timestamp,
          hasChanges: false,
        } as DocumentHistoryEvent,
        {
          resource,
          targetDocumentId: 'drafts.book-1',
          fromTransaction: first.id,
          open: true,
          isPublishedTarget: false,
          preloaded: {transactions: [first], authors: {}},
        },
      )

    it('shows live updates from a fresh getState call and keeps later edit bursts out', () => {
      const first = makeTx('edit-1', '2026-12-01T20:00:00Z')
      const second = makeTx('edit-2', '2026-12-01T20:01:00Z')
      const laterBurst = makeTx('edit-3', '2026-12-01T21:00:00Z')
      const event = makeOpenEvent(first)

      const source = historyEvent.getState(instance, event)
      const unsubscribe = source.subscribe(vi.fn())
      expect(historyEvent.getState(instance, event)).toBe(source)

      syncOpenPreloadedEventsForDocument(
        instance,
        resource,
        'drafts.book-1',
        [first, second, laterBurst],
        {},
      )

      const snapshot = historyEvent.getState(instance, event).getCurrent()
      expect(snapshot.status).toBe('success')
      if (snapshot.status === 'success') {
        expect(snapshot.data.timestamp).toBe(second.timestamp)
        expect(snapshot.data.changes[0]?.effects).toHaveLength(2)
      }
      unsubscribe()
    })

    it('keeps later edit bursts out after a refetch bypasses the preloaded data', async () => {
      const first = makeTx('edit-1', '2026-12-01T20:00:00Z')
      const second = makeTx('edit-2', '2026-12-01T20:01:00Z')
      const laterBurst = makeTx('edit-3', '2026-12-01T21:00:00Z')
      vi.mocked(fetchDocumentTransactions).mockReturnValue(of([first, second, laterBurst]))
      const event = makeOpenEvent(first)

      const detail = await historyEvent.refetch(instance, event)

      expect(detail.changes[0]?.effects).toHaveLength(2)
      expect(detail.timestamp).toBe(second.timestamp)
    })

    it('keeps the preloaded changes while a refetch has not started fetching yet', () => {
      vi.mocked(fetchDocumentTransactions).mockReturnValue(NEVER)
      const first = makeTx('edit-1', '2026-12-01T20:00:00Z')
      const event = makeOpenEvent(first)

      const source = historyEvent.getState(instance, event)
      const unsubscribe = source.subscribe(vi.fn())
      historyEvent.invalidate(instance, event)

      const snapshot = historyEvent.getState(instance, event).getCurrent()
      expect(snapshot.status).toBe('success')
      if (snapshot.status === 'success') {
        expect(snapshot.data.changes[0]?.effects).toHaveLength(1)
        expect(snapshot.isFetching).toBe(true)
      }
      unsubscribe()
    })
  })
})
