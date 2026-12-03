import {filter, firstValueFrom} from 'rxjs'

import {bindActionByResourceAndPerspective} from '../store/createActionBinder'
import {type SanityInstance} from '../store/createSanityInstance'
import {type StoreState} from '../store/createStoreState'
import {type ResolveProjectionResult} from '../typegen/resolve'
import {getProjectionState} from './getProjectionState'
import {projectionStore} from './projectionStore'
import {
  type ProjectionOptions,
  type ProjectionStoreState,
  type ProjectionValuePending,
} from './types'
import {getProjectionKey, isProjectionSettled} from './util'

type PendingResolves = Map<string, Promise<ProjectionValuePending<Record<string, unknown>>>>

// In-flight promises per store. A suspended component calls `resolveProjection` on every render
// attempt; sharing the promise keeps that to one store subscription per projection.
const pendingResolves = new WeakMap<StoreState<ProjectionStoreState>, PendingResolves>()

/**
 * Resolves once the projection has data, or with `data: null` once the store has fetched
 * and found no document for it (it doesn't exist or isn't readable).
 *
 * @beta
 */
export function resolveProjection<
  TProjection extends string = string,
  TDocumentType extends string = string,
  TDataset extends string = string,
  TProjectId extends string = string,
>(
  instance: SanityInstance,
  options: ProjectionOptions<TProjection, TDocumentType, TDataset, TProjectId>,
): Promise<
  ProjectionValuePending<
    ResolveProjectionResult<TProjection, TDocumentType, `${TProjectId}.${TDataset}`>
  >
>

/** @beta */
export function resolveProjection<TData extends object>(
  instance: SanityInstance,
  options: ProjectionOptions,
): Promise<ProjectionValuePending<TData>>

/** @beta */
export function resolveProjection(
  ...args: Parameters<typeof _resolveProjection>
): ReturnType<typeof _resolveProjection> {
  return _resolveProjection(...args)
}

/**
 * @beta
 */
const _resolveProjection = bindActionByResourceAndPerspective(
  projectionStore,
  (
    {instance, state}: {instance: SanityInstance; state: StoreState<ProjectionStoreState>},
    options: ProjectionOptions,
  ): Promise<ProjectionValuePending<Record<string, unknown>>> => {
    let pending = pendingResolves.get(state)
    if (!pending) {
      pending = new Map()
      pendingResolves.set(state, pending)
    }
    const {documentId, projectionHash} = getProjectionKey(options)
    const key = `${documentId}:${projectionHash}`
    const existing = pending.get(key)
    if (existing) return existing

    const promise = firstValueFrom(
      getProjectionState<Record<string, unknown>>(instance, options).observable.pipe(
        filter(
          (value): value is ProjectionValuePending<Record<string, unknown>> =>
            !!value && isProjectionSettled(value),
        ),
      ),
    ).finally(() => pending.delete(key))
    pending.set(key, promise)
    return promise
  },
)
