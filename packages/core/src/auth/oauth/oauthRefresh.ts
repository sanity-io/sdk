import {ClientError, type RequestHandler} from '@sanity/client'

import {type StoreContext} from '../../store/defineStore'
import {resolveRequestTagPrefix} from '../../utils/requestTagPrefix'
import {getAuthLogger} from '../authLogger'
import {AuthStateType} from '../authStateType'
import {type AuthStoreState} from '../authStore'
import {createLoggedInAuthState, getClientErrorApiBody, toCredential} from '../utils'
import {
  appendResourceIndicator,
  type ConfiguredOAuthOptions,
  createOAuthClient,
  deserializeTokens,
  getOAuthOptions,
  hasUsableRefreshToken,
  postRevokeRequest,
  postTokenRequest,
  serializeTokens,
  toOAuthTokens,
} from './oauthClient'
import {
  failureOf,
  keepOAuthEvent,
  type OAuthFailure,
  type OAuthRenewalOutcome,
  type OAuthRenewalTrigger,
  type OAuthSessionEndReason,
  type OAuthTokenLifetime,
  sessionAgeOf,
  sessionEndReasonOf,
  tokenLifetimeBucket,
  unusableRefreshTokenReason,
} from './oauthTelemetry'
import {signInIdOf} from './signInId'
import {type OAuthTokens} from './types'

/**
 * The token endpoint's answers that mean the session can't be renewed: the
 * refresh token was refused, the client was deleted (which destroys its
 * sessions and refresh tokens), or an admin removed its `refresh_token` grant.
 * Anything else, such as a malformed request, a proxy's 403 or 404, a 5xx or a
 * network failure, leaves the refresh token usable, so the session is kept for
 * the caller to retry while the access token still works.
 */
const SESSION_ENDING_ERRORS = ['invalid_grant', 'invalid_client', 'unauthorized_client']
// The API sends its generic error shape for now, with the code only at the start of `message`
const SESSION_ENDING_MESSAGE = /^(Invalid grant|Invalid client|Unauthorized client):/

function isUnrecoverableRefreshError(error: unknown, accessTokenExpired: boolean): boolean {
  if (!(error instanceof ClientError)) return false
  // Requests with an expired access token wait for a new one, so a 4xx that may never clear ends the session
  if (accessTokenExpired && error.statusCode !== 408 && error.statusCode !== 429) return true
  const body = getClientErrorApiBody(error)
  const code: unknown = body?.error
  return (
    (typeof code === 'string' && SESSION_ENDING_ERRORS.includes(code)) ||
    SESSION_ENDING_MESSAGE.test(body?.message ?? '')
  )
}

// Single-flight refresh shared across concurrent callers. Safe as a module
// singleton because `authStore` is a global store (one shared state).
// ponytail: module-level single-flight; upgrade to per-store keying only if
// the auth store ever stops being global.
let refreshInFlight: Promise<Omit<OAuthTokens, 'refreshToken'> | null> | null = null

/**
 * Refreshes the OAuth tokens using the `refresh_token` grant. Concurrent
 * callers share a single in-flight request, and tabs on the same origin take
 * turns through a Web Lock: a tab that waited adopts the tokens the other tab
 * stored instead of spending a refresh token that has been rotated. A failure
 * that means the session can't be renewed (`invalid_grant`, `invalid_client`,
 * `unauthorized_client`), or a 4xx once the access token has expired, clears
 * the tokens and transitions to `LOGGED_OUT`; any other failure leaves the
 * session intact and rethrows so the caller can retry. A
 * refresh that lands after the session ended (a logout, or a sign-in in another
 * tab) revokes the tokens it received and resolves `null`. The resolved tokens
 * omit the refresh token, which core retains internally for subsequent
 * refreshes.
 *
 * Lives outside `oauthActions` so the auth store's initialisation path can
 * call it without importing the bound actions (which import the store).
 *
 * @internal
 */
