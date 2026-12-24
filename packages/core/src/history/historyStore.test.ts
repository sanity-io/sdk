import {ClientError, type SanityClient, ServerError} from '@sanity/client'
import {type TransactionLogEventWithEffects} from '@sanity/types'
import {
  BehaviorSubject,
  defer,
  filter,
  lastValueFrom,
  type Observable,
  of,
  Subject,
  throwError,
} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {getClientAuthState} from '../auth/authStore'
import {getClientState} from '../client/clientStore'
import {
  acquireDocumentChangeSource,
  type DocumentChangeEvent,
} from '../document/documentChangeSource'
import {createSanityInstance, type SanityInstance} from '../store/createSanityInstance'
import {type SanityUserResponse} from '../users/types'
import {users} from '../users/users'
import {
  fetchDocumentsHistoryEvents,
  fetchDocumentTransactions,
  type RawDocumentHistoryEvent,
  type TransactionLoadResult,
} from './historyClient'
import {getHistoryEventRange} from './historyEventMeta'
import {
  type HistoryEventTransactions,
  observeHistoryEventTransactions,
} from './historyEventTransactions'
import {
  getDocumentHistoryErrorState,
  getDocumentHistoryHasMoreState,
  getDocumentHistoryState,
  loadMoreDocumentHistory,
  refetchDocumentHistory,
  resolveDocumentHistory,
} from './historyStore'
import {loadHistoryWindow} from './historyWindowStore'
import {type DocumentHistoryOptions} from './types'

vi.mock('../client/clientStore', () => ({getClientState: vi.fn()}))
vi.mock('../auth/authStore', () => ({getClientAuthState: vi.fn()}))
vi.mock('../document/documentChangeSource', () => ({acquireDocumentChangeSource: vi.fn()}))
vi.mock('../users/users', () => ({users: {resolveState: vi.fn()}}))
vi.mock('./historyClient', async (original) => ({
  ...(await original<typeof import('./historyClient')>()),
  fetchDocumentsHistoryEvents: vi.fn(),
  fetchDocumentTransactions: vi.fn(),
}))

const HANDLE = {documentId: 'book-1', documentType: 'book'}
const CREATED: RawDocumentHistoryEvent = {
  type: 'createDocumentVersion',
  documentId: 'book-1',
  versionId: 'drafts.book-1',
  versionRevisionId: 'draft-created',
  timestamp: '2026-12-01T10:00:00Z',
  author: 'alice',
}
const PUBLISHED: RawDocumentHistoryEvent = {
  type: 'publishDocumentVersion',
  documentId: 'book-1',
  versionId: 'drafts.book-1',
  revisionId: 'published-1',
  versionRevisionId: 'draft-created',
  timestamp: '2026-12-01T11:00:00Z',
  author: 'bob',
  contributors: ['alice', 'bob'],
  publishCause: 'document.publish',
}
type Page = ReturnType<typeof page>
function page(events: Record<string, RawDocumentHistoryEvent[]> = {}, nextCursor = '') {
  return {eventsByDocument: events, nextCursor}
}
function transaction(id = 'edit-1', author = 'alice'): TransactionLogEventWithEffects {
  return {
    id,
    author,
    timestamp: '2026-12-01T10:02:00Z',
    documentIDs: ['drafts.book-1'],
    effects: {'drafts.book-1': {apply: [1, 2], revert: [1, 3]}},
  }
}
function mutation(documentId = 'drafts.book-1'): DocumentChangeEvent {
  return {
    type: 'mutation',
    documentId,
    transactionId: 'tx',
    transition: 'update',
    timestamp: '2026-12-01T12:00:00Z',
    identity: 'alice',
    mutations: [],
  }
}

let instance: SanityInstance
let changes: Subject<DocumentChangeEvent>
type Credential = ReturnType<ReturnType<typeof getClientAuthState>['getCurrent']>
let credential: BehaviorSubject<Credential>
let release: ReturnType<typeof vi.fn<() => void>>
let client: SanityClient

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  instance = createSanityInstance({projectId: 'project', dataset: 'production'})
  changes = new Subject()
  credential = new BehaviorSubject<Credential>(Promise.resolve({token: 'token'}))
  release = vi.fn()
  client = {} as SanityClient
  vi.mocked(getClientState).mockReturnValue({
    observable: of(client),
    getCurrent: () => client,
    subscribe: () => () => {},
  })
  vi.mocked(getClientAuthState).mockReturnValue({
    observable: credential,
    getCurrent: () => credential.value,
    subscribe: () => () => {},
  })
  vi.mocked(acquireDocumentChangeSource).mockReturnValue({
    observe: (ids) => {
      const watched = new Set(ids)
      return defer(() =>
        changes.pipe(filter((event) => event.type !== 'mutation' || watched.has(event.documentId))),
      )
    },
    release,
  })
  vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(of(page()))
  vi.mocked(fetchDocumentTransactions).mockReturnValue(of({transactions: [], complete: true}))
  vi.mocked(users.resolveState).mockResolvedValue([{data: [], totalCount: 0, nextCursor: null}])
})

afterEach(() => {
  instance.dispose()
  vi.useRealTimers()
})

describe('history loading and paging', () => {
  it('loads on subscription, preserves the document handle, and exposes a stable snapshot', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
      of(page({'drafts.book-1': [CREATED]}, 'older')),
    )
    const source = getDocumentHistoryState(instance, HANDLE)
    expect(source.getCurrent()).toBeUndefined()
    expect(fetchDocumentsHistoryEvents).not.toHaveBeenCalled()
    const stop = source.subscribe()
    const events = await resolveDocumentHistory(instance, HANDLE)
    expect(events).toMatchObject([
      {
        action: 'created',
        documentId: 'book-1',
        documentType: 'book',
        resource: {projectId: 'project', dataset: 'production'},
        revision: {documentId: 'drafts.book-1', id: 'draft-created'},
      },
    ])
    expect(source.getCurrent()).toBe(source.getCurrent())
    expect(JSON.parse(JSON.stringify(events))).toEqual(events)
    expect(getDocumentHistoryHasMoreState(instance, HANDLE).getCurrent()).toBe(true)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledWith(client, {
      documentIds: ['book-1', 'drafts.book-1'],
      limit: 100,
    })
    stop()
  })

  it('uses the API cursor, deduplicates concurrent load-more calls, and skips transactions on older pages', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      of(page({'book-1': [PUBLISHED]}, 'older')),
    )
    const stop = getDocumentHistoryState(instance, HANDLE).subscribe()
    await resolveDocumentHistory(instance, HANDLE)
    const older = new Subject<Page>()
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(older)
    const first = loadMoreDocumentHistory(instance, HANDLE)
    const second = loadMoreDocumentHistory(instance, HANDLE)
    expect(first).toBe(second)
    expect(fetchDocumentsHistoryEvents).toHaveBeenLastCalledWith(client, {
      documentIds: ['book-1', 'drafts.book-1'],
      limit: 100,
      nextCursor: 'older',
    })
    older.next(page({'drafts.book-1': [CREATED], 'book-1': [PUBLISHED]}))
    older.complete()
    await first
    expect(
      getDocumentHistoryState(instance, HANDLE)
        .getCurrent()
        ?.map((event) => event.action),
    ).toEqual(['published', 'created'])
    expect(getDocumentHistoryHasMoreState(instance, HANDLE).getCurrent()).toBe(false)
    expect(fetchDocumentTransactions).not.toHaveBeenCalled()
    stop()
  })

  it('does nothing when load-more has no loaded cursor', async () => {
    await loadMoreDocumentHistory(instance, HANDLE)
    await resolveDocumentHistory(instance, HANDLE)
    await loadMoreDocumentHistory(instance, HANDLE)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(1)
  })

  it('loads and groups the open draft edits, retaining contributors and revisions', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(of(page({'drafts.book-1': [CREATED]})))
    vi.mocked(fetchDocumentTransactions).mockReturnValue(
      of({
        transactions: [
          transaction(),
          {...transaction('edit-2', 'bob'), timestamp: '2026-12-01T10:04:00Z'},
        ],
        complete: true,
        nextCursor: 'edit-2',
      }),
    )
    const stop = getDocumentHistoryState(instance, HANDLE).subscribe()
    await refetchDocumentHistory(instance, HANDLE)
    expect(getDocumentHistoryState(instance, HANDLE).getCurrent()?.[0]).toMatchObject({
      action: 'edited',
      state: 'draft',
      revision: {documentId: 'drafts.book-1', id: 'edit-2', fromId: 'draft-created'},
      contributors: expect.arrayContaining([{id: 'alice'}, {id: 'bob'}]),
    })
    stop()
  })

  it('does not fetch open edits for closed drafts or live-edit documents', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
      of(page({'drafts.book-1': [PUBLISHED, CREATED]})),
    )
    await resolveDocumentHistory(instance, HANDLE)
    await resolveDocumentHistory(instance, {...HANDLE, liveEdit: true})
    expect(fetchDocumentTransactions).not.toHaveBeenCalled()
    expect(fetchDocumentsHistoryEvents).toHaveBeenLastCalledWith(client, {
      documentIds: ['book-1'],
      limit: 100,
    })
  })
})

