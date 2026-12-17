import {type SanityConfig, type SanityInstance, type StateSource} from '@sanity/sdk'
import {useSyncExternalStore} from 'react'

import {useSanityInstance} from '../context/useSanityInstance'
import {withSdkOrigin} from './withSdkOrigin'

type StateSourceFactory<TParams extends unknown[], TState> = (
  instance: SanityInstance,
  ...params: TParams
) => StateSource<TState>

interface CreateStateSourceHookOptions<TParams extends unknown[], TState> {
  getState: StateSourceFactory<TParams, TState>
  shouldSuspend?: (instance: SanityInstance, ...params: TParams) => boolean
  suspender?: (instance: SanityInstance, ...params: TParams) => Promise<unknown>
  getConfig?: (...params: TParams) => SanityConfig | undefined
}

/* @__NO_SIDE_EFFECTS__ */
export function createStateSourceHook<TParams extends unknown[], TState>(
  options: StateSourceFactory<TParams, TState> | CreateStateSourceHookOptions<TParams, TState>,
): (...params: TParams) => TState {
  const getState = typeof options === 'function' ? options : options.getState
  const suspense = 'shouldSuspend' in options && 'suspender' in options ? options : undefined

  function useHook(...params: TParams) {
    const instance = useSanityInstance()

    if (suspense?.suspender && suspense?.shouldSuspend?.(instance, ...params)) {
      throw suspense.suspender(instance, ...params)
    }

    const state = getState(instance, ...params)
    return useSyncExternalStore(state.subscribe, state.getCurrent)
  }

  return withSdkOrigin(useHook)
}