export function runOAuthTokenRefresh(
  context: StoreContext<AuthStoreState>,
  trigger: OAuthRenewalTrigger,
): Promise<Omit<OAuthTokens, 'refreshToken'> | null> {
  if (refreshInFlight) return refreshInFlight
  const {state} = context
  let oauth: ConfiguredOAuthOptions['oauth']
  try {
    oauth = getOAuthOptions(state.get()).oauth
  } catch (error) {
    return Promise.reject(error)
  }
  const startedWith = state.get().oauthTokens?.accessToken
  const startedAt = Date.now()
  const report: RenewalReport = {outcome: 'failed'}
  // Only one tab on this origin spends a refresh token at a time. Without Web
  // Locks (server, insecure contexts) the refresh runs directly.
  const lockAvailable = typeof navigator !== 'undefined' && Boolean(navigator.locks)
  const locked = lockAvailable
    ? navigator.locks.request(
        `sanity-oauth-refresh:${oauth.clientId}`,
        {signal: AbortSignal.timeout(REFRESH_LOCK_TIMEOUT_MS)},
        () => doRefreshOAuthTokens(context, startedWith, report),
      )
    : doRefreshOAuthTokens(context, startedWith, report)
  const refresh = locked
    .catch((error: unknown) => {
      // A lock that timed out never reached the request
      report.failure ??= failureOf(error)
      throw error
    })
    .finally(() => {
      refreshInFlight = null
      state.set('oauthRefreshSettled', {pendingCredential: undefined})
      keepOAuthEvent(state.get().options.storageArea, {
        name: 'SDK OAuth Token Renewed',
        data: {trigger, durationMs: Date.now() - startedAt, lockAvailable, ...report},
      })
    })
  refreshInFlight = refresh
  // Clients hold requests until the refresh settles, then send whatever it
  // left behind: the new token, the old one after a transient failure, or
  // nothing after a logout.
  const settledCredential = () => {
    const {authState, options} = state.get()
    return toCredential(
      authState.type === AuthStateType.LOGGED_IN ? authState.token : null,
      options.authMethod,
    )
  }
  state.set('oauthRefreshStarted', {
    pendingCredential: refresh.then(settledCredential, settledCredential),
  })
  return refresh
}

/**
 * Refreshes the access token when the API rejects a request's token as an invalid session, and
 * sends the request again once with the new token. Requests that carried a credential of their
 * own, or none, are passed on as they are, and so are requests sent in an earlier session, which
 * may have been someone else's. A token issued less than a minute ago isn't refreshed, so when
 * the API rejects a token a refresh just produced, the `/users/me` fetch it triggers ends the
 * session.
 *
 * @internal
 */
export function createOAuthRequestHandler(context: StoreContext<AuthStoreState>): RequestHandler {
  return async (request, next) => {
    const sentWith = context.state.get().oauthTokens
    try {
      return await next(request)
    } catch (error) {
      const errorCode = error instanceof ClientError && getClientErrorApiBody(error)?.errorCode
      // An expired session, or none for this token. Other 401s, like a missing grant, aren't
      // about the session.
      if (errorCode !== 'SIO-401-AEX' && errorCode !== 'SIO-401-ANF') throw error

      const headers = new Headers(request.headers)
      if (!sentWith || headers.get('authorization') !== `Bearer ${sentWith.accessToken}`) {
        throw error
      }
      const {accessToken, renewed} = await accessTokenForRetry(context, sentWith, error)
      headers.set('authorization', `Bearer ${accessToken}`)
      const reportRetry = (recovered: boolean) =>
        keepOAuthEvent(context.state.get().options.storageArea, {
          name: 'SDK OAuth Request Retried',
          data: {renewed, recovered},
        })
      try {
        const response = await next({...request, headers: Object.fromEntries(headers)})
        reportRetry(true)
        return response
      } catch (retryError) {
        reportRetry(false)
        throw retryError
      }
    }
  }
}

/** How long after it was issued a token the API rejects isn't refreshed. */
const FRESH_TOKEN_MS = 60_000

/**
 * The access token to send a request again with after the API rejected the one in `sentWith`, and
 * whether it took a refresh.
 */