describe('partial failures and retry', () => {
  it('keeps listener failures non-fatal before data loads and visible after successful reads', async () => {
    const firstPage = new Subject<Page>()
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(firstPage)
    const source = getDocumentHistoryState(instance, HANDLE)
    const stop = source.subscribe()
    const failure = new Error('listener stopped')
    changes.error(failure)
    expect(source.getCurrent()).toBeUndefined()
    firstPage.next(page({}, 'older'))
    firstPage.complete()
    expect(source.getCurrent()).toEqual([])
    const error = getDocumentHistoryErrorState(instance, HANDLE)
    expect(error.getCurrent()).toBe(failure)
    await loadMoreDocumentHistory(instance, HANDLE)
    expect(error.getCurrent()).toBe(failure)
    await refetchDocumentHistory(instance, HANDLE)
    expect(error.getCurrent()).toBe(failure)
    stop()
  })

  it.each(['page', 'pagination'] as const)(
    'preserves a %s error across listener failure and recovery',
    async (kind) => {
      vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(of(page({'drafts.book-1': [CREATED]})))
      vi.mocked(fetchDocumentTransactions).mockReturnValue(
        of({transactions: [], complete: kind !== 'pagination'}),
      )
      const stop = getDocumentHistoryState(instance, HANDLE).subscribe()
      await resolveDocumentHistory(instance, HANDLE)
      if (kind === 'page') {
        const failure = new Error('page unavailable')
        vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(throwError(() => failure))
        await expect(refetchDocumentHistory(instance, HANDLE)).rejects.toBe(failure)
      }
      const error = getDocumentHistoryErrorState(instance, HANDLE)
      const before = error.getCurrent()
      expect(before).toBeInstanceOf(Error)
      changes.error(new ClientError({statusCode: 401, headers: {}, body: {message: 'expired'}}))
      expect(error.getCurrent()).toBe(before)
      changes = new Subject()
      credential.next(Promise.resolve({token: 'replacement'}))
      changes.next({type: 'connected'})
      expect(error.getCurrent()).toBe(before)
      stop()
    },
  )

  it('clears a listener error when the listener recovers', async () => {
    const stop = getDocumentHistoryState(instance, HANDLE).subscribe()
    await resolveDocumentHistory(instance, HANDLE)
    const failure = new ClientError({statusCode: 401, headers: {}, body: {message: 'expired'}})
    const error = getDocumentHistoryErrorState(instance, HANDLE)
    changes.error(failure)
    expect(error.getCurrent()).toBe(failure)
    changes = new Subject()
    credential.next(Promise.resolve({token: 'replacement'}))
    changes.next({type: 'connected'})
    expect(error.getCurrent()).toBeUndefined()
    stop()
  })

  it('shows lifecycle events before users resolve, then fills in profiles', async () => {
    let finish!: (pages: SanityUserResponse[]) => void
    vi.mocked(users.resolveState).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(of(page({'book-1': [PUBLISHED]})))
    const stop = getDocumentHistoryState(instance, HANDLE).subscribe()
    const events = await resolveDocumentHistory(instance, HANDLE)
    expect(events[0]?.author).toEqual({id: 'bob'})
    finish([
      {
        data: [
          {
            sanityUserId: 'bob',
            memberships: [],
            profile: {
              id: 'bob',
              displayName: 'Bob',
              imageUrl: 'https://example.com/bob.png',
              email: 'bob@example.com',
              provider: 'test',
              createdAt: '2026-01-01T00:00:00Z',
            },
          },
        ],
        totalCount: 1,
        nextCursor: null,
      },
    ])
    await vi.waitFor(() =>
      expect(getDocumentHistoryState(instance, HANDLE).getCurrent()?.[0]?.author).toEqual({
        id: 'bob',
        name: 'Bob',
        avatarUrl: 'https://example.com/bob.png',
      }),
    )
    stop()
  })

  it('retains a timeline when users fail', async () => {
    vi.mocked(users.resolveState).mockRejectedValue(new Error('users unavailable'))
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(of(page({'book-1': [PUBLISHED]})))
    const stop = getDocumentHistoryState(instance, HANDLE).subscribe()
    await resolveDocumentHistory(instance, HANDLE)
    await vi.runAllTimersAsync()
    expect(getDocumentHistoryState(instance, HANDLE).getCurrent()?.[0]?.action).toBe('published')
    stop()
  })

  it('reports a transaction failure without losing lifecycle events and recovers on refetch', async () => {
    const failure = new Error('transactions unavailable')
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(of(page({'drafts.book-1': [CREATED]})))
    vi.mocked(fetchDocumentTransactions).mockReturnValue(throwError(() => failure))
    const stop = getDocumentHistoryState(instance, HANDLE).subscribe()
    await resolveDocumentHistory(instance, HANDLE)
    expect(
      getDocumentHistoryState(instance, HANDLE)
        .getCurrent()
        ?.map((event) => event.action),
    ).toEqual(['created'])
    expect(getDocumentHistoryErrorState(instance, HANDLE).getCurrent()).toBe(failure)
    vi.mocked(fetchDocumentTransactions).mockReturnValue(
      of({transactions: [transaction()], complete: true, nextCursor: 'edit-1'}),
    )
    await refetchDocumentHistory(instance, HANDLE)
    expect(getDocumentHistoryErrorState(instance, HANDLE).getCurrent()).toBeUndefined()
    expect(getDocumentHistoryState(instance, HANDLE).getCurrent()?.[0]?.action).toBe('edited')
    stop()
  })

  it('rejects initial terminal failures, then refetch recovers without restarting live observation', async () => {
    const failure = new Error('history unavailable')
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(throwError(() => failure))
    await expect(resolveDocumentHistory(instance, HANDLE)).rejects.toBe(failure)
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(of(page({'book-1': [PUBLISHED]})))
    await refetchDocumentHistory(instance, HANDLE)
    expect(getDocumentHistoryState(instance, HANDLE).getCurrent()?.[0]?.action).toBe('published')
    expect(getDocumentHistoryErrorState(instance, HANDLE).getCurrent()).toBeUndefined()
  })

  it.each(['more', 'refresh'] as const)('retains data and cursor on %s failure', async (kind) => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      of(page({'book-1': [PUBLISHED]}, 'older')),
    )
    const stop = getDocumentHistoryState(instance, HANDLE).subscribe()
    await resolveDocumentHistory(instance, HANDLE)
    const before = getDocumentHistoryState(instance, HANDLE).getCurrent()
    const failure = new Error('failed')
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(throwError(() => failure))
    await expect(
      kind === 'more'
        ? loadMoreDocumentHistory(instance, HANDLE)
        : refetchDocumentHistory(instance, HANDLE),
    ).rejects.toBe(failure)
    expect(getDocumentHistoryState(instance, HANDLE).getCurrent()).toBe(before)
    expect(getDocumentHistoryHasMoreState(instance, HANDLE).getCurrent()).toBe(true)
    expect(getDocumentHistoryErrorState(instance, HANDLE).getCurrent()).toBe(failure)
    stop()
  })

  it.each(['initial', 'more', 'refresh'] as const)(
    'retries transient errors for %s reads',
    async (kind) => {
      if (kind !== 'initial') {
        vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(of(page({}, 'older')))
        await resolveDocumentHistory(instance, HANDLE)
      }
      let attempts = 0
      const failure = new ServerError({statusCode: 503, headers: {}, body: {message: 'busy'}})
      vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
        defer(() => {
          if (++attempts === 1) throw failure
          return of(page({'book-1': [PUBLISHED]}))
        }),
      )
      const pending =
        kind === 'initial'
          ? resolveDocumentHistory(instance, HANDLE)
          : kind === 'more'
            ? loadMoreDocumentHistory(instance, HANDLE)
            : refetchDocumentHistory(instance, HANDLE)
      // retryRead's first transient retry is scheduled after 500ms.
      await vi.advanceTimersByTimeAsync(500)
      await pending
      expect(attempts).toBe(2)
      expect(getDocumentHistoryState(instance, HANDLE).getCurrent()?.[0]?.action).toBe('published')
    },
  )
})

