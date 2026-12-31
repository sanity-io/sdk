// Telemetry about OAuth sessions, already reduced to what is safe to send: booleans, fixed
// strings, rounded numbers and coarse buckets. Never a token, an identifier, a URL, or text a
// server wrote.
import {ClientError, isTimeoutError, ServerError} from '@sanity/client'
import {Subject} from 'rxjs'

import {isNetworkFailure} from '../../errorReporting/isNetworkFailure'
import {getTelemetryEnvironment} from '../../telemetry/environment'
import {AuthStateType} from '../authStateType'
import {type AuthSessionEndReason, type AuthState} from '../authStore'
import {getClientErrorApiBody} from '../utils'
import {type OAuthTokens} from './types'

/** What started a renewal. */
export type OAuthRenewalTrigger =
  /** Due ahead of expiry. */
  | 'scheduled'
  /** The tab was shown with a renewal overdue, such as after the machine slept. */
  | 'tab-visible'
  /** The stored access token had expired when the app started. */
  | 'expired'
  /** The API rejected a request's token as an invalid session. */
  | 'rejected-request'
  /** The app called `refreshOAuthTokens`. */
  | 'requested'

/** How a renewal ended. */
export type OAuthRenewalOutcome = 'renewed' | 'adopted-other-tab' | 'session-ended' | 'failed'

/**
 * Why a request to the token endpoint failed. `error` is the OAuth error code when the server
 * sent one, `'unrecognized'` when it sent anything else.
 */
export type OAuthFailure =
  | {failureKind: 'http'; httpStatus: number; error?: string}
  | {failureKind: 'timeout' | 'network' | 'other'}

/**
 * Why a session ended:
 * - `refresh-refused`: the token endpoint refused the refresh token, or there was none.
 * - `refresh-expired`: the refresh token had timed out, so the session ended without a request.
 * - `client-invalid` / `client-unauthorized`: the OAuth client was deleted, or lost its
 *   `refresh_token` grant.
 * - `refresh-failed-after-expiry`: renewals kept failing with a 4xx once the access token expired.
 * - `session-expired` / `session-not-found`: the API rejected the session as expired or unknown,
 *   and a renewal didn't help or wasn't tried.
 */
export type OAuthSessionEndReason = AuthSessionEndReason

export type OAuthTokenLifetime = '<5m' | '5-30m' | '30m-2h' | '>2h'
export type OAuthSessionAge = '<1h' | '1-24h' | '1-7d' | '>7d'

/** An OAuth event, named after the telemetry event it is sent as. */
export type OAuthEvent =
  | {name: 'SDK OAuth Sign-In Started'; data: Record<string, never>}
  | {
      name: 'SDK OAuth Code Exchange Completed'
      /** `failureReason` is the OAuth error code or a fixed category. */
      data: {success: boolean; durationMs: number; failureReason?: string}
    }
  | {
      name: 'SDK OAuth Token Renewed'
      data: {
        trigger: OAuthRenewalTrigger
        outcome: OAuthRenewalOutcome
        durationMs: number
        /** Whether renewals take turns across tabs (Web Locks), or only within this tab. */
        lockAvailable: boolean
        /** Only for `renewed`. */
        accessTokenLifetime?: OAuthTokenLifetime
        failure?: OAuthFailure
      }
    }
  | {
      name: 'SDK OAuth Session Ended'
      /** `sessionAge` is missing for tokens stored before the sign-in time was. */
      data: {reason: OAuthSessionEndReason; sessionAge?: OAuthSessionAge}
    }
  | {
      name: 'SDK OAuth Request Retried'
      /** `renewed`: whether the retry needed a renewal, rather than a token one had replaced. */
      data: {renewed: boolean; recovered: boolean}
    }

/** An OAuth event kept until telemetry has sent it. */
export type KeptOAuthEvent = OAuthEvent & {createdAt: string}

/** Storage key for OAuth events not sent yet. */
const OAUTH_TELEMETRY_KEY = '__sanity_oauth_telemetry'
/** Storage key for whether the last signed-in user allowed telemetry. */
const OAUTH_TELEMETRY_CONSENT_KEY = '__sanity_oauth_telemetry_consent'
/** Enough for a few sessions; a renewal loop drops its oldest events instead of filling storage. */
const MAX_KEPT_EVENTS = 50

