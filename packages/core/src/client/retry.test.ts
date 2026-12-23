import {ClientError, ConnectionFailedError, CorsOriginError, ServerError} from '@sanity/client'
import {BehaviorSubject, concat, defer, NEVER, Observable, of, throwError} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest'

import {NO_CREDENTIAL} from '../auth/utils'
import {DatasetAccessError} from '../document/datasetAccessError'
import {
  OUT_OF_SYNC_RETRY_BASE_DELAY,
  OUT_OF_SYNC_RETRY_COUNT,
  OUT_OF_SYNC_RETRY_MAX_DELAY,
} from '../document/documentConstants'
import {DocumentInaccessibleError} from '../document/documentInaccessibleError'
import {PreferenceError} from '../preferences/preferenceError'
import {retryOnCredentialChange, retryRead} from './retry'

const clientError = (statusCode: number, body: object = {}) =>
  new ClientError({statusCode, headers: {}, body})

const renew = (credentials: BehaviorSubject<unknown>) =>
  credentials.next(Promise.resolve({token: 'renewed'}))

function startRead(
  failures: unknown[],
  credentials = new BehaviorSubject<unknown>(Promise.resolve({token: 'initial'})),
) {
  const setError = vi.fn()
  const values: string[] = []
  let attempts = 0

  defer(() => {
    const failure = failures[attempts++]

    if (failure instanceof Observable) return failure

    return failure ? throwError(() => failure) : of('ok')
  })
    .pipe(retryRead({getCurrent: () => credentials.value, observable: credentials}, setError))
    .subscribe((value) => values.push(value))

  return {renewCredential: () => renew(credentials), setError, values, attempts: () => attempts}
}

// Stands in for the browser, where a read without a token can be blocked by CORS
const stubBrowser = () => {
  const browser = new EventTarget()
  const tab = Object.assign(new EventTarget(), {hidden: false})
  vi.stubGlobal('window', browser)
  vi.stubGlobal('document', tab)
  onTestFinished(() => void vi.unstubAllGlobals())
  return {
    showTab: () => {
      for (const hidden of [true, false]) {
        tab.hidden = hidden
        tab.dispatchEvent(new Event('visibilitychange'))
      }
    },
    goOnline: () => browser.dispatchEvent(new Event('online')),
  }
}

