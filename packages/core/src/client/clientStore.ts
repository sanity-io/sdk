import {
  type Auth as ClientAuth,
  type ClientConfig,
  createClient,
  type RequestHandler,
  type SanityClient,
} from '@sanity/client'
import {type Observable} from 'rxjs'

import {getStudioAuthSource, isStudioConfig} from '../auth/authMode'
import {
  getAuthMethodState,
  getClientAuthState,
  getOAuthRequestHandler,
  getTokenState,
} from '../auth/authStore'
import {
  type DocumentResource,
  isCanvasResource,
  isDatasetResource,
  isMediaLibraryResource,
} from '../config/sanityConfig'
import {bindActionGlobally} from '../store/createActionBinder'
import {type SanityInstance} from '../store/createSanityInstance'
import {createStateSourceAction} from '../store/createStateSourceAction'
import {defineStore, type StoreContext} from '../store/defineStore'
import {getStagingApiHost} from '../utils/getStagingApiHost'
import {pickProperties} from '../utils/object'
import {resolveRequestTagPrefix} from '../utils/requestTagPrefix'

const DEFAULT_API_VERSION = '2024-11-12'

type AllowedClientConfigKey =
  | 'useCdn'
  | 'token'
  | 'perspective'
  | 'apiHost'
  | 'proxy'
  | 'withCredentials'
  | 'timeout'
  | 'maxRetries'
  | 'dataset'
  | 'projectId'
  | 'requestTagPrefix'
  | 'useProjectHostname'
  | 'collaboration'

const allowedKeys = Object.keys({
  apiHost: null,
  useCdn: null,
  token: null,
  perspective: null,
  proxy: null,
  withCredentials: null,
  timeout: null,
  maxRetries: null,
  dataset: null,
  projectId: null,
  scope: null,
  apiVersion: null,
  requestTagPrefix: null,
  useProjectHostname: null,
  resource: null,
  collaboration: null,
} satisfies Record<keyof ClientOptions, null>) as (keyof ClientOptions)[]

const DEFAULT_CLIENT_CONFIG: ClientConfig = {
  apiVersion: DEFAULT_API_VERSION,
  useCdn: false,
  ignoreBrowserTokenWarning: true,
  allowReconfigure: false,
}

/**
 * States tracked by the client store
 * @public
 */
export interface ClientStoreState {
  token: string | null
  clients: {[TKey in string]?: SanityClient}
  authMethod?: 'localstorage' | 'cookie'
  /**
   * Credential stream shared by every client in an OAuth app or in a Studio
   * that passes an `AuthSource`, which have no `token` here.
   */
  auth?: Observable<Promise<ClientAuth>>
  /**
   * Refreshes the token of an OAuth app's client when the API rejects it.
   * @internal
   */
  requestHandler?: RequestHandler
}

/**
 * Options used when retrieving a client instance from the client store.
 *
 * This interface extends the base {@link ClientConfig} and adds:
 *
 * - **apiVersion:** A required string indicating the API version for the client.
 * - **scope:** An optional flag to choose between the project-specific client
 *   ('project') and the global client ('global'). When set to `'global'`, the
 *   global client is used.
 *
 * These options are utilized by `getClient` and `getClientState` to configure and
 * return appropriate client instances that automatically handle authentication
 * updates and configuration changes.
 *
 * @public
 */
export interface ClientOptions extends Pick<ClientConfig, AllowedClientConfigKey> {
  /**
   * An optional flag to choose between the default client (typically project-level)
   * and the global client ('global'). When set to `'global'`, the global client
   * is used.
   */
  scope?: 'default' | 'global'
  /**
   * A required string indicating the API version for the client.
   */
  apiVersion: string

  /**
   * @internal
   * The SDK resource to use for the client -- this will get transformed into a ClientConfig resource.
   */
  resource?: DocumentResource
}

/** Whether a Studio passes an `AuthSource`, rather than a token source or nothing. */
function studioPassesAuthSource(config: SanityInstance['config']): boolean {
  const source = getStudioAuthSource(config)
  return source !== undefined && 'auth' in source
}

const clientStore = defineStore<ClientStoreState>({
  name: 'clientStore',

  // OAuth refreshes its token before it expires, and a Studio that passes an
  // `AuthSource` renews its credential, so those clients follow it through `auth`
  // instead of being rebuilt on every change. Studio config wins over
  // `auth.oauth`, as in `resolveAuthMode`. A Studio that passes a token source,
  // or nothing, keeps the token on the client, as before `AuthSource` existed.
  getInitialState: (instance) =>
    (instance.config.auth?.oauth && !isStudioConfig(instance.config)) ||
    studioPassesAuthSource(instance.config)
      ? {
          clients: {},
          token: null,
          auth: getClientAuthState(instance).observable,
          // In studio mode the Studio renews its credential and retries its own requests.
          ...(isStudioConfig(instance.config)
            ? {}
            : {requestHandler: getOAuthRequestHandler(instance)}),
        }
      : {clients: {}, token: getTokenState(instance).getCurrent()},

  initialize(context) {
    const subscription = context.state.get().auth ? undefined : listenToToken(context)
    const authMethodSubscription = listenToAuthMethod(context)
    return () => {
      subscription?.unsubscribe()
      authMethodSubscription.unsubscribe()
    }
  },
})

/**
 * Updates the client store state when a token is received.
 * @internal
 */
const listenToToken = ({instance, state}: StoreContext<ClientStoreState>) => {
  return getTokenState(instance).observable.subscribe((token) => {
    state.set('setTokenAndResetClients', {token, clients: {}})
  })
}