describe('live refresh and lifetime', () => {
  it.each([
    ['refresh', 401],
    ['refresh', 503],
    ['more', 401],
    ['more', 503],
  ] as const)(
    'stops a %s retry after a %s when the last reader leaves',
    async (kind, statusCode) => {
      vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(of(page({}, 'older')))
      const source = getDocumentHistoryState(instance, HANDLE)
      const stop = source.subscribe()
      await resolveDocumentHistory(instance, HANDLE)
      const failure =
        statusCode === 401
          ? new ClientError({statusCode, headers: {}, body: {message: 'expired'}})
          : new ServerError({statusCode, headers: {}, body: {message: 'busy'}})
      vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(throwError(() => failure))
      const pending =
        kind === 'more'
          ? loadMoreDocumentHistory(instance, HANDLE)
          : refetchDocumentHistory(instance, HANDLE)
      const rejected = expect(pending).rejects.toBe(failure)
      let settled = false
      void pending.catch(() => {
        settled = true
      })
      // Keep a reader through several retry backoffs (or the wait for a new token).
      await vi.advanceTimersByTimeAsync(5000)
      expect(settled).toBe(false)
      expect(changes.observed).toBe(true)
      stop()
      // History subscribers are removed after the one-second remount grace period.
      await vi.advanceTimersByTimeAsync(1000)
      await rejected
      const calls = vi.mocked(fetchDocumentsHistoryEvents).mock.calls.length
      await vi.runAllTimersAsync()
      expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(calls)
      expect(changes.observed).toBe(false)
      expect(source.getCurrent()).toBeUndefined()
    },
  )

  it.each([401, 503])('rejects an unwatched imperative load after a %s', async (statusCode) => {
    const failure =
      statusCode === 401
        ? new ClientError({statusCode, headers: {}, body: {message: 'expired'}})
        : new ServerError({statusCode, headers: {}, body: {message: 'busy'}})
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(throwError(() => failure))
    await expect(refetchDocumentHistory(instance, HANDLE)).rejects.toBe(failure)
    await vi.runAllTimersAsync()
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledOnce()
    expect(changes.observed).toBe(false)
  })

  it('keeps retrying when a reader returns during the grace period', async () => {
    const source = getDocumentHistoryState(instance, HANDLE)
    const stop = source.subscribe()
    await resolveDocumentHistory(instance, HANDLE)
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      throwError(() => new ClientError({statusCode: 401, headers: {}, body: {message: 'expired'}})),
    )
    const pending = refetchDocumentHistory(instance, HANDLE)
    stop()
    await vi.advanceTimersByTimeAsync(999)
    const stopAgain = source.subscribe()
    await vi.advanceTimersByTimeAsync(1000)
    credential.next(Promise.resolve({token: 'replacement'}))
    await pending
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(3)
    expect(changes.observed).toBe(true)
    stopAgain()
  })

  it.each(['initial', 'more', 'refresh'] as const)(
    'coalesces live refreshes while the %s request is pending',
    async (kind) => {
      const firstPage = new Subject<Page>()
      if (kind !== 'initial') {
        vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(of(page({}, 'older')))
      }
      vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(firstPage)
      const stop = getDocumentHistoryState(instance, HANDLE).subscribe()
      const loading =
        kind === 'initial'
          ? resolveDocumentHistory(instance, HANDLE)
          : kind === 'more'
            ? loadMoreDocumentHistory(instance, HANDLE)
            : refetchDocumentHistory(instance, HANDLE)
      const calls = kind === 'initial' ? 1 : 2
      for (let index = 0; index < 5; index++) {
        changes.next(mutation())
        // Each mutation passes through the one-second live-change throttle.
        await vi.advanceTimersByTimeAsync(1000)
      }
      expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(calls)
      firstPage.next(page())
      firstPage.complete()
      await loading
      await vi.runAllTimersAsync()
      expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(calls + 1)
      changes.next(mutation())
      await vi.runAllTimersAsync()
      expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(calls + 2)
      stop()
    },
  )

  it('runs only one queued refresh after a transient outage recovers', async () => {
    const stop = getDocumentHistoryState(instance, HANDLE).subscribe()
    await resolveDocumentHistory(instance, HANDLE)
    const failure = new ServerError({statusCode: 503, headers: {}, body: {message: 'busy'}})
    let outage = true
    vi.mocked(fetchDocumentsHistoryEvents).mockImplementation(() =>
      outage ? throwError(() => failure) : of(page({'book-1': [PUBLISHED]})),
    )
    for (let index = 0; index < 6; index++) {
      changes.next(mutation())
      // Keep emitting across throttle windows while retryRead backs off.
      await vi.advanceTimersByTimeAsync(1000)
    }
    const calls = vi.mocked(fetchDocumentsHistoryEvents).mock.calls.length
    outage = false
    // Finish the outstanding retry and any work queued during the outage.
    await vi.runAllTimersAsync()
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(calls + 2)
    expect(getDocumentHistoryState(instance, HANDLE).getCurrent()?.[0]?.action).toBe('published')
    stop()
  })

  it('shares queued refetches but queues another once the refresh starts', async () => {
    const firstPage = new Subject<Page>()
    const nextPage = new Subject<Page>()
    vi.mocked(fetchDocumentsHistoryEvents)
      .mockReturnValueOnce(firstPage)
      .mockReturnValueOnce(nextPage)
    const stop = getDocumentHistoryState(instance, HANDLE).subscribe()
    const first = refetchDocumentHistory(instance, HANDLE)
    expect(refetchDocumentHistory(instance, HANDLE)).toBe(first)
    firstPage.next(page())
    firstPage.complete()
    const next = refetchDocumentHistory(instance, HANDLE)
    expect(next).not.toBe(first)
    expect(refetchDocumentHistory(instance, HANDLE)).toBe(next)
    nextPage.next(page())
    nextPage.complete()
    await Promise.all([first, next])
    await vi.runAllTimersAsync()
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(3)
    stop()
  })

  it('throttles matching changes and resyncs, retaining older pages and the pagination cursor', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      of(page({'drafts.book-1': [CREATED]}, 'older')),
    )
    const source = getDocumentHistoryState(instance, HANDLE)
    const stop = source.subscribe()
    await resolveDocumentHistory(instance, HANDLE)
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
      of(page({'book-1': [PUBLISHED]}, 'fresh-head-cursor')),
    )
    changes.next({type: 'connected'})
    changes.next(mutation('another-document'))
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(1)
    changes.next(mutation())
    changes.next(mutation('book-1'))
    await vi.advanceTimersByTimeAsync(999)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)
    expect(source.getCurrent()?.map((event) => event.action)).toEqual(['published', 'created'])
    changes.next({type: 'resync'})
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(3)
    await loadMoreDocumentHistory(instance, HANDLE)
    expect(fetchDocumentsHistoryEvents).toHaveBeenLastCalledWith(client, {
      documentIds: ['book-1', 'drafts.book-1'],
      limit: 100,
      nextCursor: 'older',
    })
    stop()
  })

  it('queues a refresh behind load-more without overwriting its cursor', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(of(page({}, 'older')))
    const stop = getDocumentHistoryState(instance, HANDLE).subscribe()
    await resolveDocumentHistory(instance, HANDLE)
    const pendingPage = new Subject<Page>()
    vi.mocked(fetchDocumentsHistoryEvents)
      .mockReturnValueOnce(pendingPage)
      .mockReturnValueOnce(of(page({'book-1': [PUBLISHED]}, 'head')))
    const loading = loadMoreDocumentHistory(instance, HANDLE)
    changes.next(mutation())
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)
    pendingPage.next(page({'drafts.book-1': [CREATED]}, 'oldest'))
    pendingPage.complete()
    await loading
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(3)
    expect(
      getDocumentHistoryState(instance, HANDLE)
        .getCurrent()
        ?.map((event) => event.action),
    ).toEqual(['published', 'created'])
    await loadMoreDocumentHistory(instance, HANDLE)
    expect(fetchDocumentsHistoryEvents).toHaveBeenLastCalledWith(client, {
      documentIds: ['book-1', 'drafts.book-1'],
      limit: 100,
      nextCursor: 'oldest',
    })
    stop()
  })

  it('processes changes that arrive while the initial request is pending', async () => {
    const firstPage = new Subject<Page>()
    vi.mocked(fetchDocumentsHistoryEvents)
      .mockReturnValueOnce(firstPage)
      .mockReturnValueOnce(of(page({'book-1': [PUBLISHED]})))
    const stop = getDocumentHistoryState(instance, HANDLE).subscribe()
    changes.next(mutation())
    await vi.advanceTimersByTimeAsync(1000)
    firstPage.next(page({'drafts.book-1': [CREATED]}))
    firstPage.complete()
    // The queued refresh starts after the initial request promise settles.
    await vi.waitFor(() =>
      expect(
        getDocumentHistoryState(instance, HANDLE)
          .getCurrent()
          ?.map((event) => event.action),
      ).toEqual(['published', 'created']),
    )
    stop()
  })

  it('follows live changes after refetch recovers a failed initial load', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
      throwError(() => new Error('failed')),
    )
    const source = getDocumentHistoryState(instance, HANDLE)
    await expect(resolveDocumentHistory(instance, HANDLE)).rejects.toThrow('failed')
    await refetchDocumentHistory(instance, HANDLE)
    const stop = source.subscribe()
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(of(page({'book-1': [PUBLISHED]})))
    changes.next(mutation())
    await vi.advanceTimersByTimeAsync(1000)
    expect(source.getCurrent()?.[0]?.action).toBe('published')
    stop()
  })

  it('stops observing when the view unsubscribes and refreshes when it returns', async () => {
    const source = getDocumentHistoryState(instance, HANDLE)
    const stop = source.subscribe()
    await resolveDocumentHistory(instance, HANDLE)
    stop()
    await vi.advanceTimersByTimeAsync(1000)
    expect(changes.observed).toBe(false)
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(of(page({'book-1': [PUBLISHED]})))
    const stopAgain = source.subscribe()
    expect(source.getCurrent()?.[0]?.action).toBe('published')
    stopAgain()
    instance.dispose()
    expect(release).toHaveBeenCalledOnce()
  })

  it('rejects aborted resolution and releases its upstream after the grace period', async () => {
    const request = new Subject<Page>()
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(request)
    const controller = new AbortController()
    const resolving = resolveDocumentHistory(instance, {...HANDLE, signal: controller.signal})
    const rejected = expect(resolving).rejects.toMatchObject({name: 'AbortError'})
    controller.abort()
    await rejected
    await vi.advanceTimersByTimeAsync(1000)
    expect(changes.observed).toBe(false)
    expect(request.observed).toBe(false)
    const alreadyAborted = new AbortController()
    alreadyAborted.abort()
    await expect(
      resolveDocumentHistory(instance, {...HANDLE, signal: alreadyAborted.signal}),
    ).rejects.toMatchObject({name: 'AbortError'})
  })

  it('rejects pending and queued operations and cancels requests on disposal', async () => {
    const pending = new Subject<Page>()
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(pending)
    const refresh = refetchDocumentHistory(instance, HANDLE)
    const more = loadMoreDocumentHistory(instance, HANDLE)
    const refreshRejected = expect(refresh).rejects.toMatchObject({name: 'AbortError'})
    const moreRejected = expect(more).rejects.toMatchObject({name: 'AbortError'})
    instance.dispose()
    await Promise.all([refreshRejected, moreRejected])
    expect(pending.observed).toBe(false)
    expect(release).toHaveBeenCalledOnce()
  })
})

