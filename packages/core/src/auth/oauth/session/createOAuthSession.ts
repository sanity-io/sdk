// The OAuth session: the token pair of one sign-in over its whole lifetime, shared by the
// instances that use the same storage (the tabs of an origin, or the processes on a machine).
// Depends on rxjs and the files next to it only. The interface is in `./types`.
//
// How it flows
//
// - Sign-in: the host exchanges the code and hands the response to `beginSignIn().complete()`.
//   `completeSignIn` stores the pair under the lock.
// - Renewal: two things start one. The schedule ahead of expiry, while `keepAlive` holds
//   (`scheduled$`, `overdueAfterIdle$`, `renewInBackground`), and a rejection reported to
//   `rejected` (`handleRejection`, through the internal `renew`). Both end in `refresh`, under
//   the lock: `pairToRedeem` reads the stored pair and decides whether to redeem its refresh
//   token or use a pair another instance already stored, and `publishRenewal` stores the result
//   unless the session changed while the request was out.
// - Sign-out: `end` clears the pair everywhere and revokes it (`endSignIn`). The session also ends
//   on its own when the refresh token is refused, when storage refuses a renewed pair, and when a
//   rejection shows that a renewal didn't help.
// - Other instances: `tokenStorage` takes over a pair another instance stored when it hears of
//   the change. Every decision under the lock reads storage again, since a notice can come late or
//   never.
//
// State
//
// - The pair: in storage, which is the truth (`storedPair`), and in `tokenStorage`, which is
//   what this instance holds and hands out through `tokens` and `auth`.
// - The sign-out markers (epochs): per kind, a counter here and a random value in storage. A
//   renewal or sign-in that started before a marker changed throws its result away.
// - Which sign-in each token this instance held belongs to (`tokenStorage.signInOfToken`), and
//   which sign-ins it ended, so it never takes one of those over again.
// - `renewedFrom` traces renewals of pairs without a sign-in id or time. `issuedForRejection`
//   remembers the tokens a renewal issued for a rejection. `lastEnd` and `endCount` tell
//   `rejected` why a sign-in ended.
//
// Rules it keeps, checked with generated runs in `createOAuthSession.rules.test.ts`
//
// 1. A rejected request is only ever retried as the same sign-in. A token the session hands out
//    for a rejected one comes from the same sign-in, never from one that replaced it, which may
//    be someone else's.
// 2. A refresh token is never redeemed twice.
// 3. What happens to one sign-in's tokens never ends or replaces another sign-in.
// 4. A storage read or write that fails fails the operation, and never clears or replaces a good
//    pair. A write refused after a renewal ends the sign-in, since its refresh token is used up.
// 5. Storage never holds a pair whose refresh token was used or revoked, unless storage refused
//    the write that would have replaced it.

import {
  connectable,
  defer,
  EMPTY,
  merge,
  NEVER,
  type Observable,
  ReplaySubject,
  Subject,
  type Subscription,
  timer,
} from 'rxjs'
import {
  distinctUntilChanged,
  filter,
  ignoreElements,
  map,
  retry,
  switchMap,
  tap,
} from 'rxjs/operators'

import {describeTokens, refreshTokenTag, tokenTag} from './describeTokens'
import {OAuthTokenRequestError, type OAuthTokenResponse} from './endpoints'
import {compareSignIns, createOAuthTokenStorage, forgetOldest, type SignIn} from './tokenStorage'
import {
  type OAuthSession,
  type OAuthSessionCredential,
  type OAuthSessionEnd,
  type OAuthSessionEndReason,
  type OAuthSessionHost,
  type OAuthSessionInternal,
  type OAuthSessionOptions,
  type OAuthSessionPair,
  type OAuthSessionRejection,
  type OAuthSessionRejectionDetails,
  type OAuthSessionRenewalCause,
  type OAuthSessionRenewalObserver,
  type OAuthSessionRenewalResult,
  type OAuthSessionSharedStorage,
  type OAuthSessionSignIn,
  type OAuthSessionStorage,
  type OAuthSessionTokenInfo,
  type OAuthSessionTokens,
} from './types'

/**
 * How long before expiry the access token is renewed, unless configured.
 *
 * @beta
 */
export const DEFAULT_OAUTH_SESSION_RENEW_BEFORE_EXPIRY_MS = 60_000

/**
 * How long a renewal waits for another instance's before giving up. The renewal then fails like
 * any transient failure, and the pair is kept.
 */
const LOCK_TIMEOUT_MS = 30_000

/** The longest delay `setTimeout` takes. */
const MAX_TIMER_MS = 2 ** 31 - 1

/** The host when none is given: never idle, as in Node or a test. */
const NEVER_IDLE: OAuthSessionHost = {isIdle: () => false, idleChanges: NEVER}

/**
 * The API's codes for a token that belongs to no valid session: expired (`SIO-401-AEX`) or
 * unknown (`SIO-401-ANF`). Any other rejection doesn't say the session is over.
 */
const INVALID_SESSION_CODES = new Set(['SIO-401-AEX', 'SIO-401-ANF'])

/**
 * How long after a renewal made for a rejection the API's rejection of its token still means the
 * renewal didn't help: the time it takes to retry the request.
 */
const REJECTION_RETRY_WINDOW_MS = 60_000

/** The longest wait between tries of a scheduled renewal that keeps failing. */
const MAX_RETRY_DELAY_MS = 60_000

