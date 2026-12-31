import {getQueryStatus, type QueryStatus, retryQuery, type StateSource} from '@sanity/sdk'
import {installMessageBus, resetMessageBus} from '@sanity/sdk/_internal'
import {act, render, screen} from '@testing-library/react'
import {type Observable, of, Subject} from 'rxjs'
import {beforeEach, describe, expect, it, vi} from 'vitest'

import {OrganizationResourcesProvider} from '../../context/OrganizationResourcesProvider'
import {ResourceProvider} from '../../context/ResourceProvider'
import {useQueryStatus} from './useQueryStatus'

vi.mock('@sanity/sdk', async (importOriginal) => {
  const original = await importOriginal<typeof import('@sanity/sdk')>()
  return {
    ...original,
    getQueryStatus: vi.fn(),
    retryQuery: vi.fn(),
    getClientState: () => ({observable: of({request})}),
  }
})

const request = vi.fn()

const idle: QueryStatus = {
  data: undefined,
  error: undefined,
  failure: undefined,
  retryCount: 0,
  retrying: false,
  throwing: false,
  nextRetryAt: undefined,
  live: 'connecting',
}

describe('useQueryStatus', () => {
  let current: QueryStatus
  let changed: Subject<void>

  beforeEach(() => {
    vi.resetAllMocks()
    current = idle
    changed = new Subject()
    vi.mocked(getQueryStatus).mockReturnValue({
      getCurrent: () => current,
      subscribe: (onChange?: () => void) => {
        const subscription = changed.subscribe(() => onChange?.())
        return () => subscription.unsubscribe()
      },
      get observable(): Observable<QueryStatus> {
        throw new Error('Not implemented')
      },
    } as StateSource<QueryStatus>)
  })

  function Status({query, resourceName}: {query: string; resourceName?: string}) {
    const {data, error, live, retry, retrying} = useQueryStatus<string>({query, resourceName})
    return (
      <div>
        <p data-testid="status">
          {`${data ?? 'no data'} ${live} ${error ? 'error' : 'ok'} ${retrying ? 'retrying' : ''}`}
        </p>
        <button onClick={retry}>retry</button>
      </div>
    )
  }

  const renderStatus = (query = '*') =>
    render(
      <ResourceProvider projectId="p" dataset="d" fallback={<p>suspended</p>}>
        <Status query={query} />
      </ResourceProvider>,
    )

  it('renders before the first result without suspending', () => {
    renderStatus()
    expect(screen.getByTestId('status').textContent).toBe('no data connecting ok ')
  })

  it('keeps rendering during Canvas discovery and retries a failed lookup', async ({
    onTestFinished,
  }) => {
    vi.stubGlobal('__SANITY_APP_ID__', 'app')
    const host = installMessageBus({appId: 'dashboard'})
    onTestFinished(() => {
      resetMessageBus()
      Reflect.deleteProperty(globalThis, Symbol.for('sanity.os.bus'))
      vi.unstubAllGlobals()
    })
    let finish!: () => void
    request
      .mockReturnValueOnce(
        new Promise((_, reject) => {
          finish = () => reject(new Error('offline'))
        }),
      )
      .mockResolvedValueOnce({data: [{id: 'c'}]})
    render(
      <ResourceProvider projectId="p" dataset="d" fallback={<p>suspended</p>}>
        <OrganizationResourcesProvider inferMediaLibraryAndCanvas>
          <Status query="*" resourceName="canvas" />
        </OrganizationResourcesProvider>
      </ResourceProvider>,
    )
    expect(screen.getByTestId('status')).toHaveTextContent('no data connecting ok')
    expect(request).not.toHaveBeenCalled()
    act(() =>
      host.connections.subscribe((client) =>
        client.emit('organizations.current', {id: 'org', name: 'Org', slug: 'org'}),
      ),
    )
    await vi.waitFor(() => expect(request).toHaveBeenCalled())
    expect(screen.getByTestId('status')).toHaveTextContent('no data connecting ok')
    act(() => screen.getByText('retry').click())
    expect(retryQuery).not.toHaveBeenCalled()
    expect(getQueryStatus).not.toHaveBeenCalled()
    await act(async () => finish())
    expect(screen.getByTestId('status')).toHaveTextContent('connecting error')
    current = {...idle, data: 'rows'}
    await act(async () => screen.getByText('retry').click())
    expect(request).toHaveBeenCalledTimes(2)
    expect(getQueryStatus).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({resource: {canvasId: 'c'}}),
    )
    expect(screen.getByTestId('status')).toHaveTextContent('rows')
  })

  it('re-renders with a failure next to the last result', () => {
    renderStatus()
    act(() => {
      current = {...idle, data: 'rows', live: 'reconnecting', error: new Error('x'), retrying: true}
      changed.next()
    })
    expect(screen.getByTestId('status').textContent).toBe('rows reconnecting error retrying')
  })

  it('reads one state source per query, however often it renders', () => {
    const {rerender} = renderStatus()
    rerender(
      <ResourceProvider projectId="p" dataset="d" fallback={<p>suspended</p>}>
        <Status query="*" />
      </ResourceProvider>,
    )
    expect(getQueryStatus).toHaveBeenCalledTimes(1)
  })

  it('retries the query it reads', () => {
    renderStatus('*[_type == "movie"]')
    act(() => screen.getByText('retry').click())
    expect(retryQuery).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({query: '*[_type == "movie"]'}),
    )
  })
})
