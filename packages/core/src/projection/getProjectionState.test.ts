import {DocumentId} from '@sanity/id-utils'
import {NEVER} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {createSanityInstance, type SanityInstance} from '../store/createSanityInstance'
import {type StoreState} from '../store/createStoreState'
import {hashString} from '../utils/hashString'
import {randomId} from '../utils/ids'
import {getProjectionState} from './getProjectionState'
import {resolveProjection} from './resolveProjection'
import {subscribeToStateAndFetchBatches} from './subscribeToStateAndFetchBatches'
import {type ProjectionStoreState} from './types'
import {PROJECTION_STATE_CLEAR_DELAY, STABLE_PENDING_PROJECTION} from './util'
// mocking subscription counts is a little tricky.
// all test ids in this file start at 2 because the first call to onSubscribe
// happens within createStateSourceAction
let mockIdCounter = 0

vi.mock('../utils/ids', async (importOriginal) => {
  const util = await importOriginal<typeof import('../utils/ids')>()
  // Mock implementation uses the external counter
  return {
    ...util,
    randomId: vi.fn(() => {
      const id = `testSubId_${++mockIdCounter}`
      return id
    }),
  }
})

vi.mock('./subscribeToStateAndFetchBatches.ts')

// Call through, but count how often ids are validated
vi.mock('@sanity/id-utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sanity/id-utils')>()
  return {...actual, DocumentId: vi.fn(actual.DocumentId)}
})

