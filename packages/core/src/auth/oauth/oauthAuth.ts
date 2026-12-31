import {ClientError} from '@sanity/client'
import {
  defer,
  distinctUntilChanged,
  EMPTY,
  exhaustMap,
  filter,
  fromEvent,
  ignoreElements,
  map,
  merge,
  pairwise,
  retry,
  share,
  type Subscription,
  switchMap,
  tap,
  timer,
} from 'rxjs'

import {type StoreContext} from '../../store/defineStore'
import {DEFAULT_BASE} from '../authConstants'
import {toAuthError} from '../authError'
import {AuthStateType} from '../authStateType'
import {type AuthStoreState} from '../authStore'
import {type AuthStrategyOptions, type AuthStrategyResult} from '../authStrategy'
import {subscribeToStateAndFetchCurrentUser} from '../subscribeToStateAndFetchCurrentUser'
import {
  createLoggedInAuthState,
  getClientErrorApiBody,
  getDefaultStorage,
  getStorageEvents,
} from '../utils'
import {deserializeTokens, hasUsableRefreshToken} from './oauthClient'
import {createOAuthRequestHandler, runOAuthTokenRefresh} from './oauthRefresh'
import {keepOAuthEvent, sessionAgeOf, unusableRefreshTokenReason} from './oauthTelemetry'
import {type OAuthTokens} from './types'

/** localStorage (or configured `storageArea`) key for persisted OAuth tokens. */
export const OAUTH_TOKENS_KEY = '__sanity_oauth_tokens'

/** sessionStorage key for the CSRF `state` value. */
export const OAUTH_STATE_KEY = '__sanity_oauth_state'

/**
 * Whether `href` is the registered redirect URI (origin + pathname; query and hash ignored).
 *
 * @internal
 */
export function isCallbackRoute(href: string, redirectUri: string): boolean {
  const current = new URL(href, DEFAULT_BASE)
  const redirect = new URL(redirectUri, DEFAULT_BASE)
  return current.origin === redirect.origin && current.pathname === redirect.pathname
}

/**
 * Reads the persisted tokens, discarding entries that can never lead to a
 * session: corrupt JSON, or an expired access token with no refresh token or
 * one that has timed out. Dropping them from storage stops them shadowing a
 * fresh login.
 */
function readPersistedTokens(
  storageArea: Storage | undefined,
): {tokens: OAuthTokens; expired: boolean} | null {
  const raw = storageArea?.getItem(OAUTH_TOKENS_KEY) ?? null
  const tokens = deserializeTokens(raw)
  const expired = tokens !== null && tokens.expiresAt.getTime() <= Date.now()
  if (tokens && (!expired || hasUsableRefreshToken(tokens))) return {tokens, expired}
  // The session ended while the app was closed, and nothing else sees it end
  if (tokens) {
    keepOAuthEvent(storageArea, {
      name: 'SDK OAuth Session Ended',
      data: {reason: unusableRefreshTokenReason(tokens), ...sessionAgeOf(tokens.signedInAt)},
    })
  }
  if (raw) storageArea?.removeItem(OAUTH_TOKENS_KEY)
  return null
}

/**
 * Resolves the initial auth state for OAuth mode.
 *
 * State discovery order:
 * 1. Callback URL with a `code` for a sign-in this tab started (its `state`
 *    matches the one in sessionStorage) → `LOGGING_IN`
 * 2. Persisted tokens in `__sanity_oauth_tokens` → `LOGGED_IN`, or
 *    `LOGGING_IN` when the access token has expired but a refresh token is
 *    available (`initializeOauthAuth` then refreshes). Corrupt or expired
 *    tokens without a usable refresh token are discarded.
 * 3. Callback URL (contains `code` or `error` and matches `redirectUri`)
 *    → `LOGGING_IN`
 * 4. Otherwise → `LOGGED_OUT`
 *
 * @internal
 */
