import {createSelector} from 'reselect'

import {bindActionGlobally} from '../../store/createActionBinder'
import {createStateSourceAction} from '../../store/createStateSourceAction'
import {type Logger} from '../../utils/logger'
import {resolveRequestTagPrefix} from '../../utils/requestTagPrefix'
import {DEFAULT_BASE} from '../authConstants'
import {AuthError, toAuthError} from '../authError'
import {getAuthLogger} from '../authLogger'
import {AuthStateType} from '../authStateType'
import {authStore, type AuthStoreState} from '../authStore'
import {type LogoutOptions} from '../logout'
import {createLoggedInAuthState, getDefaultLocation} from '../utils'
import {isCallbackRoute, OAUTH_STATE_KEY} from './oauthAuth'
import {
  appendResourceIndicator,
  createOAuthClient,
  getOAuthOptions,
  postRevokeRequest,
  postTokenRequest,
  serializeTokens,
  toOAuthTokens,
} from './oauthClient'
import {OAuthError} from './oauthError'
import {runOAuthTokenRefresh} from './oauthRefresh'
import {
  exchangeFailureReason,
  keepOAuthEvent,
  type KeptOAuthEvent,
  readKeptOAuthEvents,
  removeSentOAuthEvents,
  sessionEndReasonOfLogout,
  setOAuthTelemetryConsent,
  toOAuthErrorCode,
} from './oauthTelemetry'
import {generateCodeChallenge, generateCodeVerifier, generateState} from './pkce'
import {newSignInId} from './signInId'
import {type OAuthTokens} from './types'

/** sessionStorage key for the PKCE `code_verifier`. */
export const OAUTH_VERIFIER_KEY = '__sanity_oauth_verifier'

/** sessionStorage key for the location to return to after the callback. */
export const OAUTH_RETURN_TO_KEY = '__sanity_oauth_return_to'

/**
 * Key, in the storage the OAuth tokens use, that makes the next sign-in ask for the login form.
 * Signing out leaves the user's sanity.io session, which would sign them straight back in.
 * Shared by every tab, so another open tab can't sign the same user back in either.
 */
const OAUTH_LOGIN_PROMPT_KEY = '__sanity_oauth_login_prompt'

/**
 * Refusals that can be about the account the user signed in with: no access to the resource, or
 * declined. Another account can fix these; the other codes are about the app or the server.
 */
const ACCOUNT_REFUSALS = new Set(['invalid_target', 'access_denied'])

/** Best-effort: storage that refuses the write only costs the login form, never a sign-out. */
function askForLoginFormOnNextSignIn(storageArea: Storage | undefined, logger: Logger): void {
  try {
    storageArea?.setItem(OAUTH_LOGIN_PROMPT_KEY, '1')
  } catch (error) {
    logger.warn('Could not record that the next OAuth sign-in should show the login form', {error})
  }
}

const OAUTH_CALLBACK_PARAMS = ['code', 'state', 'error', 'error_description']

/** Strips the OAuth callback params from a URL. */
function stripOAuthParams(href: string): string {
  const url = new URL(href, DEFAULT_BASE)
  for (const param of OAUTH_CALLBACK_PARAMS) url.searchParams.delete(param)
  return url.toString()
}

/**
 * Starts the OAuth authorization-code + PKCE flow: generates a `code_verifier`,
 * `code_challenge` and `state`, persists the verifier and state to
 * `sessionStorage`, then navigates the browser to the authorize endpoint. Right after a
 * sign-out, it first waits up to 2 seconds for the sign-out's revoke requests to answer.
 *
 * @beta
 */
