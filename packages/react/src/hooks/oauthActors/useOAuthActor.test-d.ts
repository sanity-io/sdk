import {type OAuthActor} from '@sanity/sdk'
import {expectTypeOf, test} from 'vitest'

import {useOAuthActor} from './useOAuthActor'

test('useOAuthActor — data is the actor or null when the response leaves it out', () => {
  expectTypeOf(useOAuthActor('client-1').data).toEqualTypeOf<OAuthActor | null>()
})

test('useOAuthActor — takes the actor ID as a string', () => {
  expectTypeOf(useOAuthActor).parameters.toEqualTypeOf<[id: string]>()
})
