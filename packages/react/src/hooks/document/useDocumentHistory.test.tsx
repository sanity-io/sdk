import {type StateSource} from '@sanity/sdk'
import {
  type DocumentHistoryEvent,
  type DocumentHistoryOptions,
  type DocumentHistoryState,
  getDocumentHistoryErrorState,
  getDocumentHistoryHasMoreState,
  getDocumentHistoryState,
  loadMoreDocumentHistory,
  refetchDocumentHistory,
  resolveDocumentHistory,
} from '@sanity/sdk/_internal'
import {act, fireEvent, render, screen} from '@testing-library/react'
import {Activity, StrictMode, Suspense} from 'react'
import {ErrorBoundary} from 'react-error-boundary'
import {type Observable, Subject} from 'rxjs'
import {beforeEach, describe, expect, it, vi} from 'vitest'

import {ResourceProvider} from '../../context/ResourceProvider'
import {useDocumentHistory, type UseDocumentHistoryOptions} from './useDocumentHistory'

vi.mock('@sanity/sdk/_internal', async (importOriginal) => {
  const original = await importOriginal<typeof import('@sanity/sdk/_internal')>()
  return {
    ...original,
    getDocumentHistoryState: vi.fn(),
    getDocumentHistoryHasMoreState: vi.fn(),
    getDocumentHistoryErrorState: vi.fn(),
    resolveDocumentHistory: vi.fn(),
    loadMoreDocumentHistory: vi.fn(),
    refetchDocumentHistory: vi.fn(),
  }
})

const BOOK_A = {documentId: 'book-a', documentType: 'book'}
const BOOK_B = {documentId: 'book-b', documentType: 'book'}

function makeEvent(
  id: string,
  action?: 'published' | 'unpublished' | 'deleted',
  overrides?: Partial<Pick<DocumentHistoryEvent, 'contributors'>>,
): DocumentHistoryEvent
function makeEvent(
  id: string,
  action: 'created' | 'edited',
  state: DocumentHistoryState,
  overrides?: Partial<Pick<DocumentHistoryEvent, 'contributors'>> & {releaseId?: string},
): DocumentHistoryEvent
function makeEvent(
  id: string,
  action: 'discarded',
  state: 'draft' | 'version',
  overrides?: Partial<Pick<DocumentHistoryEvent, 'contributors'>> & {releaseId?: string},
): DocumentHistoryEvent
function makeEvent(
  id: string,
  action: DocumentHistoryEvent['action'] = 'published',
  stateOrOverrides?:
    | DocumentHistoryState
    | (Partial<Pick<DocumentHistoryEvent, 'contributors'>> & {releaseId?: string}),
  overrides?: Partial<Pick<DocumentHistoryEvent, 'contributors'>> & {releaseId?: string},
): DocumentHistoryEvent {
  const base = {
    id,
    documentId: 'book-a',
    documentType: 'book',
    timestamp: '2026-12-01T19:50:06Z',
    author: {id: 'p3q7gJsGh', name: 'Maya Lin', avatarUrl: 'https://cdn.example.com/maya.png'},
  }
  if (action === 'created' || action === 'edited') {
    return {...base, action, state: stateOrOverrides as DocumentHistoryState, ...overrides}
  }
  if (action === 'discarded') {
    return {...base, action, state: stateOrOverrides as 'draft' | 'version', ...overrides}
  }
  const extra = typeof stateOrOverrides === 'object' ? stateOrOverrides : overrides
  if (action === 'deleted') {
    return {...base, action, ...(extra?.contributors ? {contributors: extra.contributors} : {})}
  }
  if (action === 'published') {
    return {...base, action, publishCause: 'document', ...extra}
  }
  return {...base, action, ...extra}
}

