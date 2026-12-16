import {ClientError} from '@sanity/client'
import {createSanityInstance, type SanityUser} from '@sanity/sdk'
import {installMessageBus, resetMessageBus} from '@sanity/sdk/_internal'
import {act, renderHook as renderBareHook} from '@testing-library/react'
import {type ReactNode} from 'react'
import {type Observable, of, Subject, throwError} from 'rxjs'
import {beforeEach, expect, it, onTestFinished, vi} from 'vitest'

import {renderHook} from '../../../test/test-utils'
import {ResourceProvider} from '../../context/ResourceProvider'
import {SanityInstanceContext} from '../../context/SanityInstanceContext'
import {useUsers} from './useUsers'

interface Options {
  resourceType?: 'organization' | 'project'
  projectId?: string
  organizationId?: string
  batchSize?: number
  userIds?: string[]
}
interface Page {
  data: SanityUser[]
  totalCount: number
  nextCursor: string | null
}

// The hook runs on a real fetcher cache; only the page read behind it is faked
const {read} = vi.hoisted(() => ({
  read: vi.fn<(options: Options, cursor: string | undefined) => Observable<Page>>(),
}))
let run = 0

vi.mock(import('@sanity/sdk'), async (importOriginal) => {
  const actual = await importOriginal()
  const {definePagedFetcher} = await import('@sanity/sdk/_internal')
  return {
    ...actual,
    users: definePagedFetcher<[options?: Options], Page>({
      name: 'test-users',
      getKey: (_instance, options) => `${run}:${JSON.stringify(options)}`,
      fetch:
        () =>
        (cursor, options = {}) =>
          read(options, cursor),
    }) as unknown as typeof actual.users,
  }
})

const sanityUser = (id: string): SanityUser => ({
  sanityUserId: id,
  profile: {
    id,
    displayName: `User ${id}`,
    email: `${id}@example.com`,
    provider: 'google',
    createdAt: '2023-01-01T00:00:00Z',
  },
  memberships: [],
})
const sanityUsers = (ids: string[]) => ids.map(sanityUser)
const page = (ids: string[], nextCursor: string | null, totalCount = ids.length) =>
  of({data: sanityUsers(ids), totalCount, nextCursor})

beforeEach(() => {
  run++
  read.mockReset()
  read.mockReturnValue(page(['u1'], null))
})

it('shows the first page of the users, how many there are, and whether there are more', async () => {
  read.mockReturnValue(page(['u1'], 'c1', 2))

  const {result} = renderHook(() => useUsers({batchSize: 1}))

  await vi.waitFor(() =>
    expect(result.current).toMatchObject({
      data: sanityUsers(['u1']),
      totalCount: 2,
      hasMore: true,
      isPending: false,
    }),
  )
  expect(read).toHaveBeenCalledExactlyOnceWith({batchSize: 1, projectId: 'test'}, undefined)
})

it('keeps the users shown when the next page fails to load, and can load more again', async () => {
  // A 4xx, which isn't retried, so it shows at once
  const failure = new ClientError({statusCode: 400, headers: {}, body: {error: 'Bad Request'}})
  read.mockImplementation((_options, cursor) =>
    cursor ? throwError(() => failure) : page(['u1'], 'c1', 2),
  )
  const {result} = renderHook(() => useUsers())
  await vi.waitFor(() => expect(result.current?.data).toEqual(sanityUsers(['u1'])))

  await act(async () => result.current.loadMore())

  await vi.waitFor(() =>
    expect(result.current).toMatchObject({
      data: sanityUsers(['u1']),
      error: failure,
      isPending: false,
    }),
  )
  read.mockImplementation((_options, cursor) =>
    cursor ? page(['u2'], null, 2) : page(['u1'], 'c1', 2),
  )
  await act(async () => result.current.loadMore())
  await vi.waitFor(() =>
    expect(result.current).toMatchObject({
      data: sanityUsers(['u1', 'u2']),
      hasMore: false,
      error: undefined,
    }),
  )
})

it('is pending while it loads more users', async () => {
  const next = new Subject<Page>()
  read.mockImplementation((_options, cursor) => (cursor ? next : page(['u1'], 'c1', 2)))
  const {result} = renderHook(() => useUsers())
  await vi.waitFor(() => expect(result.current?.data).toEqual(sanityUsers(['u1'])))

  await act(async () => result.current.loadMore())

  expect(result.current).toMatchObject({data: sanityUsers(['u1']), isPending: true})
  await act(async () => next.next({data: sanityUsers(['u2']), totalCount: 2, nextCursor: null}))
  await vi.waitFor(() =>
    expect(result.current).toMatchObject({data: sanityUsers(['u1', 'u2']), isPending: false}),
  )
})

