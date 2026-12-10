import {
  createSanityInstance,
  getClientState,
  getCurrentUserState,
  getDashboardOrganizationId,
  type PreferenceKey,
  type SanityInstance,
  userPreference,
} from '@sanity/sdk'
import {type FetcherSnapshot, installMessageBus, resetMessageBus} from '@sanity/sdk/_internal'
import {act} from '@testing-library/react'
import {BehaviorSubject, of} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {renderHook} from '../../../test/test-utils'
import {useSanityInstance} from '../context/useSanityInstance'
import {useUserPreference} from './useUserPreference'

vi.mock(import('@sanity/sdk'), async (importOriginal) => ({
  ...(await importOriginal()),
  getCurrentUserState: vi.fn(),
}))
vi.mock('../context/useSanityInstance', () => ({useSanityInstance: vi.fn()}))

const LAYOUT = 'studio.structure-tool.layout.book'
const USER = {id: 'user-1'}

let instance: SanityInstance

beforeEach(() => {
  instance = createSanityInstance({projectId: 'project', dataset: 'ds'})
  vi.mocked(useSanityInstance).mockReturnValue(instance)
  vi.mocked(getCurrentUserState).mockReturnValue({
    getCurrent: () => USER,
    subscribe: () => () => {},
    observable: of(USER),
  } as unknown as ReturnType<typeof getCurrentUserState>)
})

afterEach(() => {
  instance.dispose()
  vi.restoreAllMocks()
})

describe('where it reads', () => {
  // The read itself is stubbed, so these check what the hook asks the preference fetcher for
  beforeEach(() => {
    const snapshot: FetcherSnapshot<unknown> = {
      status: 'success',
      data: {
        key: LAYOUT,
        value: 'compact',
        isDefault: false,
        shared: false,
        resourceType: 'project',
      },
      error: undefined,
      isFetching: false,
      dataUpdatedAt: 1,
    }
    vi.spyOn(userPreference, 'getState').mockReturnValue({
      getCurrent: () => snapshot,
      subscribe: () => () => {},
      observable: of(snapshot),
    } as unknown as ReturnType<typeof userPreference.getState>)
  })

  it("reads the signed-in user's value in the nearest resource's project", () => {
    const {result} = renderHook(() => useUserPreference(LAYOUT))

    expect(result.current.data).toEqual({
      key: LAYOUT,
      value: 'compact',
      isDefault: false,
      shared: false,
      resourceType: 'project',
    })
    expect(userPreference.getState).toHaveBeenCalledWith(expect.anything(), 'user-1', LAYOUT, {
      projectId: 'test',
      organizationId: undefined,
    })
  })

  it('reads from the project the call names', () => {
    renderHook(() => useUserPreference(LAYOUT, {projectId: 'other'}))

    expect(userPreference.getState).toHaveBeenCalledWith(expect.anything(), 'user-1', LAYOUT, {
      projectId: 'other',
      organizationId: undefined,
    })
  })

  it('passes `shared` and `resourceType` on to the read', () => {
    // No declared key has a shared value yet, so any key's options are allowed
    renderHook(() =>
      useUserPreference(LAYOUT as PreferenceKey, {resourceType: 'project', shared: true}),
    )

    expect(userPreference.getState).toHaveBeenCalledWith(
      expect.anything(),
      'user-1',
      LAYOUT,
      expect.objectContaining({projectId: 'test', resourceType: 'project', shared: true}),
    )
  })

  it('forwards `refetchInterval` to the preference read', () => {
    renderHook(() => useUserPreference(LAYOUT, {refetchInterval: false}))

    expect(userPreference.getState).toHaveBeenCalledWith(
      expect.anything(),
      'user-1',
      LAYOUT,
      expect.objectContaining({projectId: 'test', refetchInterval: false}),
    )

    renderHook(() => useUserPreference(LAYOUT, {refetchInterval: 10_000}))

    expect(userPreference.getState).toHaveBeenLastCalledWith(
      expect.anything(),
      'user-1',
      LAYOUT,
      expect.objectContaining({projectId: 'test', refetchInterval: 10_000}),
    )
  })

  it("suspends until the signed-in user is known, then reads that user's value", async () => {
    const user$ = new BehaviorSubject<{id: string} | null>(null)
    vi.mocked(getCurrentUserState).mockReturnValue({
      getCurrent: () => user$.getValue(),
      subscribe: (onChange?: () => void) => {
        const subscription = user$.subscribe(() => onChange?.())
        return () => subscription.unsubscribe()
      },
      observable: user$,
    } as unknown as ReturnType<typeof getCurrentUserState>)

    const {result} = renderHook(() => useUserPreference(LAYOUT))
    expect(result.current).toBeNull()
    expect(userPreference.getState).not.toHaveBeenCalled()

    await act(async () => user$.next(USER))

    expect(result.current.data).toMatchObject({value: 'compact'})
    expect(userPreference.getState).toHaveBeenCalledWith(
      expect.anything(),
      'user-1',
      LAYOUT,
      expect.anything(),
    )
  })
})

