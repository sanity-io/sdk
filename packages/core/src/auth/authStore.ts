import {
  type Auth as ClientAuth,
  type ClientConfig,
  createClient,
  type SanityClient,
} from '@sanity/client'
import {type CurrentUser} from '@sanity/types'
import {createSelector} from 'reselect'
import {filter} from 'rxjs'

import {type AuthConfig, type AuthProvider} from '../config/authConfig'
import {bindActionGlobally} from '../store/createActionBinder'
import {createStateSourceAction} from '../store/createStateSourceAction'
import {defineStore} from '../store/defineStore'
import {getStagingApiHost} from '../utils/getStagingApiHost'
import {getAuthLogger} from './authLogger'
import {resolveAuthMode} from './authMode'
import {AuthStateType} from './authStateType'
import {type AuthStrategyOptions} from './authStrategy'
import {getDashboardInitialState, initializeDashboardAuth} from './dashboardAuth'
import {getOauthInitialState, initializeOauthAuth} from './oauth/oauthAuth'
import {createOAuthRequestHandler} from './oauth/oauthRefresh'
import {type OAuthTokens} from './oauth/types'
import {getStandaloneInitialState, initializeStandaloneAuth} from './standaloneAuth'
import {getStudioInitialState, initializeStudioAuth} from './studioAuth'
import {
  createLoggedInAuthState,
  getCleanedUrl,
  getDefaultLocation,
  SESSION_ENDED_CREDENTIAL,
  toCredential,
} from './utils'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/**
 * Represents the various states the authentication can be in.
 *
 * @public
 */
export type AuthState = LoggedInAuthState | LoggedOutAuthState | LoggingInAuthState | ErrorAuthState

/**
 * Logged-in state from the auth state.
 * @public
 */
export type LoggedInAuthState = {
  type: AuthStateType.LOGGED_IN
  token: string
  currentUser: CurrentUser | null
  lastTokenRefresh?: number
}

/**
 * Logged-out state from the auth state.
 * @public
 */
export type LoggedOutAuthState = {type: AuthStateType.LOGGED_OUT; isDestroyingSession: boolean}

/**
 * Logging-in state from the auth state.
 * @public
 */
export type LoggingInAuthState = {type: AuthStateType.LOGGING_IN; isExchangingToken: boolean}

// The next major wraps every error here in `AuthError` and types `error` as `AuthError`.
// Only OAuth sign-in failures are wrapped until then, because the Dashboard token refresh
// and existing apps read the status code straight off the raw `ClientError`.
/**
 * Error state from the auth state.
 * @public
 */
export type ErrorAuthState = {type: AuthStateType.ERROR; error: unknown}

/**
 * Represents the various states the authentication can be in.
 *
 * @public
 */
export interface DashboardContext {
  mode?: string
  env?: string
  orgId?: string
}

/**
 * The method of authentication used.
 * @internal
 */
export type AuthMethodOptions = 'localstorage' | 'cookie' | undefined

let tokenRefresherRunning = false

/**
 * @public
 */
export interface AuthStoreState {
  authState: AuthState
  providers?: AuthProvider[]
  options: {
    initialLocationHref: string
    clientFactory: (config: ClientConfig) => SanityClient
    customProviders: AuthConfig['providers']
    storageKey: string
    storageArea: Storage | undefined
    apiHost: string | undefined
    loginUrl: string
    callbackUrl: string | undefined
    providedToken: string | undefined
    authMethod: AuthMethodOptions
    oauth: AuthConfig['oauth']
  }
  dashboardContext?: DashboardContext
  /** @beta */
  oauthTokens?: OAuthTokens
  /**
   * Set while a token refresh is in flight; resolves to the credential once it
   * settles, so clients hold requests instead of sending the outgoing token.
   */
  pendingCredential?: Promise<ClientAuth>
  /**
   * The last OAuth sign-out's revoke requests, settled whatever their outcome, so the next
   * sign-in can wait for them before leaving the page.
   */
  pendingRevoke?: Promise<void>
  /** Set once the auth state has been logged in, so a later state without a token is a session that ended */
  wasLoggedIn?: boolean
}

// ---------------------------------------------------------------------------
// Store definition — thin orchestrator
// ---------------------------------------------------------------------------