describe('retryRead', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it.each([
    ['a network error', new TypeError('Failed to fetch')],
    [
      'a network error in Node',
      new TypeError('fetch failed', {
        cause: Object.assign(new Error('other side closed'), {code: 'UND_ERR_SOCKET'}),
      }),
    ],
    ['a timeout', Object.assign(new Error('Request timed out'), {name: 'TimeoutError'})],
    ['a 5xx', new ServerError({statusCode: 503, headers: {}, body: {}})],
    ['a 408', clientError(408)],
    ['a 429', clientError(429)],
    ['a dropped listener', new ConnectionFailedError('closed')],
    [
      'a wrapped network error',
      new PreferenceError('networkError', 'offline', {cause: new TypeError('Failed to fetch')}),
    ],
  ])('retries %s after a backoff without reporting it', async (_, error) => {
    const read = startRead([error])
    expect(read.values).toEqual([])

    await vi.advanceTimersByTimeAsync(OUT_OF_SYNC_RETRY_MAX_DELAY)

    expect(read.values).toEqual(['ok'])
    expect(read.setError).not.toHaveBeenCalled()
  })

  it.each([
    ['a 401', clientError(401)],
    ['an expired session', clientError(401, {errorCode: 'SIO-401-AEX'})],
    ['a rejected listener', new ConnectionFailedError('rejected', {status: 401})],
    ['an unreadable document', new DocumentInaccessibleError('doc')],
    ['a wrapped 401', new PreferenceError('requestFailed', '401', {cause: clientError(401)})],
  ])('reports %s and retries it only once the credential changes', async (_, error) => {
    const read = startRead([error])
    expect(read.setError).toHaveBeenCalledWith(error)

    await vi.advanceTimersByTimeAsync(OUT_OF_SYNC_RETRY_MAX_DELAY * 10)
    expect(read.attempts()).toBe(1)

    read.renewCredential()

    expect(read.values).toEqual(['ok'])
    expect(read.setError).toHaveBeenLastCalledWith(undefined)
  })

  it('clears a session error once the credential changes, before the retry responds', () => {
    const error = clientError(401)
    const read = startRead([error, NEVER])

    read.renewCredential()

    expect(read.attempts()).toBe(2)
    expect(read.setError.mock.calls).toEqual([[error], [undefined]])
  })

  it('reports a session error again when the new credential is rejected too', () => {
    const error = clientError(401)
    const read = startRead([error, error])

    read.renewCredential()

    expect(read.setError.mock.calls).toEqual([[error], [undefined], [error]])
  })

  it.each([
    ['a 400', clientError(400)],
    ['a 403', clientError(403)],
    ['a CORS error', new CorsOriginError({projectId: 'p'})],
    ['a wrapped 403', new PreferenceError('accessDenied', '403', {cause: clientError(403)})],
    ['a preference error the SDK raised', new PreferenceError('keyNotDeclared', 'unknown key')],
    ['an answer the read rejected', new Error('The response is not a canvas')],
    ['a bug in the read', new TypeError("Cannot read properties of undefined (reading 'data')")],
  ])('reports %s and never retries it', async (_, error) => {
    const read = startRead([error])
    expect(read.setError).toHaveBeenCalledWith(error)

    read.renewCredential()
    await vi.advanceTimersByTimeAsync(OUT_OF_SYNC_RETRY_MAX_DELAY * 10)

    expect(read.attempts()).toBe(1)
    expect(read.values).toEqual([])
  })

  const missingAccess = [
    ['a missing membership', clientError(401, {error: {type: 'projectUserNotFoundError'}})],
    ['a missing grant', clientError(401, {code: 'missing_grant'})],
    ['an empty dataset ACL', new DatasetAccessError({projectId: 'p', dataset: 'd'})],
  ] as const

  it.each(missingAccess)('reports %s once and retries it after a backoff', async (_, error) => {
    const read = startRead([error, error])

    await vi.advanceTimersByTimeAsync(OUT_OF_SYNC_RETRY_MAX_DELAY * 2)

    expect(read.setError.mock.calls).toEqual([[error], [undefined]])
    expect(read.values).toEqual(['ok'])
  })

  it.each(missingAccess)('clears %s once the credential changes during its backoff', (_, error) => {
    const read = startRead([error, NEVER])

    read.renewCredential()

    expect(read.attempts()).toBe(2)
    expect(read.setError.mock.calls).toEqual([[error], [undefined]])
  })

  it.each(missingAccess)(
    'retries %s only once the credential changes after its retry budget',
    async (_, error) => {
      const read = startRead(Array.from({length: OUT_OF_SYNC_RETRY_COUNT + 1}, () => error))

      await vi.advanceTimersByTimeAsync(OUT_OF_SYNC_RETRY_MAX_DELAY * (OUT_OF_SYNC_RETRY_COUNT + 2))
      expect(read.attempts()).toBe(OUT_OF_SYNC_RETRY_COUNT + 1)

      read.renewCredential()

      expect(read.values).toEqual(['ok'])
      expect(read.setError.mock.calls).toEqual([[error], [undefined]])
    },
  )

  it('does not report a transient failure that recovers within its retries', async () => {
    const error = new ServerError({statusCode: 503, headers: {}, body: {}})
    const read = startRead(Array.from({length: OUT_OF_SYNC_RETRY_COUNT}, () => error))

    await vi.advanceTimersByTimeAsync(OUT_OF_SYNC_RETRY_MAX_DELAY * OUT_OF_SYNC_RETRY_COUNT)

    expect(read.setError).not.toHaveBeenCalled()
    expect(read.values).toEqual(['ok'])
  })

  it('reports a transient failure that outlasts its retries once, then clears it on recovery', async () => {
    const error = new ServerError({statusCode: 503, headers: {}, body: {}})
    const read = startRead(Array.from({length: OUT_OF_SYNC_RETRY_COUNT + 2}, () => error))

    await vi.advanceTimersByTimeAsync(OUT_OF_SYNC_RETRY_MAX_DELAY * (OUT_OF_SYNC_RETRY_COUNT + 2))

    expect(read.setError.mock.calls).toEqual([[error], [undefined]])
    expect(read.values).toEqual(['ok'])
  })

  it('reports each failure streak once', async () => {
    const error = new ServerError({statusCode: 503, headers: {}, body: {}})
    const okThenFail = concat(
      of('ok'),
      throwError(() => error),
    )
    const streak = [okThenFail, ...Array.from({length: OUT_OF_SYNC_RETRY_COUNT}, () => error)]
    const read = startRead([...streak, ...streak])

    await vi.advanceTimersByTimeAsync(
      OUT_OF_SYNC_RETRY_MAX_DELAY * (OUT_OF_SYNC_RETRY_COUNT + 1) * 2,
    )

    expect(read.setError.mock.calls).toEqual([[error], [undefined], [error], [undefined]])
  })

  it.each([
    ['a 403', clientError(403)],
    ['a 401', clientError(401)],
  ])('reports %s after a reported server error', async (_, error) => {
    const serverError = new ServerError({statusCode: 503, headers: {}, body: {}})
    const read = startRead([
      ...Array.from({length: OUT_OF_SYNC_RETRY_COUNT + 1}, () => serverError),
      error,
    ])

    await vi.advanceTimersByTimeAsync(OUT_OF_SYNC_RETRY_MAX_DELAY * (OUT_OF_SYNC_RETRY_COUNT + 2))

    expect(read.setError.mock.calls).toEqual([[serverError], [error]])
    expect(read.attempts()).toBe(OUT_OF_SYNC_RETRY_COUNT + 2)
  })

  it('clears a session error once the renewed credential hits a server error, then reports it after its retries', async () => {
    const sessionError = clientError(401)
    const serverError = new ServerError({statusCode: 503, headers: {}, body: {}})
    const read = startRead([
      sessionError,
      ...Array.from({length: OUT_OF_SYNC_RETRY_COUNT + 1}, () => serverError),
    ])

    read.renewCredential()
    await vi.advanceTimersByTimeAsync(OUT_OF_SYNC_RETRY_MAX_DELAY * (OUT_OF_SYNC_RETRY_COUNT + 2))

    expect(read.setError.mock.calls).toEqual([
      [sessionError],
      [undefined],
      [serverError],
      [undefined],
    ])
    expect(read.values).toEqual(['ok'])
  })

  it('retries a 401 right away when the credential changed while the attempt was in flight', () => {
    const credentials = new BehaviorSubject<unknown>(Promise.resolve({token: 'initial'}))
    const read = startRead(
      [
        defer(() => {
          renew(credentials)
          return throwError(() => clientError(401))
        }),
      ],
      credentials,
    )

    expect(read.values).toEqual(['ok'])
  })

  it('retries a transient failure right away when the credential changes', () => {
    const read = startRead([new ServerError({statusCode: 503, headers: {}, body: {}})])

    read.renewCredential()

    expect(read.values).toEqual(['ok'])
  })

  it.each([
    ['a network failure', new TypeError('Failed to fetch')],
    [
      'a wrapped network failure',
      new PreferenceError('networkError', 'offline', {cause: new TypeError('Failed to fetch')}),
    ],
  ])(
    'reports %s without a credential, then retries it once there is one',
    async (_, networkError) => {
      stubBrowser()
      const read = startRead([networkError], new BehaviorSubject<unknown>(NO_CREDENTIAL))

      await vi.advanceTimersByTimeAsync(OUT_OF_SYNC_RETRY_MAX_DELAY * 10)
      expect(read.attempts()).toBe(1)
      expect(read.setError.mock.calls).toEqual([[networkError]])

      read.renewCredential()
      expect(read.values).toEqual(['ok'])
      expect(read.setError.mock.calls).toEqual([[networkError], [undefined]])
    },
  )

  it.each([
    ['the tab is shown again', 'showTab'],
    ['the browser is back online', 'goOnline'],
  ] as const)('retries a network failure without a credential once %s', async (_, comeBack) => {
    const browser = stubBrowser()
    const read = startRead(
      [new TypeError('Failed to fetch')],
      new BehaviorSubject<unknown>(NO_CREDENTIAL),
    )

    await vi.advanceTimersByTimeAsync(OUT_OF_SYNC_RETRY_MAX_DELAY * 10)
    expect(read.attempts()).toBe(1)

    browser[comeBack]()
    expect(read.values).toEqual(['ok'])
  })

  it('retries a network failure without a credential after a backoff outside a browser', async () => {
    const read = startRead(
      [new TypeError('Failed to fetch')],
      new BehaviorSubject<unknown>(NO_CREDENTIAL),
    )

    await vi.advanceTimersByTimeAsync(OUT_OF_SYNC_RETRY_MAX_DELAY)

    expect(read.values).toEqual(['ok'])
  })

  it('retries a 5xx without a credential after a backoff', async () => {
    stubBrowser()
    const read = startRead(
      [new ServerError({statusCode: 503, headers: {}, body: {}})],
      new BehaviorSubject<unknown>(NO_CREDENTIAL),
    )

    await vi.advanceTimersByTimeAsync(OUT_OF_SYNC_RETRY_MAX_DELAY)

    expect(read.values).toEqual(['ok'])
  })
})

