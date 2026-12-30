// The interface of an OAuth session and the types it works with. `createOAuthSession` implements
// it.
//
// An instance is one session object. The instances that share the same storage share one pair:
// the tabs of an origin in a browser, or the processes on a machine.

import {type Observable} from 'rxjs'

import {type OAuthSessionEndpoints, type OAuthTokenResponse} from './endpoints'

/**
 * The access token of an OAuth session, with its timing. The refresh token stays inside the
 * session.
 *
 * @beta
 */
export interface OAuthSessionTokens {
  accessToken: string
  /** Epoch milliseconds when the access token expires. */
  expiresAt: number
  /** Epoch milliseconds when the access token is renewed, ahead of `expiresAt`. */
  refreshAt: number
  /**
   * Epoch milliseconds of the sign-in this pair descends from, kept across renewals. Missing for
   * pairs stored before it was recorded.
   */
  signedInAt?: number
  /**
   * Epoch milliseconds when the token endpoint issued this pair. Missing for pairs stored before
   * it was recorded.
   */
  issuedAt?: number
}

/**
 * The token pair as the session stores it, with the refresh token.
 *
 * @internal
 */
export interface OAuthSessionPair extends OAuthSessionTokens {
  /**
   * Single-use: every refresh returns a new one and invalidates this one. Missing when the OAuth
   * client was not given the `refresh_token` grant: the session then ends when the access token
   * expires.
   */
  refreshToken?: string
  /**
   * Epoch milliseconds when the refresh token expires: when the token response arrived, plus its
   * `refresh_token_timeout`. Missing when the server did not send a timeout.
   */
  refreshTokenExpiresAt?: number
  /**
   * How the token endpoint issued the pair, as in the SDK's `OAuthTokens`. Only `bearer` so far;
   * it lets a later version tell a pair bound to a key (DPoP) from one that isn't. Missing for
   * pairs stored before it was recorded.
   */
  tokenType?: 'bearer'
  /**
   * A random id of the sign-in this pair descends from, kept across renewals. Unlike `signedInAt`,
   * two sign-ins never share it. Missing for pairs stored before it was recorded, and for pairs an
   * earlier SDK version renewed.
   */
  signInId?: string
}

/**
 * What started a renewal: the schedule ahead of expiry, the host no longer being idle with a
 * renewal overdue (`active`; both only while `keepAlive` holds), or a rejected token reported to
 * `rejected` (`requested`).
 *
 * @beta
 */
export type OAuthSessionRenewalCause = 'scheduled' | 'active' | 'requested'

/**
 * How a renewal ended. `superseded`: another instance had already renewed the same sign-in, and
 * the renewal used that pair instead of its own. A pair from another sign-in ends the renewal as
 * `session-ended` instead, without handing it out.
 *
 * @beta
 */
export type OAuthSessionRenewalResult = 'renewed' | 'superseded' | 'session-ended' | 'failed'

/**
 * Why a session ended. `refresh-refused`: the session ended when the refresh token was refused.
 * `refresh-expired`: the session ended without a request, because the refresh token had expired.
 * `user-signed-out`: `end()`. `session-expired` and `session-not-found`: the API rejected a token
 * that a renewal had just issued, with `SIO-401-AEX` or `SIO-401-ANF` (see `rejected`).
 * `storage-failed`: storage refused the renewed pair. The renewal used up the refresh token, so
 * the session can't go on without it.
 *
 * @beta
 */
export type OAuthSessionEndReason =
  | 'user-signed-out'
  | 'refresh-refused'
  | 'refresh-expired'
  | 'session-expired'
  | 'session-not-found'
  | 'storage-failed'

/**
 * The credential the session hands a client: the access token, or `undefined` when signed out.
 * It may gain fields, such as a way to sign each request for sender-constrained tokens (DPoP), so
 * pass it on whole, as a client's reactive `auth` takes it, rather than reading `token` alone.
 *
 * @beta
 */
export type OAuthSessionCredential = {token: string} | undefined

