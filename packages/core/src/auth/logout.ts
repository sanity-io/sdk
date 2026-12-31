import {bindActionGlobally} from '../store/createActionBinder'
import {resolveRequestTagPrefix} from '../utils/requestTagPrefix'
import {DEFAULT_API_VERSION} from './authConstants'
import {getAuthLogger} from './authLogger'
import {AuthStateType} from './authStateType'
import {authStore} from './authStore'
import {revokeOAuthTokens} from './oauth/oauthActions'
import {keepOAuthEvent, sessionAgeOf, sessionEndReasonOfLogout} from './oauth/oauthTelemetry'

/**
 * Options for {@link logout}.
 *
 * @public
 */
export interface LogoutOptions {
  /**
   * Why the user is being signed out, when they didn't ask to: their session expired, or a failed
   * sign-in is being retried. In OAuth mode, a sign-out without a reason makes the next sign-in
   * show the login form so the user can switch accounts. One with a reason signs them straight
   * back in with their sanity.io session.
   */
  reason?: 'session-expired' | 'retry'
}

/**
 * Logs the current user out. In OAuth mode this clears the OAuth tokens and
 * revokes them in the background instead of calling the legacy `/auth/logout`
 * endpoint, so it resolves without waiting for the revoke requests, and even if
 * they fail. The legacy path rejects when `/auth/logout` fails. Local state and
 * storage are cleared in both cases.
 *
 * @public
 */
export const logout = bindActionGlobally(
  authStore,
  async ({state, instance}, options?: LogoutOptions) => {
    const logger = getAuthLogger(instance)

    const {clientFactory, apiHost, providedToken, storageArea, storageKey, oauth} =
      state.get().options

    // If a token is statically provided, logout does nothing
    if (providedToken) {
      logger.debug('Skipping logout - token is statically provided')
      return
    }

    const {authState} = state.get()

    // If we already have an inflight request, no-op
    if (authState.type === AuthStateType.LOGGED_OUT && authState.isDestroyingSession) {
      logger.debug('Skipping logout - already in progress')
      return
    }

    if (oauth) {
      logger.debug('OAuth mode - revoking tokens instead of calling /auth/logout')
      // Only a sign-out without a reason, while signed in, is the user's choice. From the error
      // screen, the session had already failed.
      if (authState.type === AuthStateType.LOGGED_IN && !options?.reason) {
        keepOAuthEvent(storageArea, {
          name: 'SDK OAuth Session Ended',
          data: {reason: 'user-signed-out', ...sessionAgeOf(state.get().oauthTokens?.signedInAt)},
        })
      }
      await revokeOAuthTokens(instance, options)
      return
    }
    const token = authState.type === AuthStateType.LOGGED_IN && authState.token

    try {
      if (token) {
        logger.info('Logging out user')
        state.set('loggingOut', {
          authState: {type: AuthStateType.LOGGED_OUT, isDestroyingSession: true},
        })

        const client = clientFactory({
          token,
          requestTagPrefix: resolveRequestTagPrefix(instance.config.requestTagPrefix, 'auth'),
          apiVersion: DEFAULT_API_VERSION,
          ...(apiHost && {apiHost}),
          useProjectHostname: false,
          useCdn: false,
        })

        logger.debug('Calling logout endpoint')
        await client.request<void>({url: '/auth/logout', method: 'POST', tag: 'logout'})
      } else {
        logger.debug('No token to logout - already logged out')
      }
    } catch (error) {
      // Re-throw to preserve the existing contract: logout rejects when the
      // request fails. Local state is still cleared in the finally block.
      logger.error('Logout request failed', {error})
      throw error
    } finally {
      logger.info('User logged out, clearing stored tokens')
      state.set('logoutSuccess', {
        authState: {
          type: AuthStateType.LOGGED_OUT,
          isDestroyingSession: false,
          reason: sessionEndReasonOfLogout(authState, options?.reason),
        },
        oauthTokens: undefined,
      })
      storageArea?.removeItem(storageKey)
      storageArea?.removeItem(`${storageKey}_last_refresh`)
    }
  },
)