/** Never renew sooner than this after a token was issued, so a very short lifetime can't spin. */
const MIN_REFRESH_DELAY_MS = 5_000

/**
 * Token endpoint answers that mean the session can't be renewed: the refresh token was refused,
 * the client was deleted (which destroys its sessions), or its `refresh_token` grant was removed.
 */
const SESSION_ENDING_ERRORS = new Set(['invalid_grant', 'invalid_client', 'unauthorized_client'])

/**
 * Whether a failed renewal ends the session. Anything else, such as a proxy's 403, a 5xx or a
 * network failure, leaves the refresh token usable for a later try. Once the access token has
 * expired, requests wait for a new one, so a 4xx that may never clear ends the session too,
 * except a timeout (408) or a rate limit (429).
 */
function endsSession(
  err: unknown,
  tokens: OAuthSessionPair,
  now: number,
): err is OAuthTokenRequestError {
  if (!(err instanceof OAuthTokenRequestError)) return false
  if (err.error !== undefined && SESSION_ENDING_ERRORS.has(err.error)) return true
  const {statusCode} = err
  return (
    now >= tokens.expiresAt &&
    statusCode >= 400 &&
    statusCode < 500 &&
    statusCode !== 408 &&
    statusCode !== 429
  )
}

/**
 * Whether `stored` is a different pair from `rejected`, because a renewal or a sign-in replaced
 * it.
 */
function isAnotherPair(stored: OAuthSessionPair, rejected: OAuthSessionPair): boolean {
  return (
    stored.accessToken !== rejected.accessToken || stored.refreshToken !== rejected.refreshToken
  )
}

function isSharedStorage(storage: OAuthSessionStorage): storage is OAuthSessionSharedStorage {
  return 'withLock' in storage
}

/** Whether the refresh token has expired. Always false when the server did not send a timeout. */
function isRefreshTokenExpired(tokens: OAuthSessionPair, now = Date.now()): boolean {
  return tokens.refreshTokenExpiresAt !== undefined && now >= tokens.refreshTokenExpiresAt
}

/**
 * How long after issue a token with `lifetimeMs` left is renewed: the margin before expiry, but
 * never earlier than halfway through the lifetime (a margin longer than a short-lived token would
 * otherwise renew at once) and never sooner than the floor after issue.
 */
function renewAfterMs(lifetimeMs: number, renewBeforeExpiryMs: number): number {
  return Math.max(lifetimeMs - renewBeforeExpiryMs, lifetimeMs / 2, MIN_REFRESH_DELAY_MS)
}

/**
 * Whether a request that carried `sentAccessToken` needs a renewal before it can be retried:
 * when `current` still holds that token, or when the pair that replaced it has expired too.
 */
function needsRenewal(
  current: OAuthSessionPair,
  sentAccessToken: string,
  now = Date.now(),
): boolean {
  return sentAccessToken === current.accessToken || now >= current.expiresAt
}

/**
 * The pair a token response yields. `previous` is the pair a refresh renews: its refresh token
 * stays in use when the server did not rotate it.
 */
function pairFromResponse(
  response: OAuthTokenResponse,
  renewBeforeExpiryMs: number,
  issuedAt: number,
  previous?: OAuthSessionPair,
): OAuthSessionPair {
  const lifetimeMs = response.expires_in * 1000
  const refreshTokenExpiresAt =
    response.refresh_token_timeout === undefined
      ? // The server kept the old refresh token, so it keeps its old expiry.
        response.refresh_token === undefined
        ? previous?.refreshTokenExpiresAt
        : undefined
      : issuedAt + response.refresh_token_timeout * 1000
  return {
    accessToken: response.access_token,
    // `toTokenResponse` accepts only bearer tokens.
    tokenType: 'bearer',
    refreshToken: response.refresh_token ?? previous?.refreshToken,
    expiresAt: issuedAt + lifetimeMs,
    refreshAt: issuedAt + renewAfterMs(lifetimeMs, renewBeforeExpiryMs),
    issuedAt,
    signedInAt: previous ? previous.signedInAt : issuedAt,
    ...(refreshTokenExpiresAt === undefined ? {} : {refreshTokenExpiresAt}),
    ...signInIdOf(previous),
  }
}

/**
 * The pair as the session hands it out: without the refresh token, which never leaves the
 * session, and without the fields only the session uses (the sign-in id and the token type).
 */
function withoutRefreshToken(pair: OAuthSessionPair): OAuthSessionTokens
function withoutRefreshToken(pair: OAuthSessionPair | undefined): OAuthSessionTokens | undefined
function withoutRefreshToken(pair: OAuthSessionPair | undefined): OAuthSessionTokens | undefined {
  if (!pair) return undefined
  const {
    refreshToken: _refreshToken,
    refreshTokenExpiresAt: _refreshTokenExpiresAt,
    signInId: _signInId,
    tokenType: _tokenType,
    ...tokens
  } = pair
  return tokens
}

/**
 * The sign-in id a token response's pair carries: the renewed pair's, or a new one for a sign-in.
 * A renewal of a pair without one keeps it without one.
 */
