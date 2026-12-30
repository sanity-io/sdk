// OAuth building blocks for hosts that run their own sign-in, such as Sanity Studio. Nothing here
// is bound to the SDK's auth store. So far: the session that holds one sign-in's token pair.
export {createOAuthBrowserStorage} from '../auth/oauth/session/browserStorage'
export {
  createOAuthSession,
  DEFAULT_OAUTH_SESSION_RENEW_BEFORE_EXPIRY_MS,
} from '../auth/oauth/session/createOAuthSession'
export type {
  OAuthSessionEndpoints,
  OAuthTokenEndpointOptions,
  OAuthTokenEndpoints,
  OAuthTokenResponse,
} from '../auth/oauth/session/endpoints'
export {
  createOAuthTokenEndpoints,
  isOAuthErrorCode,
  OAuthTokenRequestError,
  OAuthTokenRequestTimeoutError,
} from '../auth/oauth/session/endpoints'
export {pageVisibilityHost} from '../auth/oauth/session/pageVisibility'
export type {
  OAuthSession,
  OAuthSessionCredential,
  OAuthSessionEnd,
  OAuthSessionEndReason,
  OAuthSessionHost,
  OAuthSessionInstanceStorage,
  OAuthSessionInstrumentation,
  OAuthSessionOptions,
  OAuthSessionRejection,
  OAuthSessionRejectionDetails,
  OAuthSessionRenewalCause,
  OAuthSessionRenewalObserver,
  OAuthSessionRenewalResult,
  OAuthSessionSharedStorage,
  OAuthSessionSignIn,
  OAuthSessionStorage,
  OAuthSessionTokens,
} from '../auth/oauth/session/types'
