import {type StateSource} from '@sanity/sdk'
import {
  type DocumentHistoryEvent,
  type DocumentHistoryEventDetail,
  type FetcherSnapshot,
  historyEvent,
} from '@sanity/sdk/_internal'
import {act, fireEvent, render, screen} from '@testing-library/react'
import {Suspense} from 'react'
import {ErrorBoundary} from 'react-error-boundary'
import {type Observable, Subject} from 'rxjs'
import {beforeEach, describe, expect, it, vi} from 'vitest'

import {ResourceProvider} from '../../context/ResourceProvider'
import {useHistoryEvent} from './useHistoryEvent'

vi.mock('@sanity/sdk/_internal', async (importOriginal) => {
  const original = await importOriginal<typeof import('@sanity/sdk/_internal')>()
  return {
    ...original,
    historyEvent: {
      getState: vi.fn(),
      resolveState: vi.fn(),
      refetch: vi.fn(),
      invalidate: vi.fn(),
      invalidateAll: vi.fn(),
    },
  }
})

const MAYA = {
  id: 'p3q7gJsGh',
  name: 'Maya Lin',
  avatarUrl: 'https://cdn.example.com/maya.png',
}

const PUBLISH_EVENT: DocumentHistoryEvent = {
  id: 'evt_publish_1',
  action: 'published',
  state: 'published',
  timestamp: '2026-12-01T19:50:06Z',
  author: MAYA,
  hasChanges: true,
}

const HYDRATED_PUBLISH: DocumentHistoryEventDetail = {
  ...PUBLISH_EVENT,
  changes: [
    {
      id: 'drafts.book-1:c486',
      action: 'edited',
      timestamp: '2026-12-01T19:41:18Z',
      authors: [MAYA],
      effects: [
        {
          timestamp: '2026-12-01T19:41:18Z',
          author: MAYA.id,
          apply: [17, 'A Book', 'title'],
          revert: [17, 'Foo', 'title'],
        },
      ],
    },
  ],
}

function setupMockSnapshot(
  getSnapshot: (event: DocumentHistoryEvent) => FetcherSnapshot<DocumentHistoryEventDetail>,
  changed$?: Subject<void>,
) {
  const subscribe = vi.fn((cb?: () => void) => {
    const sub = changed$?.subscribe(() => cb?.())
    return () => sub?.unsubscribe()
  })

  vi.mocked(historyEvent.getState).mockImplementation(
    (_instance, event) =>
      ({
        getCurrent: () => getSnapshot(event),
        subscribe,
        get observable(): Observable<FetcherSnapshot<DocumentHistoryEventDetail>> {
          throw new Error('Not implemented')
        },
      }) as StateSource<FetcherSnapshot<DocumentHistoryEventDetail>>,
  )
}

function EventHarness({event}: {event: DocumentHistoryEvent}) {
  const {data, isFetching, refetch} = useHistoryEvent(event)
  return (
    <div>
      <span data-testid="action">{data.action}</span>
      <span data-testid="changes">
        {data.changes.map((c) => `${c.action}:${c.effects.length}`).join(',')}
      </span>
      <span data-testid="fetching">{String(isFetching)}</span>
      <button onClick={() => void refetch()} type="button">
        refetch
      </button>
    </div>
  )
}

describe('useHistoryEvent', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(historyEvent.refetch).mockResolvedValue(HYDRATED_PUBLISH)
  })

  it('suspends until hydrated and renders changes with Mendoza effects', async () => {
    const changed$ = new Subject<void>()
    let snapshot: FetcherSnapshot<DocumentHistoryEventDetail> = {
      status: 'pending',
      data: undefined,
      error: undefined,
      isFetching: true,
      dataUpdatedAt: undefined,
    }
    let resolveLoad!: (detail: DocumentHistoryEventDetail) => void

    setupMockSnapshot(() => snapshot, changed$)
    vi.mocked(historyEvent.resolveState).mockImplementation(
      () =>
        new Promise<DocumentHistoryEventDetail>((resolve) => {
          resolveLoad = resolve
        }),
    )

    render(
      <ResourceProvider projectId="proj-1" dataset="production" fallback={null}>
        <Suspense fallback={<div>loading-event</div>}>
          <EventHarness event={PUBLISH_EVENT} />
        </Suspense>
      </ResourceProvider>,
    )

    expect(screen.getByText('loading-event')).toBeInTheDocument()
    expect(historyEvent.resolveState).toHaveBeenCalledWith(expect.anything(), PUBLISH_EVENT)

    await act(async () => {
      snapshot = {
        status: 'success',
        data: HYDRATED_PUBLISH,
        error: undefined,
        isFetching: false,
        dataUpdatedAt: 1,
      }
      changed$.next()
      resolveLoad(HYDRATED_PUBLISH)
    })

    expect(screen.getByTestId('action')).toHaveTextContent('published')
    expect(screen.getByTestId('changes')).toHaveTextContent('edited:1')

    fireEvent.click(screen.getByText('refetch'))
    expect(historyEvent.refetch).toHaveBeenCalledWith(expect.anything(), PUBLISH_EVENT)
  })

  it('surfaces error snapshots to the nearest ErrorBoundary', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const err = new Error('Transaction log failed')
    setupMockSnapshot(() => ({
      status: 'error',
      data: undefined,
      error: err,
      isFetching: false,
      dataUpdatedAt: undefined,
    }))

    render(
      <ResourceProvider projectId="proj-1" dataset="production" fallback={null}>
        <ErrorBoundary fallbackRender={({error}) => <div data-testid="err">{String(error)}</div>}>
          <Suspense fallback={<div>loading</div>}>
            <EventHarness event={PUBLISH_EVENT} />
          </Suspense>
        </ErrorBoundary>
      </ResourceProvider>,
    )

    expect(screen.getByTestId('err')).toHaveTextContent('Transaction log failed')
    spy.mockRestore()
  })
})
