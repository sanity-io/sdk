import {type SanityClient} from '@sanity/client'
import {createSanityInstance, type SanityInstance} from '@sanity/sdk'
import {act, fireEvent, render, screen} from '@testing-library/react'
import {Activity} from 'react'
import {type Observable, of, Subject} from 'rxjs'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'

import {SanityInstanceProvider} from '../../context/SanityInstanceProvider'
import {useDocumentHistory} from './useDocumentHistory'

vi.mock('../../../../core/src/client/clientStore', () => ({getClientState}))
vi.mock('../../../../core/src/auth/authStore', () => ({getClientAuthState}))
const {fetchDocumentsHistoryEvents, getClientState, getClientAuthState} = vi.hoisted(() => ({
  getClientState: vi.fn(),
  getClientAuthState: vi.fn(),
  fetchDocumentsHistoryEvents: vi.fn<() => Observable<Page>>(),
}))
vi.mock('../../../../core/src/document/documentChangeSource', async () => {
  const {NEVER} = await import('rxjs')
  return {acquireDocumentChangeSource: () => ({observe: () => NEVER, release: () => {}})}
})
vi.mock('../../../../core/src/history/historyClient', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  fetchDocumentsHistoryEvents,
}))

function page(documentId: string, revisionId: string, nextCursor = '') {
  const event = {
    type: 'createLiveDocument' as const,
    documentId,
    revisionId,
    timestamp: '2026-12-01T10:00:00Z',
    author: '',
  }
  return {eventsByDocument: {[documentId]: [event]}, nextCursor}
}

type Page = ReturnType<typeof page>
let instance: SanityInstance

beforeEach(() => {
  vi.resetAllMocks()
  instance = createSanityInstance({projectId: 'project', dataset: 'production'})
  const client = {} as SanityClient
  vi.mocked(getClientState).mockReturnValue({
    observable: of(client),
    getCurrent: () => client,
    subscribe: () => () => {},
  })
  vi.mocked(getClientAuthState).mockReturnValue({
    observable: of(Promise.resolve({token: 'token'})),
    getCurrent: () => Promise.resolve({token: 'token'}),
    subscribe: () => () => {},
  })
})

afterEach(() => {
  instance.dispose()
  vi.useRealTimers()
})

function Timeline({documentId}: {documentId: string}) {
  const {data, hasMore, isPending, loadMore} = useDocumentHistory({
    documentId,
    documentType: 'book',
    liveEdit: true,
  })
  return (
    <>
      <div data-testid="timeline">{data.map((event) => event.revision?.id).join(',')}</div>
      <div data-testid="pending">{String(isPending)}</div>
      <button disabled={!hasMore} onClick={loadMore}>
        Load more
      </button>
    </>
  )
}

function App({documentId}: {documentId: string}) {
  return (
    <SanityInstanceProvider instance={instance} fallback={<div>Loading history</div>}>
      <Timeline documentId={documentId} />
    </SanityInstanceProvider>
  )
}

it('suspends for real store data and paginates using its cursor', async () => {
  const initial = new Subject<Page>()
  vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(initial)
  render(<App documentId="book-a" />)
  expect(screen.getByText('Loading history')).toBeInTheDocument()

  await act(async () => {
    initial.next(page('book-a', 'latest', 'older'))
    initial.complete()
  })
  expect(screen.getByTestId('timeline')).toHaveTextContent('latest')

  const older = new Subject<Page>()
  vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(older)
  fireEvent.click(screen.getByText('Load more'))
  expect(screen.getByTestId('pending')).toHaveTextContent('true')
  expect(fetchDocumentsHistoryEvents).toHaveBeenLastCalledWith(expect.anything(), {
    documentIds: ['book-a'],
    limit: 100,
    nextCursor: 'older',
  })
  await act(async () => {
    older.next(page('book-a', 'older'))
    older.complete()
  })
  expect(screen.getByTestId('timeline')).toHaveTextContent('older')
  expect(screen.getByTestId('pending')).toHaveTextContent('false')
  expect(screen.getByText('Load more')).toBeDisabled()
})

it('keeps the previous document visible while another store entry loads', async () => {
  vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(of(page('book-a', 'revision-a')))
  const {rerender} = render(<App documentId="book-a" />)
  await vi.waitFor(() => expect(screen.getByTestId('timeline')).toHaveTextContent('revision-a'))

  const next = new Subject<Page>()
  vi.mocked(fetchDocumentsHistoryEvents).mockReturnValueOnce(next)
  rerender(<App documentId="book-b" />)
  expect(screen.getByTestId('timeline')).toHaveTextContent('revision-a')
  expect(screen.getByTestId('pending')).toHaveTextContent('true')

  await act(async () => {
    next.next(page('book-b', 'revision-b'))
    next.complete()
  })
  expect(screen.getByTestId('timeline')).toHaveTextContent('revision-b')
  expect(screen.getByTestId('pending')).toHaveTextContent('false')
})

it('reloads history after a hidden Activity outlives the store entry', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']})
  const initial = new Subject<Page>()
  fetchDocumentsHistoryEvents.mockReturnValueOnce(initial)
  const content = (mode: 'visible' | 'hidden') => (
    <Activity mode={mode}>
      <App documentId="book-a" />
    </Activity>
  )
  const {rerender} = render(content('visible'))
  await act(async () => {
    initial.next(page('book-a', 'before-hide'))
    initial.complete()
  })
  expect(screen.getByTestId('timeline')).toHaveTextContent('before-hide')
  rerender(content('hidden'))
  // History subscribers expire after one second, then the unused store closes.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000)
  })
  const reload = new Subject<Page>()
  fetchDocumentsHistoryEvents.mockReturnValueOnce(reload)
  rerender(content('visible'))
  expect(fetchDocumentsHistoryEvents).toHaveBeenCalledTimes(2)
  await act(async () => {
    reload.next(page('book-a', 'after-show'))
    reload.complete()
  })
  expect(screen.getByTestId('timeline')).toHaveTextContent('after-show')
})

it('switches documents before an outstanding pagination request settles', async () => {
  fetchDocumentsHistoryEvents.mockReturnValueOnce(of(page('book-a', 'revision-a', 'older')))
  const {rerender} = render(<App documentId="book-a" />)
  await vi.waitFor(() => expect(screen.getByTestId('timeline')).toHaveTextContent('revision-a'))
  const older = new Subject<Page>()
  fetchDocumentsHistoryEvents.mockReturnValueOnce(older)
  fireEvent.click(screen.getByText('Load more'))
  fetchDocumentsHistoryEvents.mockReturnValueOnce(of(page('book-b', 'revision-b')))
  rerender(<App documentId="book-b" />)
  await vi.waitFor(() => expect(screen.getByTestId('timeline')).toHaveTextContent('revision-b'))
  await act(async () => {
    older.next(page('book-a', 'older-a'))
    older.complete()
  })
  expect(screen.getByTestId('timeline')).toHaveTextContent('revision-b')
})
