import {expectTypeOf, test} from 'vitest'

import {type SanityInstance} from '../store/createSanityInstance'
import {type StateSource} from '../store/createStateSourceAction'
import {getOAuthActorState, oauthActor} from './oauthActor'
import {type OAuthActor, type OAuthActorState} from './types'

declare const instance: SanityInstance

// The public state is a narrower view of the fetcher's snapshot. If a change to
// the snapshot stops it satisfying this contract, this fails type-checking
// instead of surfacing in a release.
test('oauthActor.getState is assignable to the public state source', () => {
  const source = oauthActor.getState(instance, 'actor-1')
  expectTypeOf(source).toExtend<StateSource<OAuthActorState>>()
})

test('getOAuthActorState returns the public state source', () => {
  expectTypeOf(getOAuthActorState).returns.toEqualTypeOf<StateSource<OAuthActorState>>()
  expectTypeOf(getOAuthActorState).parameters.toEqualTypeOf<
    [instance: SanityInstance, actorId: string]
  >()
})

test('OAuthActor keeps kind optional and open for older responses and new kinds', () => {
  expectTypeOf<OAuthActor['kind']>().toEqualTypeOf<string | undefined>()
  expectTypeOf({id: 'actor-1', type: 'oauth-client', displayName: 'MCP'}).toExtend<OAuthActor>()
})

test('OAuthActorState narrows on status', () => {
  const state = getOAuthActorState(instance, 'actor-1').getCurrent()
  if (state.status === 'success') {
    expectTypeOf(state.data).toEqualTypeOf<OAuthActor | null>()
  }
  if (state.status === 'error') {
    expectTypeOf(state.data).toEqualTypeOf<undefined>()
  }
  if (state.status === 'pending') {
    expectTypeOf(state.data).toEqualTypeOf<undefined>()
  }
})