const listenToAuthMethod = ({instance, state}: StoreContext<ClientStoreState>) => {
  return getAuthMethodState(instance).observable.subscribe((authMethod) => {
    state.set('setAuthMethod', {authMethod})
  })
}

type ClientInstanceCacheKeyInput = ClientConfig &
  Partial<Pick<ClientOptions, 'scope'>> & {
    apiVersion: string
  }

const getClientConfigKey = (options: ClientInstanceCacheKeyInput) =>
  JSON.stringify(pickProperties(options, allowedKeys))

// Reads the auth store, not `state.token`: a retry woken by a token change can
// get here before `listenToToken` has updated the copy.
function getStaticToken(instance: SanityInstance, {authMethod, auth}: ClientStoreState) {
  if (authMethod === 'cookie' || auth) return undefined
  return getTokenState(instance).getCurrent() ?? undefined
}

/**
 * Retrieves a Sanity client instance configured with the provided options.
 *
 * This function returns a client instance configured for the project or as a
 * global client based on the options provided. It ensures efficient reuse of
 * client instances by returning the same instance for the same options.
 * For automatic handling of authentication token updates, consider using
 * `getClientState`.
 *
 * @public
 */
export const getClient = bindActionGlobally(
  clientStore,
  ({state, instance}, options: ClientOptions) => {
    if (!options || typeof options !== 'object') {
      throw new Error(
        'getClient() requires a configuration object with at least an "apiVersion" property. ' +
          'Example: getClient(instance, { apiVersion: "2024-11-12" })',
      )
    }

    // Check for disallowed keys
    const providedKeys = Object.keys(options) as (keyof ClientOptions)[]
    const disallowedKeys = providedKeys.filter((key) => !allowedKeys.includes(key))

    if (disallowedKeys.length > 0) {
      const listFormatter = new Intl.ListFormat('en', {style: 'long', type: 'conjunction'})
      throw new Error(
        `The client options provided contains unsupported properties: ${listFormatter.format(disallowedKeys)}. ` +
          `Allowed keys are: ${listFormatter.format(allowedKeys)}.`,
      )
    }

    const {clients, authMethod, auth, requestHandler} = state.get()
    let projectId = options.projectId ?? instance.config.projectId
    let dataset = options.dataset ?? instance.config.dataset

    let resource: ClientConfig['resource'] | undefined

    if (options.resource) {
      if (isMediaLibraryResource(options.resource)) {
        resource = {type: 'media-library', id: options.resource.mediaLibraryId}
      } else if (isCanvasResource(options.resource)) {
        resource = {type: 'canvas', id: options.resource.canvasId}
      } else if (isDatasetResource(options.resource)) {
        // use project-based routes for datasets to avoid existing CORS and Studio auth cookie issues
        projectId = options.resource.projectId
        dataset = options.resource.dataset
      }
    }

    const apiHost = options.apiHost ?? instance.config.auth?.apiHost ?? getStagingApiHost()

    const effectiveOptions: ClientConfig & {apiVersion: string} = {
      ...DEFAULT_CLIENT_CONFIG,
      useProjectHostname: instance.config.useProjectHostname !== false,
      ...((options.scope === 'global' || !projectId || resource) && {useProjectHostname: false}),
      token: getStaticToken(instance, state.get()),
      auth,
      requestHandler,
      ...options,
      requestTagPrefix:
        options.requestTagPrefix ?? resolveRequestTagPrefix(instance.config.requestTagPrefix),
      ...(projectId && {projectId}),
      ...(dataset && {dataset}),
      ...(resource ? {resource} : {resource: undefined}),
      ...(apiHost && {apiHost}),
    }

    // When a resource is provided, don't use projectId/dataset - the client should be "projectless"
    // The client code itself will ignore the non-resource config, so we do this to prevent confusing the user.
    // (ref: https://github.com/sanity-io/client/blob/5c23f81f5ab93a53f5b22b39845c867988508d84/src/data/dataMethods.ts#L691)
    if (resource) {
      delete effectiveOptions.projectId
      delete effectiveOptions.dataset
    }

    if (!effectiveOptions.token) {
      delete effectiveOptions.token
      if (auth) {
        // the client rejects `withCredentials` alongside `auth`, which carries
        // every kind of credential itself
        delete effectiveOptions.withCredentials
        // A Studio's credential can be a cookie, which never reaches the CDN.
        // The client turns the CDN off for `withCredentials`, but can't tell
        // what `auth` will carry, so the SDK does.
        if (isStudioConfig(instance.config)) effectiveOptions.useCdn = false
      } else if (authMethod === 'cookie') {
        effectiveOptions.withCredentials = true
      }
    } else {
      // a caller's own token stays static; the client rejects it alongside `auth`
      delete effectiveOptions.auth
      delete effectiveOptions.requestHandler
      delete effectiveOptions.withCredentials
    }

    const key = getClientConfigKey(effectiveOptions)

    if (clients[key]) return clients[key]

    const client = createClient(effectiveOptions)
    state.set('addClient', (prev) => ({clients: {...prev.clients, [key]: client}}))

    return client
  },
)

/**
 * Returns a state source for the Sanity client instance.
 *
 * This function provides a subscribable state source that emits updated client
 * instances whenever relevant configurations change (such as authentication tokens).
 * In an OAuth app, or in a Studio that passes an `AuthSource`, the client follows credential
 * changes itself, so none is emitted for them.
 * Use this when you need to react to client configuration changes in your application.
 *
 * @public
 */
export const getClientState = bindActionGlobally(
  clientStore,
  createStateSourceAction(({instance}, options: ClientOptions) => getClient(instance, options)),
)
