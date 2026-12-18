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
      // Own properties only: a document ID can be `constructor` or `toString`
      if (Object.hasOwn(state.errors, publishedId)) throw state.errors[publishedId]
      return Object.hasOwn(state.values, publishedId) ? state.values[publishedId] : undefined
    },
    onSubscribe: ({state}, handle: DocumentHandle) => {
      const publishedId = toPublishedId(handle.documentId)
      const subscriptionId = randomId(16)
      state.set('addSubscription', (prev) => ({
        subscriptions: {
          ...prev.subscriptions,
          [publishedId]: {
            ...(Object.hasOwn(prev.subscriptions, publishedId)
              ? prev.subscriptions[publishedId]
              : undefined),
            [subscriptionId]: true,
          },
        },
      }))
      // Removal waits so a component that suspends and then mounts keeps its ID in the batch.
      // Otherwise the batch query changes twice and refetches every ID in it.
      return () => {
        setCleanupTimeout(() => {
          state.set('removeSubscription', (prev) => {
            const remaining = omitProperty(
              Object.hasOwn(prev.subscriptions, publishedId) ? prev.subscriptions[publishedId] : {},
              subscriptionId,
            )
            if (Object.keys(remaining).length) {
              return {subscriptions: {...prev.subscriptions, [publishedId]: remaining}}
            }
            // The document leaves the batch. Its error goes too, so the next subscriber, such as
            // a component an error boundary remounts, fetches again instead of rethrowing it.
            // A subscriber within this delay still gets the error, as with getQueryState, whose
            // failed query keeps its error for the same delay.
            return {
              subscriptions: omitProperty(prev.subscriptions, publishedId),
              errors: omitProperty(prev.errors, publishedId),
            }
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