function setupMockSources({
  getEvents,
  getHasMore = () => false,
  getError = () => undefined,
  changed$,
}: {
  getEvents: (options: DocumentHistoryOptions) => DocumentHistoryEvent[] | undefined
  getHasMore?: (options: DocumentHistoryOptions) => boolean
  getError?: (options: DocumentHistoryOptions) => unknown
  changed$?: Subject<void>
}) {
  const subscribe = vi.fn((cb?: () => void) => {
    const sub = changed$?.subscribe(() => cb?.())
    return () => sub?.unsubscribe()
  })

  vi.mocked(getDocumentHistoryState).mockImplementation(
    (_instance, options) =>
      ({
        getCurrent: () => getEvents(options),
        subscribe,
        get observable(): Observable<DocumentHistoryEvent[] | undefined> {
          throw new Error('Not implemented')
        },
      }) as StateSource<DocumentHistoryEvent[] | undefined>,
  )
  vi.mocked(getDocumentHistoryHasMoreState).mockImplementation(
    (_instance, options) =>
      ({
        getCurrent: () => getHasMore(options),
        subscribe,
        get observable(): Observable<boolean> {
          throw new Error('Not implemented')
        },
      }) as StateSource<boolean>,
  )
  vi.mocked(getDocumentHistoryErrorState).mockImplementation(
    (_instance, options) =>
      ({
        getCurrent: () => getError(options),
        subscribe,
        get observable(): Observable<unknown> {
          throw new Error('Not implemented')
        },
      }) as StateSource<unknown>,
  )
}

function Wrapper({children}: {children: React.ReactNode}) {
  return (
    <ResourceProvider projectId="proj-1" dataset="production" fallback={null}>
      <Suspense fallback={<div>loading</div>}>{children}</Suspense>
    </ResourceProvider>
  )
}

function HistoryHarness({options}: {options: UseDocumentHistoryOptions}) {
  const {data, hasMore, isPending, error, loadMore, refetch} = useDocumentHistory(options)
  return (
    <div>
      <span data-testid="ids">
        {data
          .map((e) => ('state' in e ? `${e.action}:${e.state}:${e.id}` : `${e.action}:${e.id}`))
          .join(',')}
      </span>
      <span data-testid="authors">{data.map((e) => e.author.name ?? e.author.id).join(',')}</span>
      <span data-testid="contributors">
        {data.map((e) => (e.contributors ?? []).map((c) => c.name ?? c.id).join('+')).join(',')}
      </span>
      <span data-testid="has-more">{String(hasMore)}</span>
      <span data-testid="is-pending">{String(isPending)}</span>
      <span data-testid="error">{error instanceof Error ? error.message : ''}</span>
      <button onClick={loadMore} type="button">
        load-more
      </button>
      <button onClick={() => void refetch()} type="button">
        refetch
      </button>
    </div>
  )
}

