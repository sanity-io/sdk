import {getQueryStatus, type QueryStatus, retryQuery, type StateSource} from '@sanity/sdk'
import {act, render, screen} from '@testing-library/react'
import {type Observable, Subject} from 'rxjs'
import {beforeEach, describe, expect, it, vi} from 'vitest'

import {ResourceProvider} from '../../context/ResourceProvider'
import {useQueryStatus} from './useQueryStatus'

vi.mock('@sanity/sdk', async (importOriginal) => {
  const original = await importOriginal<typeof import('@sanity/sdk')>()
  return {...original, getQueryStatus: vi.fn(), retryQuery: vi.fn()}
})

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

  function Status({query}: {query: string}) {
    const {data, error, live, retry, retrying} = useQueryStatus<string>({query})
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