export const startOAuthAuthorization = bindActionGlobally(authStore, async ({state, instance}) => {
  const logger = getAuthLogger(instance)
  const options = getOAuthOptions(state.get())

  const codeVerifier = generateCodeVerifier()
  const oauthState = generateState()
  const codeChallenge = await generateCodeChallenge(codeVerifier)

  const session = typeof sessionStorage !== 'undefined' ? sessionStorage : undefined
  session?.setItem(OAUTH_VERIFIER_KEY, codeVerifier)
  session?.setItem(OAUTH_STATE_KEY, oauthState)
  // The redirect URI must match the registered one exactly, so the current
  // location (deep link) is stashed here and restored by the callback. OAuth
  // params are only stripped when we are already on the callback route, so
  // legitimate app params like `?state=draft` survive the round trip.
  const currentHref = getDefaultLocation()
  if (currentHref !== DEFAULT_BASE) {
    const returnTo = isCallbackRoute(currentHref, options.oauth.redirectUri)
      ? stripOAuthParams(currentHref)
      : currentHref
    session?.setItem(OAUTH_RETURN_TO_KEY, returnTo)
  }

  const authorizeUrl = new URL(
    '/v1/auth/oauth/authorize',
    options.apiHost ?? 'https://api.sanity.io',
  )
  authorizeUrl.searchParams.set('response_type', 'code')
  authorizeUrl.searchParams.set('client_id', options.oauth.clientId)
  authorizeUrl.searchParams.set('redirect_uri', options.oauth.redirectUri)
  authorizeUrl.searchParams.set('state', oauthState)
  authorizeUrl.searchParams.set('code_challenge', codeChallenge)
  authorizeUrl.searchParams.set('code_challenge_method', 'S256')
  appendResourceIndicator(authorizeUrl.searchParams, options.oauth)
  // Kept until a sign-in completes, since the user may abandon this one and start again
  if (options.storageArea?.getItem(OAUTH_LOGIN_PROMPT_KEY)) {
    authorizeUrl.searchParams.set('prompt', 'login')
  }

  // Leaving the page cancels a sign-out's revoke requests, which would leave its tokens valid on
  // the server. Capped, so a slow revoke only delays the sign-in.
  const {pendingRevoke} = state.get()
  if (pendingRevoke) {
    await Promise.race([pendingRevoke, new Promise((resolve) => setTimeout(resolve, 2_000))])
    // A sign-in started while this one waited has replaced the stored `state`, so leaving with
    // this one's would fail the callback's state check
    if (session && session.getItem(OAUTH_STATE_KEY) !== oauthState) return
  }

  logger.info('Starting OAuth authorization')
  keepOAuthEvent(options.storageArea, {name: 'SDK OAuth Sign-In Started', data: {}})
  if (typeof window !== 'undefined' && typeof window.location?.assign === 'function') {
    window.location.assign(authorizeUrl.toString())
  }
})

/**
 * Handles the OAuth redirect callback: validates `state`, surfaces `error`
 * responses as an {@link OAuthError} in the `ERROR` auth state, exchanges the
 * authorization `code` for tokens, persists them, and transitions to `LOGGED_IN`.
 *
 * Returns the URL for the caller to `history.replaceState` to when a callback
 * was processed: on success, the same-origin location the user was on when
 * the flow started (if any), otherwise the callback URL cleaned of OAuth
 * params. Returns `false` when there was nothing to handle (no code, or an
 * exchange already in progress). A callback that fails validation while a
 * session is already `LOGGED_IN` (e.g. a remount before the params were
 * stripped) is ignored with a warning and still returns the cleaned URL, so a
 * string result does not imply an exchange ran.
 *
 * @beta
 */