it('retryOnCredentialChange reports each failure, then retries once the credential changes', () => {
  const credentials = new BehaviorSubject<unknown>(Promise.resolve({token: 'initial'}))
  const error = new Error('connection failed')
  const onError = vi.fn()
  const values: string[] = []
  let attempts = 0

  defer(() => (attempts++ === 0 ? throwError(() => error) : of('ok')))
    .pipe(
      retryOnCredentialChange(
        {getCurrent: () => credentials.value, observable: credentials},
        onError,
      ),
    )
    .subscribe((value) => values.push(value))
  expect(onError).toHaveBeenCalledWith(error)
  expect(attempts).toBe(1)

  renew(credentials)

  expect(values).toEqual(['ok'])
})

describe('retryRead onAttempt', () => {
  beforeEach(() => vi.useFakeTimers({now: 0}))
  afterEach(() => vi.useRealTimers())

  function startReadWithAttempts(failures: unknown[]) {
    const credentials = new BehaviorSubject<unknown>(Promise.resolve({token: 'initial'}))
    const setError = vi.fn()
    const onAttempt = vi.fn()
    let attempts = 0
    defer(() => {
      const failure = failures[attempts++]
      return failure ? throwError(() => failure) : of('ok')
    })
      .pipe(
        retryRead(
          {getCurrent: () => credentials.value, observable: credentials},
          setError,
          undefined,
          onAttempt,
        ),
      )
      .subscribe()
    return {setError, onAttempt}
  }

  it('reports every transient failure with its count and the time of the next retry', async () => {
    const error = new ServerError({statusCode: 503, headers: {}, body: {}})
    const {onAttempt, setError} = startReadWithAttempts([error, error])

    expect(onAttempt).toHaveBeenLastCalledWith({
      error,
      failure: 'transient',
      retryCount: 1,
      retryAt: OUT_OF_SYNC_RETRY_BASE_DELAY,
    })
    await vi.advanceTimersByTimeAsync(OUT_OF_SYNC_RETRY_BASE_DELAY)
    expect(onAttempt).toHaveBeenLastCalledWith({
      error,
      failure: 'transient',
      retryCount: 2,
      retryAt: OUT_OF_SYNC_RETRY_BASE_DELAY * 3,
    })
    // Hidden from setError, the same as without onAttempt
    expect(setError).not.toHaveBeenCalled()
  })

  it('reports a failure that waits for an event or is not retried without a retry time', () => {
    const terminal = clientError(400)
    expect(startReadWithAttempts([terminal]).onAttempt).toHaveBeenCalledWith({
      error: terminal,
      failure: 'terminal',
      retryCount: 1,
      retryAt: undefined,
    })

    const session = clientError(401)
    expect(startReadWithAttempts([session]).onAttempt).toHaveBeenCalledWith({
      error: session,
      failure: 'session',
      retryCount: 1,
      retryAt: undefined,
    })
  })

  it('reports to setError exactly as it does without onAttempt', async () => {
    const error = new ServerError({statusCode: 503, headers: {}, body: {}})
    const failures = Array.from({length: OUT_OF_SYNC_RETRY_COUNT + 2}, () => error)
    const withAttempts = startReadWithAttempts(failures)
    const without = startRead([...failures])

    await vi.advanceTimersByTimeAsync(OUT_OF_SYNC_RETRY_MAX_DELAY * (OUT_OF_SYNC_RETRY_COUNT + 2))

    expect(withAttempts.setError.mock.calls).toEqual(without.setError.mock.calls)
    expect(withAttempts.setError.mock.calls).toEqual([[error], [undefined]])
  })
})