async function accessTokenForRetry(
  context: StoreContext<AuthStoreState>,
  sentWith: OAuthTokens,
  rejection: unknown,
): Promise<{accessToken: string; renewed: boolean}> {
  const {state} = context
  const current = state.get().oauthTokens
  if (!current) throw rejection
  // Retrying with a token of another sign-in would send the request as whoever signed in since.
  // Its rejection says nothing about the current session either, so it isn't passed on as a 401.
  const sessionEnded = new Error(
    'This request was sent in an OAuth session that has since ended. Send it again to make it as the user signed in now.',
    {cause: rejection},
  )
  // Without a sign-in time, a token can only be traced to its own sign-in
  if (
    current.accessToken !== sentWith.accessToken &&
    (current.signedInAt === undefined || current.signedInAt !== sentWith.signedInAt)
  ) {
    throw sessionEnded
  }
  // A request that went out before a refresh only needs the token that replaced its own
  if (sentWith.accessToken !== current.accessToken && current.expiresAt.getTime() > Date.now()) {
    return {accessToken: current.accessToken, renewed: false}
  }
  // Another refresh can't help a token the token endpoint only just issued. Every tab reads the
  // same issue time from the stored tokens, so tabs can't keep refreshing each other's tokens.
  if (Date.now() - (sentWith.expiresAt.getTime() - sentWith.expiresIn * 1000) < FRESH_TOKEN_MS) {
    throw rejection
  }

  const refreshed = await runOAuthTokenRefresh(context, 'rejected-request')
  if (!refreshed) throw rejection
  // The refresh can take over tokens another tab stored, which may be from a newer sign-in
  if (refreshed.signedInAt !== sentWith.signedInAt) throw sessionEnded
  return {accessToken: refreshed.accessToken, renewed: true}
}

/** How long to wait for another tab's refresh before giving up as a transient failure. */
const REFRESH_LOCK_TIMEOUT_MS = 30_000

/**
 * Another tab may have refreshed while this one waited for the lock. That
 * refresh rotated the refresh token this tab started with, so storage has the
 * only tokens still worth using. Returns them while the access token is valid;
 * otherwise the caller refreshes with them. The other tab's `storage` event may
 * already have put them in this tab's state.
 */
function adoptTokensFromOtherTab(
  state: StoreContext<AuthStoreState>['state'],
  options: ConfiguredOAuthOptions,
  startedWith: string | undefined,
): OAuthTokens | null {
  const stored = deserializeTokens(options.storageArea?.getItem(options.storageKey) ?? null)
  if (!stored || stored.accessToken === startedWith) return null
  if (stored.expiresAt.getTime() <= Date.now()) {
    // the expired access token stays out of the auth state, where it would
    // refetch the current user and fail with a 401
    state.set('oauthTokensFromOtherTab', {oauthTokens: stored})
    return null
  }
  if (stored.accessToken !== state.get().oauthTokens?.accessToken) {
    state.set('oauthTokensFromOtherTab', {
      authState: createLoggedInAuthState(stored.accessToken, null),
      oauthTokens: stored,
    })
  }
  return stored
}

/** How a renewal ended, filled in as it runs, for its `SDK OAuth Token Renewed` event. */
interface RenewalReport {
  outcome: OAuthRenewalOutcome
  accessTokenLifetime?: OAuthTokenLifetime
  failure?: OAuthFailure
}

/**
 * Whether a logout, or a sign-in in another tab, ended the session while a refresh of `current`
 * was out. What ended it, a sign-out or a new sign-in, reports itself.
 */
function endedDuringRefresh(
  state: StoreContext<AuthStoreState>['state'],
  options: ConfiguredOAuthOptions,
  current: OAuthTokens,
  report: RenewalReport,
): boolean {
  const latest = state.get()
  const stored = deserializeTokens(options.storageArea?.getItem(options.storageKey) ?? null)
  if (
    latest.oauthTokens?.refreshToken === current.refreshToken &&
    (!options.storageArea || stored?.refreshToken === current.refreshToken)
  ) {
    return false
  }
  report.outcome = 'session-ended'
  // Clearing storage in this tab fires no storage event, so nothing else logs this tab out
  if (options.storageArea && !stored && latest.oauthTokens?.refreshToken === current.refreshToken) {
    state.set('oauthRefreshStorageCleared', {
      authState: {type: AuthStateType.LOGGED_OUT, isDestroyingSession: false},
      oauthTokens: undefined,
    })
  }
  return true
}

