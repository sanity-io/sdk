import {
  type DocumentHistoryChange,
  type DocumentHistoryEvent,
  type DocumentHistoryEventDetail,
} from '@sanity/sdk/_internal'
import {describe, expectTypeOf, it} from 'vitest'

import {type FetcherHookResult} from '../helpers/createFetcherHook'
import {useHistoryEvent} from './useHistoryEvent'

describe('useHistoryEvent types', () => {
  it('accepts any DocumentHistoryEvent directly and returns a typed FetcherHookResult', () => {
    expectTypeOf(useHistoryEvent).parameter(0).toEqualTypeOf<DocumentHistoryEvent>()

    type Result = ReturnType<typeof useHistoryEvent>
    expectTypeOf<Result>().toEqualTypeOf<FetcherHookResult<DocumentHistoryEventDetail>>()
    expectTypeOf<DocumentHistoryEvent['hasChanges']>().toEqualTypeOf<boolean>()
    expectTypeOf<Result['data']['changes']>().toEqualTypeOf<DocumentHistoryChange[]>()
  })
})
