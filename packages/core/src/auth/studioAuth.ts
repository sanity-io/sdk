import {type Auth as ClientAuth} from '@sanity/client'
import {
  catchError,
  distinctUntilChanged,
  EMPTY,
  from,
  Observable,
  Subscription,
  switchMap,
  tap,
} from 'rxjs'

import {type AuthSource, type TokenSource} from '../config/sanityConfig'
import {type StoreContext} from '../store/defineStore'
import {resolveRequestTagPrefix} from '../utils/requestTagPrefix'
import {getAuthLogger} from './authLogger'
import {getStudioAuthSource} from './authMode'
import {AuthStateType} from './authStateType'
import {type AuthStoreState, type LoggedInAuthState} from './authStore'
import {type AuthStrategyOptions, type AuthStrategyResult} from './authStrategy'
import {refreshStampedToken} from './refreshStampedToken'
import {checkForCookieAuth, getStudioTokenFromLocalStorage} from './studioModeAuth'
import {subscribeToStateAndFetchCurrentUser} from './subscribeToStateAndFetchCurrentUser'
import {subscribeToStorageEventsAndSetToken} from './subscribeToStorageEventsAndSetToken'
import {createLoggedInAuthState, getDefaultStorage, NO_CREDENTIAL} from './utils'

/**
 * Resolves the initial auth state for Studio mode.
 *
 * When the Studio gives the SDK its credential (`config.studio.auth`
 * or `config.studio.auth.token`), the initial state is `LOGGING_IN`: the
 * credential arrives through the subscription set up in `initializeStudioAuth`.
 *
 * Fallback token discovery order (no Studio auth source):
 * 1. Provided token (`auth.token` in config)
 * 2. localStorage: `__studio_auth_token_${projectId}`
 * 3. Falls back to `LOGGED_OUT` (cookie auth is checked async in `initializeStudioAuth`)
 *
 * @internal
 */
export function getStudioInitialState(options: AuthStrategyOptions): AuthStrategyResult {
  const {authConfig, projectId, hasStudioAuthSource} = options
  const storageArea = authConfig.storageArea ?? getDefaultStorage()
  const studioStorageKey = `__studio_auth_token_${projectId ?? ''}`

  // When the Studio gives the credential, start in LOGGING_IN state.
  // The credential arrives via the subscription in initializeStudioAuth.
  if (hasStudioAuthSource) {
    return {
      authState: {type: AuthStateType.LOGGING_IN, isExchangingToken: false},
      storageKey: studioStorageKey,
      storageArea,
      authMethod: undefined,
      dashboardContext: {},
    }
  }

  // Fallback: discover token from config or localStorage
  const providedToken = authConfig.token

  // Check localStorage first — mirrors original authStore behavior where
  // the localStorage read always runs before the providedToken check.
  let authMethod: AuthStrategyResult['authMethod'] = undefined
  const token = getStudioTokenFromLocalStorage(storageArea, studioStorageKey)
  if (token) {
    authMethod = 'localstorage'
  }

  if (providedToken) {
    return {
      authState: createLoggedInAuthState(providedToken, null),
      storageKey: studioStorageKey,
      storageArea,
      authMethod,
      dashboardContext: {},
    }
  }

  if (token) {
    return {
      authState: createLoggedInAuthState(token, null),
      storageKey: studioStorageKey,
      storageArea,
      authMethod: 'localstorage',
      dashboardContext: {},
    }
  }

  // No token found — start logged out, cookie auth will be checked asynchronously
  return {
    authState: {type: AuthStateType.LOGGED_OUT, isDestroyingSession: false},
    storageKey: studioStorageKey,
    storageArea,
    authMethod: undefined,
    dashboardContext: {},
  }
}

/**
 * Initialize Studio auth subscriptions.
 *
 * When the Studio gives its credential in the client's shape (`studio.auth`),
 * follows it; when an older Studio gives a token source
 * (`studio.auth.token`), follows that. Either way the
 * Studio is the authority: no independent token refresh or cookie auth probing
 * is needed.
 *
 * Fallback path (no Studio auth source):
 * - Subscribe to state changes and fetch current user
 * - Subscribe to storage events for studio token key
 * - Check for cookie auth asynchronously if no token was found
 * - Start stamped token refresh
 *
 * @internal
 */
export function initializeStudioAuth(
  context: StoreContext<AuthStoreState>,
  tokenRefresherRunning: boolean,
): {dispose: () => void; tokenRefresherStarted: boolean} {
  const source = getStudioAuthSource(context.instance.config)

  // The Studio gives the credential in the client's shape
  if (source && 'auth' in source) {
    return initializeWithAuthSource(context, source.auth)
  }

  // Older Studios give a token source
  if (source) {
    return initializeWithTokenSource(context, source.token)
  }

  // Fallback path — discover token from localStorage/cookies
  return initializeWithFallback(context, tokenRefresherRunning)
}