async function doRefreshOAuthTokens(
  {state, instance}: StoreContext<AuthStoreState>,
  startedWith: string | undefined,
  report: RenewalReport,
): Promise<Omit<OAuthTokens, 'refreshToken'> | null> {
  const logger = getAuthLogger(instance)
  const options = getOAuthOptions(state.get())
  const reportSessionEnded = (reason: OAuthSessionEndReason, tokens: OAuthTokens | undefined) => {
    // A refresh while nobody is signed in has no session to end
    if (!tokens) return
    report.outcome = 'session-ended'
    keepOAuthEvent(options.storageArea, {
      name: 'SDK OAuth Session Ended',
      data: {reason, ...sessionAgeOf(tokens?.signedInAt)},
    })
  }

  const adopted = adoptTokensFromOtherTab(state, options, startedWith)
  if (adopted) {
    report.outcome = 'adopted-other-tab'
    logger.info('OAuth tokens already refreshed by another tab')
    const {refreshToken: _refreshToken, ...publicTokens} = adopted
    return publicTokens
  }

  const current = state.get().oauthTokens
  // A refresh token that has timed out isn't sent: the token endpoint would refuse it
  if (!hasUsableRefreshToken(current)) {
    logger.warn('No usable refresh token — logging out', {
      // The logger redacts keys that contain "token"
      refreshExpiresAt: current?.refreshTokenExpiresAt,
    })
    options.storageArea?.removeItem(options.storageKey)
    if (!current) {
      // No session to end: a state that is already signed out keeps why the last one ended
      state.set('oauthRefreshWithoutSession', (prev) =>
        prev.authState.type === AuthStateType.LOGGED_OUT
          ? prev
          : {authState: {type: AuthStateType.LOGGED_OUT, isDestroyingSession: false}},
      )
      return null
    }
    const reason = unusableRefreshTokenReason(current)
    state.set('oauthRefreshUnavailable', {
      authState: {type: AuthStateType.LOGGED_OUT, isDestroyingSession: false, reason},
      oauthTokens: undefined,
    })
    reportSessionEnded(reason, current)
    return null
  }

  try {
    const client = createOAuthClient(
      options,
      resolveRequestTagPrefix(instance.config.requestTagPrefix, 'auth'),
    )
    const params = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: current.refreshToken,
      client_id: options.oauth.clientId,
    })
    appendResourceIndicator(params, options.oauth)
    const response = await postTokenRequest(client, params, 'oauth.refresh')

    const tokens = {
      ...toOAuthTokens(response, current),
      signedInAt: current.signedInAt,
      // Stored with the new tokens, so the id stays the same across tabs and reloads
      signInId: signInIdOf(current),
    }
    if (!tokens.refreshToken) tokens.refreshToken = current.refreshToken

    if (endedDuringRefresh(state, options, current, report)) {
      logger.info('Session ended during the OAuth token refresh — discarding the new tokens')
      // Best-effort, so the lock and the waiting requests don't hold for it
      void postRevokeRequest(client, tokens.refreshToken, options.oauth.clientId).catch((error) =>
        logger.warn('Revoking the discarded OAuth tokens failed', {error}),
      )
      return null
    }

    options.storageArea?.setItem(options.storageKey, serializeTokens(tokens))
    logger.info('OAuth tokens refreshed')
    report.outcome = 'renewed'
    report.accessTokenLifetime = tokenLifetimeBucket(tokens.expiresIn * 1000)
    // A refresh is the same session, so the user stays and nothing waits for `/users/me` again
    state.set('oauthRefreshed', ({authState}) => ({
      authState: createLoggedInAuthState(
        tokens.accessToken,
        authState.type === AuthStateType.LOGGED_IN ? authState.currentUser : null,
      ),
      oauthTokens: tokens,
    }))
    const {refreshToken: _refreshToken, ...publicTokens} = tokens
    return publicTokens
  } catch (error) {
    report.failure = failureOf(error)
    if (!isUnrecoverableRefreshError(error, current.expiresAt.getTime() <= Date.now())) {
      logger.warn('OAuth token refresh failed — keeping session for retry', {error})
      throw error
    }
    // A sign-out may have revoked the refresh token first. Then the refusal ended nothing, and
    // the stored tokens may be a newer sign-in's.
    if (endedDuringRefresh(state, options, current, report)) {
      logger.info('Session ended during the OAuth token refresh — ignoring its refusal', {error})
      throw error
    }
    logger.error('OAuth token refresh failed — logging out', {error})
    options.storageArea?.removeItem(options.storageKey)
    const reason = sessionEndReasonOf(report.failure)
    state.set('oauthRefreshFailed', {
      authState: {type: AuthStateType.LOGGED_OUT, isDestroyingSession: false, reason},
      oauthTokens: undefined,
    })
    reportSessionEnded(reason, current)
    throw error
  }
}
