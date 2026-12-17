import {type ClientPerspective} from '@sanity/client'

import {
  type DatasetHandle,
  type DocumentResource,
  isCanvasResource,
  isDatasetResource,
  isMediaLibraryResource,
  type ReleasePerspective,
} from '../config/sanityConfig'
import {isReleasePerspective} from '../releases/utils/isReleasePerspective'
import {type SanityInstance} from './createSanityInstance'
import {createStoreInstance, type StoreInstance} from './createStoreInstance'
import {type StoreState} from './createStoreState'
import {type StoreContext, type StoreDefinition} from './defineStore'

export interface BoundResourceKey {
  name: string
  resource: DocumentResource
}
export interface BoundPerspectiveKey extends BoundResourceKey {
  perspective: ClientPerspective | ReleasePerspective
}
/**
 * Defines a store action that operates on a specific state type
 */
export type StoreAction<TState, TParams extends unknown[], TReturn, TKey = unknown> = (
  context: StoreContext<TState, TKey>,
  ...params: TParams
) => TReturn

/**
 * Represents a store action that has been bound to a specific store instance
 */
export type BoundStoreAction<_TState, TParams extends unknown[], TReturn> = (
  instance: SanityInstance,
  ...params: TParams
) => TReturn

/**
 * Creates an action binder function that uses the provided key function
 * to determine how store instances are shared between Sanity instances
 *
 * @param keyFn - Function that generates a key from a Sanity config
 * @returns A function that binds store actions to Sanity instances
 *
 * @remarks
 * Action binders determine how store instances are shared across multiple
 * Sanity instances. The key function determines which instances share state.
 *
 * @example
 * ```ts
 * // Create a custom binder that uses a tenant ID for isolation
 * const bindActionByTenant = createActionBinder(config => config.tenantId || 'default')
 *
 * // Use the custom binder with a store definition
 * const getTenantUsers = bindActionByTenant(
 *   userStore,
 *   ({state}) => state.get().users
 * )
 * ```
 */
/* @__NO_SIDE_EFFECTS__ */
export function createActionBinder<
  TKey extends {name: string},
  TKeyParams extends unknown[] = unknown[],
>(keyFn: (instance: SanityInstance, ...params: TKeyParams) => TKey) {
  const instanceRegistry = new Map<string, Set<string>>()
  const storeRegistry = new Map<string, StoreInstance<unknown>>()

  /**
   * Binds a store action to a store definition
   *
   * @param storeDefinition - The store definition
   * @param action - The action to bind
   * @returns A function that executes the action with a Sanity instance
   */
  return function bindAction<TState, TParams extends TKeyParams, TReturn>(
    storeDefinition: StoreDefinition<TState, TKey>,
    action: StoreAction<TState, TParams, TReturn, TKey>,
  ): BoundStoreAction<TState, TParams, TReturn> {
    return function boundAction(instance: SanityInstance, ...params: TParams) {
      const key = keyFn(instance, ...params)
      const compositeKey = storeDefinition.name + (key.name ? `:${key.name}` : '')

      // Get or create instance set for this composite key
      let instances = instanceRegistry.get(compositeKey)
      if (!instances) {
        instances = new Set<string>()
        instanceRegistry.set(compositeKey, instances)
      }

      // Register instance for disposal tracking
      if (!instances.has(instance.instanceId)) {
        instances.add(instance.instanceId)
        instance.onDispose(() => {
          instances.delete(instance.instanceId)

          // Clean up when last instance is disposed
          if (instances.size === 0) {
            storeRegistry.get(compositeKey)?.dispose()
            storeRegistry.delete(compositeKey)
            instanceRegistry.delete(compositeKey)
          }
        })
      }

      // Get or create store instance
      let storeInstance = storeRegistry.get(compositeKey)
      if (!storeInstance) {
        storeInstance = createStoreInstance(instance, key, storeDefinition)
        storeRegistry.set(compositeKey, storeInstance)
      }

      // Execute action with store context
      return action(
        {
          instance,
          state: storeInstance.state as StoreState<TState>,
          key,
          upstream$: storeInstance.upstream$,
          upstreamError: storeInstance.upstreamError,
        },
        ...params,
      )
    }
  }
}

/**
 * Resolves a resource key from an explicit resource or the Sanity instance config.
 * @internal
 */
