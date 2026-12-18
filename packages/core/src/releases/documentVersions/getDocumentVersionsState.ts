import {DocumentId, getPublishedId} from '@sanity/id-utils'

import {type DocumentHandle} from '../../config/sanityConfig'
import {bindActionByResource} from '../../store/createActionBinder'
import {type SanityInstance} from '../../store/createSanityInstance'
import {
  createStateSourceAction,
  type SelectorContext,
  type StateSource,
} from '../../store/createStateSourceAction'
import {randomId} from '../../utils/ids'
import {omitProperty} from '../../utils/object'
import {setCleanupTimeout} from '../../utils/setCleanupTimeout'
import {documentVersionsStore} from './documentVersionsStore'
import {type DocumentVersions, type DocumentVersionsStoreState} from './types'

const DOCUMENT_VERSIONS_CLEAR_DELAY = 1000

const toPublishedId = (documentId: string): string => getPublishedId(DocumentId(documentId))

const _getDocumentVersionsState = bindActionByResource(
  documentVersionsStore,
  createStateSourceAction({
    selector: (
      {state}: SelectorContext<DocumentVersionsStoreState>,
      handle: DocumentHandle,
    ): DocumentVersions | undefined => {
      const publishedId = toPublishedId(handle.documentId)
      if (publishedId in state.errors) throw state.errors[publishedId]
      return state.values[publishedId]
    },
    onSubscribe: ({state}, handle: DocumentHandle) => {
      const publishedId = toPublishedId(handle.documentId)
      const subscriptionId = randomId(16)
      state.set('addSubscription', (prev) => ({
        subscriptions: {
          ...prev.subscriptions,
          [publishedId]: {...prev.subscriptions[publishedId], [subscriptionId]: true},
        },
      }))
      // Removal waits so a component that suspends and then mounts keeps its ID in the batch.
      // Otherwise the batch query changes twice and refetches every ID in it.
      return () => {
        setCleanupTimeout(() => {
          state.set('removeSubscription', (prev) => {
            const remaining = omitProperty(prev.subscriptions[publishedId], subscriptionId)
            const subscriptions = {...prev.subscriptions, [publishedId]: remaining}
            if (!Object.keys(remaining).length) delete subscriptions[publishedId]
            return {subscriptions}
          })
        }, DOCUMENT_VERSIONS_CLEAR_DELAY)
      }
    },
  }),
)

/**
 * Lists every version of a document: the published document, its draft, and one entry per
 * release that holds a version of it. Any ID of the document works as `documentId`; the handle's
 * `perspective` is ignored. Requests from many subscribers are batched into one query per
 * resource, and the result stays current through the Live Content API.
 *
 * @returns A state source whose value is `undefined` until the first fetch completes.
 * @beta
 */
export function getDocumentVersionsState(
  instance: SanityInstance,
  handle: DocumentHandle,
): StateSource<DocumentVersions | undefined> {
  return _getDocumentVersionsState(instance, handle)
}