export const authStore = defineStore<AuthStoreState>({
  name: 'Auth',

  getInitialState(instance) {
    const logger = getAuthLogger(instance)

    logger.debug('Initializing auth store', {
      hasProvidedToken: !!instance.config.auth?.token,
      hasCustomProviders: !!(
        instance.config.auth?.providers && instance.config.auth.providers.length > 0
      ),
    })

    const {
      apiHost: configApiHost,
      callbackUrl,
      providers: customProviders,
      token: providedToken,
      clientFactory = createClient,
      initialLocationHref = getDefaultLocation(),
    } = instance.config.auth ?? {}

    const apiHost = configApiHost ?? getStagingApiHost()
    const authConfig = instance.config.auth ?? {}

    // Build login URL (used by standalone mode, but always computed for the
    // public `getLoginUrlState` accessor)
    let loginDomain = 'https://www.sanity.io'
    try {
      if (apiHost && new URL(apiHost).hostname.endsWith('.sanity.work')) {
        loginDomain = 'https://www.sanity.work'
      }
    } catch {
      /* empty */
    }
    const loginUrl = new URL('/login', loginDomain)
    loginUrl.searchParams.set('origin', getCleanedUrl(initialLocationHref))
    loginUrl.searchParams.set('type', 'stampedToken') // Token must be stamped to have an sid passed back
    loginUrl.searchParams.set('withSid', 'true')

    // Resolve auth mode and delegate to the appropriate strategy
    const mode = resolveAuthMode(instance.config, initialLocationHref)

    const strategyOptions: AuthStrategyOptions = {
      authConfig,
      projectId: instance.config.projectId,
      initialLocationHref,
      clientFactory,
      tokenSource: instance.config.studio?.auth?.token,
    }

    let result
    switch (mode) {
      case 'studio':
        result = getStudioInitialState(strategyOptions)
        break
      case 'oauth':
        result = getOauthInitialState(strategyOptions)
        break
      case 'dashboard':
        result = getDashboardInitialState(strategyOptions)
        break
      case 'standalone':
        result = getStandaloneInitialState(strategyOptions)
        break
    }

    logger.debug('Auth state initialized', {
      authStateType: result.authState.type,
      mode,
      authMethod: result.authMethod,
    })

    return {
      authState: result.authState,
      wasLoggedIn: result.authState.type === AuthStateType.LOGGED_IN,
      dashboardContext: result.dashboardContext,
      oauthTokens: result.oauthTokens,
      options: {
        apiHost,
        loginUrl: loginUrl.toString(),
        callbackUrl,
        customProviders,
        providedToken,
        clientFactory,
        initialLocationHref,
        storageKey: result.storageKey,
        storageArea: result.storageArea,
        authMethod: result.authMethod,
        // Only expose oauth options when the oauth strategy is actually in use,
        // so mode-gated actions (logout, handleAuthCallback) stay consistent
        // with the resolved mode (e.g. `studio` takes precedence over `oauth`).
        oauth: mode === 'oauth' ? authConfig.oauth : undefined,
      },
    }
  },

  initialize(context) {
    const logger = getAuthLogger(context.instance)

    const initialLocationHref =
      context.state.get().options?.initialLocationHref ?? getDefaultLocation()
    const mode = resolveAuthMode(context.instance.config, initialLocationHref)

    logger.debug('Setting up auth subscriptions', {mode})

    let initResult
    switch (mode) {
      case 'studio':
        initResult = initializeStudioAuth(context, tokenRefresherRunning)
        break
      case 'oauth':
        initResult = initializeOauthAuth(context)
        break
      case 'dashboard':
        initResult = initializeDashboardAuth(context, tokenRefresherRunning)
        break
      case 'standalone':
        initResult = initializeStandaloneAuth(context, tokenRefresherRunning)
        break
    }

    if (initResult.tokenRefresherStarted) {
      tokenRefresherRunning = true
    }

    const wasLoggedInSubscription = context.state.observable
      .pipe(filter((s) => s.authState.type === AuthStateType.LOGGED_IN && !s.wasLoggedIn))
      .subscribe(() => context.state.set('setWasLoggedIn', {wasLoggedIn: true}))

    return () => {
      logger.debug('Cleaning up auth subscriptions')
      wasLoggedInSubscription.unsubscribe()
      initResult.dispose()
    }
  },
})

// ---------------------------------------------------------------------------
// Public bound actions
// ---------------------------------------------------------------------------

