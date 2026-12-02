import {
  type DocumentHistoryEvent,
  type DocumentHistoryOptions,
  getDocumentHistoryErrorState,
  getDocumentHistoryHasMoreState,
  getDocumentHistoryState,
  loadMoreDocumentHistory,
  refetchDocumentHistory,
  resolveDocumentHistory,
  type StateSource,
} from '@sanity/sdk'
import {act, fireEvent, render, screen} from '@testing-library/react'
import {Suspense} from 'react'
import {ErrorBoundary} from 'react-error-boundary'
import {type Observable, Subject} from 'rxjs'
import {beforeEach, describe, expect, it, vi} from 'vitest'

import {ResourceProvider} from '../../context/ResourceProvider'
import {useDocumentHistory, type UseDocumentHistoryOptions} from './useDocumentHistory'

vi.mock('@sanity/sdk', async (importOriginal) => {
  const original = await importOriginal<typeof import('@sanity/sdk')>()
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
  action: DocumentHistoryEvent['action'] = 'published',
): DocumentHistoryEvent {
  return {
    id,
    action,
    timestamp: '2026-12-01T19:50:06Z',
    author: {id: 'p3q7gJsGh', name: 'Maya Lin', avatarUrl: 'https://cdn.example.com/maya.png'},
  }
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
      <span data-testid="ids">{data.map((e) => `${e.action}:${e.id}`).join(',')}</span>
      <span data-testid="authors">{data.map((e) => e.author.name ?? e.author.id).join(',')}</span>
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

    await act(async () => {
      loaded = [makeEvent('draft-open', 'draft'), makeEvent('pub-1', 'published')]
      changed$.next()
      resolveLoad(loaded)
    })

    expect(screen.getByTestId('ids')).toHaveTextContent('draft:draft-open,published:pub-1')
    expect(screen.getByTestId('authors')).toHaveTextContent('Maya Lin,Maya Lin')
  })

  it('passes release perspective and limit through to core', () => {
    const events = [makeEvent('rel-1', 'created')]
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
    expect(screen.getByTestId('ids')).toHaveTextContent('created:rel-1')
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