const OAUTH_EVENT_NAMES: ReadonlySet<string> = new Set<OAuthEvent['name']>([
  'SDK OAuth Sign-In Started',
  'SDK OAuth Code Exchange Completed',
  'SDK OAuth Token Renewed',
  'SDK OAuth Session Ended',
  'SDK OAuth Request Retried',
])

/** Emits whenever an OAuth event is kept, so telemetry running in this page can send it. */
export const oauthEventKept$ = new Subject<void>()

function readKeptEvents(storage: Storage): KeptOAuthEvent[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(OAUTH_TELEMETRY_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (entry): entry is KeptOAuthEvent =>
        typeof entry === 'object' &&
        entry !== null &&
        OAUTH_EVENT_NAMES.has(entry.name) &&
        typeof entry.createdAt === 'string',
    )
  } catch {
    return []
  }
}

function writeKeptEvents(storage: Storage, events: KeptOAuthEvent[]): boolean {
  try {
    if (events.length) storage.setItem(OAUTH_TELEMETRY_KEY, JSON.stringify(events))
    else storage.removeItem(OAUTH_TELEMETRY_KEY)
    return true
  } catch {
    // Full or blocked storage: the events are lost, which is fine for telemetry
    return false
  }
}

/**
 * Keeps an OAuth event in `storage` until telemetry has sent it. The intake refuses requests
 * without a token, and the events that matter most (a sign-in, a session that ended) happen while
 * there is none, often just before the page leaves for sign-in. Nothing is kept where telemetry
 * never runs, or unless the last signed-in user allowed it: kept events go out under whoever signs
 * in next, so one who declined must not leave any behind. Tabs share the storage without a lock,
 * so two tabs writing at once can lose or repeat an event, which telemetry can live with.
 */
export function keepOAuthEvent(storage: Storage | undefined, event: OAuthEvent): void {
  if (!storage || !getTelemetryEnvironment()) return
  if (storage.getItem(OAUTH_TELEMETRY_CONSENT_KEY) !== 'granted') return
  const events = [...readKeptEvents(storage), {...event, createdAt: new Date().toISOString()}]
  if (writeKeptEvents(storage, events.slice(-MAX_KEPT_EVENTS))) oauthEventKept$.next()
}

/**
 * Records whether the signed-in user allowed telemetry. Declining drops the events kept so far,
 * which may be someone else's.
 */
export function setOAuthTelemetryConsent(storage: Storage | undefined, granted: boolean): void {
  if (!storage) return
  try {
    storage.setItem(OAUTH_TELEMETRY_CONSENT_KEY, granted ? 'granted' : 'declined')
  } catch {
    // Blocked storage keeps nothing either way
  }
  if (!granted) writeKeptEvents(storage, [])
}

/** The OAuth events kept in `storage`, oldest first. */
export function readKeptOAuthEvents(storage: Storage | undefined): KeptOAuthEvent[] {
  return storage ? readKeptEvents(storage) : []
}

