import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  filter,
  map,
  merge,
  of,
  switchMap,
} from 'rxjs'

import {getQueryState} from '../../query/queryStore'
import {type BoundResourceKey} from '../../store/createActionBinder'
import {defineStore, type StoreContext} from '../../store/defineStore'
import {isDeepEqual} from '../../utils/object'
import {createDocumentVersionsQuery, toDocumentVersions} from './documentVersionsQuery'
import {type DocumentVersion, type DocumentVersionsStoreState} from './types'

const BATCH_DEBOUNCE_TIME = 50
// Each ID adds about 60 characters of query. 100 IDs stays well under the API's query size limit.
const BATCH_MAX_IDS = 100

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size))
  }
  return chunks
}

function subscribeToVersionBatches({
  state,
  instance,
  key: {resource},
}: StoreContext<DocumentVersionsStoreState, BoundResourceKey>) {
  const fetchChunk = (publishedIds: string[]) => {
    const {query, params} = createDocumentVersionsQuery(publishedIds)
    return getQueryState<DocumentVersion[][]>(instance, {
      query,
      params,
      perspective: 'raw',
      tag: 'document-versions',
      resource,
    }).observable.pipe(
      filter((results) => results !== undefined),
      map((results) => ({publishedIds, results, error: undefined})),
      // A failed chunk reports its error to its own subscribers and leaves the other chunks and
      // later batches running.
      catchError((error: unknown) => of({publishedIds, results: [], error})),
    )
  }

  return state.observable
    .pipe(
      map(({subscriptions}) => Object.keys(subscriptions).sort()),
      distinctUntilChanged(isDeepEqual),
      debounceTime(BATCH_DEBOUNCE_TIME),
      switchMap((publishedIds) => merge(...chunk(publishedIds, BATCH_MAX_IDS).map(fetchChunk))),
    )
    .subscribe(({publishedIds, results, error}) => {
      state.set('updateVersions', (prev) => {
        const values = {...prev.values}
        const errors = {...prev.errors}
        publishedIds.forEach((publishedId, index) => {
          if (error !== undefined) {
            errors[publishedId] = error
            return
          }
          delete errors[publishedId]
          const next = toDocumentVersions(results[index] ?? [])
          if (!isDeepEqual(values[publishedId], next)) values[publishedId] = next
        })
        return {values, errors}
      })
    })
}

export const documentVersionsStore = defineStore<DocumentVersionsStoreState, BoundResourceKey>({
  name: 'DocumentVersions',
  getInitialState: () => ({subscriptions: {}, values: {}, errors: {}}),
  initialize(context) {
    const subscription = subscribeToVersionBatches(context)
    return () => subscription.unsubscribe()
  },
})