export function getOauthInitialState(options: AuthStrategyOptions): AuthStrategyResult {
  const {authConfig, initialLocationHref} = options
  const storageKey = OAUTH_TOKENS_KEY
  const storageArea = authConfig.storageArea ?? getDefaultStorage()
  const redirectUri = authConfig.oauth?.redirectUri

  const {searchParams} = new URL(initialLocationHref, DEFAULT_BASE)
  const onCallbackRoute = !!redirectUri && isCallbackRoute(initialLocationHref, redirectUri)
  const loggingIn: AuthStrategyResult = {
    authState: {type: AuthStateType.LOGGING_IN, isExchangingToken: false},
    storageKey,
    storageArea,
    authMethod: undefined,
    dashboardContext: {},
  }

  // Starting a sign-in means the user wants a new session, so its code beats a
  // stored one, which may be a session Sanity has since rejected. A refused
  // sign-in (`error`) leaves the stored session in place.
  if (onCallbackRoute && searchParams.has('code')) {
    let pendingState: string | null = null
    try {
      pendingState = sessionStorage.getItem(OAUTH_STATE_KEY)
    } catch {
      // Where storage is blocked, even reading `sessionStorage` throws
    }
    const returnedState = searchParams.get('state')
    if (returnedState && returnedState === pendingState) return loggingIn
  }

  const persisted = readPersistedTokens(storageArea)
  if (persisted) {
    const {tokens, expired} = persisted
    return {
      // An expired token is not usable yet; `isExchangingToken` also makes
      // handleOAuthCallback stand down until the refresh has settled.
      authState: expired
        ? {type: AuthStateType.LOGGING_IN, isExchangingToken: true}
        : createLoggedInAuthState(tokens.accessToken, null),
      storageKey,
      storageArea,
      authMethod: 'localstorage',
      dashboardContext: {},
      oauthTokens: tokens,
    }
  }

  // Callback URL with code/error whose origin + pathname match our redirect
  // URI (query and hash are ignored). `state` alone is not a callback: the
  // server always sends `code` or `error`, and handleOAuthCallback would
  // otherwise leave the app stuck in LOGGING_IN.
  if (onCallbackRoute && (searchParams.has('code') || searchParams.has('error'))) {
    return loggingIn
  }

  // No tokens, not a callback
  return {
    authState: {type: AuthStateType.LOGGED_OUT, isDestroyingSession: false},
    storageKey,
    storageArea,
    authMethod: undefined,
    dashboardContext: {},
  }
}

/**
 * Subscribes to cross-tab `storage` events for the OAuth tokens key, syncing
 * this tab's auth state when tokens change in another tab.
 *
 * @internal
 */
export function subscribeToOAuthStorageEvents({state}: StoreContext<AuthStoreState>): Subscription {
  const {storageArea} = state.get().options

  const tokens$ = defer(getStorageEvents).pipe(
    filter((e) => e.storageArea === storageArea && e.key === OAUTH_TOKENS_KEY),
    map(() => deserializeTokens(storageArea?.getItem(OAUTH_TOKENS_KEY) ?? null)),
    distinctUntilChanged((a, b) => a?.accessToken === b?.accessToken),
  )

  return tokens$.subscribe((tokens) => {
    state.set('updateOAuthTokensFromStorageEvent', {
      authState: tokens
        ? createLoggedInAuthState(tokens.accessToken, null)
        : {type: AuthStateType.LOGGED_OUT, isDestroyingSession: false},
      oauthTokens: tokens ?? undefined,
    })
  })
}

/** How long before expiry to refresh, capped at half the token's lifetime. */
const REFRESH_LEAD_MS = 60_000
const MAX_RETRY_DELAY_MS = 60_000
/** `setTimeout` fires at once for longer delays, so a far-off expiry refreshes early instead. */
const MAX_TIMER_MS = 2 ** 31 - 1

/**
 * Refreshes the access token shortly before it expires, rescheduling whenever
 * the tokens change (a refresh, a login, or another tab's storage event).
 * Transient failures retry with backoff for as long as the session lasts, so a
 * refresh due while the network is down lands once it is back.
 *
 * A refresh that fell due while the machine slept starts as soon as the tab is
 * shown. A hidden tab refreshes once and then waits until it is shown, so a tab
 * left in the background lets the session reach the refresh token's timeout.
 *
 * @internal
 */
