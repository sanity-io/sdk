import {
  createSanityInstance,
  getClientState,
  getDashboardOrganizationId,
  type SanityInstance,
  userPreference,
} from '@sanity/sdk'
import {installMessageBus, resetMessageBus} from '@sanity/sdk/_internal'
import {act, renderHook} from '@testing-library/react'
import {of} from 'rxjs'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'

import {useSanityInstance} from '../context/useSanityInstance'
import {useUserPreference} from './useUserPreference'

vi.mock('../context/useSanityInstance', () => ({useSanityInstance: vi.fn()}))
vi.mock('./useSignedInUserId', () => ({useSignedInUserId: () => 'viewer'}))
vi.mock('../helpers/useResolvedProjectId', () => ({useResolvedProjectId: () => undefined}))

// Stored per organization only, so a call that names none reads the Dashboard's
const KEY = 'context.tables.conversations'
const OPTIONS = {refetchInterval: false} as const

let instance: SanityInstance
let publish: (id: string) => void
let version: number
let reads: string[]

// The real hook, preference fetcher, cache and message bus; only the API and viewer are faked
beforeEach(() => {
  instance = createSanityInstance({projectId: 'project', dataset: 'ds'})
  vi.mocked(useSanityInstance).mockReturnValue(instance)
  vi.stubGlobal('__SANITY_APP_ID__', 'test-app')
  const host = installMessageBus({appId: 'host'})
  const organization = getDashboardOrganizationId(instance)
  publish = (id) => {
    host.connections
      .subscribe((client) => client.emit('organizations.current', {id, name: id, slug: id}))
      .unsubscribe()
    expect(organization.getCurrent()).toBe(id)
  }
  // Values read on an earlier visit are kept in localStorage; start each test without them
  localStorage.clear()
  version = 1
  reads = []
  const client = getClientState(instance, {apiVersion: '2026-11-07', scope: 'global'}).getCurrent()
  vi.spyOn(client.observable, 'request').mockImplementation((({url}: {url: string}) => {
    reads.push(url)
    return of({
      data: [{key: KEY, activeLevel: 'user@organization', activeValue: {version}, canEdit: true}],
    })
  }) as never)
})

afterEach(() => {
  instance.dispose()
  resetMessageBus()
  delete (globalThis as {[key: symbol]: unknown})[Symbol.for('sanity.os.bus')]
  vi.unstubAllGlobals()
})

it("follows the Dashboard's organization, so a change there reaches the mounted value", async () => {
  publish('a')
  await userPreference.resolveState(instance, 'viewer', KEY, OPTIONS)
  const {result, rerender} = renderHook(() => useUserPreference(KEY, {refetchInterval: false}))
  expect(result.current.data.value).toEqual({version: 1})

  version = 2
  await act(() =>
    userPreference.resolveState(instance, 'viewer', KEY, {...OPTIONS, organizationId: 'b'}),
  )
  act(() => publish('b'))
  rerender()
  expect(result.current.data.value).toEqual({version: 2})

  // A change to organization b's value alone
  version = 3
  act(() => userPreference.invalidate(instance, 'viewer', KEY, {...OPTIONS, organizationId: 'b'}))

  await vi.waitFor(() => expect(result.current.data.value).toEqual({version: 3}))
  expect(reads.at(-1)).toContain('/organizations/b/')
})

it('reads once while the organization stays the same and the options are new but equal', async () => {
  publish('a')
  await userPreference.resolveState(instance, 'viewer', KEY, OPTIONS)
  // Reads are batched on an rxjs debounce, which runs on setInterval. React's scheduler runs on
  // setImmediate, so it stays real
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date']})
  try {
    const {rerender} = renderHook(() => useUserPreference(KEY, {refetchInterval: false}))
    // Fires every pending timer, so a read that is only delayed shows up too
    await act(() => vi.runAllTimersAsync())
    expect(reads).toHaveLength(1)
    for (let i = 0; i < 3; i++) {
      vi.setSystemTime(Date.now() + 31_000)
      rerender()
      await act(() => vi.runAllTimersAsync())
    }
  } finally {
    vi.useRealTimers()
  }
  expect(reads).toHaveLength(1)
})

it('keeps a non-finite polling interval off, rather than polling at the default', async () => {
  publish('a')
  await userPreference.resolveState(instance, 'viewer', KEY, {refetchInterval: Infinity})
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date']})
  try {
    const {result} = renderHook(() => useUserPreference(KEY, {refetchInterval: Infinity}))
    expect(result.current.data.value).toEqual({version: 1})
    const before = reads.length

    version = 2
    await act(() => vi.advanceTimersByTimeAsync(61_000))
    expect(reads).toHaveLength(before)
  } finally {
    vi.useRealTimers()
  }
})