/**
 * @public
 */
export const getCurrentUserState = bindActionGlobally(
  authStore,
  createStateSourceAction(({state: {authState}}) =>
    authState.type === AuthStateType.LOGGED_IN ? authState.currentUser : null,
  ),
)

/**
 * @public
 */
export const getTokenState = bindActionGlobally(
  authStore,
  createStateSourceAction(({state: {authState}}) =>
    authState.type === AuthStateType.LOGGED_IN ? authState.token : null,
  ),
)

const selectToken = (s: AuthStoreState) =>
  s.authState.type === AuthStateType.LOGGED_IN ? s.authState.token : null

const selectSessionEnded = (s: AuthStoreState) =>
  Boolean(s.wasLoggedIn) && s.authState.type !== AuthStateType.LOGGED_IN

// Keyed on primitives so a `currentUser` fetch, which replaces `authState`,
// does not emit a new credential and make clients reconnect their streams.
const selectClientAuth = createSelector(
  [
    selectToken,
    (s: AuthStoreState) => s.options.authMethod,
    (s: AuthStoreState) => s.pendingCredential,
    selectSessionEnded,
  ],
  (token, authMethod, pending, sessionEnded) => {
    if (pending) {
      return pending
    }

    // Cookies still go with a request after the session ends, so the API answers it with a 401
    if (sessionEnded && authMethod !== 'cookie') {
      return SESSION_ENDED_CREDENTIAL
    }

    return Promise.resolve(toCredential(token, authMethod))
  },
)

/**
 * A promise of the current credential, re-emitted when it changes or a
 * refresh starts. Clients in OAuth apps take it as their `auth` option, and
 * reads and writes retry when it changes. Once a session ends it is
 * {@link SESSION_ENDED_CREDENTIAL} until the next sign-in.
 *
 * @internal
 */
export const getClientAuthState = bindActionGlobally(
  authStore,
  createStateSourceAction(({state}) => selectClientAuth(state)),
)

/**
 * The request handler OAuth clients send their requests through, which refreshes a rejected token.
 *
 * @internal
 */
export const getOAuthRequestHandler = bindActionGlobally(authStore, createOAuthRequestHandler)

/**
 * @internal
 */
export const getAuthMethodState = bindActionGlobally(
  authStore,
  createStateSourceAction(({state: {options}}) => options.authMethod),
)

/**
 * @public
 */
export const getLoginUrlState = bindActionGlobally(
  authStore,
  createStateSourceAction(({state: {options}}) => options.loginUrl),
)

/**
 * @public
 */
export const getAuthState = bindActionGlobally(
  authStore,
  createStateSourceAction(({state: {authState}}) => authState),
)

/**
 * Returns a state source indicating if the SDK is running within a dashboard context.
 * @public
 */
export const getIsInDashboardState = bindActionGlobally(
  authStore,
  createStateSourceAction(
    ({state: {dashboardContext}}) =>
      // Check if dashboardContext exists and is not empty
      !!dashboardContext && Object.keys(dashboardContext).length > 0,
  ),
)

/**
 * Action to explicitly set the authentication token.
 * Used internally by the Comlink token refresh.
 * @internal
 */
export const setAuthToken = bindActionGlobally(
  authStore,
  ({state, instance}, token: string | null) => {
    const logger = getAuthLogger(instance)

    const currentAuthState = state.get().authState
    if (token) {
      // Update state only if the new token is different or currently logged out
      if (currentAuthState.type !== AuthStateType.LOGGED_IN || currentAuthState.token !== token) {
        logger.info('Setting auth token')
        const currentUser =
          currentAuthState.type === AuthStateType.LOGGED_IN ? currentAuthState.currentUser : null
        const preservedLastTokenRefresh =
          currentAuthState.type === AuthStateType.LOGGED_IN
            ? currentAuthState.lastTokenRefresh
            : undefined
        state.set('setToken', {
          authState: createLoggedInAuthState(token, currentUser, preservedLastTokenRefresh),
        })
      }
    } else {
      // Handle setting token to null (logging out)
      if (currentAuthState.type !== AuthStateType.LOGGED_OUT) {
        logger.info('Clearing auth token')
        state.set('setToken', {
          authState: {type: AuthStateType.LOGGED_OUT, isDestroyingSession: false},
        })
      }
    }
  },
)
