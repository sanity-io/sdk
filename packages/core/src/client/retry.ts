import {
  ChannelError,
  ClientError,
  ConnectionFailedError,
  DisconnectError,
  isTimeoutError,
  MessageError,
  MessageParseError,
  ServerError,
} from '@sanity/client'
import {
  defer,
  EMPTY,
  filter,
  fromEvent,
  merge,
  type MonoTypeOperatorFunction,
  NEVER,
  type Observable,
  race,
  retry,
  take,
  tap,
  timer,
} from 'rxjs'

import {getClientErrorApiBody, getClientErrorApiType, NO_CREDENTIAL} from '../auth/utils'
import {DatasetAccessError} from '../document/datasetAccessError'
import {
  OUT_OF_SYNC_RETRY_BASE_DELAY,
  OUT_OF_SYNC_RETRY_COUNT,
  OUT_OF_SYNC_RETRY_MAX_DELAY,
} from '../document/documentConstants'
import {DocumentInaccessibleError} from '../document/documentInaccessibleError'
import {OutOfSyncError} from '../document/outOfSyncError'
import {isNetworkFailure} from '../errorReporting/isNetworkFailure'
import {type StateSource} from '../store/createStateSourceAction'

function getStatusCode(error: unknown): number | undefined {
  if (error instanceof ClientError || error instanceof ServerError) return error.statusCode

  return error instanceof ConnectionFailedError ? error.status : undefined
}

/**
 * Whether a failed request can succeed when sent again: the network failed, the request timed
 * out, a listener dropped or the server ended it with an error, or the API answered with a 408,
 * 429 or 5xx. Any other error, like a CORS error or a response the caller rejected, fails the
 * same way however often it's sent.
 * @internal
 */
export function isTransientError(error: unknown): boolean {
  if (error instanceof ConnectionFailedError && error.status === undefined) return true
  // `@sanity/client` doesn't reconnect a listener after these, so the read has to
  if (
    error instanceof ChannelError ||
    error instanceof DisconnectError ||
    error instanceof MessageError ||
    error instanceof MessageParseError
  ) {
    return true
  }
  if (isNetworkFailure(error) || isTimeoutError(error)) return true

  const statusCode = getStatusCode(error)

  return statusCode !== undefined && (statusCode >= 500 || statusCode === 408 || statusCode === 429)
}

function isMissingAccess(error: unknown): boolean {
  if (!(error instanceof ClientError)) return false

  return (
    getClientErrorApiType(error) === 'projectUserNotFoundError' ||
    getClientErrorApiBody(error)?.code === 'missing_grant'
  )
}

/**
 * How {@link retryRead} treats a failed read:
 * - `transient` retries after a backoff
 * - `session` retries once the token changes
 * - `blocked` retries once the token changes, the browser is back online or the tab is shown again
 * - `access` retries both ways
 * - `terminal` isn't retried
 *
 * With `withoutCredential`, a network failure is `blocked`: it may be a CORS block, which a backoff would repeat forever.
 * @internal
 */
export function classifyFailure(
  error: unknown,
  withoutCredential = false,
): 'session' | 'blocked' | 'access' | 'transient' | 'terminal' {
  if (withoutCredential && isNetworkFailure(error)) return 'blocked'
  if (error instanceof DocumentInaccessibleError) return 'session'
  if (error instanceof DatasetAccessError) return 'access'
  if (error instanceof OutOfSyncError || isTransientError(error)) return 'transient'

  const statusCode = getStatusCode(error)
  if (statusCode === 401) return isMissingAccess(error) ? 'access' : 'session'
  // Preferences wraps request errors to give them its own codes; the request error inside decides
  if (statusCode === undefined && error instanceof Error && error.cause !== undefined) {
    return classifyFailure(error.cause, withoutCredential)
  }

  return 'terminal'
}

type CredentialSource = Pick<StateSource<unknown>, 'getCurrent' | 'observable'>

/**
 * A failed attempt of a read that {@link retryRead} handled, reported whether or not the failure
 * reaches `setError`.
 *
 * @internal
 */
export interface FailedReadAttempt {
  error: unknown
  failure: ReturnType<typeof classifyFailure>
  /** How many attempts in a row have failed, counting this one. */
  retryCount: number
  /** When the next attempt is sent, or `undefined` when it waits for an event or never comes. */
  retryAt: number | undefined
}

/**
 * Retries `source` after `delay` emits. `delay` also gets an observable that
 * emits once `credential` differs from the one the failed attempt went out
 * with, including a change made while the attempt was in flight.
 *
 * @internal
 */
export function retryWithCredential<T>(
  source: Observable<T>,
  credential: CredentialSource,
  delay: (
    error: unknown,
    retryCount: number,
    credentialChanged: Observable<unknown>,
  ) => Observable<unknown>,
): Observable<T> {
  return defer(() => {
    let attemptCredential: unknown

    return defer(() => {
      attemptCredential = credential.getCurrent()
      return source
    }).pipe(
      retry({
        resetOnSuccess: true,
        delay: (error: unknown, retryCount) =>
          delay(
            error,
            retryCount,
            credential.observable.pipe(
              filter((current) => current !== attemptCredential),
              take(1),
            ),
          ),
      }),
    )
  })
}

