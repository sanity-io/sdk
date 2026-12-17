import {defineEvent} from '@sanity/telemetry'

import {type OAuthEvent} from '../auth/oauth/oauthTelemetry'

/**
 * Whether the instance has Studio configuration. Apps include Dashboard and standalone apps.
 * This describes instance configuration, not credential source or who authored a hook call.
 * @internal
 */
export type TelemetryRuntimeContext = 'studio' | 'app'

// Keep attribution in event data to preserve the warehouse's data_auth_method convention.
interface TelemetryAttribution {
  /** Configured credential source (token/studio/default), distinct from getAuthMethodState's transport. */
  authMethod: string
  runtimeContext: TelemetryRuntimeContext
}

/** @internal */
export const SDKSessionStarted = /*#__PURE__*/ defineEvent<
  TelemetryAttribution & {
    version: string
    /** Missing for an instance with only an organization, such as the Dashboard's own. */
    projectId?: string
    organizationId?: string
    perspective: string
  }
>({
  name: 'SDK Session Started',
  version: 1,
  description: 'SDK instance created (environment is recorded in the event context)',
})

/** @internal */
export const SDKHookMounted = /*#__PURE__*/ defineEvent<
  TelemetryAttribution & {
    hookName: string
  }
>({
  name: 'SDK Hook Mounted',
  version: 1,
  description: 'An SDK hook was mounted for the first time in this session',
})

/** @internal */
export const SDKSessionEnded = /*#__PURE__*/ defineEvent<
  TelemetryAttribution & {
    durationSeconds: number
    hooksUsed: string[]
  }
>({
  name: 'SDK Session Ended',
  version: 1,
  description: 'SDK instance disposed (environment is recorded in the event context)',
})

/** @internal */
export const SDKError = /*#__PURE__*/ defineEvent<{
  errorType: string
  hookName: string
}>({
  name: 'SDK Error',
  version: 1,
  description: 'Runtime error caught in the SDK',
})

type OAuthEventData<Name extends OAuthEvent['name']> = Extract<OAuthEvent, {name: Name}>['data']

/** @internal */
export const SDKOAuthSignInStarted = /*#__PURE__*/ defineEvent<
  OAuthEventData<'SDK OAuth Sign-In Started'>
>({
  name: 'SDK OAuth Sign-In Started',
  version: 1,
  description: 'The user started signing in with OAuth',
})

/** @internal */
export const SDKOAuthCodeExchangeCompleted = /*#__PURE__*/ defineEvent<
  OAuthEventData<'SDK OAuth Code Exchange Completed'>
>({
  name: 'SDK OAuth Code Exchange Completed',
  version: 1,
  description: 'Result of an OAuth sign-in returning to the app, and its exchange of the code',
})

/** @internal */
export const SDKOAuthTokenRenewed = /*#__PURE__*/ defineEvent<
  OAuthEventData<'SDK OAuth Token Renewed'>
>({
  name: 'SDK OAuth Token Renewed',
  version: 1,
  description: 'Result of a renewal of the OAuth access token',
})

/** @internal */
export const SDKOAuthSessionEnded = /*#__PURE__*/ defineEvent<
  OAuthEventData<'SDK OAuth Session Ended'>
>({
  name: 'SDK OAuth Session Ended',
  version: 1,
  description: 'An OAuth session ended, and why',
})

/** @internal */
export const SDKOAuthRequestRetried = /*#__PURE__*/ defineEvent<
  OAuthEventData<'SDK OAuth Request Retried'>
>({
  name: 'SDK OAuth Request Retried',
  version: 1,
  description: 'A request rejected as an invalid session was sent again with a newer token',
})
