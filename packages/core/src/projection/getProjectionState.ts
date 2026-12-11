import {bindActionByResourceAndPerspective} from '../store/createActionBinder'
import {type SanityInstance} from '../store/createSanityInstance'
import {
  createStateSourceAction,
  type SelectorContext,
  type StateSource,
} from '../store/createStateSourceAction'
import {type ResolveProjectionResult} from '../typegen/resolve'
import {randomId} from '../utils/ids'
import {omitProperty} from '../utils/object'
import {setCleanupTimeout} from '../utils/setCleanupTimeout'
import {projectionStore} from './projectionStore'
import {
  type DocumentProjectionValues,
  type ProjectionOptions,
  type ProjectionStoreState,
  type ProjectionValuePending,
} from './types'
import {
  getProjectionKey,
  PROJECTION_STATE_CLEAR_DELAY,
  STABLE_PENDING_PROJECTION,
  validateProjection,
} from './util'

/**
 * Keeps found data as cache once nothing subscribes to it. A value with no data, whether never
 * fetched or not found, is dropped instead, so the next reader waits for a fresh fetch rather
 * than reading a stale "not found".
 */
function releaseProjectionValue<TValue extends object>(
  values: DocumentProjectionValues<TValue>,
  projectionHash: string,
): DocumentProjectionValues<TValue> {
  const value = values[projectionHash]
  if (!value) return values
  return value.data === null
    ? omitProperty(values, projectionHash)
    : {...values, [projectionHash]: {data: value.data, isPending: false}}
}

/**
 * @beta
 */
export function getProjectionState<
  TProjection extends string = string,
  TDocumentType extends string = string,
  TDataset extends string = string,
  TProjectId extends string = string,
>(
  instance: SanityInstance,
  options: ProjectionOptions<TProjection, TDocumentType, TDataset, TProjectId>,
): StateSource<
  | ProjectionValuePending<
      ResolveProjectionResult<TProjection, TDocumentType, `${TProjectId}.${TDataset}`>
    >
  | undefined
>

/**
 * @beta
 */
export function getProjectionState<TData extends object>(
  instance: SanityInstance,
  options: ProjectionOptions,
): StateSource<ProjectionValuePending<TData> | undefined>

/**
 * @beta
 */
export function getProjectionState(
  instance: SanityInstance,
  options: ProjectionOptions,
): StateSource<ProjectionValuePending<Record<string, unknown>> | undefined>

/**
 * @beta
 */
export function getProjectionState(
  ...args: Parameters<typeof _getProjectionState>
): ReturnType<typeof _getProjectionState> {
  return _getProjectionState(...args)
}

/**
 * @beta
 */
export const _getProjectionState = bindActionByResourceAndPerspective(
  projectionStore,
  createStateSourceAction({
    selector: (
      {state}: SelectorContext<ProjectionStoreState>,
      options: ProjectionOptions<string, string, string, string>,
    ): ProjectionValuePending<object> | undefined => {
      const {documentId, projectionHash} = getProjectionKey(options)
      return state.values[documentId]?.[projectionHash] ?? STABLE_PENDING_PROJECTION
    },
    onSubscribe: ({state}, options: ProjectionOptions<string, string, string, string>) => {
      const subscriptionId = randomId(16)
      const validProjection = validateProjection(options.projection)
      const {documentId, projectionHash} = getProjectionKey(options)

      state.set('addSubscription', (prev) => ({
        documentProjections: {
          ...prev.documentProjections,
          [documentId]: {
            ...prev.documentProjections[documentId],
            [projectionHash]: validProjection,
          },
        },
        subscriptions: {
          ...prev.subscriptions,
          [documentId]: {
            ...prev.subscriptions[documentId],
            [projectionHash]: {
              ...prev.subscriptions[documentId]?.[projectionHash],
              [subscriptionId]: true,
            },
          },
        },
      }))

      return () => {
        setCleanupTimeout(() => {
          state.set('removeSubscription', (prev): Partial<ProjectionStoreState> => {
            const documentSubscriptionsForHash = omitProperty(
              prev.subscriptions[documentId]?.[projectionHash],
              subscriptionId,
            )
            const hasSubscribersForProjection = !!Object.keys(documentSubscriptionsForHash).length

            const nextSubscriptions = {...prev.subscriptions}
            const nextDocumentProjections = {...prev.documentProjections}
            const nextValues = {...prev.values}

            // clean up the subscription and documentProjection if there are no subscribers
            if (!hasSubscribersForProjection) {
              delete nextSubscriptions[documentId]![projectionHash]
              delete nextDocumentProjections[documentId]![projectionHash]

              if (nextValues[documentId]) {
                nextValues[documentId] = releaseProjectionValue(
                  nextValues[documentId],
                  projectionHash,
                )
              }
            } else {
              if (nextSubscriptions[documentId]) {
                nextSubscriptions[documentId]![projectionHash] = documentSubscriptionsForHash
              }
            }

            const hasAnySubscribersForDocument = Object.values(
              nextSubscriptions[documentId] ?? {},
            ).some((subs) => Object.keys(subs).length > 0)

            if (!hasAnySubscribersForDocument) {
              delete nextSubscriptions[documentId]
              delete nextDocumentProjections[documentId]
              // Keep nextValues[documentId] as cache
            }

            return {
              subscriptions: nextSubscriptions,
              documentProjections: nextDocumentProjections,
              values: nextValues,
            }
          })
        }, PROJECTION_STATE_CLEAR_DELAY)
      }
    },
  }),
)
