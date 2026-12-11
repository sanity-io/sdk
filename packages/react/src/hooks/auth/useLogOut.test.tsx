import {logout, type SanityInstance} from '@sanity/sdk'
import {identity} from 'rxjs'
import {describe, expect, expectTypeOf, it, vi} from 'vitest'

vi.mock('../helpers/createCallbackHook', () => ({createCallbackHook: vi.fn(identity)}))
vi.mock('@sanity/sdk', () => ({logout: vi.fn()}))

describe('useLogOut', () => {
  it('logs out without options, even when an onClick passes it the click event', async () => {
    const {useLogOut} = await import('./useLogOut')
    const instance = {} as SanityInstance
    const logOut = useLogOut as unknown as (instance: SanityInstance, event: unknown) => unknown

    logOut(instance, {type: 'click'})

    expect(logout).toHaveBeenCalledWith(instance)
  })

  it('returns a function that fits an onClick handler', () => {
    type LogOut = ReturnType<typeof import('./useLogOut').useLogOut>
    expectTypeOf<LogOut>().toEqualTypeOf<() => Promise<void>>()
  })
})