describe('resource entries', () => {
  const otherDocument = {...HANDLE, documentId: 'book-2'}

  it('shares one resource store and change-source lease across document entries', async () => {
    const stopFirst = getDocumentHistoryState(instance, HANDLE).subscribe()
    const stopSecond = getDocumentHistoryState(instance, otherDocument).subscribe()
    await resolveDocumentHistory(instance, HANDLE)
    await resolveDocumentHistory(instance, otherDocument)
    expect(acquireDocumentChangeSource).toHaveBeenCalledOnce()
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)
    expect(changes.observers).toHaveLength(2)
    stopFirst()
    stopSecond()
  })

  it('adds and removes one entry without restarting or clearing another', async () => {
    const first = getDocumentHistoryState(instance, HANDLE)
    const stopFirst = first.subscribe()
    await resolveDocumentHistory(instance, HANDLE)
    const firstSnapshot = first.getCurrent()
    const second = getDocumentHistoryState(instance, otherDocument)
    const stopSecond = second.subscribe()
    await resolveDocumentHistory(instance, otherDocument)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)
    expect(first.getCurrent()).toBe(firstSnapshot)
    stopFirst()
    await vi.advanceTimersByTimeAsync(1000)
    expect(first.getCurrent()).toBeUndefined()
    expect(second.getCurrent()).toEqual([])
    expect(changes.observers).toHaveLength(1)
    changes.next(mutation())
    await vi.runAllTimersAsync()
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)
    changes.next(mutation('book-2'))
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetchDocumentsHistoryEvents).toHaveBeenLastCalledWith(client, {
      documentIds: ['book-2', 'drafts.book-2'],
      limit: 100,
    })
    expect(release).not.toHaveBeenCalled()
    stopSecond()
  })

  it('keeps a shared entry until its last reader leaves, then reloads on return', async () => {
    const first = getDocumentHistoryState(instance, HANDLE)
    const second = getDocumentHistoryState(instance, HANDLE)
    const stopFirst = first.subscribe()
    const stopSecond = second.subscribe()
    await resolveDocumentHistory(instance, HANDLE)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(1)
    stopFirst()
    await vi.advanceTimersByTimeAsync(1000)
    expect(second.getCurrent()).toEqual([])
    expect(changes.observers).toHaveLength(1)
    stopSecond()
    await vi.advanceTimersByTimeAsync(1000)
    expect(first.getCurrent()).toBeUndefined()
    const stopAgain = first.subscribe()
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)
    expect(acquireDocumentChangeSource).toHaveBeenCalledOnce()
    stopAgain()
  })

  it('reuses an entry when a reader returns during the cleanup delay', async () => {
    const source = getDocumentHistoryState(instance, HANDLE)
    const stop = source.subscribe()
    await resolveDocumentHistory(instance, HANDLE)
    const snapshot = source.getCurrent()
    stop()
    await vi.advanceTimersByTimeAsync(500)
    const stopAgain = source.subscribe()
    await vi.advanceTimersByTimeAsync(1000)
    expect(source.getCurrent()).toBe(snapshot)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(1)
    expect(changes.observers).toHaveLength(1)
    stopAgain()
  })

  it('allows another entry to load while one entry has a request pending', async () => {
    const pending = new Subject<Page>()
    vi.mocked(fetchDocumentsHistoryEvents)
      .mockReturnValueOnce(pending)
      .mockReturnValueOnce(of(page()))
    const stop = getDocumentHistoryState(instance, HANDLE).subscribe()
    await resolveDocumentHistory(instance, otherDocument)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)
    expect(getDocumentHistoryState(instance, HANDLE).getCurrent()).toBeUndefined()
    stop()
    await vi.advanceTimersByTimeAsync(1000)
    expect(pending.observed).toBe(false)
  })

  it('evicts unsubscribed imperative entries while preserving an active sibling', async () => {
    const stop = getDocumentHistoryState(instance, otherDocument).subscribe()
    await refetchDocumentHistory(instance, HANDLE)
    await vi.advanceTimersByTimeAsync(1000)
    expect(getDocumentHistoryState(instance, HANDLE).getCurrent()).toBeUndefined()
    expect(getDocumentHistoryState(instance, otherDocument).getCurrent()).toEqual([])
    await loadMoreDocumentHistory(instance, HANDLE)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)
    stop()
  })

  it('isolates entry failures and change-source leases between resources', async () => {
    const secondResource = {...HANDLE, resource: {projectId: 'other', dataset: 'test'}}
    await resolveDocumentHistory(instance, HANDLE)
    const failure = new Error('failed')
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(throwError(() => failure))
    await expect(refetchDocumentHistory(instance, secondResource)).rejects.toBe(failure)
    expect(getDocumentHistoryState(instance, HANDLE).getCurrent()).toEqual([])
    expect(getDocumentHistoryErrorState(instance, HANDLE).getCurrent()).toBeUndefined()
    expect(acquireDocumentChangeSource).toHaveBeenCalledTimes(2)
  })

  it('releases a disposed instance reader without stranding a shared resource entry', async () => {
    const secondInstance = createSanityInstance({projectId: 'project', dataset: 'production'})
    try {
      const stopFirst = getDocumentHistoryState(instance, HANDLE).subscribe()
      const stopSecond = getDocumentHistoryState(secondInstance, HANDLE).subscribe()
      stopFirst()
      instance.dispose()
      await vi.advanceTimersByTimeAsync(1000)
      expect(release).not.toHaveBeenCalled()
      expect(getDocumentHistoryState(secondInstance, HANDLE).getCurrent()).toEqual([])
      stopSecond()
      await vi.advanceTimersByTimeAsync(1000)
      expect(getDocumentHistoryState(secondInstance, HANDLE).getCurrent()).toBeUndefined()
    } finally {
      secondInstance.dispose()
    }
    expect(release).toHaveBeenCalledOnce()
  })
})