it("keeps a list's users shown while another list loads", async () => {
  const next = new Subject<Page>()
  read.mockImplementation(({projectId}) => (projectId === 'b' ? next : page(['a1'], null)))
  const {result, rerender} = renderHook(({projectId}) => useUsers({projectId}), {
    initialProps: {projectId: 'a'},
  })
  await vi.waitFor(() => expect(result.current?.data).toEqual(sanityUsers(['a1'])))

  rerender({projectId: 'b'})

  expect(result.current).toMatchObject({data: sanityUsers(['a1']), isPending: true})
  await vi.waitFor(() => expect(read).toHaveBeenLastCalledWith({projectId: 'b'}, undefined))
  await act(async () => next.next({data: sanityUsers(['b1']), totalCount: 1, nextCursor: null}))
  await vi.waitFor(() =>
    expect(result.current).toMatchObject({data: sanityUsers(['b1']), isPending: false}),
  )
})

// Runs the test inside a Dashboard; the returned function publishes its organization
function inDashboard() {
  vi.stubGlobal('__SANITY_APP_ID__', 'test-app')
  const host = installMessageBus({appId: 'host'})
  onTestFinished(() => {
    resetMessageBus()
    delete (globalThis as {[key: symbol]: unknown})[Symbol.for('sanity.os.bus')]
    vi.unstubAllGlobals()
  })
  return (id: string | null) =>
    host.connections
      .subscribe((client) =>
        client.emit('organizations.current', id === null ? null : {id, name: id, slug: id}),
      )
      .unsubscribe()
}

it("reads the Dashboard's organization once it's known, and follows it when it changes", async () => {
  const publish = inDashboard()
  read.mockImplementation(({organizationId = ''}) => page([organizationId], null))
  const {result} = renderHook(() => useUsers({resourceType: 'organization'}))
  expect(result.current).toBeNull()

  act(() => publish('a'))
  await vi.waitFor(() => expect(result.current?.data).toEqual(sanityUsers(['a'])))
  act(() => publish('b'))
  await vi.waitFor(() => expect(result.current?.data).toEqual(sanityUsers(['b'])))

  expect(read.mock.calls).toEqual([
    [{resourceType: 'organization', organizationId: 'a'}, undefined],
    [{resourceType: 'organization', organizationId: 'b'}, undefined],
  ])
})

it('reads the project of the nearest resource for a project-scoped list', async () => {
  renderBareHook(() => useUsers({resourceType: 'project'}), {
    wrapper: ({children}: {children: ReactNode}) => (
      <ResourceProvider
        resource={{projectId: 'resource-project', dataset: 'production'}}
        fallback={null}
      >
        {children}
      </ResourceProvider>
    ),
  })

  await vi.waitFor(() =>
    expect(read).toHaveBeenCalledWith(
      {resourceType: 'project', projectId: 'resource-project'},
      undefined,
    ),
  )
})

it("doesn't add the nearest resource's project to an organization's list", async () => {
  renderBareHook(() => useUsers({resourceType: 'organization', organizationId: 'test-org'}), {
    wrapper: ({children}: {children: ReactNode}) => (
      <ResourceProvider
        resource={{projectId: 'resource-project', dataset: 'production'}}
        fallback={null}
      >
        {children}
      </ResourceProvider>
    ),
  })

  await vi.waitFor(() =>
    expect(read).toHaveBeenCalledWith(
      {resourceType: 'organization', organizationId: 'test-org'},
      undefined,
    ),
  )
})

it("reads the instance's project in a Dashboard when nothing else names a project", async () => {
  const publish = inDashboard()
  // A project but no dataset, so there's no resource to read the project from
  const projectInstance = createSanityInstance({projectId: 'config-project'})
  const {result} = renderBareHook(() => useUsers(), {
    wrapper: ({children}: {children: ReactNode}) => (
      <SanityInstanceContext.Provider value={projectInstance}>
        {children}
      </SanityInstanceContext.Provider>
    ),
  })
  act(() => publish('a'))

  await vi.waitFor(() => expect(result.current?.data).toEqual(sanityUsers(['u1'])))
  expect(read.mock.calls).toEqual([[{}, undefined]])
})