export function scheduleOAuthTokenRefresh(context: StoreContext<AuthStoreState>): Subscription {
  const tab = typeof document === 'undefined' ? undefined : document
  let refreshedWhileHidden = false
  const shown$ = tab
    ? fromEvent(tab, 'visibilitychange').pipe(
        filter(() => !tab.hidden),
        tap(() => {
          refreshedWhileHidden = false
        }),
        share(),
      )
    : EMPTY

  // One listener for as long as this runs: a token change re-adding it would put it behind
  // listeners added since, like the fetcher cache's, whose requests would then go out first
  return merge(
    shown$.pipe(ignoreElements()),
    context.state.observable.pipe(
      map((s) => s.oauthTokens),
      distinctUntilChanged(),
      switchMap((tokens) => {
        if (!tokens?.refreshToken) return EMPTY
        const halfLifetime = (tokens.expiresIn * 1000) / 2
        const lead = halfLifetime > 0 ? Math.min(REFRESH_LEAD_MS, halfLifetime) : REFRESH_LEAD_MS
        const refreshAt = tokens.expiresAt.getTime() - lead
        const scheduled$ = timer(Math.min(refreshAt - Date.now(), MAX_TIMER_MS)).pipe(
          filter(() => !tab?.hidden || !refreshedWhileHidden),
          tap(() => {
            if (tab?.hidden) refreshedWhileHidden = true
          }),
        )
        // Timers don't run while the machine sleeps, so the scheduled refresh can still be
        // pending when the tab is shown with the token already expired
        const overdueWhenShown$ = shown$.pipe(filter(() => Date.now() >= refreshAt))
        return merge(
          scheduled$.pipe(map(() => 'scheduled' as const)),
          overdueWhenShown$.pipe(map(() => 'tab-visible' as const)),
        ).pipe(
          exhaustMap((trigger) =>
            // An unrecoverable failure logs out, which clears the tokens and
            // cancels these retries through the `switchMap` above.
            defer(() => runOAuthTokenRefresh(context, trigger)).pipe(
              retry({
                delay: (_, attempt) => timer(Math.min(1000 * 2 ** attempt, MAX_RETRY_DELAY_MS)),
              }),
            ),
          ),
        )
      }),
    ),
  ).subscribe()
}

const REJECTED_SESSION_REASONS = {
  'SIO-401-AEX': 'session-expired',
  'SIO-401-ANF': 'session-not-found',
} as const

/**
 * Reports a session the API rejected as expired or not found, which a renewal didn't fix or wasn't
 * tried for: the current-user fetch then moves a signed-in user to `ERROR`.
 */
function reportRejectedSessions({state}: StoreContext<AuthStoreState>): Subscription {
  return state.observable
    .pipe(
      map((s) => s.authState),
      pairwise(),
      map(([previous, next]) =>
        previous.type === AuthStateType.LOGGED_IN &&
        next.type === AuthStateType.ERROR &&
        next.error instanceof ClientError
          ? getClientErrorApiBody(next.error)?.errorCode
          : undefined,
      ),
      filter((code) => code === 'SIO-401-AEX' || code === 'SIO-401-ANF'),
      tap((code) =>
        keepOAuthEvent(state.get().options.storageArea, {
          name: 'SDK OAuth Session Ended',
          data: {
            reason: REJECTED_SESSION_REASONS[code],
            ...sessionAgeOf(state.get().oauthTokens?.signedInAt),
          },
        }),
      ),
    )
    .subscribe()
}

/**
 * Initialize OAuth auth subscriptions:
 * - Refresh persisted tokens that expired while the app was closed
 * - Subscribe to state changes and fetch current user
 * - Subscribe to cross-tab storage events for the OAuth tokens key
 *
 * OAuth tokens are refreshed via the `refresh_token` grant (see
 * `refreshOAuthTokens`), so the stamped-token refresher is not started here.
 *
 * @internal
 */
export function initializeOauthAuth(context: StoreContext<AuthStoreState>): {
  dispose: () => void
  tokenRefresherStarted: boolean
} {
  const subscriptions: Subscription[] = []

  const {authState, oauthTokens, options} = context.state.get()
  if (authState.type === AuthStateType.LOGGING_IN && oauthTokens) {
    // getOauthInitialState handed us expired tokens with a refresh token.
    // Unrecoverable failures already end in LOGGED_OUT; a transient one is
    // surfaced rather than leaving the app stuck in LOGGING_IN.
    runOAuthTokenRefresh(context, 'expired').catch((error) => {
      const current = context.state.get()
      if (current.authState.type === AuthStateType.LOGGED_OUT) return
      // Another tab signed in meanwhile: the refresh failed for tokens that are no longer in use
      if (current.oauthTokens && current.oauthTokens.refreshToken !== oauthTokens.refreshToken) {
        return
      }
      context.state.set('oauthStartupRefreshError', {
        authState: {type: AuthStateType.ERROR, error: toAuthError(error)},
      })
    })
  }

  subscriptions.push(scheduleOAuthTokenRefresh(context))
  subscriptions.push(reportRejectedSessions(context))
  subscriptions.push(
    subscribeToStateAndFetchCurrentUser(context, {
      useProjectHostname: false,
      requestHandler: createOAuthRequestHandler(context),
    }),
  )

  const storageArea = options?.storageArea
  if (storageArea) {
    subscriptions.push(subscribeToOAuthStorageEvents(context))
  }

  return {
    dispose: () => {
      for (const subscription of subscriptions) {
        subscription.unsubscribe()
      }
    },
    tokenRefresherStarted: false,
  }
}