describe('foundation integration', () => {
  it.each(['drafts.book-1', 'versions.winter.book-1'])(
    'retains loaded edits after a live transaction failure for %s',
    async (target) => {
      const options: DocumentHistoryOptions = {
        ...HANDLE,
        documentId: target,
        ...(target.startsWith('versions.') ? {perspective: {releaseName: 'winter'}} : {}),
      }
      vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
        of(page({[target]: [{...CREATED, versionId: target}]})),
      )
      vi.mocked(fetchDocumentTransactions).mockReturnValueOnce(
        of({
          transactions: [
            {
              ...transaction(),
              documentIDs: [target],
              effects: {[target]: {apply: [1, 2], revert: [1, 3]}},
            },
          ],
          complete: true,
          nextCursor: 'edit-1',
        }),
      )
      const source = getDocumentHistoryState(instance, options)
      const stop = source.subscribe()
      await resolveDocumentHistory(instance, options)
      const before = source.getCurrent()
      expect(before?.[0]?.action).toBe('edited')
      const failure = new ServerError({statusCode: 503, headers: {}, body: {message: 'busy'}})
      vi.mocked(fetchDocumentTransactions).mockReturnValueOnce(throwError(() => failure))
      changes.next(mutation(target))
      await vi.advanceTimersByTimeAsync(1000)
      expect(source.getCurrent()).toEqual(before)
      expect(getDocumentHistoryErrorState(instance, options).getCurrent()).toBe(failure)
      await refetchDocumentHistory(instance, options)
      expect(fetchDocumentTransactions).toHaveBeenLastCalledWith(client, {
        targetDocumentId: target,
        fromTransaction: 'edit-1',
        skipFromCursor: true,
        maxPages: 1,
      })
      expect(source.getCurrent()).toEqual(before)
      expect(getDocumentHistoryErrorState(instance, options).getCurrent()).toBeUndefined()
      stop()
    },
  )

  it('bounds transaction pages per load and resumes until caught up', async () => {
    const actual = await vi.importActual<typeof import('./historyClient')>('./historyClient')
    vi.mocked(fetchDocumentTransactions).mockImplementation(actual.fetchDocumentTransactions)
    const transactions = Array.from({length: 650}, (_, index) => ({
      ...transaction(`edit-${index}`),
      timestamp: new Date(Date.parse('2026-12-01T10:02:00Z') + index * 1000).toISOString(),
    }))
    const request = vi.fn(({query}: {query: Record<string, string>}) => {
      const cursor = transactions.findIndex((tx) => tx.id === query['fromTransaction'])
      return of(
        transactions
          .slice(Math.max(0, cursor), Math.max(0, cursor) + Number(query['limit']))
          .map((tx) => JSON.stringify(tx))
          .join('\n'),
      )
    })
    Object.assign(client, {getDataUrl: () => '/transactions', observable: {request}})
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(of(page({'drafts.book-1': [CREATED]})))
    const source = getDocumentHistoryState(instance, HANDLE)
    const stop = source.subscribe()
    await resolveDocumentHistory(instance, HANDLE)
    expect(request).toHaveBeenCalledTimes(10)
    expect(source.getCurrent()?.[0]?.revision?.id).toBe('edit-490')
    expect(getDocumentHistoryErrorState(instance, HANDLE).getCurrent()).toEqual(
      new Error('Open document edits are incomplete. Refresh to load more transactions.'),
    )
    await refetchDocumentHistory(instance, HANDLE)
    expect(request.mock.calls.length).toBeLessThanOrEqual(20)
    expect(source.getCurrent()?.[0]?.revision?.id).toBe('edit-649')
    expect(getDocumentHistoryErrorState(instance, HANDLE).getCurrent()).toBeUndefined()
    const calls = request.mock.calls.length
    expect(calls).toBeGreaterThan(10)
    transactions.push({...transaction('latest'), timestamp: '2026-12-01T11:00:00Z'})
    changes.next(mutation())
    await vi.advanceTimersByTimeAsync(1000)
    expect(request).toHaveBeenCalledTimes(calls + 1)
    expect(request).toHaveBeenLastCalledWith(
      expect.objectContaining({query: expect.objectContaining({fromTransaction: 'edit-649'})}),
    )
    expect(source.getCurrent()?.[0]?.revision?.id).toBe('latest')
    stop()
  })

  it.each(['initial', 'refresh'] as const)(
    'does not report incomplete edits while an ordinary multi-page %s load is in flight',
    async (kind) => {
      vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(of(page({'drafts.book-1': [CREATED]})))
      const timeline = getDocumentHistoryState(instance, HANDLE)
      const stop = kind === 'refresh' ? timeline.subscribe() : () => {}
      const first = new Subject<TransactionLoadResult>()
      const second = new Subject<TransactionLoadResult>()
      vi.mocked(fetchDocumentTransactions).mockReturnValueOnce(first).mockReturnValueOnce(second)
      const errors: unknown[] = []
      const errorState = getDocumentHistoryErrorState(instance, HANDLE)
      const errorSubscription = errorState.observable.subscribe((error) => errors.push(error))
      const refresh = kind === 'refresh' ? refetchDocumentHistory(instance, HANDLE) : undefined

      first.next({transactions: [transaction()], nextCursor: 'edit-1', complete: false})
      first.complete()
      expect(second.observed).toBe(true)
      expect(timeline.getCurrent()?.[0]?.revision?.id).toBe('edit-1')
      expect(errorState.getCurrent()).toBeUndefined()
      expect(errors).toEqual([undefined])

      second.next({transactions: [transaction('edit-2')], nextCursor: 'edit-2', complete: true})
      second.complete()
      await refresh
      expect(timeline.getCurrent()?.[0]?.revision?.id).toBe('edit-2')
      expect(errors).toEqual([undefined])
      errorSubscription.unsubscribe()
      stop()
    },
  )

  it('clears the page-budget warning when a continuation starts, before its first page arrives', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(of(page({'drafts.book-1': [CREATED]})))
    let index = 0
    vi.mocked(fetchDocumentTransactions).mockImplementation(() => {
      const id = `edit-${++index}`
      return of({transactions: [transaction(id)], nextCursor: id, complete: false})
    })
    const timeline = getDocumentHistoryState(instance, HANDLE)
    const stop = timeline.subscribe()
    const errorState = getDocumentHistoryErrorState(instance, HANDLE)
    expect(errorState.getCurrent()).toEqual(
      new Error('Open document edits are incomplete. Refresh to load more transactions.'),
    )

    const pending = new Subject<TransactionLoadResult>()
    vi.mocked(fetchDocumentTransactions).mockReturnValueOnce(pending)
    const refresh = refetchDocumentHistory(instance, HANDLE)
    expect(pending.observed).toBe(true)
    expect(errorState.getCurrent()).toBeUndefined()
    expect(timeline.getCurrent()?.[0]?.revision?.id).toBe('edit-10')
    pending.next({transactions: [], nextCursor: 'edit-10', complete: true})
    pending.complete()
    await refresh
    expect(errorState.getCurrent()).toBeUndefined()
    stop()
  })

  it.each(['complete', 'failure'] as const)(
    'preserves the final page result when the tenth transaction page ends with %s',
    async (outcome) => {
      vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(of(page({'drafts.book-1': [CREATED]})))
      const failure = new Error('last page unavailable')
      let pages = 0
      vi.mocked(fetchDocumentTransactions).mockImplementation(() => {
        const index = ++pages
        if (index === 10 && outcome === 'failure') return throwError(() => failure)
        return of({
          transactions: [transaction(`edit-${index}`)],
          nextCursor: `edit-${index}`,
          complete: index === 10,
        })
      })
      const source = getDocumentHistoryState(instance, HANDLE)
      const stop = source.subscribe()
      await resolveDocumentHistory(instance, HANDLE)
      expect(fetchDocumentTransactions).toHaveBeenCalledTimes(10)
      expect(source.getCurrent()?.[0]?.revision?.id).toBe(
        outcome === 'complete' ? 'edit-10' : 'edit-9',
      )
      expect(getDocumentHistoryErrorState(instance, HANDLE).getCurrent()).toBe(
        outcome === 'failure' ? failure : undefined,
      )
      stop()
    },
  )

  it('publishes each transaction page while keeping the refresh pending until its bounded load completes', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
      of(page({'drafts.book-1': [CREATED]}, 'older')),
    )
    const source = getDocumentHistoryState(instance, HANDLE)
    const stop = source.subscribe()
    await resolveDocumentHistory(instance, HANDLE)
    const batches = Array.from({length: 10}, () => new Subject<TransactionLoadResult>())
    for (const batch of batches) vi.mocked(fetchDocumentTransactions).mockReturnValueOnce(batch)
    const refresh = refetchDocumentHistory(instance, HANDLE)
    let settled = false
    void refresh.then(() => {
      settled = true
    })
    const more = loadMoreDocumentHistory(instance, HANDLE)
    batches[0]!.next({transactions: [transaction()], complete: false, nextCursor: 'edit-1'})
    batches[0]!.complete()
    expect(source.getCurrent()?.[0]?.revision?.id).toBe('edit-1')
    // Settle promise callbacks to expose a refresh incorrectly resolved by its first page.
    await vi.runAllTimersAsync()
    expect(settled).toBe(false)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)
    for (let index = 1; index < batches.length; index++) {
      batches[index]!.next({
        transactions: [transaction(`edit-${index + 1}`)],
        complete: false,
        nextCursor: `edit-${index + 1}`,
      })
      batches[index]!.complete()
    }
    await Promise.all([refresh, more])
    expect(settled).toBe(true)
    expect(source.getCurrent()?.[0]?.revision?.id).toBe('edit-10')
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(11)
    expect(fetchDocumentsHistoryEvents).toHaveBeenLastCalledWith(client, {
      documentIds: ['book-1', 'drafts.book-1'],
      limit: 100,
      nextCursor: 'older',
    })
    stop()
  })

  it('retains completed transaction batches when a continuation fails and resumes from them', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(of(page({'drafts.book-1': [CREATED]})))
    const failure = new Error('continuation failed')
    vi.mocked(fetchDocumentTransactions)
      .mockReturnValueOnce(
        of({transactions: [transaction()], complete: true, nextCursor: 'edit-1'}),
      )
      .mockReturnValueOnce(
        of({
          transactions: [{...transaction('edit-2'), timestamp: '2026-12-01T11:00:00Z'}],
          complete: false,
          nextCursor: 'edit-2',
        }),
      )
      .mockReturnValueOnce(throwError(() => failure))
      .mockReturnValueOnce(
        of({
          transactions: [{...transaction('edit-3'), timestamp: '2026-12-01T12:00:00Z'}],
          complete: true,
          nextCursor: 'edit-3',
        }),
      )
    const source = getDocumentHistoryState(instance, HANDLE)
    const stop = source.subscribe()
    await resolveDocumentHistory(instance, HANDLE)
    await refetchDocumentHistory(instance, HANDLE)
    expect(
      source
        .getCurrent()
        ?.filter((event) => event.action === 'edited')
        .map((event) => event.revision?.id),
    ).toEqual(['edit-2', 'edit-1'])
    expect(getDocumentHistoryErrorState(instance, HANDLE).getCurrent()).toBe(failure)
    await refetchDocumentHistory(instance, HANDLE)
    expect(fetchDocumentTransactions).toHaveBeenLastCalledWith(client, {
      targetDocumentId: 'drafts.book-1',
      fromTransaction: 'edit-2',
      skipFromCursor: true,
      maxPages: 1,
    })
    expect(
      source
        .getCurrent()
        ?.filter((event) => event.action === 'edited')
        .map((event) => event.revision?.id),
    ).toEqual(['edit-3', 'edit-2', 'edit-1'])
    expect(getDocumentHistoryErrorState(instance, HANDLE).getCurrent()).toBeUndefined()
    stop()
  })

  it('resumes from the explicit cursor even when a page has no retained transactions', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(of(page({'drafts.book-1': [CREATED]})))
    const failure = new Error('continuation failed')
    vi.mocked(fetchDocumentTransactions)
      .mockReturnValueOnce(of({transactions: [], nextCursor: 'raw-cursor', complete: false}))
      .mockReturnValueOnce(
        of({transactions: [], nextCursor: 'raw-cursor', complete: false, error: failure}),
      )
      .mockReturnValueOnce(
        of({transactions: [transaction()], nextCursor: 'edit-1', complete: true}),
      )
    const stop = getDocumentHistoryState(instance, HANDLE).subscribe()
    await resolveDocumentHistory(instance, HANDLE)
    expect(getDocumentHistoryErrorState(instance, HANDLE).getCurrent()).toBe(failure)
    await refetchDocumentHistory(instance, HANDLE)
    expect(fetchDocumentTransactions).toHaveBeenLastCalledWith(client, {
      targetDocumentId: 'drafts.book-1',
      fromTransaction: 'raw-cursor',
      skipFromCursor: true,
      maxPages: 1,
    })
    expect(getDocumentHistoryState(instance, HANDLE).getCurrent()?.[0]?.action).toBe('edited')
    expect(getDocumentHistoryErrorState(instance, HANDLE).getCurrent()).toBeUndefined()
    stop()
  })

  it.each(['published', 'recreated'])(
    'clears cached open edits when the draft is %s',
    async (kind) => {
      vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
        of(page({'drafts.book-1': [CREATED]})),
      )
      vi.mocked(fetchDocumentTransactions).mockReturnValueOnce(
        of({transactions: [transaction()], complete: true, nextCursor: 'edit-1'}),
      )
      const source = getDocumentHistoryState(instance, HANDLE)
      const stop = source.subscribe()
      await resolveDocumentHistory(instance, HANDLE)
      expect(source.getCurrent()?.[0]?.action).toBe('edited')
      vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(
        of(
          page({
            'drafts.book-1': [
              kind === 'published'
                ? PUBLISHED
                : {
                    ...CREATED,
                    timestamp: '2026-12-01T12:00:00Z',
                    versionRevisionId: 'recreated',
                  },
            ],
          }),
        ),
      )
      vi.mocked(fetchDocumentTransactions).mockReturnValueOnce(
        throwError(() => new Error('unavailable')),
      )
      await refetchDocumentHistory(instance, HANDLE)
      expect(source.getCurrent()?.some((event) => event.action === 'edited')).toBe(false)
      if (kind === 'published') {
        expect(fetchDocumentTransactions).toHaveBeenCalledOnce()
      } else {
        expect(fetchDocumentTransactions).toHaveBeenLastCalledWith(client, {
          targetDocumentId: 'drafts.book-1',
          fromTransaction: 'recreated',
          maxPages: 1,
        })
      }
      stop()
    },
  )

  it('stops and reports an error when transaction pagination cannot advance', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(of(page({'drafts.book-1': [CREATED]})))
    vi.mocked(fetchDocumentTransactions).mockReturnValue(
      of({transactions: [transaction()], complete: false, nextCursor: 'edit-1'}),
    )
    await refetchDocumentHistory(instance, HANDLE)
    expect(getDocumentHistoryState(instance, HANDLE).getCurrent()?.[0]?.action).toBe('edited')
    expect(getDocumentHistoryErrorState(instance, HANDLE).getCurrent()).toEqual(
      expect.objectContaining({message: expect.stringContaining('pagination did not advance')}),
    )
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(2)
  })

  it('does not read transactions for a draft closed by a group deletion', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
      of(
        page({
          'drafts.book-1': [CREATED],
          'book-1': [
            {
              type: 'deleteDocumentGroup',
              documentId: 'book-1',
              author: 'alice',
              timestamp: '2026-12-01T11:00:00Z',
            },
          ],
        }),
      ),
    )
    await refetchDocumentHistory(instance, HANDLE)
    expect(fetchDocumentTransactions).not.toHaveBeenCalled()
  })

  it('retries with the current client after the credential changes', async () => {
    const stop = getDocumentHistoryState(instance, HANDLE).subscribe()
    const replacement = {} as SanityClient
    vi.mocked(fetchDocumentsHistoryEvents)
      .mockReturnValueOnce(
        throwError(
          () => new ClientError({statusCode: 401, headers: {}, body: {message: 'expired'}}),
        ),
      )
      .mockReturnValueOnce(of(page({'book-1': [PUBLISHED]})))
    const pending = refetchDocumentHistory(instance, HANDLE)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)
    vi.mocked(getClientState).mockReturnValue({
      observable: of(replacement),
      getCurrent: () => replacement,
      subscribe: () => () => {},
    })
    credential.next(Promise.resolve({token: 'replacement'}))
    await pending
    expect(fetchDocumentsHistoryEvents).toHaveBeenLastCalledWith(replacement, {
      documentIds: ['book-1', 'drafts.book-1'],
      limit: 100,
    })
    stop()
  })

  it('refreshes on a connected signal after the shared source has reconnected', async () => {
    const stop = getDocumentHistoryState(instance, HANDLE).subscribe()
    await resolveDocumentHistory(instance, HANDLE)
    changes.next({type: 'connected'})
    changes.next({type: 'connected'})
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)
    stop()
  })

  it('shares structurally equal resources regardless of their property order', async () => {
    await refetchDocumentHistory(instance, {
      ...HANDLE,
      resource: {projectId: 'project', dataset: 'production'},
    })
    const reordered = {...HANDLE, resource: {dataset: 'production', projectId: 'project'}}
    expect(getDocumentHistoryState(instance, reordered).getCurrent()).toEqual([])
    expect(acquireDocumentChangeSource).toHaveBeenCalledTimes(1)
  })

  it('skips unknown events without breaking the timeline or author resolution', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
      of(
        page({
          'drafts.book-1': [{type: 'futureEvent'}, CREATED],
        }),
      ),
    )
    await resolveDocumentHistory(instance, HANDLE)
    expect(getDocumentHistoryState(instance, HANDLE).getCurrent()).toHaveLength(1)
    expect(users.resolveState).toHaveBeenCalledWith(instance, {
      projectId: 'project',
      userIds: ['alice'],
    })
  })

  it.each<DocumentHistoryOptions>([
    {...HANDLE, perspective: {releaseName: 'winter'}},
    {...HANDLE, documentId: 'versions.winter.book-1'},
  ])('preserves foundation release/version routing for $documentId', async (options) => {
    const versionEvent: RawDocumentHistoryEvent = {
      ...CREATED,
      versionId: 'versions.winter.book-1',
      releaseId: 'winter',
    }
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
      of(page({'versions.winter.book-1': [versionEvent]})),
    )
    await refetchDocumentHistory(instance, options)
    expect(fetchDocumentTransactions).toHaveBeenLastCalledWith(client, {
      targetDocumentId: 'versions.winter.book-1',
      fromTransaction: 'draft-created',
      maxPages: 1,
    })
    expect(getDocumentHistoryState(instance, options).getCurrent()?.[0]).toMatchObject({
      action: 'created',
      state: 'version',
    })
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(1)
  })

  it('uses the draft fallback for a release without version events, without a release probe', async () => {
    const options = {...HANDLE, perspective: {releaseName: 'winter'}}
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
      of(page({'drafts.book-1': [CREATED]}, 'older')),
    )
    await refetchDocumentHistory(instance, options)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(1)
    expect(fetchDocumentTransactions).toHaveBeenLastCalledWith(client, {
      targetDocumentId: 'drafts.book-1',
      fromTransaction: 'draft-created',
      maxPages: 1,
    })
  })

  it('isolates document types, page sizes, and resources', async () => {
    await resolveDocumentHistory(instance, HANDLE)
    await resolveDocumentHistory(instance, {...HANDLE, documentType: 'other'})
    await resolveDocumentHistory(instance, {...HANDLE, limit: 10})
    await resolveDocumentHistory(instance, {
      ...HANDLE,
      resource: {projectId: 'other', dataset: 'test'},
    })
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(4)
    expect(getClientState).toHaveBeenLastCalledWith(instance, {
      apiVersion: '2025-05-06',
      resource: {projectId: 'other', dataset: 'test'},
    })
  })
})