/**
 * Hands each error to `onError`, then retries once `credential` changes.
 *
 * @internal
 */
export function retryOnCredentialChange<T>(
  credential: CredentialSource,
  onError: (error: unknown) => void = () => {},
): MonoTypeOperatorFunction<T> {
  return (source) =>
    retryWithCredential(source, credential, (error, _, credentialChanged) => {
      onError(error)
      return credentialChanged
    })
}

/**
 * Emits once the browser is back online or the tab is shown again, and never outside a browser.
 *
 * @internal
 */
export function browserComesBack(): Observable<unknown> {
  if (typeof document === 'undefined') return NEVER

  return merge(
    fromEvent(window, 'online'),
    fromEvent(document, 'visibilitychange').pipe(filter(() => !document.hidden)),
  )
}

/**
 * How long {@link retryRead} waits before retrying a failure that isn't terminal, or `undefined`
 * when the retry waits for the credential to change or the browser to come back instead.
 */
function backoff(
  failure: Exclude<ReturnType<typeof classifyFailure>, 'terminal'>,
  retryCount: number,
  baseDelay: number,
  maxDelay: number,
): number | undefined {
  if (failure === 'blocked' || failure === 'session') return undefined
  if (failure === 'access' && retryCount > OUT_OF_SYNC_RETRY_COUNT) return undefined
  return Math.min(baseDelay * 2 ** (retryCount - 1), maxDelay)
}

/**
 * Retries a failed read:
 *
 * - a 401 or a {@link DocumentInaccessibleError} retries once `credential`
 *   differs from the one the failed attempt went out with
 * - a 401 for a missing project membership or grant also retries after a
 *   backoff for the first {@link OUT_OF_SYNC_RETRY_COUNT} retries
 * - a failure {@link isTransientError} expects to pass, or an `OutOfSyncError`,
 *   retries after a backoff, and reaches `setError` after `count` retries
 * - any other error, like a CORS error, another 4xx, or one the read raised
 *   itself, reaches `setError` and isn't retried
 * - in a browser, a network failure without a credential reaches `setError`
 *   and retries once `credential` changes, the browser is back online or the
 *   tab is shown again
 *
 * Without a token, the browser blocks a read from an origin outside the
 * project's CORS list, and `fetch` reports it the same way as a dropped
 * network. A CORS block never fires `online`, so only a real drop retries
 * on it. Outside a browser there is no CORS, so the failure stays transient.
 *
 * An error wrapping another, like a `PreferenceError` for a failed request, is
 * retried the way the error inside it would be.
 *
 * `setError` receives a failure once, and again only when the kind of failure
 * changes. It receives `undefined` once the read recovers, when it moves on
 * to a transient failure that isn't reported yet, or once `credential` changes,
 * so a boundary that resets on the token doesn't catch it again.
 *
 * @internal
 */
export function retryRead<T>(
  credential: CredentialSource,
  setError: (error: unknown) => void,
  {baseDelay, maxDelay, count = Infinity}: {baseDelay: number; maxDelay: number; count?: number} = {
    baseDelay: OUT_OF_SYNC_RETRY_BASE_DELAY,
    maxDelay: OUT_OF_SYNC_RETRY_MAX_DELAY,
    count: OUT_OF_SYNC_RETRY_COUNT,
  },
  onAttempt?: (attempt: FailedReadAttempt) => void,
): MonoTypeOperatorFunction<T> {
  return (source) =>
    defer(() => {
      let shown: ReturnType<typeof classifyFailure> | undefined
      const clearError = () => {
        if (!shown) return
        shown = undefined
        setError(undefined)
      }
      const recovering = source.pipe(tap(clearError))

      return retryWithCredential(recovering, credential, (error, retryCount, changed) => {
        const failure = classifyFailure(
          error,
          // Only a browser enforces CORS
          typeof document !== 'undefined' && credential.getCurrent() === NO_CREDENTIAL,
        )
        const credentialChanged = changed.pipe(tap(clearError))

        if (failure === 'terminal') {
          onAttempt?.({error, failure, retryCount, retryAt: undefined})
          setError(error)
          return EMPTY
        }

        const visible = failure !== 'transient' || retryCount > count ? failure : undefined
        const wait = backoff(failure, retryCount, baseDelay, maxDelay)
        onAttempt?.({
          error,
          failure,
          retryCount,
          retryAt: wait === undefined ? undefined : Date.now() + wait,
        })

        if (visible !== shown) {
          shown = visible
          setError(visible ? error : undefined)
        }

        if (failure === 'blocked') return race(credentialChanged, browserComesBack())
        if (wait === undefined) return credentialChanged

        return race(timer(wait), credentialChanged)
      })
    })
}