it("reads the organization a list names in a Dashboard, not the Dashboard's", async () => {
  const publish = inDashboard()
  const options = {resourceType: 'organization', organizationId: 'x'} as const
  const {result} = renderHook(() => useUsers(options))

  act(() => publish('a'))

  await vi.waitFor(() => expect(result.current?.data).toEqual(sanityUsers(['u1'])))
  expect(read.mock.calls).toEqual([[options, undefined]])
})

it("reads an organization's list without waiting outside a Dashboard", async () => {
  const {result} = renderHook(() => useUsers({resourceType: 'organization'}))

  await vi.waitFor(() => expect(result.current?.data).toEqual(sanityUsers(['u1'])))
  expect(read.mock.calls).toEqual([[{resourceType: 'organization'}, undefined]])
})

it("reads an organization's list once the Dashboard says it has no organization", async () => {
  const publish = inDashboard()
  const {result} = renderHook(() => useUsers({resourceType: 'organization'}))
  expect(result.current).toBeNull()

  act(() => publish(null))

  await vi.waitFor(() => expect(result.current?.data).toEqual(sanityUsers(['u1'])))
  expect(read.mock.calls).toEqual([[{resourceType: 'organization'}, undefined]])
})

it('reads the project of a ResourceProvider when the instance has no project', async () => {
  const emptyInstance = createSanityInstance({})
  renderBareHook(() => useUsers(), {
    wrapper: ({children}: {children: ReactNode}) => (
      <SanityInstanceContext.Provider value={emptyInstance}>
        <ResourceProvider projectId="bare-project" fallback={null}>
          {children}
        </ResourceProvider>
      </SanityInstanceContext.Provider>
    ),
  })

  await vi.waitFor(() => expect(read).toHaveBeenCalledWith({projectId: 'bare-project'}, undefined))
})

it('resolves specific userIds and normalizes duplicates and ordering across re-renders', async () => {
  read.mockReturnValue(page(['p1', 'p2'], null))

  const {result, rerender} = renderHook(({userIds}) => useUsers({userIds}), {
    initialProps: {userIds: ['p2', 'p1', 'p2']},
  })

  await vi.waitFor(() =>
    expect(result.current).toMatchObject({
      data: sanityUsers(['p1', 'p2']),
      totalCount: 2,
      hasMore: false,
      isPending: false,
    }),
  )
  expect(read).toHaveBeenCalledExactlyOnceWith(
    {projectId: 'test', userIds: ['p1', 'p2']},
    undefined,
  )

  rerender({userIds: ['p1', 'p2']})

  expect(result.current.isPending).toBe(false)
  expect(read).toHaveBeenCalledTimes(1)
})

it('keeps current users shown while an updated userIds list loads', async () => {
  const next = new Subject<Page>()
  read.mockImplementation(({userIds}) => (userIds?.includes('p2') ? next : page(['p1'], null)))

  const {result, rerender} = renderHook(({userIds}) => useUsers({userIds}), {
    initialProps: {userIds: ['p1']},
  })
  await vi.waitFor(() => expect(result.current?.data).toEqual(sanityUsers(['p1'])))

  rerender({userIds: ['p1', 'p2']})

  expect(result.current).toMatchObject({data: sanityUsers(['p1']), isPending: true})
  await vi.waitFor(() =>
    expect(read).toHaveBeenLastCalledWith({projectId: 'test', userIds: ['p1', 'p2']}, undefined),
  )
  await act(async () =>
    next.next({data: sanityUsers(['p1', 'p2']), totalCount: 2, nextCursor: null}),
  )
  await vi.waitFor(() =>
    expect(result.current).toMatchObject({data: sanityUsers(['p1', 'p2']), isPending: false}),
  )
})

it('does not inject projectId when userIds is scoped to an organization', async () => {
  renderBareHook(() => useUsers({resourceType: 'organization', userIds: ['g2', 'g1']}), {
    wrapper: ({children}: {children: ReactNode}) => (
      <ResourceProvider
        resource={{projectId: 'resource-project', dataset: 'production'}}
        fallback={null}
      >
        {children}
      </ResourceProvider>
    ),
  })

  await vi.waitFor(() =>
    expect(read).toHaveBeenCalledWith(
      {resourceType: 'organization', userIds: ['g1', 'g2']},
      undefined,
    ),
  )
})