describe('retained event transactions', () => {
  let windowRequest: ReturnType<
    typeof vi.fn<(options: {query: Record<string, string>}) => Observable<unknown>>
  >
  let log: TransactionLogEventWithEffects[]

  const creation = (): TransactionLogEventWithEffects => ({
    ...transaction('draft-created'),
    timestamp: '2026-12-01T10:00:00Z',
    effects: {'drafts.book-1': {apply: [1], revert: [0, null]}},
  })
  const edit = (id: string, minute = 2) => ({
    ...transaction(id),
    timestamp: `2026-12-01T10:${String(minute).padStart(2, '0')}:00Z`,
  })

  beforeEach(() => {
    log = [creation(), edit('edit-1')]
    windowRequest = vi.fn(({query}) => {
      const start = log.findIndex((tx) => tx.id === query['fromTransaction'])
      const end = log.findIndex((tx) => tx.id === query['toTransaction'])
      const entries = log.slice(Math.max(0, start), end < 0 ? undefined : end + 1)
      if (query['reverse'] === 'true') entries.reverse()
      return of(
        entries
          .slice(0, 50)
          .map((tx) => JSON.stringify(tx))
          .join('\n'),
      )
    })
    client = {
      getDataUrl: (_operation: string, path: string) => `/history/${path}`,
      observable: {request: windowRequest},
    } as unknown as SanityClient
    vi.mocked(getClientState).mockReturnValue({
      observable: of(client),
      getCurrent: () => client,
      subscribe: () => () => {},
    })
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(of(page({'drafts.book-1': [CREATED]})))
    vi.mocked(fetchDocumentTransactions).mockImplementation(() =>
      of({
        transactions: [...log],
        nextCursor: log.at(-1)?.id,
        complete: true,
      }),
    )
  })

  function openEvent(options: DocumentHistoryOptions = HANDLE) {
    const timeline = getDocumentHistoryState(instance, options)
    const stop = timeline.subscribe()
    const event = timeline.getCurrent()!.find((candidate) => candidate.action === 'edited')!
    return {timeline, stop, event}
  }

  it('uses cached transactions immediately and shares subsequent author updates', async () => {
    // Hold author resolution until after details attach.
    let finish!: (value: SanityUserResponse[]) => void
    vi.mocked(users.resolveState).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    const {event, stop} = openEvent()
    const values: HistoryEventTransactions[] = []
    const detail = observeHistoryEventTransactions(instance, event).subscribe((value) =>
      values.push(value),
    )
    expect(values.at(-1)).toMatchObject({
      open: true,
      complete: true,
      changes: [{authors: [{id: 'alice'}]}],
    })
    expect(fetchDocumentTransactions).toHaveBeenCalledOnce()
    expect(windowRequest).not.toHaveBeenCalled()
    finish([
      {
        data: [
          {
            sanityUserId: 'alice',
            memberships: [],
            profile: {
              id: 'alice',
              displayName: 'Alice',
              imageUrl: 'avatar',
              email: 'alice@example.com',
              provider: 'sanity',
              createdAt: '2026-01-01T00:00:00Z',
            },
          },
        ],
        totalCount: 1,
        nextCursor: null,
      },
    ])
    await vi.waitFor(() =>
      expect(values.at(-1)?.changes[0]?.authors).toEqual([
        {id: 'alice', name: 'Alice', avatarUrl: 'avatar'},
      ]),
    )
    expect(users.resolveState).toHaveBeenCalledOnce()
    detail.unsubscribe()
    stop()
  })

  it('keeps live changes active after the timeline unmounts and shares them across detail readers', async () => {
    const {event, stop} = openEvent()
    const first: HistoryEventTransactions[] = []
    const second: HistoryEventTransactions[] = []
    const one = observeHistoryEventTransactions(instance, event).subscribe((value) =>
      first.push(value),
    )
    const two = observeHistoryEventTransactions(instance, event).subscribe((value) =>
      second.push(value),
    )
    stop()
    await vi.advanceTimersByTimeAsync(1000)
    log.push(edit('edit-2', 3))
    changes.next(mutation())
    await vi.advanceTimersByTimeAsync(1000)
    expect(first.at(-1)?.effects).toHaveLength(2)
    expect(second.at(-1)?.effects).toHaveLength(2)
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(2)
    expect(windowRequest).not.toHaveBeenCalled()
    one.unsubscribe()
    log.push(edit('edit-3', 4))
    changes.next(mutation())
    await vi.advanceTimersByTimeAsync(1000)
    expect(second.at(-1)?.effects).toHaveLength(3)
    two.unsubscribe()
    await vi.advanceTimersByTimeAsync(1000)
    const calls = vi.mocked(fetchDocumentsHistoryEvents).mock.calls.length
    changes.next(mutation())
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(calls)
  })

  it('continues beyond the ten-page budget while a detail reader remains subscribed', async () => {
    let index = 0
    vi.mocked(fetchDocumentTransactions).mockImplementation(() => {
      index++
      const tx = edit(`edit-${index}`)
      return of({
        transactions: index === 1 ? [creation(), tx] : [tx],
        nextCursor: tx.id,
        complete: index === 13,
      })
    })
    const {event, stop} = openEvent()
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(10)
    expect(getDocumentHistoryErrorState(instance, HANDLE).getCurrent()).toBeInstanceOf(Error)
    const values: HistoryEventTransactions[] = []
    const detail = observeHistoryEventTransactions(instance, event).subscribe((value) =>
      values.push(value),
    )
    await vi.waitFor(() => expect(values.at(-1)?.complete).toBe(true))
    expect(values.at(-1)?.effects).toHaveLength(13)
    expect(values.every((value) => value.error === undefined)).toBe(true)
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(13)
    expect(fetchDocumentsHistoryEvents).toHaveBeenCalledOnce()
    detail.unsubscribe()
    stop()
  })

  it('preserves partial effects on a continuation failure and resumes on refresh', async () => {
    const {event, stop} = openEvent()
    const values: HistoryEventTransactions[] = []
    const detail = observeHistoryEventTransactions(instance, event).subscribe((value) =>
      values.push(value),
    )
    const failure = new Error('offline')
    vi.mocked(fetchDocumentTransactions).mockReturnValueOnce(throwError(() => failure))
    await refetchDocumentHistory(instance, HANDLE)
    expect(values.at(-1)).toMatchObject({complete: false, error: failure})
    expect(values.at(-1)?.effects).toHaveLength(1)
    const calls = vi.mocked(fetchDocumentTransactions).mock.calls.length
    await vi.runAllTimersAsync()
    expect(fetchDocumentTransactions).toHaveBeenCalledTimes(calls)
    log.push(edit('edit-2', 3))
    await refetchDocumentHistory(instance, HANDLE)
    expect(values.at(-1)).toMatchObject({complete: true, error: undefined})
    expect(values.at(-1)?.effects).toHaveLength(2)
    detail.unsubscribe()
    stop()
  })

  it('freezes a group when the next edit starts a new five-minute group', async () => {
    const {event, stop} = openEvent()
    const values: HistoryEventTransactions[] = []
    const detail = observeHistoryEventTransactions(instance, event).subscribe((value) =>
      values.push(value),
    )
    log.push(edit('edit-2', 7))
    await refetchDocumentHistory(instance, HANDLE)
    expect(values.at(-1)).toMatchObject({open: false, complete: true})
    expect(values.at(-1)?.effects).toHaveLength(1)
    expect(windowRequest).not.toHaveBeenCalled()
    log.push(edit('edit-3', 8))
    await refetchDocumentHistory(instance, HANDLE)
    expect(values.at(-1)?.effects).toHaveLength(1)
    detail.unsubscribe()
    stop()
  })

  it.each(['published', 'discarded'] as const)(
    'finishes an unseen final edit when the lifecycle is %s, then retains the completed window',
    async (action) => {
      const {event, stop} = openEvent()
      const values: HistoryEventTransactions[] = []
      const detail = observeHistoryEventTransactions(instance, event).subscribe((value) =>
        values.push(value),
      )
      stop()
      log.push(edit('edit-2', 3))
      const closed: RawDocumentHistoryEvent =
        action === 'published'
          ? {...PUBLISHED, versionRevisionId: 'edit-2'}
          : {
              type: 'deleteDocumentVersion',
              documentId: 'book-1',
              versionId: 'drafts.book-1',
              versionRevisionId: 'edit-2',
              timestamp: PUBLISHED.timestamp,
              author: 'alice',
            }
      vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
        of(page({'drafts.book-1': [closed, CREATED]})),
      )
      await refetchDocumentHistory(instance, HANDLE)
      expect(values.at(-1)).toMatchObject({open: false, complete: true})
      expect(values.at(-1)?.effects).toHaveLength(2)
      expect(windowRequest).toHaveBeenCalledOnce()
      expect(windowRequest.mock.calls[0]?.[0].query).toMatchObject({
        fromTransaction: 'edit-1',
        toTransaction: 'edit-2',
      })
      const range = {
        documentId: 'drafts.book-1',
        fromTransaction: 'draft-created',
        toTransaction: 'edit-2',
        open: false,
      }
      await vi.advanceTimersByTimeAsync(600_000)
      const cached = await lastValueFrom(loadHistoryWindow(instance, {range}))
      expect(cached.complete).toBe(true)
      expect(windowRequest).toHaveBeenCalledOnce()
      detail.unsubscribe()
    },
  )

  it('keeps the original edit group separate from a later unseen group at closure', async () => {
    const {event, stop} = openEvent()
    const values: HistoryEventTransactions[] = []
    const detail = observeHistoryEventTransactions(instance, event).subscribe((value) =>
      values.push(value),
    )
    log.push(edit('edit-2', 3), edit('edit-3', 8))
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
      of(page({'drafts.book-1': [{...PUBLISHED, versionRevisionId: 'edit-3'}, CREATED]})),
    )
    await refetchDocumentHistory(instance, HANDLE)
    expect(values.at(-1)).toMatchObject({open: false, complete: true})
    expect(values.at(-1)?.effects).toHaveLength(2)
    detail.unsubscribe()
    stop()
  })

  it('preserves incomplete details when group deletion supplies no final transaction bound', async () => {
    const {event, stop} = openEvent()
    const values: HistoryEventTransactions[] = []
    const detail = observeHistoryEventTransactions(instance, event).subscribe((value) =>
      values.push(value),
    )
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
      of(
        page({
          'book-1': [
            {
              type: 'deleteDocumentGroup',
              documentId: 'book-1',
              timestamp: '2026-12-01T11:00:00Z',
              author: 'alice',
            },
          ],
          'drafts.book-1': [CREATED],
        }),
      ),
    )
    await refetchDocumentHistory(instance, HANDLE)
    expect(values.at(-1)).toMatchObject({open: false, complete: false, exhausted: true})
    expect(values.at(-1)?.effects).toHaveLength(1)
    expect(windowRequest).not.toHaveBeenCalled()
    detail.unsubscribe()
    stop()
  })

  it('reconnects from an old event after its source entry was collected', async () => {
    const {event, stop} = openEvent()
    stop()
    await vi.advanceTimersByTimeAsync(1000)
    log.push(edit('edit-2', 3))
    const values: HistoryEventTransactions[] = []
    const detail = observeHistoryEventTransactions(instance, event).subscribe((value) =>
      values.push(value),
    )
    expect(values[0]?.effects).toHaveLength(1)
    expect(values.at(-1)?.effects).toHaveLength(2)
    expect(fetchDocumentTransactions).toHaveBeenLastCalledWith(
      client,
      expect.objectContaining({fromTransaction: 'edit-1', skipFromCursor: true}),
    )
    detail.unsubscribe()
  })

  it.each(['', 'page-3'])(
    'preserves the lifecycle cursor %j when details recreate an entry with multiple loaded pages',
    async (nextCursor) => {
      const newest = page({'drafts.book-1': [CREATED]}, 'page-2')
      const older = page(
        {
          'book-1': [
            {
              type: 'createLiveDocument',
              documentId: 'book-1',
              revisionId: 'older-published',
              timestamp: '2026-12-01T09:00:00Z',
              author: 'alice',
            },
          ],
        },
        nextCursor,
      )
      vi.mocked(fetchDocumentsHistoryEvents)
        .mockReturnValueOnce(of(newest))
        .mockReturnValueOnce(of(older))
        .mockReturnValue(of(newest))
      const {timeline, stop} = openEvent()
      await loadMoreDocumentHistory(instance, HANDLE)
      const loaded = timeline.getCurrent()!
      const event = loaded.find((candidate) => candidate.action === 'edited')!
      stop()
      await vi.advanceTimersByTimeAsync(1000)

      const detail = observeHistoryEventTransactions(instance, event).subscribe()
      const stopRemounted = timeline.subscribe()
      expect(timeline.getCurrent()).toEqual(loaded)
      expect(getDocumentHistoryHasMoreState(instance, HANDLE).getCurrent()).toBe(
        Boolean(nextCursor),
      )
      const requests = vi.mocked(fetchDocumentsHistoryEvents).mock.calls.length
      vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(of(page()))
      await loadMoreDocumentHistory(instance, HANDLE)
      if (nextCursor) {
        expect(fetchDocumentsHistoryEvents).toHaveBeenLastCalledWith(client, {
          documentIds: ['book-1', 'drafts.book-1'],
          limit: 100,
          nextCursor,
        })
      } else {
        expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(requests)
      }
      stopRemounted()
      detail.unsubscribe()
    },
  )

  it('loads a closed milestone with its creation and chronological effects', async () => {
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
      of(page({'drafts.book-1': [{...PUBLISHED, versionRevisionId: 'edit-1'}, CREATED]})),
    )
    const timeline = getDocumentHistoryState(instance, HANDLE)
    const stop = timeline.subscribe()
    const published = timeline.getCurrent()!.find((event) => event.action === 'published')!
    const values: HistoryEventTransactions[] = []
    const detail = observeHistoryEventTransactions(instance, published).subscribe((value) =>
      values.push(value),
    )
    expect(values.at(-1)).toMatchObject({
      open: false,
      complete: true,
      changes: [{action: 'edited'}, {action: 'created'}],
    })
    expect(values.at(-1)?.effects).toHaveLength(2)
    expect(getHistoryEventRange(published)?.documentId).toBe('drafts.book-1')
    detail.unsubscribe()
    stop()
  })

  it('does not mix a newly opened lifecycle into details from the previous cycle', async () => {
    const {event, stop} = openEvent()
    const values: HistoryEventTransactions[] = []
    const detail = observeHistoryEventTransactions(instance, event).subscribe((value) =>
      values.push(value),
    )
    const closed = {...PUBLISHED, versionRevisionId: 'edit-1'}
    const reopened = {
      ...CREATED,
      versionRevisionId: 'next-created',
      timestamp: '2026-12-01T12:00:00Z',
    }
    const previous = [...log]
    log = [
      {...creation(), id: 'next-created', timestamp: '2026-12-01T12:00:00Z'},
      {...edit('next-edit'), timestamp: '2026-12-01T12:02:00Z'},
    ]
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
      of(page({'drafts.book-1': [reopened, closed, CREATED]})),
    )
    await refetchDocumentHistory(instance, HANDLE)
    expect(values.at(-1)).toMatchObject({open: false, complete: true})
    expect(values.at(-1)?.effects).toEqual(
      previous.slice(1).map((tx) => ({
        ...tx.effects['drafts.book-1'],
        author: tx.author,
        timestamp: tx.timestamp,
      })),
    )
    expect(windowRequest).not.toHaveBeenCalled()
    detail.unsubscribe()
    stop()
  })

  it('retains an explicit version source without falling back to the draft', async () => {
    const documentId = 'versions.variant.book-1'
    log = log.map((tx) => ({
      ...tx,
      documentIDs: [documentId],
      effects: {[documentId]: tx.effects['drafts.book-1']!},
    }))
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
      of(page({[documentId]: [{...CREATED, versionId: documentId}]})),
    )
    const {event, stop} = openEvent({...HANDLE, documentId})
    const values: HistoryEventTransactions[] = []
    const detail = observeHistoryEventTransactions(instance, event).subscribe((value) =>
      values.push(value),
    )
    stop()
    await vi.advanceTimersByTimeAsync(1000)
    log.push({
      ...edit('version-edit', 3),
      documentIDs: [documentId],
      effects: {[documentId]: {apply: [1], revert: [2]}},
    })
    changes.next(mutation(documentId))
    await vi.advanceTimersByTimeAsync(1000)
    expect(values.at(-1)?.effects).toHaveLength(2)
    expect(fetchDocumentsHistoryEvents).toHaveBeenLastCalledWith(client, {
      documentIds: [documentId],
      limit: 100,
    })
    expect(fetchDocumentTransactions).toHaveBeenLastCalledWith(
      client,
      expect.objectContaining({targetDocumentId: documentId}),
    )
    detail.unsubscribe()
  })

  it('continues a closing lifecycle across bounded batches without keeping its timeline subscribed', async () => {
    const {event, stop} = openEvent()
    const values: HistoryEventTransactions[] = []
    const detail = observeHistoryEventTransactions(instance, event).subscribe((value) =>
      values.push(value),
    )
    stop()
    for (let index = 2; index <= 550; index++) log.push(edit(`edit-${index}`, 3))
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
      of(page({'drafts.book-1': [{...PUBLISHED, versionRevisionId: 'edit-550'}, CREATED]})),
    )
    await refetchDocumentHistory(instance, HANDLE)
    expect(windowRequest).toHaveBeenCalledTimes(10)
    expect(values.at(-1)).toMatchObject({open: false, complete: false, error: undefined})
    await vi.advanceTimersByTimeAsync(1)
    expect(values.at(-1)).toMatchObject({open: false, complete: true})
    expect(values.at(-1)?.effects).toHaveLength(550)
    detail.unsubscribe()
  })

  it('aborts a detail-only open request when its final reader releases the entry', async () => {
    const {event, stop} = openEvent()
    const detail = observeHistoryEventTransactions(instance, event).subscribe()
    stop()
    await vi.advanceTimersByTimeAsync(1000)
    const pending = new Subject<TransactionLoadResult>()
    vi.mocked(fetchDocumentTransactions).mockReturnValueOnce(pending)
    changes.next(mutation())
    await vi.advanceTimersByTimeAsync(1000)
    expect(pending.observed).toBe(true)
    detail.unsubscribe()
    await vi.advanceTimersByTimeAsync(1000)
    expect(pending.observed).toBe(false)
  })

  it('follows live-edit range updates after its timeline unmounts', async () => {
    log = log.slice(1).map((tx) => ({
      ...tx,
      documentIDs: ['book-1'],
      effects: {'book-1': tx.effects['drafts.book-1']!},
    }))
    const live: RawDocumentHistoryEvent = {
      type: 'updateLiveDocument',
      documentId: 'book-1',
      revisionId: 'edit-1',
      timestamp: log[0]!.timestamp,
      author: 'alice',
    }
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(of(page({'book-1': [live]})))
    const {event, stop} = openEvent({...HANDLE, liveEdit: true})
    const values: HistoryEventTransactions[] = []
    const detail = observeHistoryEventTransactions(instance, event).subscribe((value) =>
      values.push(value),
    )
    expect(values.at(-1)).toMatchObject({open: true, complete: true})
    expect(values.at(-1)?.effects).toHaveLength(1)
    stop()
    await vi.advanceTimersByTimeAsync(1000)
    log.push({
      ...edit('edit-2', 3),
      documentIDs: ['book-1'],
      effects: {'book-1': {apply: [1], revert: [2]}},
    })
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
      of(page({'book-1': [{...live, revisionId: 'edit-2', timestamp: log[1]!.timestamp}, live]})),
    )
    changes.next(mutation('book-1'))
    await vi.advanceTimersByTimeAsync(1000)
    expect(values.at(-1)?.effects).toHaveLength(2)
    expect(fetchDocumentTransactions).not.toHaveBeenCalled()
    detail.unsubscribe()
  })

  it('keeps details incomplete when publication does not provide its version revision', async () => {
    const {event, stop} = openEvent()
    const values: HistoryEventTransactions[] = []
    const detail = observeHistoryEventTransactions(instance, event).subscribe((value) =>
      values.push(value),
    )
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
      of(page({'drafts.book-1': [{...PUBLISHED, versionRevisionId: undefined}, CREATED]})),
    )
    await refetchDocumentHistory(instance, HANDLE)
    expect(values.at(-1)).toMatchObject({open: false, complete: false, exhausted: true})
    expect(values.at(-1)?.effects).toHaveLength(1)
    expect(windowRequest).not.toHaveBeenCalled()
    detail.unsubscribe()
    stop()
  })

  it('reports a source reload failure after collection while preserving cached effects', async () => {
    const {event, stop} = openEvent()
    stop()
    await vi.advanceTimersByTimeAsync(1000)
    const failure = new Error('history unavailable')
    vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(throwError(() => failure))
    const values: HistoryEventTransactions[] = []
    const detail = observeHistoryEventTransactions(instance, event).subscribe((value) =>
      values.push(value),
    )
    expect(values.at(-1)?.error).toBe(failure)
    expect(values.at(-1)?.effects).toHaveLength(1)
    detail.unsubscribe()
  })

  it.each([false, true])(
    'closes details when publication arrives only in the published stream (missing bound: %s)',
    async (missing) => {
      const {event, stop} = openEvent()
      const values: HistoryEventTransactions[] = []
      const detail = observeHistoryEventTransactions(instance, event).subscribe((value) =>
        values.push(value),
      )
      log.push(edit('edit-2', 3))
      vi.mocked(fetchDocumentsHistoryEvents).mockReturnValue(
        of(page({'book-1': [{...PUBLISHED, versionRevisionId: missing ? undefined : 'edit-2'}]})),
      )
      await refetchDocumentHistory(instance, HANDLE)
      expect(values.at(-1)).toMatchObject({open: false, complete: !missing, exhausted: missing})
      expect(values.at(-1)?.effects).toHaveLength(missing ? 1 : 2)
      detail.unsubscribe()
      stop()
    },
  )
})