describe('in a Dashboard', () => {
  // Stored per organization only, so a call that names none reads the Dashboard's
  const KEY = 'context.tables.conversations'
  const OPTIONS = {refetchInterval: false} as const

  let publish: (id: string) => void
  let version: number
  let reads: string[]

  // The real preference fetcher, cache and message bus; only the API is faked
  beforeEach(() => {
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
    const client = getClientState(instance, {
      apiVersion: '2026-11-07',
      scope: 'global',
    }).getCurrent()
    vi.spyOn(client.observable, 'request').mockImplementation((({url}: {url: string}) => {
      reads.push(url)
      return of({
        data: [{key: KEY, activeLevel: 'user@organization', activeValue: {version}, canEdit: true}],
      })
    }) as never)
  })

  afterEach(() => {
    resetMessageBus()
    delete (globalThis as {[key: symbol]: unknown})[Symbol.for('sanity.os.bus')]
    vi.unstubAllGlobals()
  })

  it("suspends until the Dashboard publishes its organization, then reads that organization's value", async () => {
    const {result} = renderHook(() => useUserPreference(KEY, OPTIONS))
    expect(result.current).toBeNull()

    act(() => publish('a'))

    await vi.waitFor(() => expect(result.current?.data.value).toEqual({version: 1}))
    expect(reads).toEqual([expect.stringContaining('/organizations/a/')])
  })

  it("follows the Dashboard's organization with nothing else re-rendering it", async () => {
    publish('a')
    await userPreference.resolveState(instance, USER.id, KEY, OPTIONS)
    const {result} = renderHook(() => useUserPreference(KEY, {refetchInterval: false}))
    expect(result.current.data.value).toEqual({version: 1})

    version = 2
    await act(() =>
      userPreference.resolveState(instance, USER.id, KEY, {...OPTIONS, organizationId: 'b'}),
    )
    act(() => publish('b'))
    expect(result.current.data.value).toEqual({version: 2})

    // A change to organization b's value alone
    version = 3
    act(() => userPreference.invalidate(instance, USER.id, KEY, {...OPTIONS, organizationId: 'b'}))

    await vi.waitFor(() => expect(result.current.data.value).toEqual({version: 3}))
    expect(reads.at(-1)).toContain('/organizations/b/')

    // The hook no longer subscribes to organization a's entry, so invalidating it doesn't refetch it
    const organizationA = {...OPTIONS, organizationId: 'a'}
    userPreference.invalidate(instance, USER.id, KEY, organizationA)
    expect(
      userPreference.getState(instance, USER.id, KEY, organizationA).getCurrent(),
    ).toMatchObject({isFetching: false})
  })

  it('reads once while the organization stays the same and the options are new but equal', async () => {
    publish('a')
    await userPreference.resolveState(instance, USER.id, KEY, OPTIONS)
    // Reads are batched on an rxjs debounce, which runs on setInterval. React's scheduler runs on
    // setImmediate, so it stays real
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    })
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
    await userPreference.resolveState(instance, USER.id, KEY, {refetchInterval: Infinity})
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    })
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
})