/**
 * Synchronous key-value storage. The session checks for a sign-out and stores a pair in one step,
 * and reads the latest pair right before renewing, so it cannot wait on storage.
 *
 * @beta
 */
export interface OAuthSessionStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/**
 * Storage that belongs to this instance alone, such as `sessionStorage` or memory. The pair kept
 * here is never shared, so no lock is needed.
 *
 * @beta
 */
export type OAuthSessionInstanceStorage = OAuthSessionStorage

/**
 * Storage that every instance sees, such as `localStorage` or a file, with the lock and change
 * notifications that sharing it takes. `createOAuthBrowserStorage` makes one for a browser.
 *
 * @beta
 */
export interface OAuthSessionSharedStorage extends OAuthSessionStorage {
  /**
   * Runs `task` while holding the lock called `name`, exclusively across every instance that
   * shares this storage: Web Locks in a browser, a lock file outside one. Refresh tokens are
   * single-use, so two instances redeeming the same one would sign one of them out.
   *
   * When `signal` aborts before the lock is granted, rejects with its reason and never runs
   * `task`, as Web Locks do. An implementation that ignores `signal` waits as long as it takes.
   */
  withLock<T>(name: string, task: () => Promise<T>, options?: {signal?: AbortSignal}): Promise<T>
  /**
   * Emits the key of every item another instance changes. Optional for correctness: an instance
   * reads the stored pair under the lock before renewing. Without it, an instance learns of
   * another instance's renewal or sign-out only then.
   */
  changes: Observable<string>
  /**
   * Releases what the storage holds open, such as a channel: `changes` completes, and other
   * instances are no longer told of writes. For whoever created the storage; the session never
   * calls it. Make it a no-op when there is nothing to release.
   */
  close(): void
}

/**
 * What the session needs to know about the host it runs in. The session has no browser code of its
 * own: in a browser, pass `pageVisibilityHost`.
 *
 * While the host is idle, the session stops renewing in the background after one renewal, so the
 * refresh token's idle timeout can run out on a host nobody uses. A request with an expired token
 * still renews. When the host stops being idle with a renewal overdue, the session renews at once,
 * ahead of the requests made then.
 *
 * @beta
 */
export interface OAuthSessionHost {
  /** Whether the host is idle now: in a browser, whether the page is hidden. */
  isIdle(): boolean
  /**
   * Emits when the host becomes idle (`true`) or stops being idle (`false`), and only on a change:
   * in a browser, when the page is hidden or shown again. `pageVisibilityHost` hears nothing when
   * the machine wakes with the page still shown; requests with the expired token then go through
   * `rejected` until the schedule catches up.
   */
  idleChanges: Observable<boolean>
}

/** @beta */
export interface OAuthSessionOptions {
  clientId: string
  /**
   * The key the pair is stored under. The session's other keys and its lock are named after it.
   */
  storageKey: string
  endpoints: OAuthSessionEndpoints
  /**
   * Where the pair is kept. With `OAuthSessionSharedStorage`, every instance that shares it holds
   * the same pair, renewals run one at a time under its lock, and changes reach the other
   * instances. With `OAuthSessionInstanceStorage`, or without storage (memory), the pair is this
   * instance's alone.
   */
  storage?: OAuthSessionInstanceStorage | OAuthSessionSharedStorage
  /** The host the session runs in. Defaults to one that is never idle, as in Node or a test. */
  host?: OAuthSessionHost
  /** How long before expiry the access token is renewed. */
  renewBeforeExpiryMs?: number
  /** Debug log, called with a printf-style format. Tokens are only ever passed as tags. */
  log?: (format: string, ...args: unknown[]) => void
  instrumentation?: OAuthSessionInstrumentation
}

/**
 * Hooks for observing the session, for logging, tracing or telemetry. They are called
 * synchronously and are not awaited. A hook that throws is logged and does not affect the
 * session.
 *
 * @beta
 */
