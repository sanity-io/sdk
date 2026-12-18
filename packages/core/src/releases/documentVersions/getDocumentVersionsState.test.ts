import {BehaviorSubject, defer, Observable, of, throwError} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest'

import {setAuthToken} from '../../auth/authStore'
import {getQueryState, type QueryOptions} from '../../query/queryStore'
import {createSanityInstance, type SanityInstance} from '../../store/createSanityInstance'
import {type StateSource} from '../../store/createStateSourceAction'
import {getDocumentVersionsState} from './getDocumentVersionsState'
import {type DocumentVersion} from './types'

vi.mock('../../query/queryStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../query/queryStore')>()
  return {...actual, getQueryState: vi.fn()}
})

type Results = DocumentVersion[][] | undefined

describe('getDocumentVersionsState', () => {
  let instance: SanityInstance
  // One subject per batch query, in the order the store asked for them
  let batches: {options: QueryOptions; results: BehaviorSubject<Results>}[]

  const idsOf = (options: QueryOptions) => Object.values(options.params ?? {}) as string[]
  const respond = (index: number, results: Results) => batches[index]!.results.next(results)
  const fail = (index: number, error: Error) => batches[index]!.results.error(error)
  const subscribe = (source: StateSource<unknown>) => source.subscribe(() => {})

  beforeEach(() => {
    vi.useFakeTimers()
    batches = []
    vi.mocked(getQueryState).mockImplementation((_instance, options) => {
      const results = new BehaviorSubject<Results>(undefined)
      batches.push({options: options as QueryOptions, results})
      return {
        getCurrent: () => results.getValue(),
        subscribe: () => () => {},
        observable: results as Observable<unknown>,
      } as unknown as ReturnType<typeof getQueryState>
    })
    instance = createSanityInstance({projectId: 'p', dataset: 'd'})
  })

  afterEach(() => {
    instance.dispose()
    vi.useRealTimers()
    vi.mocked(getQueryState).mockReset()
  })

  it('sends no query until something subscribes', async () => {
    getDocumentVersionsState(instance, {documentId: 'a', documentType: 'book'})
    await vi.runAllTimersAsync()
    expect(getQueryState).not.toHaveBeenCalled()
  })

  it('batches subscribers into one raw-perspective query and parses each result', async () => {
    const a = getDocumentVersionsState(instance, {documentId: 'drafts.a', documentType: 'book'})
    const b = getDocumentVersionsState(instance, {documentId: 'b', documentType: 'book'})
    subscribe(a)
    subscribe(b)
    await vi.advanceTimersByTimeAsync(50)

    expect(batches).toHaveLength(1)
    expect(batches[0]!.options).toMatchObject({perspective: 'raw', tag: 'document-versions'})
    expect(idsOf(batches[0]!.options)).toEqual(['a', 'b'])
    expect(a.getCurrent()).toBeUndefined()

    respond(0, [
      [
        {_id: 'a', _updatedAt: '1'},
        {_id: 'drafts.a', _updatedAt: '2'},
        {_id: 'versions.r1.a', _updatedAt: '3'},
      ],
      [],
    ])

    expect(a.getCurrent()).toEqual({
      published: {_id: 'a', _updatedAt: '1'},
      draft: {_id: 'drafts.a', _updatedAt: '2'},
      versions: [{_id: 'versions.r1.a', _updatedAt: '3', releaseName: 'r1'}],
    })
    expect(b.getCurrent()).toEqual({versions: []})
  })

  it('keeps the same value object when a refetch returns the same versions', async () => {
    const a = getDocumentVersionsState(instance, {documentId: 'a', documentType: 'book'})
    subscribe(a)
    await vi.advanceTimersByTimeAsync(50)
    respond(0, [[{_id: 'a', _updatedAt: '1'}]])
    const first = a.getCurrent()

    respond(0, [[{_id: 'a', _updatedAt: '1'}]])

    expect(a.getCurrent()).toBe(first)
  })

  it('splits more than 100 documents into several queries', async () => {
    for (let index = 0; index < 101; index++) {
      subscribe(
        getDocumentVersionsState(instance, {documentId: `doc${index}`, documentType: 'book'}),
      )
    }
    await vi.advanceTimersByTimeAsync(50)

    expect(batches.map(({options}) => idsOf(options).length)).toEqual([100, 1])
  })

  it('reports a failed query to its own documents and keeps other queries running', async () => {
    const sources = Array.from({length: 101}, (_, index) =>
      getDocumentVersionsState(instance, {documentId: `doc${index}`, documentType: 'book'}),
    )
    sources.forEach(subscribe)
    await vi.advanceTimersByTimeAsync(50)
    const lastId = idsOf(batches[1]!.options)[0]!
    const failed = sources.find((_, index) => `doc${index}` === lastId)!
    const healthy = sources.find((_, index) => `doc${index}` !== lastId)!

    fail(1, new Error('query failed'))
    respond(
      0,
      Array.from({length: 100}, () => []),
    )

    expect(() => failed.getCurrent()).toThrow('query failed')
    expect(healthy.getCurrent()).toEqual({versions: []})
  })

  it.each([
    ['the token changes', (target: SanityInstance) => setAuthToken(target, 'token')],
    ['the browser is back online', () => window.dispatchEvent(new Event('online'))],
  ])('retries a failed query once %s, while still subscribed', async (_trigger, comeBack) => {
    vi.stubGlobal('window', new EventTarget())
    vi.stubGlobal('document', Object.assign(new EventTarget(), {hidden: false}))
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    let reachable = false
    vi.mocked(getQueryState).mockImplementation(
      () =>
        ({
          getCurrent: () => undefined,
          observable: defer(() =>
            reachable
              ? of([[{_id: 'a', _updatedAt: '1'}]])
              : throwError(() => new TypeError('Failed to fetch')),
          ),
        }) as unknown as ReturnType<typeof getQueryState>,
    )
    const a = getDocumentVersionsState(instance, {documentId: 'a', documentType: 'book'})
    subscribe(a)
    await vi.advanceTimersByTimeAsync(50)
    expect(() => a.getCurrent()).toThrow('Failed to fetch')

    reachable = true
    comeBack(instance)

    expect(a.getCurrent()).toEqual({published: {_id: 'a', _updatedAt: '1'}, versions: []})
  })

  it('fetches again for the next subscriber once an errored document has left the batch', async () => {
    const a = getDocumentVersionsState(instance, {documentId: 'a', documentType: 'book'})
    const unsubscribe = subscribe(a)
    await vi.advanceTimersByTimeAsync(50)
    fail(0, new Error('query failed'))
    expect(() => a.getCurrent()).toThrow('query failed')

    // An error boundary unmounts the component, and the document leaves the batch a second later
    unsubscribe()
    await vi.advanceTimersByTimeAsync(1000)
    expect(a.getCurrent()).toBeUndefined()

    subscribe(a)
    await vi.advanceTimersByTimeAsync(50)
    expect(batches).toHaveLength(2)
    expect(idsOf(batches[1]!.options)).toEqual(['a'])
    respond(1, [[{_id: 'a', _updatedAt: '1'}]])
    expect(a.getCurrent()).toEqual({published: {_id: 'a', _updatedAt: '1'}, versions: []})
  })

  it('handles document IDs that are also Object.prototype keys', async () => {
    const ids = ['constructor', 'toString', '__proto__']
    const sources = ids.map((documentId) =>
      getDocumentVersionsState(instance, {documentId, documentType: 'book'}),
    )
    expect(sources.map((source) => source.getCurrent())).toEqual([undefined, undefined, undefined])

    sources.forEach(subscribe)
    await vi.advanceTimersByTimeAsync(50)
    const order = idsOf(batches[0]!.options)
    respond(
      0,
      order.map((id) => [{_id: id, _updatedAt: '1'}]),
    )

    for (const [index, id] of ids.entries()) {
      expect(sources[index]!.getCurrent()).toEqual({
        published: {_id: id, _updatedAt: '1'},
        versions: [],
      })
    }
  })

  it('keeps a document in the batch for a second after its last subscriber leaves', async () => {
    const a = getDocumentVersionsState(instance, {documentId: 'a', documentType: 'book'})
    const unsubscribe = subscribe(a)
    await vi.advanceTimersByTimeAsync(50)
    respond(0, [[{_id: 'a', _updatedAt: '1'}]])

    unsubscribe()
    subscribe(getDocumentVersionsState(instance, {documentId: 'b', documentType: 'book'}))
    await vi.advanceTimersByTimeAsync(50)
    expect(idsOf(batches.at(-1)!.options)).toEqual(['a', 'b'])

    await vi.advanceTimersByTimeAsync(1000)
    expect(idsOf(batches.at(-1)!.options)).toEqual(['b'])
    // The last value stays cached for the next subscriber
    expect(a.getCurrent()).toEqual({published: {_id: 'a', _updatedAt: '1'}, versions: []})
  })
})