export const handleOAuthCallback = bindActionGlobally(
  authStore,
  async (
    {state, instance},
    locationHref: string = getDefaultLocation(),
  ): Promise<string | false> => {
    const logger = getAuthLogger(instance)
    const options = getOAuthOptions(state.get())
    const startedAt = Date.now()
    const reportExchange = (failureReason?: string) =>
      keepOAuthEvent(options.storageArea, {
        name: 'SDK OAuth Code Exchange Completed',
        data: {
          success: failureReason === undefined,
          durationMs: Date.now() - startedAt,
          ...(failureReason === undefined ? {} : {failureReason}),
        },
      })

    const {authState} = state.get()
    if (authState.type === AuthStateType.LOGGING_IN && authState.isExchangingToken) {
      logger.debug('Skipping OAuth callback - token exchange already in progress')
      return false
    }

    const callbackUrl = new URL(locationHref, DEFAULT_BASE)
    const code = callbackUrl.searchParams.get('code')
    const returnedState = callbackUrl.searchParams.get('state')
    const error = callbackUrl.searchParams.get('error')
    const errorDescription = callbackUrl.searchParams.get('error_description')

    const session = typeof sessionStorage !== 'undefined' ? sessionStorage : undefined

    const cleanedUrl = stripOAuthParams(locationHref)

    // Callback failures move to ERROR, unless a session is already
    // established: a stale callback URL (e.g. remount before the params were
    // stripped, after the artifacts were cleared) or a denied re-authorization
    // must not clobber LOGGED_IN.
    const rejectCallback = (
      name: string,
      callbackError: AuthError,
      failureReason: string,
      askForLoginForm = false,
    ): string => {
      if (authState.type === AuthStateType.LOGGED_IN) {
        // Leave PKCE artifacts alone: a re-authorization may be in flight.
        logger.warn(`${callbackError.message} — ignoring callback, session already established`)
        return cleanedUrl
      }
      logger.error(`${callbackError.message} — rejecting callback`)
      reportExchange(failureReason)
      // Signing in again with the same sanity.io session would get the same answer
      if (askForLoginForm) askForLoginFormOnNextSignIn(options.storageArea, logger)
      clearOAuthArtifacts(session)
      state.set(name, {authState: {type: AuthStateType.ERROR, error: callbackError}})
      return cleanedUrl
    }

    if (error) {
      return rejectCallback(
        'oauthCallbackError',
        new OAuthError(error, errorDescription || undefined),
        toOAuthErrorCode(error),
        // Only a refusal of this tab's own sign-in: a crafted callback URL says nothing about it
        ACCOUNT_REFUSALS.has(error) &&
          returnedState !== null &&
          returnedState === session?.getItem(OAUTH_STATE_KEY),
      )
    }

    if (!code) {
      logger.debug('No OAuth code found in callback URL')
      return false
    }

    const storedState = session?.getItem(OAUTH_STATE_KEY) ?? null
    if (!returnedState || !storedState || returnedState !== storedState) {
      return rejectCallback(
        'oauthStateMismatch',
        new AuthError('OAuth state mismatch'),
        'state-mismatch',
      )
    }

    const codeVerifier = session?.getItem(OAUTH_VERIFIER_KEY) ?? null
    if (!codeVerifier) {
      return rejectCallback(
        'oauthVerifierMissing',
        new AuthError('OAuth code verifier missing'),
        'verifier-missing',
      )
    }

    logger.info('Exchanging OAuth code for tokens')
    state.set('oauthExchange', {
      authState: {type: AuthStateType.LOGGING_IN, isExchangingToken: true},
    })

    try {
      const client = createOAuthClient(
        options,
        resolveRequestTagPrefix(instance.config.requestTagPrefix, 'auth'),
      )
      const params = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: codeVerifier,
        redirect_uri: options.oauth.redirectUri,
        client_id: options.oauth.clientId,
      })
      appendResourceIndicator(params, options.oauth)
      const response = await postTokenRequest(client, params, 'oauth.token')

      const tokens = {
        ...toOAuthTokens(response),
        signedInAt: Date.now(),
        signInId: newSignInId(),
      }
      options.storageArea?.setItem(options.storageKey, serializeTokens(tokens))
      options.storageArea?.removeItem(OAUTH_LOGIN_PROMPT_KEY)
      const returnTo = getSameOriginReturnTo(session, options.oauth.redirectUri)
      clearOAuthArtifacts(session)

      logger.info('OAuth tokens obtained, user logged in')
      reportExchange()
      state.set('oauthLoggedIn', {
        authState: createLoggedInAuthState(tokens.accessToken, null),
        oauthTokens: tokens,
      })
      return returnTo ?? cleanedUrl
    } catch (exchangeError) {
      logger.error('Failed to exchange OAuth code for tokens', {error: exchangeError})
      reportExchange(exchangeFailureReason(exchangeError))
      clearOAuthArtifacts(session)
      state.set('oauthExchangeError', {
        authState: {type: AuthStateType.ERROR, error: toAuthError(exchangeError)},
      })
      return cleanedUrl
    }
  },
)

/**
 * Refreshes the OAuth tokens using the `refresh_token` grant. Concurrent
 * callers share a single in-flight request, and tabs on the same origin take
 * turns through a Web Lock: a tab that waited adopts the tokens the other tab
 * stored instead of spending a refresh token that has been rotated. A failure
 * that means the session can't be renewed (`invalid_grant`, `invalid_client`,
 * `unauthorized_client`), or a 4xx once the access token has expired, clears
 * the tokens and transitions to `LOGGED_OUT`; any other failure leaves the
 * session intact and rethrows so the caller can retry. Without a refresh
 * token, or once it has passed the `refresh_token_timeout` the token endpoint
 * gave it, no request is sent: the tokens are cleared, the state transitions
 * to `LOGGED_OUT`, and this resolves `null`. A refresh that lands after the
 * session ended (a logout, or a sign-in in another tab) revokes the tokens it
 * received and resolves `null`. The resolved tokens
 * omit the refresh token, which core retains internally for subsequent
 * refreshes.
 *
 * @beta
 */
export const refreshOAuthTokens = bindActionGlobally(authStore, (context) =>
  runOAuthTokenRefresh(context, 'requested'),
)

/**
 * Clears the stored OAuth tokens, transitions to `LOGGED_OUT`, then revokes the access and
 * refresh tokens in the background. It resolves without waiting for the revoke requests, and
 * a failed revoke is only logged. Without a `reason`, the next sign-in shows the login form, as
 * after {@link logout}.
 *
 * @beta
 */