export interface OAuthSessionInstrumentation {
  /**
   * Called when a renewal starts. `reason` is the one the caller passed to `rejected`, when that
   * call started the renewal; a call that joins a renewal already in flight starts none. Return an
   * observer to hear how it ended.
   */
  onRenewal?: (renewal: {
    cause: OAuthSessionRenewalCause
    reason?: string
  }) => OAuthSessionRenewalObserver | void
}

/**
 * Hears how one renewal ended.
 *
 * @beta
 */
export interface OAuthSessionRenewalObserver {
  /**
   * Called once, when the renewal settles. `error` is the failure behind a `failed` renewal, or
   * the refusal behind a `session-ended` one.
   */
  onEnd?: (end: {result: OAuthSessionRenewalResult; error?: unknown}) => void
}

/**
 * What a caller knows about a rejected token: see `OAuthSession.rejected`.
 *
 * @beta
 */
export interface OAuthSessionRejectionDetails {
  /** The API's error code, such as `SIO-401-AEX`. */
  code?: string
  /**
   * Why the caller reports it, in its own words, such as `rejected-request`. Passed to
   * `instrumentation.onRenewal` when the report starts a renewal.
   */
  reason?: string
}

/**
 * What a caller can do after the API rejected a token: see `OAuthSession.rejected`.
 *
 * @beta
 */
export type OAuthSessionRejection =
  | {type: 'renewed'; token: string}
  | {type: 'signed-out'; reason?: OAuthSessionEndReason}
  | {type: 'mismatch'}

/**
 * What a session knows about an access token it held.
 *
 * - `current`: the access token the session holds now. It may have expired.
 * - `replaced`: an earlier token of the current sign-in, which a renewal has since replaced.
 * - `session-ended`: a token of a sign-in that has since ended: by a sign-out, a refused or expired
 *   refresh token, or a new sign-in that replaced the pair.
 *
 * @internal
 */
export interface OAuthSessionTokenInfo {
  status: 'current' | 'replaced' | 'session-ended'
}

/**
 * A session that this instance ended.
 *
 * @beta
 */
export interface OAuthSessionEnd {
  reason: OAuthSessionEndReason
  /** When the session's sign-in happened. Missing for a pair stored before it was recorded. */
  signedInAt?: number
  /** The token endpoint's refusal that ended it, when a renewal did. */
  error?: unknown
}

/**
 * A sign-in in progress, from `beginSignIn`. Begin it before the code exchange, and complete it
 * with the exchange's response.
 *
 * @beta
 */
export interface OAuthSessionSignIn {
  /**
   * Stores the pair the code exchange returned, replacing (and revoking) whatever pair was stored.
   * Resolves `undefined`, and revokes the new pair, when the user signed out in any instance
   * since the sign-in began. Completes once: a second call rejects.
   */
  complete(response: OAuthTokenResponse): Promise<OAuthSessionTokens | undefined>
}

/**
 * The token pair of an OAuth sign-in over its lifetime, coordinated across the instances that
 * share its storage.
 *
 * @beta
 */
