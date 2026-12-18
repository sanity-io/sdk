import {debounceTime, distinctUntilChanged, EMPTY, filter, map, switchMap} from 'rxjs'

import {getQueryState} from '../../query/queryStore'
import {type BoundResourceKey} from '../../store/createActionBinder'
import {defineStore, type StoreContext} from '../../store/defineStore'
import {isDeepEqual} from '../../utils/object'
import {createDocumentVersionsQuery, toDocumentVersions} from './documentVersionsQuery'
import {type DocumentVersion, type DocumentVersionsStoreState} from './types'

const BATCH_DEBOUNCE_TIME = 50

function subscribeToVersionBatches({
  state,
  instance,
  key: {resource},
}: StoreContext<DocumentVersionsStoreState, BoundResourceKey>) {
  return state.observable
    .pipe(
      map(({subscriptions}) => Object.keys(subscriptions).sort()),
      distinctUntilChanged(isDeepEqual),
      debounceTime(BATCH_DEBOUNCE_TIME),
      switchMap((publishedIds) => {
        if (!publishedIds.length) return EMPTY
        const {query, params} = createDocumentVersionsQuery(publishedIds)
        return getQueryState<DocumentVersion[][]>(instance, {
          query,
          params,
          perspective: 'raw',
          tag: 'document-versions',
          resource,
        }).observable.pipe(
          filter((results) => results !== undefined),
          map((results) => ({publishedIds, results})),
        )
      }),
    )
    .subscribe(({publishedIds, results}) => {
      state.set('updateVersions', (prev) => {
        const values = {...prev.values}
        publishedIds.forEach((publishedId, index) => {
          const next = toDocumentVersions(results[index] ?? [])
          if (!isDeepEqual(values[publishedId], next)) values[publishedId] = next
        })
        return {values}
      })
    })
}

export const documentVersionsStore = defineStore<DocumentVersionsStoreState, BoundResourceKey>({
  name: 'DocumentVersions',
  getInitialState: () => ({subscriptions: {}, values: {}}),
  initialize(context) {
    const subscription = subscribeToVersionBatches(context)
    return () => subscription.unsubscribe()
  },
})