describe('getProjectionState', () => {
  let instance: SanityInstance
  const docHandle = {documentId: 'exampleId', documentType: 'exampleType'}
  const projection1 = '{exampleProjection1}'
  const hash1 = hashString(projection1)
  const projection2 = '{exampleProjection2}'
  const hash2 = hashString(projection2)

  let state: StoreState<ProjectionStoreState & {extra?: unknown}>

  beforeEach(() => {
    vi.mocked(randomId).mockClear()

    // Capture state
    vi.mocked(subscribeToStateAndFetchBatches).mockImplementation((context) => {
      state = context.state
      return NEVER.subscribe()
    })

    instance = createSanityInstance({projectId: 'exampleProject', dataset: 'exampleDataset'})
    // Reset after instance creation: the instanceId also comes from randomId,
    // but the test ids should only count subscription-related calls
    mockIdCounter = 0
    vi.useFakeTimers() // Enable fake timers for each test
  })

  afterEach(() => {
    instance.dispose()
    vi.useRealTimers() // Restore real timers
  })

  it('returns a state source that emits when the specific projection value changes', () => {
    const projectionState = getProjectionState(instance, {projection: projection1, ...docHandle})
    expect(projectionState.getCurrent()).toEqual(STABLE_PENDING_PROJECTION)

    const subscriber = vi.fn()
    const unsubscribe = projectionState.subscribe(subscriber)

    // 1. Update the specific projection
    state.set('update_doc1_proj1', (prev: ProjectionStoreState) => ({
      values: {
        ...prev.values,
        [docHandle.documentId]: {
          ...prev.values[docHandle.documentId],
          [hash1]: {data: {name: 'Update 1'}, isPending: false},
        },
      },
    }))
    expect(subscriber).toHaveBeenCalledTimes(1)
    expect(projectionState.getCurrent()).toEqual({data: {name: 'Update 1'}, isPending: false})

    // 2. Update a different projection for the same document
    state.set('update_doc1_proj2', (prev: ProjectionStoreState) => ({
      values: {
        ...prev.values,
        [docHandle.documentId]: {
          ...prev.values[docHandle.documentId],
          [hash2]: {data: {_type: 'type1'}, isPending: false},
        },
      },
    }))
    // Should NOT trigger the subscriber for projection1
    expect(subscriber).toHaveBeenCalledTimes(1)
    expect(projectionState.getCurrent()).toEqual({data: {name: 'Update 1'}, isPending: false})

    // 3. Update a different document
    state.set('update_doc2', (prev: ProjectionStoreState) => ({
      values: {
        ...prev.values,
        doc2: {
          [hash1]: {data: {name: 'Other Doc'}, isPending: false},
        },
      },
    }))
    // Should NOT trigger the subscriber for doc1/projection1
    expect(subscriber).toHaveBeenCalledTimes(1)

    // 4. Update the specific projection again
    state.set('update_doc1_proj1_again', (prev: ProjectionStoreState) => ({
      values: {
        ...prev.values,
        [docHandle.documentId]: {
          ...prev.values[docHandle.documentId],
          [hash1]: {data: {name: 'Update 2'}, isPending: false},
        },
      },
    }))
    expect(subscriber).toHaveBeenCalledTimes(2)
    expect(projectionState.getCurrent()).toEqual({data: {name: 'Update 2'}, isPending: false})

    unsubscribe()
  })

  it('adds a subscription ID and projection to the correct hash on subscription and cleans up', () => {
    const projectionState1 = getProjectionState(instance, {projection: projection1, ...docHandle})
    const projectionState2 = getProjectionState(instance, {projection: projection2, ...docHandle})

    expect(state.get().subscriptions).toEqual({})
    expect(state.get().documentProjections).toEqual({})

    const unsubscribe1 = projectionState1.subscribe(vi.fn()) // Should use ID 2
    expect(state.get().subscriptions).toEqual({
      [docHandle.documentId]: {[hash1]: {testSubId_2: true}},
    })
    expect(state.get().documentProjections).toEqual({
      [docHandle.documentId]: {[hash1]: projection1},
    })

    const unsubscribe2 = projectionState2.subscribe(vi.fn()) // Should use ID 3
    expect(state.get().subscriptions).toEqual({
      [docHandle.documentId]: {
        [hash1]: {testSubId_2: true},
        [hash2]: {testSubId_3: true},
      },
    })
    expect(state.get().documentProjections).toEqual({
      [docHandle.documentId]: {
        [hash1]: projection1,
        [hash2]: projection2,
      },
    })

    // should share ID 2 from the first subscription -- we only care if ANY subscription exists
    // so we can include the document / projection in a bulk fetch
    const unsubscribe3 = projectionState1.subscribe(vi.fn())
    expect(state.get().subscriptions).toEqual({
      [docHandle.documentId]: {
        [hash1]: {testSubId_2: true},
        [hash2]: {testSubId_3: true},
      },
    })

    // projections state should remain the same, even with multiple subscribers
    expect(state.get().documentProjections).toEqual({
      [docHandle.documentId]: {
        [hash1]: projection1,
        [hash2]: projection2,
      },
    })

    // --- Test Unsubscribe ---
    unsubscribe1() // Unsubscribes first subscription consumer
    expect(state.get().subscriptions[docHandle.documentId]?.[hash1]).toEqual({testSubId_2: true})
    vi.advanceTimersByTime(PROJECTION_STATE_CLEAR_DELAY)
    expect(state.get().subscriptions[docHandle.documentId]?.[hash1]).toEqual({testSubId_2: true})
    expect(state.get().documentProjections[docHandle.documentId]?.[hash1]).toEqual(projection1)

    unsubscribe3() // Also unsubscibes first projection subscription, should be removed
    vi.advanceTimersByTime(PROJECTION_STATE_CLEAR_DELAY)
    expect(state.get().subscriptions[docHandle.documentId]?.[hash1]).toBeUndefined()
    expect(state.get().documentProjections[docHandle.documentId]?.[hash1]).toBeUndefined()
    expect(state.get().subscriptions[docHandle.documentId]?.[hash2]).toEqual({testSubId_3: true})
    expect(state.get().documentProjections[docHandle.documentId]?.[hash2]).toEqual(projection2)

    unsubscribe2() // Unsubscribes second projection subscription, should be removed
    vi.advanceTimersByTime(PROJECTION_STATE_CLEAR_DELAY)
    expect(state.get().subscriptions[docHandle.documentId]).toBeUndefined()
    expect(state.get().documentProjections[docHandle.documentId]).toBeUndefined()
  })

  it('resets isPending to false for the specific projection on final unsubscribe for that projection', () => {
    const projectionState = getProjectionState(instance, {projection: projection1, ...docHandle})
    const initialData = {name: 'Initial Name'}
    const hash = hashString(projection1)

    state.set('presetValueToPending', (prev: ProjectionStoreState) => ({
      values: {
        ...prev.values,
        [docHandle.documentId]: {
          ...prev.values[docHandle.documentId],
          [hash]: {data: initialData, isPending: true},
        },
      },
    }))

    const unsubscribe1 = projectionState.subscribe(vi.fn()) // Should use ID 2
    const unsubscribe2 = projectionState.subscribe(vi.fn()) // Should reuse ID 2

    expect(state.get().values[docHandle.documentId]?.[hash]).toEqual({
      data: initialData,
      isPending: true,
    })

    unsubscribe1() // Unsubscribes first subscription consumer
    vi.advanceTimersByTime(PROJECTION_STATE_CLEAR_DELAY)
    expect(state.get().values[docHandle.documentId]?.[hash]).toEqual({
      data: initialData,
      isPending: true,
    })
    expect(Object.keys(state.get().subscriptions[docHandle.documentId]?.[hash] ?? {}).length).toBe(
      1,
    )
    // should still have the same subscription ID since we're not unsubscribing the second consumer
    expect(state.get().subscriptions[docHandle.documentId]?.[hash]).toEqual({testSubId_2: true})

    unsubscribe2() // Unsubscribes second subscription consumer
    expect(state.get().values[docHandle.documentId]?.[hash]).toEqual({
      data: initialData,
      isPending: true,
    })
    vi.advanceTimersByTime(PROJECTION_STATE_CLEAR_DELAY)

    // NOW the pending state should be reset for this specific projection
    expect(state.get().values[docHandle.documentId]?.[hash]).toEqual({
      data: initialData,
      isPending: false,
    })
    expect(state.get().subscriptions[docHandle.documentId]?.[hash]).toBeUndefined()
    expect(state.get().documentProjections[docHandle.documentId]?.[hash]).toBeUndefined()
  })

  it('validates the document id once per state source, not on every read', () => {
    const projectionState = getProjectionState(instance, {projection: projection1, ...docHandle})
    const unsubscribe = projectionState.subscribe(vi.fn())
    vi.mocked(DocumentId).mockClear()

    for (let i = 0; i < 10; i++) {
      state.set('unrelatedEmit', {extra: i})
      projectionState.getCurrent()
    }

    // `DocumentId` runs three validators and throws and catches an Error for each that fails,
    // so calling it from the selector on every emit is expensive
    expect(vi.mocked(DocumentId).mock.calls.length).toBeLessThanOrEqual(1)
    unsubscribe()
  })

  it('uses the current fields when an options object is changed in place', () => {
    const options = {...docHandle, projection: projection1}
    const projectionState = getProjectionState(instance, options)
    state.set('setValues', {
      values: {
        [docHandle.documentId]: {[hash1]: {data: {name: 'first'}, isPending: false}},
        otherId: {[hash2]: {data: {name: 'second'}, isPending: false}},
      },
    })
    expect(projectionState.getCurrent()?.data).toEqual({name: 'first'})

    options.documentId = 'otherId'
    options.projection = projection2
    expect(projectionState.getCurrent()?.data).toEqual({name: 'second'})
  })

  it('still throws for an invalid document id', () => {
    const projectionState = getProjectionState(instance, {
      ...docHandle,
      documentId: 'not a valid id',
      projection: projection1,
    })
    expect(() => projectionState.getCurrent()).toThrow(/Not a valid document ID/)
  })

  describe('resolveProjection', () => {
    const setValue = (value: {data: Record<string, unknown> | null; isPending: boolean}) =>
      state.set('setValue', (prev: ProjectionStoreState) => ({
        values: {...prev.values, [docHandle.documentId]: {[hash1]: value}},
      }))

    it('settles with null data once a document is known not to exist', async () => {
      const settled = vi.fn()
      void resolveProjection(instance, {...docHandle, projection: projection1}).then(settled)

      // The batch marks the document pending while it fetches, then not found when no row comes back
      setValue({data: null, isPending: true})
      setValue({data: null, isPending: false})

      await vi.waitFor(() => expect(settled).toHaveBeenCalledWith({data: null, isPending: false}))
    })

    it('waits for a fetch before reporting a document as not found', async () => {
      const settled = vi.fn()
      void resolveProjection(instance, {...docHandle, projection: projection1}).then(settled)

      await vi.advanceTimersByTimeAsync(PROJECTION_STATE_CLEAR_DELAY)
      expect(settled).not.toHaveBeenCalled()

      setValue({data: {name: 'Found'}, isPending: false})
      await vi.waitFor(() =>
        expect(settled).toHaveBeenCalledWith({data: {name: 'Found'}, isPending: false}),
      )
    })

    it('shares one pending promise and one subscription between repeated calls', async () => {
      // A suspended component calls this on every render attempt
      const first = resolveProjection(instance, {...docHandle, projection: projection1})
      const second = resolveProjection(instance, {...docHandle, projection: projection1})
      const third = resolveProjection(instance, {...docHandle, projection: projection1})

      expect(second).toBe(first)
      expect(third).toBe(first)
      expect(
        Object.keys(state.get().subscriptions[docHandle.documentId]?.[hash1] ?? {}),
      ).toHaveLength(1)

      setValue({data: null, isPending: false})
      await first

      // Once settled, the subscription is released
      await vi.advanceTimersByTimeAsync(PROJECTION_STATE_CLEAR_DELAY)
      expect(state.get().subscriptions[docHandle.documentId]).toBeUndefined()

      // and a later call starts over
      const next = resolveProjection(instance, {...docHandle, projection: projection1})
      expect(next).not.toBe(first)
      setValue({data: {name: 'Found'}, isPending: false})
      await next
    })

    it('fetches again instead of reusing a released "not found"', async () => {
      const missing = resolveProjection(instance, {...docHandle, projection: projection1})
      setValue({data: null, isPending: false})
      await expect(missing).resolves.toEqual({data: null, isPending: false})

      // Nothing subscribes any more, so the value is released
      await vi.advanceTimersByTimeAsync(PROJECTION_STATE_CLEAR_DELAY)
      expect(state.get().values[docHandle.documentId]?.[hash1]).toBeUndefined()

      // The document has been created since: a new read waits for the fetch
      const settled = vi.fn()
      void resolveProjection(instance, {...docHandle, projection: projection1}).then(settled)
      await vi.advanceTimersByTimeAsync(PROJECTION_STATE_CLEAR_DELAY)
      expect(settled).not.toHaveBeenCalled()

      setValue({data: {name: 'Created'}, isPending: false})
      await vi.waitFor(() =>
        expect(settled).toHaveBeenCalledWith({data: {name: 'Created'}, isPending: false}),
      )
    })
  })
})