export interface OAuthSession {
  /** The pair this instance holds, `undefined` when signed out. Replays the current value. */
  tokens: Observable<OAuthSessionTokens | undefined>
  /** The pair this instance holds now. */
  get(): OAuthSessionTokens | undefined
  /**
   * The credential to send, in the shape a client's reactive `auth` takes: a promise per emission.
   * A renewal this instance starts is emitted as it starts, so a request made while it is out
   * waits for the new token instead of sending the old one. Connected for the session's lifetime.
   */
  auth: Observable<Promise<OAuthSessionCredential>>
  /**
   * Begins a sign-in. Call it before the code exchange: a sign-out by the user (`end()`) in any
   * instance while the exchange is out wins over the sign-in,
   * and its pair is revoked instead of stored. A session ended for another reason doesn't cancel
   * it.
   */
  beginSignIn(): OAuthSessionSignIn
  /**
   * Keeps the session alive: renews ahead of expiry, and when the host becomes active with a
   * renewal overdue, until the returned function is called. Renewing is what keeps a session past
   * the refresh token's idle timeout, so only hold it while the session is in use. Safe to call
   * more than once: renewals run while any holder remains. A failed renewal is tried again with
   * backoff while the session is kept alive.
   */
  keepAlive(): () => void
  /**
   * Signs the user out in every instance: clears the pair and revokes its tokens. A renewal or a
   * sign-in in flight, in this instance or another, revokes the pair it obtains instead of storing
   * it. Resolves when the revoke requests have answered, whatever the answer, so a host can wait
   * for them before leaving the page, which would cancel them.
   *
   * Only for the user's own sign-out. When the API rejects a token, call `rejected` instead: the
   * session then decides whether that sign-in is over.
   */
  end(): Promise<void>
  /**
   * Tells the session that the API rejected `accessToken`, and says what the caller can do about
   * it. Call it from a request handler, with the API's error code when there is one, and a
   * `reason` for telemetry when the caller wants one.
   *
   * - `renewed`: the request can go out again with `token`. This call renewed it, another instance
   *   did, or an earlier renewal already replaced the rejected token.
   * - `signed-out`: there is no current sign-in. It ended earlier, here or in another instance, or
   *   it ends now in every instance, because renewing can't help: the refresh token was refused, or
   *   the token a renewal for this rejection had just issued was rejected too, as expired
   *   (`SIO-401-AEX`, giving `session-expired`) or unknown (`SIO-401-ANF`, giving
   *   `session-not-found`). `reason` is missing when the session doesn't know it, such as a
   *   sign-out in another instance.
   *
   * An expired or unknown token is otherwise answered with a renewal, and so is any other
   * rejection, with or without a code.
   * - `mismatch`: there is a current sign-in, but the token isn't from it. Someone signed in since,
   *   or the session never held the token. Nothing changes, and the request fails. The current
   *   token, which may be someone else's, is never handed out for it.
   *
   * Rejects when a renewal failed for another reason, such as the network. The pair is kept then.
   */
  rejected(
    accessToken: string,
    details?: OAuthSessionRejectionDetails,
  ): Promise<OAuthSessionRejection>
  /**
   * Every session this instance ended: by `end`, a refused renewal, or a rejection. A sign-out in
   * another instance clears the pair here without an event.
   */
  ended: Observable<OAuthSessionEnd>
  /**
   * Releases what this instance holds: stops renewing, stops listening for other instances, and
   * completes `tokens`, `auth` and `ended`. The pair stays in storage, so this is not a sign-out. A
   * renewal in flight still stores its pair. Afterwards, `rejected` and `end` reject, and
   * `beginSignIn` throws.
   */
  dispose(): void
}

/**
 * The session with what only the SDK's own code and tests use. Hosts get `OAuthSession`, so the
 * session could later run in one place, such as a shared worker, behind the same interface.
 *
 * @internal
 */
export interface OAuthSessionInternal extends OAuthSession {
  /**
   * What this instance knows about `accessToken`: whether it is the current token, an earlier one
   * of the same sign-in, or one of a sign-in that has ended. `undefined` for a token this instance
   * never held, such as a credential of a request's own or one only another instance held.
   */
  inspect(accessToken: string): OAuthSessionTokenInfo | undefined
  /**
   * Renews the pair that carried `accessToken`, typically because a request with it was rejected.
   * When a renewal has already replaced it and the replacement has not expired, resolves to the
   * current pair without a request. Single-flight within the instance, and across instances that
   * share storage: a newer pair another instance stored meanwhile is used instead of renewing
   * again.
   *
   * Resolves `undefined` when there is no pair, when the session ended (the refresh token was
   * refused or had expired), or when `accessToken` is not a token of the current sign-in: one the
   * session never held, or one of a sign-in that has ended. The current pair is never handed out
   * for those, since it may belong to someone else. Rejects when the renewal failed for another
   * reason, such as the network; the pair is kept then.
   */
  renew(accessToken: string, reason?: string): Promise<OAuthSessionPair | undefined>
}
