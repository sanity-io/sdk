import {createDocumentHandle} from '@sanity/sdk'
import {type DocumentHistoryEvent, type DocumentHistoryState} from '@sanity/sdk/_internal'
import {describe, expectTypeOf, it} from 'vitest'

import {
  useDocumentHistory,
  type UseDocumentHistoryOptions,
  type UseDocumentHistoryResult,
} from './useDocumentHistory'

describe('useDocumentHistory types', () => {
  it('accepts a DocumentHandle directly or with perspective/limit overrides', () => {
    const doc = createDocumentHandle({
      documentId: 'book-1',
      documentType: 'book',
      projectId: 'proj-1',
      dataset: 'production',
    })

    const options: UseDocumentHistoryOptions<'production', 'proj-1'> = {
      ...doc,
      perspective: {releaseName: 'r5WVF9hmL'},
      limit: 20,
    }

    expectTypeOf(useDocumentHistory).toBeFunction()
    expectTypeOf(doc).toExtend<UseDocumentHistoryOptions<'production', 'proj-1'>>()
    expectTypeOf(options).toExtend<UseDocumentHistoryOptions<'production', 'proj-1'>>()

    type Result = ReturnType<typeof useDocumentHistory<'production', 'proj-1'>>
    type ReexportedDocumentHistoryState = import('../../_exports/_internal').DocumentHistoryState
    type CreatedEvent = Extract<Result['data'][number], {action: 'created'}>
    type DiscardedEvent = Extract<Result['data'][number], {action: 'discarded'}>
    expectTypeOf<Result>().toEqualTypeOf<UseDocumentHistoryResult>()
    expectTypeOf<Result['data']>().toEqualTypeOf<DocumentHistoryEvent[]>()
    expectTypeOf<ReexportedDocumentHistoryState>().toEqualTypeOf<DocumentHistoryState>()
    expectTypeOf<CreatedEvent['state']>().toEqualTypeOf<ReexportedDocumentHistoryState>()
    expectTypeOf<DiscardedEvent['state']>().toEqualTypeOf<'draft' | 'version'>()
    expectTypeOf<Result['loadMore']>().toEqualTypeOf<() => void>()
    expectTypeOf<Result['refetch']>().toEqualTypeOf<() => Promise<void>>()
  })
})