export const createResourceKey = (
  instance: SanityInstance,
  resource?: DocumentResource,
): BoundResourceKey => {
  let name: string | undefined
  let resourceForKey: DocumentResource | undefined
  // A per-call resource wins; otherwise use the instance's default resource.
  const effectiveResource = resource ?? instance.config.resource
  if (effectiveResource) {
    resourceForKey = effectiveResource
    if (isDatasetResource(effectiveResource)) {
      name = `${effectiveResource.projectId}.${effectiveResource.dataset}`
    } else if (isMediaLibraryResource(effectiveResource)) {
      name = `media-library:${effectiveResource.mediaLibraryId}`
    } else if (isCanvasResource(effectiveResource)) {
      name = `canvas:${effectiveResource.canvasId}`
    } else {
      throw new Error(`Received invalid resource: ${JSON.stringify(effectiveResource)}`)
    }
    return {name, resource: resourceForKey}
  }

  // `projectId`/`dataset` on the config are shorthand for a dataset resource.
  const {projectId, dataset} = instance.config
  if (!projectId || !dataset) {
    throw new Error('This API requires a project ID and dataset configured.')
  }
  return {name: `${projectId}.${dataset}`, resource: {projectId, dataset}}
}

// Bundlers can't tell a call's result is pure, so annotated wrappers let them drop unused actions.

/**
 * Binds an action to a store that's scoped to a specific document resource.
 **/
const resourceBinder = createActionBinder<
  BoundResourceKey,
  // `resource` is optional because it falls back to the instance config in
  // `createResourceKey` — see the note there on why that fallback still exists.
  [{resource?: DocumentResource}, ...unknown[]]
>((instance, {resource}) => {
  return createResourceKey(instance, resource)
})

export const bindActionByResource: typeof resourceBinder = /* @__NO_SIDE_EFFECTS__ */ (
  store,
  action,
) => resourceBinder(store, action)

/**
 * Binds an action to a store that's scoped to a specific document resource and perspective.
 *
 * @remarks
 * This creates actions that operate on state isolated to a specific document resource and perspective.
 * Different document resources and perspectives will have separate states.
 *
 * This is mostly useful for stores that do batch fetching operations, since the query store
 * can isolate single queries by perspective.
 *
 * @throws Error if resource or perspective is missing from the Sanity instance config
 *
 * @example
 * ```ts
 * // Define a store
 * const documentStore = defineStore<DocumentState>({
 *   name: 'Document',
 *   getInitialState: () => ({ documents: {} }),
 *   // ...
 * })
 *
 * // Create resource-and-perspective-specific actions
 * export const fetchDocuments = bindActionByResourceAndPerspective(
 *   documentStore,
 *   ({instance, state}, documentId) => {
 *     // This state is isolated to the specific document resource and perspective
 *     // ...fetch logic...
 *   }
 * )
 *
 * // Usage
 * fetchDocument(sanityInstance, 'doc123')
 * ```
 */
const perspectiveBinder = createActionBinder<BoundPerspectiveKey, [DatasetHandle, ...unknown[]]>(
  (instance, options): BoundPerspectiveKey => {
    const {resource, perspective} = options
    // Same trade-off as the resource fallback in `createResourceKey`: configured once on the
    // instance rather than passed to every call. Kept for the same reason.
    const utilizedPerspective = perspective ?? instance.config.perspective ?? 'drafts'
    let perspectiveKey: string
    if (isReleasePerspective(utilizedPerspective)) {
      perspectiveKey = utilizedPerspective.releaseName
    } else if (typeof utilizedPerspective === 'string') {
      perspectiveKey = utilizedPerspective
    } else {
      // "StackablePerspective", shouldn't be a common case, but just in case
      perspectiveKey = JSON.stringify(utilizedPerspective)
    }
    const sourceKey = createResourceKey(instance, resource)

    return {
      name: `${sourceKey.name}:${perspectiveKey}`,
      resource: sourceKey.resource,
      perspective: utilizedPerspective,
    }
  },
)

export const bindActionByResourceAndPerspective: typeof perspectiveBinder =
  /* @__NO_SIDE_EFFECTS__ */ (store, action) => perspectiveBinder(store, action)

/**
 * Binds an action to a global store that's shared across all Sanity instances
 *
 * @remarks
 * This creates actions that operate on state shared globally across all Sanity instances.
 * Use this for features like authentication where the state should be the same
 * regardless of which project or dataset is being used.
 *
 * @example
 * ```ts
 * // Define a store
 * const authStore = defineStore<AuthState>({
 *   name: 'Auth',
 *   getInitialState: () => ({
 *     user: null,
 *     isAuthenticated: false
 *   }),
 *   // ...
 * })
 *
 * // Create global actions
 * export const getCurrentUser = bindActionGlobally(
 *   authStore,
 *   ({state}) => state.get().user
 * )
 *
 * export const login = bindActionGlobally(
 *   authStore,
 *   ({state, instance}, credentials) => {
 *     // Login logic that affects global state
 *     // ...
 *   }
 * )
 *
 * // Usage with any instance
 * getCurrentUser(sanityInstance)
 * ```
 */
const globalBinder = createActionBinder((..._rest) => ({name: 'global'}))

export const bindActionGlobally: typeof globalBinder = /* @__NO_SIDE_EFFECTS__ */ (store, action) =>
  globalBinder(store, action)