/** Removes `sent` from the OAuth events kept in `storage`, keeping any kept since. */
export function removeSentOAuthEvents(storage: Storage | undefined, sent: KeptOAuthEvent[]): void {
  if (!storage) return
  const sentEntries = new Set(sent.map((event) => JSON.stringify(event)))
  writeKeptEvents(
    storage,
    readKeptEvents(storage).filter((event) => !sentEntries.has(JSON.stringify(event))),
  )
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export function tokenLifetimeBucket(lifetimeMs: number): OAuthTokenLifetime {
  if (lifetimeMs < 5 * MINUTE) return '<5m'
  if (lifetimeMs < 30 * MINUTE) return '5-30m'
  if (lifetimeMs <= 2 * HOUR) return '30m-2h'
  return '>2h'
}

function sessionAgeBucket(ageMs: number): OAuthSessionAge {
  if (ageMs < HOUR) return '<1h'
  if (ageMs < DAY) return '1-24h'
  if (ageMs < 7 * DAY) return '1-7d'
  return '>7d'
}

/** The session age of tokens signed in at `signedInAt`, for a `SDK OAuth Session Ended` event. */
export function sessionAgeOf(signedInAt: number | undefined): {sessionAge?: OAuthSessionAge} {
  return signedInAt === undefined ? {} : {sessionAge: sessionAgeBucket(Date.now() - signedInAt)}
}

// The codes the token and authorize endpoints send (RFC 6749, 7009, 8707). Anything else is
// reported as `unrecognized`, so no server text ends up in telemetry.
const OAUTH_ERROR_CODES: ReadonlySet<string> = new Set([
  'invalid_request',
  'invalid_client',
  'invalid_grant',
  'unauthorized_client',
  'unsupported_grant_type',
  'unsupported_response_type',
  'invalid_scope',
  'invalid_target',
  'unsupported_token_type',
  'access_denied',
  'server_error',
  'temporarily_unavailable',
])

/** `code` when it is a known OAuth error code, `'unrecognized'` otherwise. */
export function toOAuthErrorCode(code: string): string {
  return OAUTH_ERROR_CODES.has(code) ? code : 'unrecognized'
}

/**
 * The OAuth error code of a token endpoint error. The API sends its generic error shape for now,
 * with the code in words at the start of `message` (`Invalid grant: …`).
 */
function oauthErrorCodeOf(error: ClientError | ServerError): string | undefined {
  const body = getClientErrorApiBody(error)
  if (!body) return undefined
  const code: unknown = body.error
  if (typeof code === 'string' && OAUTH_ERROR_CODES.has(code)) return code
  // A proxy can send any JSON, so `message` may not be text
  const message: unknown = body.message
  const inWords = typeof message === 'string' ? message.match(/^([A-Za-z ]+):/)?.[1] : undefined
  return toOAuthErrorCode(inWords ? inWords.toLowerCase().replaceAll(' ', '_') : '')
}

/** Why a session whose refresh token can't be used ended: it timed out, or there was none. */
export function unusableRefreshTokenReason(tokens: OAuthTokens | undefined): OAuthSessionEndReason {
  return tokens?.refreshToken ? 'refresh-expired' : 'refresh-refused'
}

const SESSION_END_REASONS: Partial<Record<string, OAuthSessionEndReason>> = {
  invalid_grant: 'refresh-refused',
  invalid_client: 'client-invalid',
  unauthorized_client: 'client-unauthorized',
}

/**
 * Why a refresh that failed with `failure` ended the session. A code that doesn't end it on its
 * own only does once the access token has expired.
 */
export function sessionEndReasonOf(failure: OAuthFailure): OAuthSessionEndReason {
  const code = failure.failureKind === 'http' ? failure.error : undefined
  return (code && SESSION_END_REASONS[code]) || 'refresh-failed-after-expiry'
}

/** A failed request to the token endpoint, reduced to its status and error code. */
export function failureOf(error: unknown): OAuthFailure {
  if (isTimeoutError(error) || (error instanceof Error && error.name === 'TimeoutError')) {
    return {failureKind: 'timeout'}
  }
  if (error instanceof ClientError || error instanceof ServerError) {
    const code = oauthErrorCodeOf(error)
    return {failureKind: 'http', httpStatus: error.statusCode, ...(code ? {error: code} : {})}
  }
  if (isNetworkFailure(error)) return {failureKind: 'network'}
  return {failureKind: 'other'}
}

/** The `failureReason` of a code exchange that failed: its OAuth error code, or a fixed category. */
export function exchangeFailureReason(error: unknown): string {
  const failure = failureOf(error)
  if (failure.failureKind !== 'http') return failure.failureKind
  return failure.error ?? `http-${failure.httpStatus}`
}

/**
 * Why a session ended after a `logout`. Only a `logout` while signed in ends a session: the
 * user's choice without a reason, an expired session, or nothing for a retried sign-in. A
 * `logout` after the session ended keeps why it ended, and one after an error says nothing.
 */
export function sessionEndReasonOfLogout(
  before: AuthState,
  // `LogoutOptions['reason']`, written out: importing `logout` here would be circular
  reason: 'session-expired' | 'retry' | undefined,
): AuthSessionEndReason | undefined {
  if (before.type === AuthStateType.LOGGED_OUT) return before.reason
  if (before.type !== AuthStateType.LOGGED_IN || reason === 'retry') return undefined
  return reason ?? 'user-signed-out'
}
