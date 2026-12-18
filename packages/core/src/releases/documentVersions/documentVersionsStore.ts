import {debounceTime, distinctUntilChanged, filter, map, merge, race, switchMap} from 'rxjs'

import {getClientAuthState} from '../../auth/authStore'
import {browserComesBack, retryWithCredential} from '../../client/retry'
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
    const results$ = getQueryState<DocumentVersion[][]>(instance, {
      query,
      params,
      perspective: 'raw',
      tag: 'document-versions',
      resource,
    }).observable.pipe(
      filter((results) => results !== undefined),
      map((results) => ({publishedIds, results})),
    )
    // The query store's observable ends on an error, and the failed query keeps its error until
    // it has no subscribers. Report the error to this chunk's documents, then resubscribe when
    // the credential changes or the browser comes back, the same triggers the projection store
    // uses. The other chunks and later batches keep running.
    return retryWithCredential(results$, getClientAuthState(instance), (error, _, changed) => {
      state.set('setVersionsError', (prev) => ({
        errors: publishedIds.reduce((errors, id) => ({...errors, [id]: error}), prev.errors),
      }))
      return race(changed, browserComesBack())
    })
  }

  return state.observable
    .pipe(
      map(({subscriptions}) => Object.keys(subscriptions).sort()),
      distinctUntilChanged(isDeepEqual),
      debounceTime(BATCH_DEBOUNCE_TIME),
      switchMap((publishedIds) => merge(...chunk(publishedIds, BATCH_MAX_IDS).map(fetchChunk))),
    )
    .subscribe(({publishedIds, results}) => {
      state.set('updateVersions', (prev) => {
        let values = prev.values
        const errors = {...prev.errors}
        publishedIds.forEach((publishedId, index) => {
          delete errors[publishedId]
          const next = toDocumentVersions(results[index] ?? [])
          const current = Object.hasOwn(values, publishedId) ? values[publishedId] : undefined
          // A computed key, not an assignment, so an ID like `__proto__` stays an own property
          if (!isDeepEqual(current, next)) values = {...values, [publishedId]: next}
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