describe('useDocumentHistory', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(loadMoreDocumentHistory).mockResolvedValue()
    vi.mocked(refetchDocumentHistory).mockResolvedValue()
  })

  it('suspends until initial milestones resolve and renders them with resolved authors', async () => {
    let loaded: DocumentHistoryEvent[] | undefined
    const changed$ = new Subject<void>()
    let resolveLoad!: (events: DocumentHistoryEvent[]) => void

    setupMockSources({getEvents: () => loaded, changed$})
    vi.mocked(resolveDocumentHistory).mockImplementation(
      () =>
        new Promise<DocumentHistoryEvent[]>((resolve) => {
          resolveLoad = resolve
        }),
    )

    render(
      <Wrapper>
        <HistoryHarness options={BOOK_A} />
      </Wrapper>,
    )

    expect(screen.getByText('loading')).toBeInTheDocument()
    expect(resolveDocumentHistory).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        documentId: 'book-a',
        documentType: 'book',
        resource: {projectId: 'proj-1', dataset: 'production'},
      }),
    )

    const maya = {
      id: 'p3q7gJsGh',
      name: 'Maya Lin',
      avatarUrl: 'https://cdn.example.com/maya.png',
    }
    const alex = {
      id: 'pAlex123',
      name: 'Alex Rivera',
      avatarUrl: 'https://cdn.example.com/alex.png',
    }

    await act(async () => {
      loaded = [
        makeEvent('draft-edit-1', 'edited', 'draft', {contributors: [maya, alex]}),
        makeEvent('draft-create-1', 'created', 'draft'),
        makeEvent('pub-1', 'published'),
      ]
      changed$.next()
      resolveLoad(loaded)
    })

    expect(screen.getByTestId('ids')).toHaveTextContent(
      'edited:draft:draft-edit-1,created:draft:draft-create-1,published:pub-1',
    )
    expect(screen.getByTestId('authors')).toHaveTextContent('Maya Lin,Maya Lin,Maya Lin')
    expect(screen.getByTestId('contributors')).toHaveTextContent('Maya Lin+Alex Rivera,,')
  })

  it('passes release perspective and limit through to core', () => {
    const events = [makeEvent('rel-1', 'created', 'version')]
    setupMockSources({getEvents: () => events})

    render(
      <Wrapper>
        <HistoryHarness options={{...BOOK_A, perspective: {releaseName: 'r5WVF9hmL'}, limit: 20}} />
      </Wrapper>,
    )

    expect(getDocumentHistoryState).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        documentId: 'book-a',
        perspective: {releaseName: 'r5WVF9hmL'},
        limit: 20,
      }),
    )
    expect(screen.getByTestId('ids')).toHaveTextContent('created:version:rel-1')
  })

  it('does not transition when switching between drafts and published perspectives, but transitions for release perspectives', async () => {
    const baseEvents = [makeEvent('pub-a', 'published')]
    let releaseEvents: DocumentHistoryEvent[] | undefined
    const changed$ = new Subject<void>()
    let resolveRelease!: (events: DocumentHistoryEvent[]) => void

    setupMockSources({
      getEvents: (opts) => {
        if (opts.perspective === 'drafts') return baseEvents
        if (
          typeof opts.perspective === 'object' &&
          opts.perspective !== null &&
          'releaseName' in opts.perspective &&
          opts.perspective.releaseName === 'r5WVF9hmL'
        ) {
          return releaseEvents
        }
        return undefined
      },
      changed$,
    })
    vi.mocked(resolveDocumentHistory).mockImplementation(
      () =>
        new Promise<DocumentHistoryEvent[]>((resolve) => {
          resolveRelease = resolve
        }),
    )

    const {rerender} = render(
      <Wrapper>
        <HistoryHarness options={{...BOOK_A, perspective: 'drafts'}} />
      </Wrapper>,
    )

    expect(screen.getByTestId('ids')).toHaveTextContent('published:pub-a')
    expect(screen.getByTestId('is-pending')).toHaveTextContent('false')
    expect(resolveDocumentHistory).not.toHaveBeenCalled()

    rerender(
      <Wrapper>
        <HistoryHarness options={{...BOOK_A, perspective: 'published'}} />
      </Wrapper>,
    )

    expect(screen.getByTestId('ids')).toHaveTextContent('published:pub-a')
    expect(screen.getByTestId('is-pending')).toHaveTextContent('false')
    expect(resolveDocumentHistory).not.toHaveBeenCalled()

    rerender(
      <Wrapper>
        <HistoryHarness options={{...BOOK_A, perspective: {releaseName: 'r5WVF9hmL'}}} />
      </Wrapper>,
    )

    expect(screen.getByTestId('ids')).toHaveTextContent('published:pub-a')
    expect(screen.getByTestId('is-pending')).toHaveTextContent('true')
    expect(resolveDocumentHistory).toHaveBeenCalledTimes(1)
    expect(resolveDocumentHistory).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        documentId: 'book-a',
        perspective: {releaseName: 'r5WVF9hmL'},
      }),
    )

    await act(async () => {
      releaseEvents = [makeEvent('rel-1', 'created', 'version')]
      changed$.next()
      resolveRelease(releaseEvents)
    })

    expect(screen.getByTestId('ids')).toHaveTextContent('created:version:rel-1')
    expect(screen.getByTestId('is-pending')).toHaveTextContent('false')
  })

  it('keeps previous milestones visible with isPending during document transitions', async () => {
    const eventsByDoc = new Map<string, DocumentHistoryEvent[] | undefined>([
      ['book-a', [makeEvent('pub-a')]],
      ['book-b', undefined],
    ])
    const changed$ = new Subject<void>()
    let resolveDocB!: (events: DocumentHistoryEvent[]) => void

    setupMockSources({
      getEvents: (opts) => eventsByDoc.get(opts.documentId),
      changed$,
    })
    vi.mocked(resolveDocumentHistory).mockImplementation(
      () =>
        new Promise<DocumentHistoryEvent[]>((resolve) => {
          resolveDocB = resolve
        }),
    )

    const {rerender} = render(
      <Wrapper>
        <HistoryHarness options={BOOK_A} />
      </Wrapper>,
    )

    expect(screen.getByTestId('ids')).toHaveTextContent('published:pub-a')

    rerender(
      <Wrapper>
        <HistoryHarness options={BOOK_B} />
      </Wrapper>,
    )

    expect(screen.getByTestId('ids')).toHaveTextContent('published:pub-a')
    expect(screen.getByTestId('is-pending')).toHaveTextContent('true')

    await act(async () => {
      const bEvents = [makeEvent('pub-b')]
      eventsByDoc.set('book-b', bEvents)
      changed$.next()
      resolveDocB(bEvents)
    })

    expect(screen.getByTestId('ids')).toHaveTextContent('published:pub-b')
    expect(screen.getByTestId('is-pending')).toHaveTextContent('false')
  })

  it('does not copy a non-release ambient perspective into the options', () => {
    const events = [makeEvent('v-1', 'created', 'version')]
    setupMockSources({getEvents: () => events})

    render(
      <ResourceProvider
        projectId="proj-1"
        dataset="production"
        perspective="published"
        fallback={null}
      >
        <Suspense fallback={<div>loading</div>}>
          <HistoryHarness options={{documentId: 'versions.rABC.book-1', documentType: 'book'}} />
        </Suspense>
      </ResourceProvider>,
    )

    expect(getDocumentHistoryState).toHaveBeenCalledWith(
      expect.anything(),
      expect.not.objectContaining({perspective: expect.anything()}),
    )
  })

  it('overrides an instance release perspective when a nested provider sets a non-release one', () => {
    const events = [makeEvent('v-1', 'created', 'version')]
    setupMockSources({getEvents: () => events})

    render(
      <ResourceProvider
        projectId="proj-1"
        dataset="production"
        perspective={{releaseName: 'r5WVF9hmL'}}
        fallback={null}
      >
        <ResourceProvider
          projectId="proj-1"
          dataset="production"
          perspective="published"
          fallback={null}
        >
          <Suspense fallback={<div>loading</div>}>
            <HistoryHarness options={BOOK_A} />
          </Suspense>
        </ResourceProvider>
      </ResourceProvider>,
    )

    expect(getDocumentHistoryState).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({perspective: 'drafts'}),
    )
  })

  it('shows A again, not B, when switching A to B to A while B is still loading', async () => {
    const eventsByDoc = new Map<string, DocumentHistoryEvent[] | undefined>([
      ['book-a', [makeEvent('pub-a')]],
      ['book-b', undefined],
    ])
    const changed$ = new Subject<void>()
    let resolveDocB!: (events: DocumentHistoryEvent[]) => void

    setupMockSources({
      getEvents: (opts) => eventsByDoc.get(opts.documentId),
      changed$,
    })
    vi.mocked(resolveDocumentHistory).mockImplementation(
      () =>
        new Promise<DocumentHistoryEvent[]>((resolve) => {
          resolveDocB = resolve
        }),
    )

    const {rerender} = render(
      <Wrapper>
        <HistoryHarness options={BOOK_A} />
      </Wrapper>,
    )
    rerender(
      <Wrapper>
        <HistoryHarness options={BOOK_B} />
      </Wrapper>,
    )
    rerender(
      <Wrapper>
        <HistoryHarness options={BOOK_A} />
      </Wrapper>,
    )

    await act(async () => {
      const bEvents = [makeEvent('pub-b')]
      eventsByDoc.set('book-b', bEvents)
      changed$.next()
      resolveDocB(bEvents)
    })

    expect(screen.getByTestId('ids')).toHaveTextContent('published:pub-a')
    expect(screen.getByTestId('is-pending')).toHaveTextContent('false')
  })

  it.each([false, true])(
    'renews an aborted signal after Activity reconnects (StrictMode: %s)',
    async (strict) => {
      const events = [makeEvent('pub-a')]
      let currentEvents: DocumentHistoryEvent[] | undefined
      let finishLoad!: (events: DocumentHistoryEvent[]) => void
      setupMockSources({getEvents: () => currentEvents})
      vi.mocked(resolveDocumentHistory).mockImplementation(
        () =>
          new Promise<DocumentHistoryEvent[]>((resolve) => {
            finishLoad = resolve
          }),
      )
      const content = (mode: 'visible' | 'hidden') => {
        const activity = (
          <Activity mode={mode}>
            <HistoryHarness options={BOOK_A} />
          </Activity>
        )
        return <Wrapper>{strict ? <StrictMode>{activity}</StrictMode> : activity}</Wrapper>
      }
      const {rerender} = render(content('visible'))
      await act(async () => {
        currentEvents = events
        finishLoad(events)
      })
      rerender(content('hidden'))
      // Model the store entry being evicted while Activity preserves the hook's state.
      currentEvents = undefined
      rerender(content('visible'))
      const options = vi.mocked(resolveDocumentHistory).mock.lastCall?.[1]
      expect(options?.signal).toBeDefined()
      expect(options?.signal?.aborted).toBe(false)
      await act(async () => {
        currentEvents = events
        finishLoad(events)
      })
      expect(screen.getByTestId('ids')).toHaveTextContent('published:pub-a')
    },
  )

  it('wires loadMore and refetch actions and exposes error state', async () => {
    const events = [makeEvent('pub-1')]
    let resolveLoadMore!: () => void
    vi.mocked(loadMoreDocumentHistory).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveLoadMore = resolve
        }),
    )

    const reloadError = new Error('Background reload failed')
    setupMockSources({
      getEvents: () => events,
      getHasMore: () => true,
      getError: () => reloadError,
    })

    render(
      <Wrapper>
        <HistoryHarness options={BOOK_A} />
      </Wrapper>,
    )

    expect(screen.getByTestId('has-more')).toHaveTextContent('true')
    expect(screen.getByTestId('error')).toHaveTextContent('Background reload failed')

    fireEvent.click(screen.getByText('load-more'))
    expect(screen.getByTestId('is-pending')).toHaveTextContent('true')
    expect(loadMoreDocumentHistory).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolveLoadMore()
    })
    expect(screen.getByTestId('is-pending')).toHaveTextContent('false')

    fireEvent.click(screen.getByText('refetch'))
    expect(refetchDocumentHistory).toHaveBeenCalledTimes(1)
  })

  it('surfaces resource validation errors to the nearest ErrorBoundary', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    setupMockSources({getEvents: () => []})

    render(
      <ResourceProvider projectId="proj-1" dataset="production" fallback={null}>
        <ErrorBoundary fallbackRender={({error}) => <div data-testid="err">{String(error)}</div>}>
          <Suspense fallback={<div>loading</div>}>
            <HistoryHarness options={{...BOOK_A, resourceName: 'missing-resource'}} />
          </Suspense>
        </ErrorBoundary>
      </ResourceProvider>,
    )

    expect(screen.getByTestId('err')).toHaveTextContent('missing-resource')
    spy.mockRestore()
  })
})