export const revokeOAuthTokens = bindActionGlobally(
  authStore,
  async ({state, instance}, {reason}: LogoutOptions = {}) => {
    const logger = getAuthLogger(instance)
    const options = getOAuthOptions(state.get())
    // Written before the tokens are removed, so a tab that sees them go also sees the flag
    if (!reason) askForLoginFormOnNextSignIn(options.storageArea, logger)

    const {oauthTokens: current, authState: before} = state.get()

    // Cleared before revoking, so other tabs sign out at once and a tab closed while the revoke
    // is out leaves no tokens behind for the next person using the browser.
    options.storageArea?.removeItem(options.storageKey)
    state.set('oauthRevoked', {
      authState: {
        type: AuthStateType.LOGGED_OUT,
        isDestroyingSession: false,
        reason: sessionEndReasonOfLogout(before, reason),
      },
      oauthTokens: undefined,
    })
    if (!current) return

    const tokens = [current.accessToken, current.refreshToken].filter(
      (token) => token !== undefined,
    )
    // Not awaited: a slow revoke must not keep the user signed in. The next sign-in waits for it
    // instead, since leaving the page cancels it. The client is made inside each request so a
    // throwing `clientFactory` only fails the revoke, not the sign-out.
    const pendingRevoke = Promise.allSettled(
      tokens.map(async (token) => {
        const client = createOAuthClient(
          options,
          resolveRequestTagPrefix(instance.config.requestTagPrefix, 'auth'),
        )
        await postRevokeRequest(client, token, options.oauth.clientId)
      }),
    ).then((results) => {
      for (const result of results) {
        if (result.status === 'rejected') {
          logger.warn('OAuth revoke request failed', {error: result.reason})
        }
      }
    })
    state.set('oauthRevokeStarted', {pendingRevoke})
  },
)

/**
 * The OAuth events kept for telemetry, oldest first.
 *
 * @internal
 */
export const getKeptOAuthEvents = bindActionGlobally(authStore, ({state}) =>
  readKeptOAuthEvents(state.get().options.storageArea),
)

/**
 * Records whether the signed-in user allowed telemetry, which decides whether OAuth events are
 * kept for it.
 *
 * @internal
 */
export const recordOAuthTelemetryConsent = bindActionGlobally(
  authStore,
  ({state}, granted: boolean) => setOAuthTelemetryConsent(state.get().options.storageArea, granted),
)

/**
 * Stops keeping the OAuth events telemetry has sent.
 *
 * @internal
 */
export const forgetSentOAuthEvents = bindActionGlobally(
  authStore,
  ({state}, sent: KeptOAuthEvent[]) => removeSentOAuthEvents(state.get().options.storageArea, sent),
)

// Memoised so `getCurrent()` keeps returning the same object while
// `oauthTokens` is unchanged; `useSyncExternalStore` loops on a snapshot
// that changes identity every read. One slot suffices: no params, global store.
const selectPublicOAuthTokens = /*#__PURE__*/ createSelector(
  (state: AuthStoreState) => state.oauthTokens,
  (oauthTokens): Omit<OAuthTokens, 'refreshToken'> | null => {
    if (!oauthTokens) return null
    const {refreshToken: _refreshToken, ...tokens} = oauthTokens
    return tokens
  },
)

/**
 * A state source exposing the current OAuth tokens (including expiry), or
 * `null` when not logged in via OAuth. The refresh token is omitted — it is a
 * long-lived credential held internally by core for `refreshOAuthTokens`, not
 * part of the app-facing token view.
 *
 * @beta
 */
export const getOAuthTokensState = bindActionGlobally(
  authStore,
  createStateSourceAction(({state}) => selectPublicOAuthTokens(state)),
)

/** Removes the transient PKCE artifacts from session storage. */
function clearOAuthArtifacts(session: Storage | undefined): void {
  session?.removeItem(OAUTH_VERIFIER_KEY)
  session?.removeItem(OAUTH_STATE_KEY)
  session?.removeItem(OAUTH_RETURN_TO_KEY)
}

/**
 * Reads the stashed pre-authorize location, only honouring it when it shares
 * the registered redirect URI's origin so a tampered value cannot redirect
 * off-site. (`origin` includes the scheme, so non-http(s) URLs are rejected.)
 */
function getSameOriginReturnTo(session: Storage | undefined, redirectUri: string): string | null {
  const returnTo = session?.getItem(OAUTH_RETURN_TO_KEY) ?? null
  if (!returnTo) return null
  try {
    return new URL(returnTo).origin === new URL(redirectUri).origin ? returnTo : null
  } catch {
    return null
  }
}