/** A Studio source as an Observable. The Studio may use another copy of RxJS. */
function fromSource<T>(source: {
  subscribe(observer: {next: (value: T) => void}): {unsubscribe(): void}
}): Observable<T> {
  return new Observable<T>((subscriber) => source.subscribe(subscriber))
}

/**
 * The state a settled Studio credential leads to. The current user stays: the
 * `/users/me` fetch that a new credential starts replaces it when the user
 * changed, so a credential for another user shows the previous one until that
 * fetch succeeds. A Studio signs out before it signs in as someone else, so
 * this is rare. A credential that did not change leaves the state as it is.
 */
function applyStudioCredential(
  prev: AuthStoreState,
  credential: ClientAuth,
): AuthStoreState | Partial<AuthStoreState> {
  if (!credential) {
    return {
      options: {...prev.options, authMethod: undefined},
      authState: {type: AuthStateType.LOGGED_OUT, isDestroyingSession: false},
      // Retries compare with `NO_CREDENTIAL` itself to tell "no credential" from one that may work
      studioCredential: NO_CREDENTIAL,
    }
  }
  // A credential without a token (`{withCredentials: true}`) maps onto the
  // SDK's existing cookie auth method. Clients never see this mapping: they
  // get the Studio's credential as it is.
  const token = 'token' in credential ? credential.token : ''
  const authMethod = 'token' in credential ? undefined : 'cookie'
  const {authState} = prev
  const loggedIn = authState.type === AuthStateType.LOGGED_IN
  if (loggedIn && authState.token === token && prev.options.authMethod === authMethod) return prev
  return {
    options: {...prev.options, authMethod},
    authState: createLoggedInAuthState(token, loggedIn ? authState.currentUser : null),
  }
}

/** Whether two settled credentials are the same. */
function sameCredential(a: ClientAuth, b: ClientAuth): boolean {
  if (!a || !b) return a === b
  if ('token' in a) return 'token' in b && a.token === b.token
  return !('token' in b)
}

/**
 * Follow the Studio's credential, given in the shape `@sanity/client` takes
 * for its reactive `auth` option.
 *
 * Clients get each promise the Studio emits, so they see a renewal exactly when
 * the Studio does: requests made while it is pending wait for it. The auth
 * state follows the settled values, and a newer emission wins over a pending
 * one. A promise that rejects leaves the state as it is, and clients get the
 * credential the Studio last settled on instead.
 */
function initializeWithAuthSource(
  context: StoreContext<AuthStoreState>,
  authSource: AuthSource,
): {dispose: () => void; tokenRefresherStarted: boolean} {
  const {state, instance} = context
  const logger = getAuthLogger(instance)

  // What the Studio last settled on. The auth state can't tell: it is `ERROR`
  // when `/users/me` fails, while clients still send the Studio's credential.
  let settled: {credential: ClientAuth} | undefined
  const lastSettledCredential = () =>
    settled?.credential ? Promise.resolve(settled.credential) : NO_CREDENTIAL

  const onFailure = (error: unknown) => {
    if (settled) {
      // Retries compare with `NO_CREDENTIAL` itself to tell "no credential" from one that may work
      if (!settled.credential)
        state.set('studioCredentialFailed', {studioCredential: NO_CREDENTIAL})
      return
    }
    // Nothing settled yet: show the failure instead of logging in forever
    state.set('studioCredentialFailed', {
      authState: {type: AuthStateType.ERROR, error},
      studioCredential: NO_CREDENTIAL,
    })
  }

  const credentials$ = fromSource(authSource).pipe(
    // A Studio store may emit the promise it already gave. A new wrapper would make every client
    // stream reconnect for nothing.
    distinctUntilChanged(),
    tap((pending) => {
      // Types catch this, but a JavaScript caller can pass a token source here
      if (typeof pending?.then !== 'function') {
        throw new Error(
          '`studio.auth` emitted something other than a promise. Pass a token source as `{token}`.',
        )
      }
    }),
    tap((pending) =>
      state.set('studioCredential', {
        // Never hand clients a promise that rejects: `@sanity/client` ends every listener and
        // live-events stream on one.
        studioCredential: pending.catch(lastSettledCredential),
      }),
    ),
    switchMap((pending) =>
      from(pending).pipe(
        catchError((error) => {
          logger.warn('Studio credential failed, keeping the current one', {error})
          onFailure(error)
          return EMPTY
        }),
      ),
    ),
    tap((credential) => {
      const unchanged = settled !== undefined && sameCredential(settled.credential, credential)
      settled = {credential}
      // After `/users/me` failed, logging in again with the same credential would leave the
      // current user `null` for good: the user is only fetched again for a new credential
      if (unchanged && state.get().authState.type === AuthStateType.ERROR) return
      state.set('studioCredentialSettled', (prev) => applyStudioCredential(prev, credential))
    }),
    // The source breaks its contract by failing. The SDK keeps the last
    // credential it settled on, and says why it no longer follows the Studio.
    catchError((error) => {
      logger.error('Studio credential source failed, no longer following it', {error})
      onFailure(error)
      return EMPTY
    }),
  )

  const subscription = new Subscription()
  subscription.add(subscribeToStateAndFetchCurrentUser(context, {useProjectHostname: true}))
  subscription.add(credentials$.subscribe())

  return {
    dispose: () => subscription.unsubscribe(),
    // Studio handles token refresh — do not start the SDK's refresher
    tokenRefresherStarted: false,
  }
}