function signInIdOf(previous: OAuthSessionPair | undefined): {signInId?: string} {
  if (!previous) return {signInId: randomEpoch()}
  return previous.signInId === undefined ? {} : {signInId: previous.signInId}
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** A random epoch value, so every sign-out writes a new one. */
function randomEpoch(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}

/**
 * The token pair of one OAuth sign-in over its lifetime: shared by the instances that use the same
 * shared storage, renewed ahead of expiry and on demand, and ended by a refused refresh token or a
 * sign-out.
 *
 * - With `OAuthSessionSharedStorage`, a renewal or a sign-out in one instance reaches the others,
 *   and renewals run one at a time under its lock, because each refresh token works once.
 * - With `OAuthSessionInstanceStorage`, or none, the pair is this instance's alone.
 * - Only a refresh that the server refuses ends the session on its own.
 *
 * @beta
 */
export function createOAuthSession(options: OAuthSessionOptions): OAuthSession {
  // Hosts get only what a session running elsewhere, such as in a shared worker, could offer too.
  const {inspect: _inspect, renew: _renew, ...session} = createOAuthSessionInternal(options)
  return session
}

/**
 * `createOAuthSession`, with what only the SDK's own code and tests use.
 *
 * @internal
 */
export function createOAuthSessionInternal({
  clientId,
  storageKey,
  endpoints,
  storage,
  renewBeforeExpiryMs = DEFAULT_OAUTH_SESSION_RENEW_BEFORE_EXPIRY_MS,
  log = () => {},
  host = NEVER_IDLE,
  instrumentation = {},
}: OAuthSessionOptions): OAuthSessionInternal {
  let disposed = false
  const assertNotDisposed = () => {
    if (disposed) throw new Error('This OAuth session has been disposed')
  }

  // -----------------------------------------------------------------------------------------------
  // Storage and the lock

  const shared = storage && isSharedStorage(storage) ? storage : undefined
  // Without shared storage the pair is this instance's alone. Serializing within the instance is
  // then enough: `refresh` joins a renewal in flight.
  const withLock: OAuthSessionSharedStorage['withLock'] = shared
    ? (name, task, options) => shared.withLock(name, task, options)
    : (_name, task) => task()
  const tokenStorage = createOAuthTokenStorage({
    key: storageKey,
    storage,
    changes: shared?.changes,
    onDiscard: (tokens) => {
      log('a pair from a session this instance signed out of was stored, clearing and revoking it')
      void revokeTokens(tokens)
    },
  })

  /**
   * The latest pair any instance wrote. Shared storage can be ahead of this instance's state,
   * since a change reaches it a message later.
   */
  const storedPair = (): OAuthSessionPair | undefined => tokenStorage.load()

  let inflightRefresh: Promise<OAuthSessionPair | undefined> | undefined

  // The access token each of this instance's renewals replaced, by the token it got. Ties a pair
  // without a sign-in time to the pair it renewed.
  const renewedFrom = new Map<string, string>()

  // -----------------------------------------------------------------------------------------------
  // Reporting: ended sessions, renewals and instrumentation

  const ended$ = new Subject<OAuthSessionEnd>()
  // Every session end this instance reported, so `rejected` can tell whether its renewal ended one.
  let endCount = 0
  let lastEnd: {reason: OAuthSessionEndReason; signIn: SignIn | undefined} | undefined
  const reportSessionEnded = (
    reason: OAuthSessionEndReason,
    tokens: OAuthSessionPair | undefined,
    error?: unknown,
  ) => {
    const signedInAt = tokens?.signedInAt
    endCount++
    lastEnd = {reason, signIn: tokens && {signInId: tokens.signInId, signedInAt}}
    ended$.next({
      reason,
      ...(signedInAt === undefined ? {} : {signedInAt}),
      ...(error === undefined ? {} : {error}),
    })
  }

  /** Calls an instrumentation hook. A hook that throws is logged and does not affect the session. */
  function instrument<T>(hook: () => T): T | undefined {
    try {
      return hook()
    } catch (err) {
      log('instrumentation hook threw: %s', err instanceof Error ? err.message : err)
      return undefined
    }
  }

  /**
   * Every renewal this instance starts, as it starts. `auth` hands it to the client, so a request
   * made while it is out waits for the new token instead of sending the old one.
   */
  const renewalStarted$ = new Subject<{
    rejected: OAuthSessionPair
    renewal: Promise<OAuthSessionPair | undefined>
  }>()

  // -----------------------------------------------------------------------------------------------
  // Sign-out markers (epochs)

  // Two epochs, each a local counter (this instance, also without shared storage) and a random
  // value in storage (another instance, which the lock alone does not cover: that instance can
  // take the lock, clear the pair, and release it while a request here is still out).
  //
  // The end epoch changes whenever a sign-in ends (`endSignIn`). A renewal that started before it
  // must not write its result back: the pair it renewed is gone.
  //
  // The sign-out epoch changes only when the user signs out (`end`). A code exchange that started
  // before it must not write its result back, or it would sign them in again. A sign-in that ended
  // for another reason, such as an old tab seeing its session expire, doesn't cancel a new
  // sign-in.
  const counters = {end: 0, signOut: 0}
  const epochKeys = {end: `${storageKey}_end`, signOut: `${storageKey}_sign_out`}
  // Throws when storage fails to read, like the pair: an epoch that can't be read can't be
  // compared.
  const epochOf = (kind: keyof typeof counters): string => {
    const stored = storage ? storage.getItem(epochKeys[kind]) : null
    return `${counters[kind]}:${stored ?? ''}`
  }
  const advanceEpoch = (kind: keyof typeof counters) => {
    counters[kind]++
    try {
      storage?.setItem(epochKeys[kind], randomEpoch())
    } catch {
      // Best-effort: when storage refuses the write, only this instance's requests in flight see
      // the change.
    }
  }
  const endEpoch = () => epochOf('end')

  const refreshLockName = `${storageKey}_refresh`

  // -----------------------------------------------------------------------------------------------
  // Renewal: `refresh`, `pairToRedeem`, `publishRenewal`, and the internal `renew`

  /**
   * Runs `task` under the session's lock, and hands it the only way to store a pair: a renewal
   * and a sign-in each read the stored pair and write the next one without another instance
   * redeeming the same refresh token in between. Clearing the pair needs no lock.
   */
  function withPairLock<T>(
    task: (storePair: (tokens: OAuthSessionPair) => void) => Promise<T>,
    options?: {signal?: AbortSignal},
  ) {
    return withLock(refreshLockName, () => task(tokenStorage.store), options)
  }

  /** How a renewal ended, and the pair to use from then on. */
  interface RenewalOutcome {
    tokens: OAuthSessionPair | undefined
    result: OAuthSessionRenewalResult
    failure?: {error: unknown}
  }

  /**
   * Reads the stored pair under the lock, and returns the one whose refresh token to redeem, or
   * how the renewal ends without a request.
   */
  function pairToRedeem(
    stored: OAuthSessionPair | undefined,
    rejected: OAuthSessionPair,
    storePair: (tokens: OAuthSessionPair) => void,
  ): (OAuthSessionPair & {refreshToken: string}) | RenewalOutcome {
    if (!stored) {
      log('refresh: no stored pair (signed out meanwhile), clearing')
      tokenStorage.clear()
      return {tokens: undefined, result: 'session-ended'}
    }
    const takeStored = () => {
      // A renewal can keep the access token and change only the refresh token or the expiry, so
      // the whole pair is compared.
      const current = tokenStorage.get()
      if (
        stored.accessToken !== current?.accessToken ||
        stored.refreshToken !== current.refreshToken ||
        stored.expiresAt !== current.expiresAt ||
        stored.refreshAt !== current.refreshAt
      ) {
        storePair(stored)
      }
    }
    // Another sign-in replaced the pair meanwhile. This instance takes it over, but doesn't hand
    // it out for the rejected token: it may be someone else's.
    if (isAnotherPair(stored, rejected) && !isSameSignIn(stored, rejected)) {
      log('refresh: the pair belongs to another sign-in now, %s', describeTokens(stored))
      takeStored()
      return {tokens: undefined, result: 'session-ended'}
    }
    // Another instance renewed meanwhile. Its pair is used as it is, unless it has expired too:
    // then its refresh token is the one to redeem.
    if (isAnotherPair(stored, rejected) && Date.now() < stored.expiresAt) {
      log('refresh: another instance already renewed, taking %s', describeTokens(stored))
      takeStored()
      return {tokens: stored, result: 'superseded'}
    }
    if (!stored.refreshToken) {
      log('refresh: no refresh token to redeem, signing out')
      tokenStorage.clear()
      reportSessionEnded('refresh-refused', stored)
      return {tokens: undefined, result: 'session-ended'}
    }
    // The server would refuse it, so end the session without sending it.
    if (isRefreshTokenExpired(stored, Date.now())) {
      log('refresh: refresh token has expired, signing out without a request')
      tokenStorage.clear()
      reportSessionEnded('refresh-expired', stored)
      return {tokens: undefined, result: 'session-ended'}
    }
    return {...stored, refreshToken: stored.refreshToken}
  }

  /**
   * Stores the pair a renewal of `stored` got, unless the session it renewed ended while the
   * request was out. The check and the write are synchronous, so nothing in this instance can slip
   * in between.
   */
  function publishRenewal(
    response: OAuthTokenResponse,
    stored: OAuthSessionPair,
    epoch: string,
    storePair: (tokens: OAuthSessionPair) => void,
  ): RenewalOutcome {
    // The pair is valid on the server and known only here, so it is revoked rather than dropped
    // when it isn't stored. Revoked without waiting, so the lock is not held for as long as the
    // revocation takes.
    const discard = () =>
      void revokeTokens(pairFromResponse(response, renewBeforeExpiryMs, Date.now()))
    let currentEpoch: string
    let latest: OAuthSessionPair | undefined
    try {
      currentEpoch = endEpoch()
      latest = storedPair()
    } catch (err) {
      // Storage failed to read, so nothing can be checked: the renewal fails, and its pair goes.
      discard()
      throw err
    }
    // The session ended in any instance. A sign-in that replaced the pair doesn't end it: the
    // check of the stored refresh token below catches that.
    if (epoch !== currentEpoch) {
      log('refresh: signed out while the request was out, revoking the pair it returned')
      discard()
      return {tokens: undefined, result: 'session-ended'}
    }
    // The pair is gone without a sign-out this instance saw: another instance signed out but
    // could not record it, or a host that signs out by clearing the pair did. Either way the
    // session is over.
    if (!latest) {
      log('refresh: pair cleared while the request was out, revoking the pair it returned')
      discard()
      tokenStorage.clear()
      return {tokens: undefined, result: 'session-ended'}
    }
    if (latest.refreshToken !== stored.refreshToken) {
      log('refresh: pair replaced while the request was out, revoking the pair it returned')
      discard()
      // A pair of another sign-in may be someone else's, so it isn't handed out.
      return isSameSignIn(latest, stored)
        ? {tokens: latest, result: 'superseded'}
        : {tokens: undefined, result: 'session-ended'}
    }
    const next = pairFromResponse(response, renewBeforeExpiryMs, Date.now(), stored)
    log('refresh: renewed, %s', describeTokens(next))
    try {
      storePair(next)
    } catch (err) {
      // The refresh token is used up, so the session can't go on with a pair it couldn't store.
      // oxlint-disable-next-line no-console -- a sign-out must show in whatever the host logs
      console.error(`Failed to store the renewed OAuth token pair, signing out: ${errorText(err)}`)
      discard()
      // Clearing may be refused too. Ending the sign-in here keeps this instance from taking the
      // used pair over again; another instance that tries it gets `invalid_grant`.
      tokenStorage.markEnded(stored)
      tokenStorage.clear()
      reportSessionEnded('storage-failed', stored, err)
      return {tokens: undefined, result: 'session-ended'}
    }
    renewedFrom.set(next.accessToken, stored.accessToken)
    forgetOldest(renewedFrom)
    return {tokens: next, result: 'renewed'}
  }

  /**
   * How a renewal of `stored` that failed with `err` ends. Another instance cannot have redeemed
   * the refresh token: the pair was read under the lock just before. So a refusal is the end of
   * the session. Other failures keep the pair, and the caller sees the failure.
   */
  function renewalFailed(err: unknown, stored: OAuthSessionPair): RenewalOutcome {
    if (endsSession(err, stored, Date.now())) {
      log('refresh: refused (%s), signing out: %s', err.error ?? err.statusCode, err.message)
      tokenStorage.clear()
      reportSessionEnded('refresh-refused', stored, err)
      return {tokens: undefined, result: 'session-ended', failure: {error: err}}
    }
    log('refresh: failed, keeping the pair: %s', err instanceof Error ? err.message : err)
    return {tokens: undefined, result: 'failed', failure: {error: err}}
  }

  /**
   * Redeems the refresh token of `rejected`, the pair that just failed or is due for renewal, and
   * returns the pair to use from now on. Resolves `undefined` when the session is over.
   *
   * Runs under the lock. The instance that waited for the lock reads the stored pair first: if
   * another instance renewed it in the meantime, that pair supersedes this renewal and is used
   * instead of redeeming a refresh token that no longer works.
   */
  function refresh(
    rejected: OAuthSessionPair,
    cause: OAuthSessionRenewalCause,
    reason?: string,
  ): Promise<OAuthSessionPair | undefined> {
    let epoch: string
    try {
      epoch = endEpoch()
    } catch (err) {
      return Promise.reject(err)
    }
    if (inflightRefresh) {
      log('refresh requested for %s: joining the refresh in flight', describeTokens(rejected))
      return inflightRefresh
    }
    log('refresh requested for %s, waiting for the lock', describeTokens(rejected))
    // Called synchronously, inside the call that starts the renewal.
    const observer: OAuthSessionRenewalObserver | void = instrument(() =>
      instrumentation.onRenewal?.(reason === undefined ? {cause} : {cause, reason}),
    )
    // How the renewal ended, for the observer; set on every path that returns.
    let result: OAuthSessionRenewalResult = 'failed'
    let failure: {error: unknown} | undefined
    const settle = (outcome: RenewalOutcome): OAuthSessionPair | undefined => {
      result = outcome.result
      failure = outcome.failure
      return outcome.tokens
    }
    const lockWait = new AbortController()
    const lockTimeout = setTimeout(
      () =>
        lockWait.abort(
          new Error('Timed out waiting for another instance to finish renewing the OAuth session'),
        ),
      LOCK_TIMEOUT_MS,
    )
    // The lock starts a microtask later, so the renewal is announced on `auth` before anything it
    // stores: a lock that runs its task at once could otherwise land a pair it took over first,
    // and the renewal's answer would then replace it.
    const renewal = Promise.resolve()
      .then(() =>
        withPairLock(
          async (storePair) => {
            clearTimeout(lockTimeout)
            const stored = pairToRedeem(storedPair(), rejected, storePair)
            if ('result' in stored) return settle(stored)
            try {
              log('refresh: redeeming refresh token %s', refreshTokenTag(stored.refreshToken))
              const response = await endpoints.refresh({
                clientId,
                refreshToken: stored.refreshToken,
              })
              return settle(publishRenewal(response, stored, epoch, storePair))
            } catch (err) {
              const outcome = settle(renewalFailed(err, stored))
              if (result === 'failed') throw err
              return outcome
            }
          },
          {signal: lockWait.signal},
        ),
      )
      .finally(() => {
        clearTimeout(lockTimeout)
        inflightRefresh = undefined
        if (observer?.onEnd && !disposed) {
          const onEnd = observer.onEnd
          instrument(() => onEnd({result, ...failure}))
        }
      })
    inflightRefresh = renewal
    renewalStarted$.next({rejected, renewal})
    return renewal
  }

  function renew(accessToken: string, reason?: string): Promise<OAuthSessionPair | undefined> {
    if (disposed) return Promise.reject(new Error('This OAuth session has been disposed'))
    const current = tokenStorage.get()
    if (!current) return Promise.resolve(undefined)
    // Only a token of the current sign-in can be renewed. The current pair can't answer for a token
    // the session never held, or for one of a sign-in that has ended: it may be someone else's.
    const sent = inspect(accessToken)
    if (!sent || sent.status === 'session-ended') return Promise.resolve(undefined)
    // A request that went out before a renewal only needs the pair that replaced its token,
    // unless that one has expired too.
    if (!needsRenewal(current, accessToken, Date.now())) return Promise.resolve(current)
    return refresh(current, 'requested', reason)
  }

  // -----------------------------------------------------------------------------------------------
  // Which sign-in a token belongs to: the internal `inspect`

  /**
   * Whether `pair` comes from the same sign-in as `other`: the same sign-in id, or time for pairs
   * without an id (`compareSignIns`), or, for pairs stored without either, a chain of renewals this
   * instance made. A pair of another sign-in may be someone else's, so it never answers for a
   * token of `other`.
   */
  function isSameSignIn(pair: OAuthSessionPair, other: OAuthSessionPair): boolean {
    const same = compareSignIns(pair, other)
    if (same !== undefined) return same
    return pair.accessToken === other.accessToken || renewedBy(pair.accessToken, other.accessToken)
  }

  /** Whether `descendant` comes from `ancestor` through this instance's renewals. */
  function renewedBy(descendant: string, ancestor: string): boolean {
    const seen = new Set<string>()
    for (let token = renewedFrom.get(descendant); token; token = renewedFrom.get(token)) {
      if (token === ancestor) return true
      if (seen.has(token)) return false
      seen.add(token)
    }
    return false
  }

  function inspect(accessToken: string): OAuthSessionTokenInfo | undefined {
    const held = tokenStorage.signInOfToken(accessToken)
    if (!held) return undefined
    const current = tokenStorage.get()
    if (current?.accessToken === accessToken) return {status: 'current'}
    if (!current) return {status: 'session-ended'}
    const same = compareSignIns(held, current)
    if (same === true) return {status: 'replaced'}
    // Without a sign-in id or time, a token is traced through the renewals this instance made.
    if (same === undefined && renewedBy(current.accessToken, accessToken)) {
      return {status: 'replaced'}
    }
    return {status: 'session-ended'}
  }

  // -----------------------------------------------------------------------------------------------
  // The credential: `tokens` and `auth`

  /**
   * The credential, one emission per access token: a renewal and a new sign-in each emit the next
   * token, and signed out is `undefined` (anonymous).
   */
  const stored$ = tokenStorage.value.pipe(
    tap((tokens) => log('tokens now: %s', describeTokens(tokens))),
    distinctUntilChanged((a, b) => a?.accessToken === b?.accessToken),
    // An access token that expired while the host was closed goes out as it is until something
    // renews it; the renewal then becomes the credential through `renewing$`.
    map((tokens): Promise<OAuthSessionCredential> =>
      Promise.resolve(tokens ? {token: tokens.accessToken} : undefined),
    ),
  )
  const renewing$ = renewalStarted$.pipe(
    map(({rejected, renewal}) => credentialAfter(renewal, rejected)),
  )
  // Connected now, ahead of everything else that reads the pair, so a request made in the same
  // tick a new pair lands resolves the new token and not the one being replaced. Lives as long as
  // the session.
  const auth$ = connectable(merge(stored$, renewing$), {
    connector: () => new ReplaySubject<Promise<OAuthSessionCredential>>(1),
    resetOnDisconnect: false,
  })
  auth$.connect()

  /**
   * The credential a renewal yields: the new token; `undefined` when the renewal ended the
   * session (the cleared pair follows through `tokenStorage`); or, when the renewal failed and
   * the pair was kept, the token that was to be replaced, so the failure surfaces as a 401 on
   * the request rather than a hang.
   */
  function credentialAfter(
    renewal: Promise<OAuthSessionPair | undefined>,
    rejected: OAuthSessionPair,
  ): Promise<OAuthSessionCredential> {
    return renewal.then(
      (renewed) => (renewed ? {token: renewed.accessToken} : undefined),
      () => ({token: rejected.accessToken}),
    )
  }

  // -----------------------------------------------------------------------------------------------
  // Background renewal, while `keepAlive` holds

  // The schedule follows the refresh token and the expiry, which a renewal can change while
  // keeping the access token.
  const due$ = tokenStorage.value.pipe(
    distinctUntilChanged(
      (a, b) => a?.refreshToken === b?.refreshToken && a?.refreshAt === b?.refreshAt,
    ),
  )

  /**
   * Renews `tokens` in the background. A failure keeps the pair and tries again after 2, 4, 8
   * seconds and so on, up to a minute apart, for as long as the session is kept alive, so a renewal
   * due while the network is down lands once it is back. The tries stop when a failure ends the
   * session, or when a new pair replaces the one being renewed, because another instance renewed
   * or someone signed in. The schedule then follows the new pair, and renewing the old one would
   * only end the session.
   */
  function renewInBackground(
    tokens: OAuthSessionPair,
    reason: 'scheduled' | 'active',
  ): Observable<never> {
    return defer(() => refresh(tokens, reason)).pipe(
      ignoreElements(),
      retry({
        delay: (err: unknown, attempt) => {
          const delay = Math.min(1000 * 2 ** attempt, MAX_RETRY_DELAY_MS)
          log(
            '%s renewal failed, trying again in %ds: %s',
            reason,
            delay / 1000,
            err instanceof Error ? err.message : err,
          )
          return timer(delay).pipe(
            filter(() => {
              const current = tokenStorage.get()
              if (current?.refreshToken === tokens.refreshToken) return true
              log('%s renewal no longer needed: the pair was replaced', reason)
              return false
            }),
          )
        },
      }),
    )
  }

  // Whether the session has renewed on the schedule since the host became idle. An idle host
  // renews once: leaving just before a renewal then still leaves the full idle timeout of the
  // refresh token, while a tab left open in the background stops renewing after that and lets the
  // session reach its idle timeout. Reset when the host stops being idle.
  let renewedWhileIdle = false

  // When a renewal is due ahead of expiry: always while the host is in use, once while it is idle.
  const scheduled$ = due$.pipe(
    switchMap((tokens) => {
      if (!tokens?.refreshToken) return EMPTY
      // `setTimeout` fires at once for longer delays, so a far-off expiry renews early instead
      const delay = Math.min(Math.max(tokens.refreshAt - Date.now(), 0), MAX_TIMER_MS)
      log('scheduling renewal in %ds', Math.round(delay / 1000))
      return timer(delay).pipe(
        filter(() => {
          if (!host.isIdle()) return true
          if (!renewedWhileIdle) {
            renewedWhileIdle = true
            log('scheduled renewal due while the host is idle, renewing once')
            return true
          }
          log('scheduled renewal due while the host is idle, waiting until it is not')
          return false
        }),
        tap(() => log('scheduled renewal due')),
        map(() => ({tokens, reason: 'scheduled' as const})),
      )
    }),
  )

  // A renewal that fell due while the host was idle (a hidden tab's throttled timers, or a
  // machine asleep while idle) starts the moment it is no longer idle, so the requests made then
  // wait for the new token instead of going out with the expired one and earning a 401 each.
  // Nothing to do when the renewal is not due; the schedule covers that.
  const overdueAfterIdle$ = host.idleChanges.pipe(
    filter((idle) => !idle),
    tap(() => {
      renewedWhileIdle = false
    }),
    map(() => tokenStorage.get()),
    filter((tokens): tokens is OAuthSessionPair =>
      Boolean(tokens?.refreshToken && Date.now() >= tokens.refreshAt),
    ),
    tap((tokens) =>
      log('host no longer idle with a renewal overdue, renewing %s', describeTokens(tokens)),
    ),
    map((tokens) => ({tokens, reason: 'active' as const})),
  )

  // One background renewal at a time: a new reason to renew replaces the one still trying, so
  // waking while offline starts again at once instead of adding another loop of tries.
  const renewals$ = merge(overdueAfterIdle$, scheduled$).pipe(
    switchMap(({tokens, reason}) => renewInBackground(tokens, reason)),
  )

  // -----------------------------------------------------------------------------------------------
  // Sign-in and sign-out

  /**
   * Revokes both tokens, best-effort. Under RFC 7009 the server answers 200 whether or not a token
   * was valid, so the answer says nothing.
   */
  function revokeTokens(tokens: OAuthSessionPair): Promise<unknown> {
    return Promise.allSettled(
      [tokens.accessToken, tokens.refreshToken]
        .filter((token): token is string => Boolean(token))
        .map((token) => endpoints.revoke({clientId, token})),
    )
  }

  function beginSignIn(): OAuthSessionSignIn {
    assertNotDisposed()
    const since = epochOf('signOut')
    let completed = false
    return {
      complete(response) {
        if (completed) return Promise.reject(new Error('This sign-in has already completed'))
        completed = true
        return completeSignIn(response, since).then(withoutRefreshToken)
      },
    }
  }

  async function completeSignIn(
    response: OAuthTokenResponse,
    since: string,
  ): Promise<OAuthSessionPair | undefined> {
    const tokens = pairFromResponse(response, renewBeforeExpiryMs, Date.now())
    log('sign-in: %s', describeTokens(tokens))
    // Under the refresh lock, so a sign-out or renewal in another instance finishes before this
    // pair lands, and cannot clear or overwrite it halfway.
    const published = await withPairLock(async (storePair) => {
      if (since !== epochOf('signOut')) return false
      const replaced = storedPair()
      storePair(tokens)
      // The pair this sign-in replaces is no longer used by any instance. Revoked in the background,
      // so the sign-in does not wait for it.
      if (replaced && replaced.refreshToken !== tokens.refreshToken) void revokeTokens(replaced)
      return true
    }).catch((err: unknown) => {
      // Storage refused the pair. It is valid on the server and known only here, so it is revoked,
      // and the sign-in fails.
      log('sign-in: could not store the pair, revoking it: %s', errorText(err))
      void revokeTokens(tokens)
      throw err
    })
    if (published) return tokens
    // The user signed out while the code was being exchanged. The pair is valid on the server and
    // known only here, so revoke it rather than drop it.
    log('sign-in: signed out during the exchange, revoking the new pair')
    void revokeTokens(tokens)
    return undefined
  }

  function end(): Promise<void> {
    if (disposed) return Promise.reject(new Error('This OAuth session has been disposed'))
    log('end: user-signed-out')
    advanceEpoch('signOut')
    // The stored pair may be newer than the one held here. When storage fails to read, the held
    // pair is the one to end; the sign-out clears storage either way.
    let stored: OAuthSessionPair | undefined
    try {
      stored = storedPair()
    } catch {
      stored = undefined
    }
    return endSignIn('user-signed-out', stored ?? tokenStorage.get())
  }

  /**
   * Ends the session of `tokens` in every instance. Cleared right away, not under the refresh
   * lock: another instance can hold that lock for as long as a token request takes, and a tab
   * closed while waiting for it would leave the pair for the next person to open the host in this
   * browser. A refresh or code exchange in flight sees the epoch change and revokes the pair it
   * obtains instead of storing it.
   */
  function endSignIn(
    reason: OAuthSessionEndReason,
    tokens: OAuthSessionPair | undefined,
  ): Promise<void> {
    advanceEpoch('end')
    if (tokens) tokenStorage.markEnded(tokens)
    tokenStorage.clear()
    if (!tokens) return Promise.resolve()
    reportSessionEnded(reason, tokens)
    // Best-effort: the revocation of tokens the API already rejected must not keep the user
    // signed in.
    log('end: revoking %s', describeTokens(tokens))
    return revokeTokens(tokens).then(() => {})
  }

  // -----------------------------------------------------------------------------------------------
  // Rejected tokens: `rejected`

  // Access tokens that this instance's renewals issued in answer to a rejection of the current
  // token, with when. When the API says one of these is invalid too, soon after and before it
  // expired, a renewal didn't help, and the sign-in is over. Later, the token has merely expired.
  const issuedForRejection = new Map<string, number>()

  async function handleRejection(
    accessToken: string,
    error: OAuthSessionRejectionDetails = {},
  ): Promise<OAuthSessionRejection> {
    if (disposed) throw new Error('This OAuth session has been disposed')
    // Another instance may have renewed, signed in or signed out without this one hearing of it.
    tokenStorage.reload()
    const current = tokenStorage.get()
    if (!current) {
      log('rejected: no current sign-in')
      return signedOutAnswer(accessToken)
    }
    const status = inspect(accessToken)?.status
    if (status !== 'current' && status !== 'replaced') {
      log('rejected: %s is not a token of the current sign-in', tokenTag(accessToken))
      return {type: 'mismatch'}
    }
    if (status === 'current' && renewedTokenRejected(current, error.code)) {
      const reason = error.code === 'SIO-401-AEX' ? 'session-expired' : 'session-not-found'
      log('rejected: a token a renewal just issued was rejected too, ending the session')
      // The caller only needs the outcome, so the revocation isn't awaited.
      void endSignIn(reason, current)
      return {type: 'signed-out', reason}
    }
    return renewForRejection(accessToken, status, error.reason)
  }

  /** The answer to a rejection when there is no current sign-in. */
  function signedOutAnswer(accessToken: string): OAuthSessionRejection {
    // The reason is known only when this instance ended the token's own sign-in.
    const signIn = tokenStorage.signInOfToken(accessToken)
    const known = lastEnd?.signIn && signIn && compareSignIns(signIn, lastEnd.signIn) === true
    return known && lastEnd ? {type: 'signed-out', reason: lastEnd.reason} : {type: 'signed-out'}
  }

  /**
   * Whether the API rejected `current` right after a renewal for an earlier rejection issued it:
   * it says the session is invalid, soon after that renewal and before the token expired. Then
   * renewing can't help, and the sign-in is over. Later, the token has merely expired, and is
   * renewed.
   */
  function renewedTokenRejected(current: OAuthSessionPair, code: string | undefined): boolean {
    const issuedAt = issuedForRejection.get(current.accessToken)
    if (issuedAt === undefined || code === undefined || !INVALID_SESSION_CODES.has(code)) {
      return false
    }
    const now = Date.now()
    return now - issuedAt < REJECTION_RETRY_WINDOW_MS && now < current.expiresAt
  }

  /** Renews the rejected token, or hands out the pair that already replaced it. */
  async function renewForRejection(
    accessToken: string,
    status: 'current' | 'replaced',
    reason: string | undefined,
  ): Promise<OAuthSessionRejection> {
    const endedBefore = endCount
    const renewed = await renew(accessToken, reason)
    if (!renewed) {
      if (endCount !== endedBefore && lastEnd) return {type: 'signed-out', reason: lastEnd.reason}
      // Another instance may have signed out, or someone signed in, while the renewal waited.
      tokenStorage.reload()
      return tokenStorage.get() ? {type: 'mismatch'} : signedOutAnswer(accessToken)
    }
    // Only a renewal of the rejected token itself answers this rejection. A token that already
    // replaced it, in the background or for an earlier request, was never tried here.
    if (status === 'current' && renewed.accessToken !== accessToken) {
      issuedForRejection.set(renewed.accessToken, Date.now())
      forgetOldest(issuedForRejection)
    }
    return {type: 'renewed', token: renewed.accessToken}
  }

  // -----------------------------------------------------------------------------------------------
  // Lifetime: `keepAlive` and `dispose`

  // `keepAlive` holders. The schedule runs while there is at least one.
  let keepAliveHolders = 0
  let keepAliveSubscription: Subscription | undefined
  function keepAlive(): () => void {
    if (disposed) return () => {}
    keepAliveHolders++
    keepAliveSubscription ??= renewals$.subscribe()
    let released = false
    return () => {
      if (released || disposed) return
      released = true
      keepAliveHolders--
      if (keepAliveHolders === 0) {
        keepAliveSubscription?.unsubscribe()
        keepAliveSubscription = undefined
      }
    }
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    keepAliveSubscription?.unsubscribe()
    keepAliveSubscription = undefined
    keepAliveHolders = 0
    renewalStarted$.complete()
    ended$.complete()
    tokenStorage.dispose()
  }

  return {
    tokens: tokenStorage.value.pipe(map(withoutRefreshToken)),
    get: () => withoutRefreshToken(tokenStorage.get()),
    auth: auth$,
    inspect,
    beginSignIn,
    renew,
    keepAlive,
    end,
    rejected: handleRejection,
    ended: ended$.asObservable(),
    dispose,
  }
}
