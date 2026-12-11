import {ClientError, ServerError} from '@sanity/client'
import {afterEach, describe, expect, it, vi} from 'vitest'

import {getTelemetryEnvironment} from '../../telemetry/environment'
import {
  exchangeFailureReason,
  failureOf,
  keepOAuthEvent,
  type OAuthEvent,
  readKeptOAuthEvents,
  removeSentOAuthEvents,
  setOAuthTelemetryConsent,
} from './oauthTelemetry'

vi.mock('../../telemetry/environment', () => ({getTelemetryEnvironment: vi.fn(() => 'production')}))

// Storage where the last signed-in user allowed telemetry, unless a test says otherwise
function createMemoryStorage(): Storage {
  const map = new Map<string, string>([['__sanity_oauth_telemetry_consent', 'granted']])
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
    clear: () => map.clear(),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size
    },
  } as Storage
}

const signedOut: OAuthEvent = {
  name: 'SDK OAuth Session Ended',
  data: {reason: 'user-signed-out'},
}

afterEach(() => {
  vi.useRealTimers()
})

describe('keepOAuthEvent', () => {
  it('keeps an event, with the time it happened, until it is removed as sent', () => {
    vi.useFakeTimers({now: new Date('2026-12-11T10:00:00.000Z')})
    const storage = createMemoryStorage()

    keepOAuthEvent(storage, signedOut)
    const kept = readKeptOAuthEvents(storage)

    expect(kept).toEqual([{...signedOut, createdAt: '2026-12-11T10:00:00.000Z'}])
    expect(readKeptOAuthEvents(storage)).toEqual(kept)
    removeSentOAuthEvents(storage, kept)
    expect(readKeptOAuthEvents(storage)).toEqual([])
  })

  it('keeps an event kept while the send before it was out', () => {
    const storage = createMemoryStorage()
    keepOAuthEvent(storage, signedOut)
    const sending = readKeptOAuthEvents(storage)
    const retried: OAuthEvent = {
      name: 'SDK OAuth Request Retried',
      data: {renewed: true, recovered: true},
    }

    keepOAuthEvent(storage, retried)
    removeSentOAuthEvents(storage, sending)

    expect(readKeptOAuthEvents(storage)).toEqual([expect.objectContaining(retried)])
  })

  it('keeps only the latest 50 events, so a renewal loop cannot fill storage', () => {
    const storage = createMemoryStorage()
    for (let i = 0; i < 60; i++) {
      keepOAuthEvent(storage, {
        name: 'SDK OAuth Request Retried',
        data: {renewed: i % 2 === 0, recovered: true},
      })
    }
    keepOAuthEvent(storage, signedOut)

    const events = readKeptOAuthEvents(storage)
    expect(events).toHaveLength(50)
    expect(events.at(-1)).toMatchObject(signedOut)
  })

  it('keeps nothing where telemetry never runs, such as an app on its own domain', () => {
    vi.mocked(getTelemetryEnvironment).mockReturnValueOnce(null)
    const storage = createMemoryStorage()

    keepOAuthEvent(storage, signedOut)

    expect(readKeptOAuthEvents(storage)).toEqual([])
  })

  it('keeps nothing in a browser where no signed-in user has allowed telemetry yet', () => {
    const storage = createMemoryStorage()
    storage.removeItem('__sanity_oauth_telemetry_consent')

    keepOAuthEvent(storage, signedOut)

    expect(readKeptOAuthEvents(storage)).toEqual([])
  })

  it('drops what was kept, and keeps nothing more, once a signed-in user declines telemetry', () => {
    const storage = createMemoryStorage()
    keepOAuthEvent(storage, signedOut)

    setOAuthTelemetryConsent(storage, false)
    keepOAuthEvent(storage, signedOut)
    expect(readKeptOAuthEvents(storage)).toEqual([])

    setOAuthTelemetryConsent(storage, true)
    keepOAuthEvent(storage, signedOut)
    expect(readKeptOAuthEvents(storage)).toEqual([expect.objectContaining(signedOut)])
  })

  it('ignores stored entries it did not write', () => {
    const storage = createMemoryStorage()
    storage.setItem('__sanity_oauth_telemetry', '{not json')
    expect(readKeptOAuthEvents(storage)).toEqual([])

    storage.setItem(
      '__sanity_oauth_telemetry',
      JSON.stringify([{name: 'Something Else', createdAt: '2026-01-01T00:00:00.000Z', data: {}}]),
    )
    expect(readKeptOAuthEvents(storage)).toEqual([])
  })
})

const tokenEndpointError = (statusCode: number, message: string) =>
  new ClientError({
    statusCode,
    headers: {},
    body: {statusCode, error: 'Bad Request', message},
  })

describe('failureOf', () => {
  it('reports the OAuth error code from the start of the message, never the rest of it', () => {
    expect(
      failureOf(tokenEndpointError(400, 'Invalid grant: refresh token abc123 is invalid')),
    ).toEqual({failureKind: 'http', httpStatus: 400, error: 'invalid_grant'})
  })

  it('reports a message that names no OAuth error code as unrecognized', () => {
    expect(failureOf(tokenEndpointError(403, 'Forbidden by proxy for user@example.com'))).toEqual({
      failureKind: 'http',
      httpStatus: 403,
      error: 'unrecognized',
    })
  })

  it('reports the status of a server error', () => {
    expect(
      failureOf(new ServerError({statusCode: 503, headers: {}, body: 'Service Unavailable'})),
    ).toEqual({failureKind: 'http', httpStatus: 503})
  })

  it('reports an error body whose message is not text as unrecognized, rather than throwing', () => {
    const error = new ClientError({
      statusCode: 400,
      headers: {},
      body: {statusCode: 400, error: 'Bad Request', message: {reason: 'proxy'}},
    })
    expect(failureOf(error)).toEqual({failureKind: 'http', httpStatus: 400, error: 'unrecognized'})
  })

  it('reports a request that never reached the server as a network failure', () => {
    expect(failureOf(new TypeError('fetch failed'))).toEqual({failureKind: 'network'})
  })
})

it('gives a failed code exchange its OAuth error code, status or category, never its message', () => {
  expect(exchangeFailureReason(tokenEndpointError(400, 'Invalid grant: code abc123 used'))).toBe(
    'invalid_grant',
  )
  expect(
    exchangeFailureReason(new ServerError({statusCode: 502, headers: {}, body: 'Bad gateway'})),
  ).toBe('http-502')
  expect(exchangeFailureReason(new Error('Unexpected token < at user@example.com'))).toBe('other')
})