/**
 * Subscribe to a reactive token source from the Studio workspace.
 *
 * When the token source emits a non-null token, the SDK uses it directly.
 * When it emits `null`, the behavior depends on the `authenticated` flag
 * from the Studio's workspace config:
 *
 * - `authenticated: true` — the Studio has already verified the user is
 *   logged in (e.g. via cookie auth). The SDK treats the null token as
 *   cookie-based auth and stays in the LOGGED_IN state.
 *
 * - `authenticated` absent/false — the user is genuinely not authenticated;
 *   transition to LOGGED_OUT.
 *
 * No async cookie probing is needed here because this code path only runs
 * when a Studio provides SDKStudioContext, and the Studio's Workspace type
 * always includes `authenticated`. The async `checkForCookieAuth` fallback
 * remains in `initializeWithFallback` for the non-Studio path.
 */
function initializeWithTokenSource(
  context: StoreContext<AuthStoreState>,
  tokenSource: TokenSource,
): {dispose: () => void; tokenRefresherStarted: boolean} {
  const subscriptions: Subscription[] = []
  const studioAuthenticated = context.instance.config.studio?.authenticated === true

  // Subscribe to the current user fetcher — runs whenever auth state changes
  subscriptions.push(subscribeToStateAndFetchCurrentUser(context, {useProjectHostname: true}))

  // Subscribe to the Studio's token stream
  const tokenSub = tokenSource.subscribe({
    next: (token) => {
      const {state} = context
      if (token) {
        // Studio provided a real token — use it directly
        state.set('studioTokenSource', (prev) => ({
          options: {...prev.options, authMethod: undefined},
          authState: createLoggedInAuthState(token, null),
        }))
      } else if (studioAuthenticated) {
        // The Studio says the user is authenticated — null token means
        // cookie-based auth is in use. Stay logged in with cookie method.
        state.set('studioTokenSourceCookieAuth', (prev) => ({
          options: {...prev.options, authMethod: 'cookie'},
          authState:
            prev.authState.type === AuthStateType.LOGGED_IN
              ? prev.authState
              : createLoggedInAuthState('', null),
        }))
      } else {
        // No token and Studio doesn't confirm authentication — logged out
        state.set('studioTokenSourceLoggedOut', (prev) => ({
          options: {...prev.options, authMethod: undefined},
          authState: {type: AuthStateType.LOGGED_OUT, isDestroyingSession: false},
        }))
      }
    },
  })

  return {
    dispose: () => {
      tokenSub.unsubscribe()
      for (const subscription of subscriptions) {
        subscription.unsubscribe()
      }
    },
    // Studio handles token refresh — do not start the SDK's refresher
    tokenRefresherStarted: false,
  }
}

/**
 * Fallback initialization when no reactive token source is available.
 * Uses localStorage/cookie discovery (existing behavior).
 */
function initializeWithFallback(
  context: StoreContext<AuthStoreState>,
  tokenRefresherRunning: boolean,
): {dispose: () => void; tokenRefresherStarted: boolean} {
  const subscriptions: Subscription[] = []
  let startedRefresher = false

  subscriptions.push(subscribeToStateAndFetchCurrentUser(context, {useProjectHostname: true}))

  const storageArea = context.state.get().options?.storageArea
  if (storageArea) {
    subscriptions.push(subscribeToStorageEventsAndSetToken(context))
  }

  // If no token found during getInitialState, try cookie auth asynchronously
  try {
    const {instance, state} = context
    const token: string | null =
      state.get().authState?.type === AuthStateType.LOGGED_IN
        ? (state.get().authState as LoggedInAuthState).token
        : null

    if (!token) {
      const projectIdValue = instance.config.projectId
      const clientFactory = state.get().options.clientFactory
      const requestTagPrefix = resolveRequestTagPrefix(instance.config.requestTagPrefix, 'auth')
      checkForCookieAuth(projectIdValue, clientFactory, requestTagPrefix).then(
        (isCookieAuthEnabled) => {
          if (!isCookieAuthEnabled) return
          state.set('enableCookieAuth', (prev) => ({
            options: {...prev.options, authMethod: 'cookie'},
            authState:
              prev.authState.type === AuthStateType.LOGGED_IN
                ? prev.authState
                : createLoggedInAuthState('', null),
          }))
        },
      )
    }
  } catch {
    // best-effort cookie detection
  }

  if (!tokenRefresherRunning) {
    startedRefresher = true
    subscriptions.push(refreshStampedToken(context))
  }

  return {
    dispose: () => {
      for (const subscription of subscriptions) {
        subscription.unsubscribe()
      }
    },
    tokenRefresherStarted: startedRefresher,
  }
}
