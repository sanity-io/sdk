import {readdirSync, readFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'

import {asapScheduler, firstValueFrom, NEVER, Subject} from 'rxjs'
import {filter, map, observeOn} from 'rxjs/operators'
import {afterEach, describe, expect, it, onTestFinished, vi} from 'vitest'

import {createOAuthSession, createOAuthSessionInternal} from './createOAuthSession'
import {
  type OAuthSessionEndpoints,
  OAuthTokenRequestError,
  type OAuthTokenResponse,
} from './endpoints'
import {
  type OAuthSessionEnd,
  type OAuthSessionHost,
  type OAuthSessionInstanceStorage,
  type OAuthSessionInstrumentation,
  type OAuthSessionOptions,
  type OAuthSessionPair,
  type OAuthSessionRenewalCause,
  type OAuthSessionRenewalResult,
  type OAuthSessionSharedStorage,
} from './types'

const CLIENT_ID = 'oc-session-test'

// A storage key per test, so the lock names of one test never meet another's.
let keyCount = 0
const nextKey = () => `__oauth_session_test_${++keyCount}`

function tokenResponse(
  accessToken: string,
  refreshToken: string,
  extra: Partial<OAuthTokenResponse> = {},
): OAuthTokenResponse {
  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: 'bearer',
    expires_in: 3600,
    ...extra,
  }
}

// One sign-in for every pair a test makes, unless it says otherwise. `Date.now()` would give pairs
// made a millisecond apart different sign-ins.
const SIGNED_IN_AT = 1_000

function pair(
  accessToken: string,
  refreshToken: string,
  overrides: Partial<OAuthSessionPair> = {},
) {
  return {
    accessToken,
    refreshToken,
    expiresAt: Date.now() + 3_600_000,
    refreshAt: Date.now() + 3_540_000,
    signedInAt: SIGNED_IN_AT,
    ...overrides,
  } satisfies OAuthSessionPair
}

/** This instance's own storage, like `sessionStorage`. */
function createInstanceStorage(): OAuthSessionInstanceStorage {
  const items = new Map<string, string>()
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  }
}

/**
 * Storage every instance of a test shares, like `localStorage` with Web Locks and a
 * `BroadcastChannel`: an exclusive lock, and a change reaches the other instances a tick later.
 * `lockedWrites` records, for every pair stored, whether its writer held the lock.
 */
function createSharedBacking(pairKey: string) {
  const items = new Map<string, string>()
  const writes = new Subject<{key: string; from: number}>()
  const queues = new Map<string, Promise<unknown>>()
  const lockedWrites: boolean[] = []
  let held = 0
  let instances = 0
  const withLock = <T>(
    name: string,
    task: () => Promise<T>,
    {signal}: {signal?: AbortSignal} = {},
  ): Promise<T> => {
    const run = (queues.get(name) ?? Promise.resolve()).then(async () => {
      // Like Web Locks: a request aborted while it waited never runs
      signal?.throwIfAborted()
      held++
      try {
        return await task()
      } finally {
        held--
      }
    })
    queues.set(
      name,
      run.catch(() => {}),
    )
    if (!signal) return run
    const aborted = new Promise<never>((_resolve, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason), {once: true}),
    )
    return Promise.race([run, aborted])
  }
  return {
    items,
    lockedWrites,
    connect(): OAuthSessionSharedStorage {
      const id = ++instances
      const write = (key: string) => {
        if (key === pairKey) lockedWrites.push(held > 0)
        writes.next({key, from: id})
      }
      return {
        getItem: (key) => items.get(key) ?? null,
        setItem(key, value) {
          items.set(key, value)
          write(key)
        },
        removeItem(key) {
          items.delete(key)
          writes.next({key, from: id})
        },
        withLock,
        changes: writes.pipe(
          filter((change) => change.from !== id),
          map((change) => change.key),
          observeOn(asapScheduler),
        ),
        close() {},
      }
    },
  }
}

function createEndpoints(overrides: Partial<OAuthSessionEndpoints> = {}) {
  return {
    refresh: vi.fn<OAuthSessionEndpoints['refresh']>(async () =>
      tokenResponse('access-2', 'refresh-2'),
    ),
    revoke: vi.fn<OAuthSessionEndpoints['revoke']>(async () => {}),
    ...overrides,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return {promise, resolve, reject}
}

function sessionOptions(overrides: Partial<OAuthSessionOptions> = {}): OAuthSessionOptions {
  return {
    clientId: CLIENT_ID,
    storageKey: nextKey(),
    endpoints: createEndpoints(),
    ...overrides,
  }
}

/** A session holding `tokens`, as if a sign-in had stored them before it started. */
function sessionWith(tokens: OAuthSessionPair, overrides: Partial<OAuthSessionOptions> = {}) {
  const storage = overrides.storage ?? createInstanceStorage()
  const options = sessionOptions({storage, ...overrides})
  storage.setItem(options.storageKey, JSON.stringify(tokens))
  return {session: createOAuthSessionInternal(options), options, storage}
}

const backingChanges = (storage: OAuthSessionSharedStorage) => storage.changes

/** A host whose idleness a test sets. */
function createHost(idle = false) {
  const changes = new Subject<boolean>()
  let current = idle
  return {
    host: {isIdle: () => current, idleChanges: changes.asObservable()} satisfies OAuthSessionHost,
    setIdle(next: boolean) {
      if (next === current) return
      current = next
      changes.next(next)
    },
  }
}

function collect<T>(source: {subscribe: (next: (value: T) => void) => unknown}): T[] {
  const values: T[] = []
  source.subscribe((value) => values.push(value))
  return values
}

/** Records the renewals a session reports through its instrumentation, as they start and end. */
function recordRenewals() {
  const renewals: {
    cause: OAuthSessionRenewalCause
    result?: OAuthSessionRenewalResult
    error?: unknown
  }[] = []
  const instrumentation: OAuthSessionInstrumentation = {
    onRenewal: ({cause}) => {
      const renewal: (typeof renewals)[number] = {cause}
      renewals.push(renewal)
      return {onEnd: (end) => void Object.assign(renewal, end)}
    },
  }
  return {renewals, instrumentation}
}

const tokenOf = async (session: ReturnType<typeof createOAuthSessionInternal>) =>
  (await firstValueFrom(session.auth))?.token

afterEach(() => {
  vi.useRealTimers()
})

describe('createOAuthSession', () => {
  describe('beginSignIn', () => {
    it('stores the pair a sign-in exchanged and hands out its access token', async () => {
      const session = createOAuthSessionInternal(sessionOptions({storage: createInstanceStorage()}))
      expect(session.get()).toBeUndefined()
      await expect(tokenOf(session)).resolves.toBeUndefined()

      const started = await session.beginSignIn().complete(tokenResponse('access-1', 'refresh-1'))

      expect(started).toMatchObject({accessToken: 'access-1'})
      expect(session.get()).toEqual(started)
      await expect(firstValueFrom(session.tokens)).resolves.toEqual(started)
      await expect(tokenOf(session)).resolves.toBe('access-1')
    })

    it('fails a renewal, and keeps the pair, when storage fails to read it', async () => {
      const storage = createInstanceStorage()
      const readItem = storage.getItem
      let unreadable = false
      storage.getItem = (key) => {
        if (unreadable) throw new Error('The storage is busy.')
        return readItem(key)
      }
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      onTestFinished(() => consoleError.mockRestore())
      const endpoints = createEndpoints()
      const {session, options} = sessionWith(pair('access-1', 'refresh-1'), {storage, endpoints})

      unreadable = true
      await expect(session.renew('access-1')).rejects.toThrow('The storage is busy.')
      unreadable = false

      expect(endpoints.refresh).not.toHaveBeenCalled()
      expect(session.get()).toMatchObject({accessToken: 'access-1'})
      expect(JSON.parse(storage.getItem(options.storageKey)!)).toMatchObject({
        accessToken: 'access-1',
      })
    })

    it('fails a sign-in when storage fails to read, and revokes the pair', async () => {
      const storage = createInstanceStorage()
      const readItem = storage.getItem
      let unreadable = false
      storage.getItem = (key) => {
        if (unreadable) throw new Error('The storage is busy.')
        return readItem(key)
      }
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      onTestFinished(() => consoleError.mockRestore())
      const endpoints = createEndpoints()
      const session = createOAuthSessionInternal(sessionOptions({storage, endpoints}))
      const signIn = session.beginSignIn()

      unreadable = true
      await expect(signIn.complete(tokenResponse('access-1', 'refresh-1'))).rejects.toThrow(
        'The storage is busy.',
      )
      unreadable = false

      expect(session.get()).toBeUndefined()
      await vi.waitFor(() =>
        expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'access-1'}),
      )
    })

    it('rejects a sign-in whose pair storage refuses to store, and revokes the pair', async () => {
      const storage = createInstanceStorage()
      storage.setItem = () => {
        throw new Error('The quota has been exceeded.')
      }
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      onTestFinished(() => consoleError.mockRestore())
      const endpoints = createEndpoints()
      const session = createOAuthSessionInternal(sessionOptions({storage, endpoints}))

      await expect(
        session.beginSignIn().complete(tokenResponse('access-1', 'refresh-1')),
      ).rejects.toThrow('The quota has been exceeded.')

      expect(session.get()).toBeUndefined()
      await vi.waitFor(() => {
        expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'access-1'})
        expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'refresh-1'})
      })
    })

    it('ends the session when storage refuses to store the renewed pair', async () => {
      const storage = createInstanceStorage()
      const storeItem = storage.setItem
      let full = false
      storage.setItem = (key, value) => {
        if (full) throw new Error('The quota has been exceeded.')
        storeItem(key, value)
      }
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      onTestFinished(() => consoleError.mockRestore())
      const endpoints = createEndpoints()
      const options = sessionOptions({storage, endpoints})
      const session = createOAuthSessionInternal(options)
      await session.beginSignIn().complete(tokenResponse('access-1', 'refresh-1'))
      const ended = collect<OAuthSessionEnd>(session.ended)

      full = true
      // The refresh token is used up, so a pair that can't be stored can't be renewed later.
      await expect(session.renew('access-1')).resolves.toBeUndefined()

      expect(session.get()).toBeUndefined()
      expect(storage.getItem(options.storageKey)).toBeNull()
      expect(ended.map(({reason}) => reason)).toEqual(['storage-failed'])
      await vi.waitFor(() =>
        expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'access-2'}),
      )
    })

    it('offers hosts only what a session running elsewhere could offer too', () => {
      const session = createOAuthSession(sessionOptions())

      expect(session).not.toHaveProperty('renew')
      expect(session).not.toHaveProperty('inspect')
    })

    it('keeps the refresh token to itself', async () => {
      const storage = createInstanceStorage()
      const options = sessionOptions({storage})
      const session = createOAuthSession(options)
      const fromTokens = collect(session.tokens)

      const started = await session.beginSignIn().complete(tokenResponse('access-1', 'refresh-1'))
      await session.rejected('access-1')

      for (const handedOut of [started, session.get(), ...fromTokens.filter(Boolean)]) {
        expect(handedOut).not.toHaveProperty('refreshToken')
        expect(handedOut).not.toHaveProperty('refreshTokenExpiresAt')
        expect(handedOut).not.toHaveProperty('tokenType')
      }
      // The stored pair records how it was issued, so a later version can tell bearer pairs from
      // pairs bound to a key.
      expect(JSON.parse(storage.getItem(options.storageKey)!)).toMatchObject({
        refreshToken: 'refresh-2',
        tokenType: 'bearer',
      })
    })

    it('schedules the renewal the configured time before expiry, and records the sign-in time', async () => {
      vi.useFakeTimers({now: 1_000_000})
      const now = Date.now()
      const session = createOAuthSessionInternal(sessionOptions({renewBeforeExpiryMs: 120_000}))

      const started = await session.beginSignIn().complete(tokenResponse('access-1', 'refresh-1'))

      expect(started).toMatchObject({
        expiresAt: now + 3_600_000,
        refreshAt: now + 3_480_000,
        signedInAt: now,
      })
    })

    it('revokes the pair it replaces', async () => {
      const endpoints = createEndpoints()
      const {session} = sessionWith(pair('access-old', 'refresh-old'), {endpoints})

      await session.beginSignIn().complete(tokenResponse('access-1', 'refresh-1'))

      expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'access-old'})
      expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'refresh-old'})
    })

    it('completes once', async () => {
      const endpoints = createEndpoints()
      const session = createOAuthSessionInternal(sessionOptions({endpoints}))
      const signIn = session.beginSignIn()

      await signIn.complete(tokenResponse('access-1', 'refresh-1'))

      await expect(signIn.complete(tokenResponse('access-2', 'refresh-2'))).rejects.toThrow(
        'already completed',
      )
      expect(session.get()).toMatchObject({accessToken: 'access-1'})
      expect(endpoints.revoke).not.toHaveBeenCalled()
    })

    it('refuses and revokes a pair from a sign-in that began before the session was ended', async () => {
      const endpoints = createEndpoints()
      const session = createOAuthSessionInternal(
        sessionOptions({endpoints, storage: createInstanceStorage()}),
      )
      const signIn = session.beginSignIn()

      session.end()
      const started = await signIn.complete(tokenResponse('access-1', 'refresh-1'))

      expect(started).toBeUndefined()
      expect(session.get()).toBeUndefined()
      expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'access-1'})
      expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'refresh-1'})
    })

    it('refuses a sign-in that began before another instance ended the session', async () => {
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      const thisTab = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey}),
      )
      const otherTab = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey}),
      )
      const signIn = thisTab.beginSignIn()

      otherTab.end()

      await expect(signIn.complete(tokenResponse('access-1', 'refresh-1'))).resolves.toBeUndefined()
    })

    it.each([
      ['SIO-401-AEX', 'session-expired'],
      ['SIO-401-ANF', 'session-not-found'],
    ] as const)(
      'completes a sign-in when a rejection (%s) ends the session in another instance meanwhile',
      async (code, reason) => {
        const storageKey = nextKey()
        const backing = createSharedBacking(storageKey)
        backing.items.set(storageKey, JSON.stringify(pair('access-1', 'refresh-1')))
        const endpoints = createEndpoints()
        const thisTab = createOAuthSessionInternal(
          sessionOptions({storage: backing.connect(), storageKey, endpoints}),
        )
        const otherTab = createOAuthSessionInternal(
          sessionOptions({storage: backing.connect(), storageKey}),
        )
        const signIn = thisTab.beginSignIn()

        await expect(otherTab.rejected('access-1')).resolves.toMatchObject({type: 'renewed'})
        await expect(otherTab.rejected('access-2', {code})).resolves.toEqual({
          type: 'signed-out',
          reason,
        })

        await expect(
          signIn.complete(tokenResponse('access-new', 'refresh-new')),
        ).resolves.toMatchObject({accessToken: 'access-new'})
        expect(endpoints.revoke).not.toHaveBeenCalledWith({
          clientId: CLIENT_ID,
          token: 'access-new',
        })
      },
    )
  })

  describe('renew', () => {
    it('redeems the refresh token of the pair that carried the access token', async () => {
      const endpoints = createEndpoints()
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})
      const signedInAt = session.get()?.signedInAt

      const renewed = await session.renew('access-1')

      expect(endpoints.refresh).toHaveBeenCalledWith({
        clientId: CLIENT_ID,
        refreshToken: 'refresh-1',
      })
      expect(renewed).toMatchObject({accessToken: 'access-2', signedInAt})
      expect(session.get()?.accessToken).toBe(renewed?.accessToken)
      await expect(tokenOf(session)).resolves.toBe('access-2')
    })

    it('renews once for concurrent callers', async () => {
      const response = deferred<OAuthTokenResponse>()
      const endpoints = createEndpoints({refresh: vi.fn(() => response.promise)})
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})

      const first = session.renew('access-1')
      const second = session.renew('access-1')
      response.resolve(tokenResponse('access-2', 'refresh-2'))

      await expect(first).resolves.toMatchObject({accessToken: 'access-2'})
      await expect(second).resolves.toMatchObject({accessToken: 'access-2'})
      expect(endpoints.refresh).toHaveBeenCalledTimes(1)
    })

    it('hands out the renewal in flight as the credential, instead of the token it replaces', async () => {
      const response = deferred<OAuthTokenResponse>()
      const endpoints = createEndpoints({refresh: vi.fn(() => response.promise)})
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})

      void session.renew('access-1')
      const credential = firstValueFrom(session.auth)
      response.resolve(tokenResponse('access-2', 'refresh-2'))

      await expect(credential).resolves.toEqual({token: 'access-2'})
    })

    it('emits the renewed token before the renewal in flight settles', async () => {
      // A client settles on the latest emission (`switchMap`), so the resolved token replaces the
      // pending renewal before it settles, and the renewal reconnects listeners once, not twice.
      // This holds because the renewal stores the pair before its promise resolves.
      const response = deferred<OAuthTokenResponse>()
      const endpoints = createEndpoints({refresh: vi.fn(() => response.promise)})
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})
      const events: string[] = []
      let emissions = 0
      session.auth.subscribe((credential) => {
        const index = emissions++
        events.push(`emitted ${index}`)
        void credential.then(() => events.push(`settled ${index}`))
      })

      void session.renew('access-1')
      response.resolve(tokenResponse('access-2', 'refresh-2'))

      await vi.waitFor(() => expect(events).toContain('settled 1'))
      await vi.waitFor(() => expect(events).toContain('settled 2'))
      expect(events.indexOf('emitted 2')).toBeLessThan(events.indexOf('settled 1'))
    })

    it('answers with the current pair when a renewal already replaced the access token', async () => {
      const endpoints = createEndpoints()
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})
      await session.renew('access-1')

      await expect(session.renew('access-1')).resolves.toMatchObject({
        accessToken: 'access-2',
      })
      expect(endpoints.refresh).toHaveBeenCalledTimes(1)
    })

    it('renews when the pair that replaced the access token has expired too', async () => {
      vi.useFakeTimers()
      const endpoints = createEndpoints({
        refresh: vi
          .fn<OAuthSessionEndpoints['refresh']>()
          .mockResolvedValueOnce(tokenResponse('access-2', 'refresh-2'))
          .mockResolvedValueOnce(tokenResponse('access-3', 'refresh-3')),
      })
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})
      await session.renew('access-1')
      // access-2 expires too
      await vi.advanceTimersByTimeAsync(3_600_000)

      await expect(session.renew('access-1')).resolves.toMatchObject({
        accessToken: 'access-3',
      })
    })

    it('resolves undefined without a pair', async () => {
      const session = createOAuthSessionInternal(sessionOptions())
      await expect(session.renew('access-1')).resolves.toBeUndefined()
    })

    it('resolves undefined for an access token it never held, without a request', async () => {
      const endpoints = createEndpoints()
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})

      await expect(session.renew('someone-elses')).resolves.toBeUndefined()
      expect(endpoints.refresh).not.toHaveBeenCalled()
      expect(session.get()).toMatchObject({accessToken: 'access-1'})
    })

    it('resolves undefined for an access token of a sign-in that has ended, without a request', async () => {
      const endpoints = createEndpoints()
      const {session} = sessionWith(pair('access-1', 'refresh-1', {signedInAt: 1}), {endpoints})
      session.end()
      await session.beginSignIn().complete(tokenResponse('access-3', 'refresh-3'))

      // The current pair belongs to whoever signed in since, so it must not answer for access-1
      await expect(session.renew('access-1')).resolves.toBeUndefined()
      expect(endpoints.refresh).not.toHaveBeenCalled()
      expect(session.get()).toMatchObject({accessToken: 'access-3'})
    })

    it('ends the session when the refresh token is refused', async () => {
      const refusal = new OAuthTokenRequestError(400, {error: 'invalid_grant'})
      const endpoints = createEndpoints({refresh: vi.fn().mockRejectedValue(refusal)})
      const tokens = pair('access-1', 'refresh-1')
      const {renewals, instrumentation} = recordRenewals()
      const {session} = sessionWith(tokens, {endpoints, instrumentation})
      const ended = collect<OAuthSessionEnd>(session.ended)

      await expect(session.renew('access-1')).resolves.toBeUndefined()

      expect(session.get()).toBeUndefined()
      expect(ended).toEqual([
        {reason: 'refresh-refused', signedInAt: tokens.signedInAt, error: refusal},
      ])
      expect(renewals).toEqual([{cause: 'requested', result: 'session-ended', error: refusal}])
    })

    it.each(['invalid_client', 'unauthorized_client'])(
      'ends the session when the token endpoint answers %s',
      async (error) => {
        const endpoints = createEndpoints({
          refresh: vi.fn().mockRejectedValue(new OAuthTokenRequestError(400, {error})),
        })
        const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})
        const ended = collect<OAuthSessionEnd>(session.ended)

        await expect(session.renew('access-1')).resolves.toBeUndefined()

        expect(session.get()).toBeUndefined()
        expect(ended).toMatchObject([{reason: 'refresh-refused'}])
      },
    )

    it('ends the session on a 4xx once the access token has expired', async () => {
      const endpoints = createEndpoints({
        refresh: vi.fn().mockRejectedValue(new OAuthTokenRequestError(403, {message: 'Forbidden'})),
      })
      const {session} = sessionWith(pair('access-1', 'refresh-1', {expiresAt: Date.now() - 1}), {
        endpoints,
      })

      await expect(session.renew('access-1')).resolves.toBeUndefined()

      expect(session.get()).toBeUndefined()
    })

    it('keeps the pair on a 4xx while the access token still works', async () => {
      const refusal = new OAuthTokenRequestError(403, {message: 'Forbidden'})
      const endpoints = createEndpoints({refresh: vi.fn().mockRejectedValue(refusal)})
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})

      await expect(session.renew('access-1')).rejects.toBe(refusal)

      expect(session.get()).toMatchObject({accessToken: 'access-1'})
    })

    it.each([408, 429])(
      'keeps the pair on a %s once the access token has expired, to try again later',
      async (statusCode) => {
        const failure = new OAuthTokenRequestError(statusCode, {})
        const endpoints = createEndpoints({refresh: vi.fn().mockRejectedValue(failure)})
        const {session} = sessionWith(pair('access-1', 'refresh-1', {expiresAt: Date.now() - 1}), {
          endpoints,
        })

        await expect(session.renew('access-1')).rejects.toBe(failure)

        expect(session.get()).toMatchObject({accessToken: 'access-1'})
      },
    )

    it('ends the session without a request when the refresh token has expired', async () => {
      const endpoints = createEndpoints()
      const {session} = sessionWith(
        pair('access-1', 'refresh-1', {refreshTokenExpiresAt: Date.now() - 1}),
        {endpoints},
      )
      const ended = collect<OAuthSessionEnd>(session.ended)

      await expect(session.renew('access-1')).resolves.toBeUndefined()

      expect(endpoints.refresh).not.toHaveBeenCalled()
      expect(ended).toMatchObject([{reason: 'refresh-expired'}])
    })

    it('keeps the pair and rejects when the renewal fails for another reason', async () => {
      const failure = new TypeError('Failed to fetch')
      const endpoints = createEndpoints({refresh: vi.fn().mockRejectedValue(failure)})
      const {renewals, instrumentation} = recordRenewals()
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints, instrumentation})

      const renewal = session.renew('access-1')
      // The request waiting on the credential gets the old token back, to fail on its own.
      const credential = firstValueFrom(session.auth)

      await expect(renewal).rejects.toBe(failure)
      await expect(credential).resolves.toEqual({token: 'access-1'})
      expect(session.get()).toMatchObject({accessToken: 'access-1'})
      expect(renewals).toEqual([{cause: 'requested', result: 'failed', error: failure}])
    })

    it('reports a renewal inside the call that starts it, and how it ended', async () => {
      const {renewals, instrumentation} = recordRenewals()
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {instrumentation})

      const renewal = session.renew('access-1')
      expect(renewals).toEqual([{cause: 'requested'}])
      // Joining the renewal in flight starts none.
      const joined = session.renew('access-1')
      expect(renewals).toHaveLength(1)

      await Promise.all([renewal, joined])
      expect(renewals).toEqual([{cause: 'requested', result: 'renewed'}])
    })

    it('keeps working when an instrumentation hook throws', async () => {
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {
        instrumentation: {
          onRenewal: () => {
            throw new Error('instrumentation failed')
          },
        },
      })

      await expect(session.renew('access-1')).resolves.toMatchObject({accessToken: 'access-2'})
    })

    it("keeps handing out another sign-in's pair it took over, with a lock that runs at once", async () => {
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      backing.items.set(storageKey, JSON.stringify(pair('access-1', 'refresh-1')))
      const shared = backing.connect()
      // A host whose lock runs the task synchronously, and that never reports other changes.
      const session = createOAuthSessionInternal(
        sessionOptions({
          storageKey,
          storage: {...shared, withLock: (_name, task) => task(), changes: NEVER},
        }),
      )
      // Another process signs in.
      backing.items.set(
        storageKey,
        JSON.stringify(pair('access-new', 'refresh-new', {signedInAt: SIGNED_IN_AT + 1})),
      )

      await session.renew('access-1')

      expect(session.get()).toMatchObject({accessToken: 'access-new'})
      await expect(tokenOf(session)).resolves.toBe('access-new')
    })

    it('uses the pair another instance renewed instead of redeeming the used refresh token', async () => {
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      backing.items.set(storageKey, JSON.stringify(pair('access-1', 'refresh-1')))
      const endpoints = createEndpoints()
      const {renewals: instanceBRenewals, instrumentation} = recordRenewals()
      const instanceA = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey, endpoints}),
      )
      const instanceB = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey, endpoints, instrumentation}),
      )

      const [renewedA, renewedB] = await Promise.all([
        instanceA.renew('access-1'),
        instanceB.renew('access-1'),
      ])

      expect(endpoints.refresh).toHaveBeenCalledTimes(1)
      expect(renewedA).toMatchObject({accessToken: 'access-2'})
      expect(renewedB).toMatchObject({accessToken: 'access-2'})
      expect(instanceBRenewals).toEqual([{cause: 'requested', result: 'superseded'}])
    })

    it('redeems the refresh token of a pair another instance renewed when that one has expired too', async () => {
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      const endpoints = createEndpoints()
      const {session, storage} = sessionWith(pair('access-1', 'refresh-1'), {
        storage: backing.connect(),
        storageKey,
        endpoints,
      })
      // Another instance renewed, and its pair has expired since
      storage.setItem(
        storageKey,
        JSON.stringify(pair('access-other', 'refresh-other', {expiresAt: Date.now() - 1})),
      )

      await expect(session.renew('access-1')).resolves.toMatchObject({accessToken: 'access-2'})

      expect(endpoints.refresh).toHaveBeenCalledWith({
        clientId: CLIENT_ID,
        refreshToken: 'refresh-other',
      })
    })

    it('uses a pair another instance stored with the same refresh token, without redeeming it', async () => {
      // A server that keeps the refresh token on renewal changes only the access token
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      const endpoints = createEndpoints()
      const {session, storage} = sessionWith(pair('access-1', 'refresh-1'), {
        storage: backing.connect(),
        storageKey,
        endpoints,
      })
      storage.setItem(storageKey, JSON.stringify(pair('access-other', 'refresh-1')))

      await expect(session.renew('access-1')).resolves.toMatchObject({accessToken: 'access-other'})
      expect(endpoints.refresh).not.toHaveBeenCalled()
    })

    it('ends the session when the stored pair is cleared while the request is out', async () => {
      const response = deferred<OAuthTokenResponse>()
      const endpoints = createEndpoints({refresh: vi.fn(() => response.promise)})
      const {session, storage, options} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})

      const renewal = session.renew('access-1')
      await vi.waitFor(() => expect(endpoints.refresh).toHaveBeenCalled())
      // A host that signs out by clearing the pair, without the session
      storage.removeItem(options.storageKey)
      response.resolve(tokenResponse('access-2', 'refresh-2'))

      await expect(renewal).resolves.toBeUndefined()
      expect(session.get()).toBeUndefined()
      expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'refresh-2'})
    })

    it('records when the token endpoint issued the renewed pair', async () => {
      const {session} = sessionWith(pair('access-1', 'refresh-1'))
      const before = Date.now()

      const renewed = await session.renew('access-1')

      expect(renewed?.issuedAt).toBeGreaterThanOrEqual(before)
      expect(renewed?.issuedAt).toBeLessThanOrEqual(Date.now())
    })

    it('keeps the pair a sign-in stored while its request was out, revokes its own, and hands out neither', async () => {
      // Without shared storage nothing makes a sign-in wait for a renewal in flight.
      const response = deferred<OAuthTokenResponse>()
      const endpoints = createEndpoints({refresh: vi.fn(() => response.promise)})
      const {renewals, instrumentation} = recordRenewals()
      const {session} = sessionWith(pair('access-1', 'refresh-1', {signedInAt: 1}), {
        endpoints,
        instrumentation,
      })

      const renewal = session.renew('access-1')
      await vi.waitFor(() => expect(endpoints.refresh).toHaveBeenCalled())
      await session.beginSignIn().complete(tokenResponse('access-3', 'refresh-3'))
      response.resolve(tokenResponse('access-2', 'refresh-2'))

      // access-3 belongs to the new sign-in, which may be someone else's, so it doesn't answer
      // for access-1
      await expect(renewal).resolves.toBeUndefined()
      expect(session.get()).toMatchObject({accessToken: 'access-3'})
      expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'access-2'})
      expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'refresh-2'})
      expect(renewals).toEqual([{cause: 'requested', result: 'session-ended'}])
    })

    it("doesn't hand out a pair another instance stored for a new sign-in", async () => {
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      backing.items.set(storageKey, JSON.stringify(pair('access-1', 'refresh-1', {signedInAt: 1})))
      const endpoints = createEndpoints()
      const thisTab = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey, endpoints}),
      )
      const otherTab = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey, endpoints}),
      )

      // The other tab signs out and in again, perhaps as someone else, before this tab hears of it
      void otherTab.end()
      const signIn = otherTab.beginSignIn().complete(tokenResponse('access-3', 'refresh-3'))
      const renewal = thisTab.renew('access-1')
      await signIn

      await expect(renewal).resolves.toBeUndefined()
      expect(endpoints.refresh).not.toHaveBeenCalled()
      expect(JSON.parse(backing.items.get(storageKey)!)).toMatchObject({accessToken: 'access-3'})
    })

    it('revokes the pair of a renewal that was in flight when the session ended', async () => {
      const response = deferred<OAuthTokenResponse>()
      const endpoints = createEndpoints({refresh: vi.fn(() => response.promise)})
      const {session, options, storage} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})

      const renewal = session.renew('access-1')
      await vi.waitFor(() => expect(endpoints.refresh).toHaveBeenCalled())
      session.end()
      response.resolve(tokenResponse('access-2', 'refresh-2'))

      await expect(renewal).resolves.toBeUndefined()
      expect(session.get()).toBeUndefined()
      expect(storage.getItem(options.storageKey)).toBeNull()
      expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'access-2'})
      expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'refresh-2'})
    })
    it('revokes the pair of a renewal that was in flight when another instance ended the session', async () => {
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      backing.items.set(storageKey, JSON.stringify(pair('access-1', 'refresh-1')))
      const response = deferred<OAuthTokenResponse>()
      const endpoints = createEndpoints({refresh: vi.fn(() => response.promise)})
      const thisTab = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey, endpoints}),
      )
      const otherTab = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey, endpoints}),
      )

      const renewal = thisTab.renew('access-1')
      await vi.waitFor(() => expect(endpoints.refresh).toHaveBeenCalled())
      otherTab.end()
      response.resolve(tokenResponse('access-2', 'refresh-2'))

      await expect(renewal).resolves.toBeUndefined()
      expect(backing.items.get(storageKey)).toBeUndefined()
      expect(thisTab.get()).toBeUndefined()
      expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'access-2'})
      expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'refresh-2'})
    })
  })

  describe('waiting for another instance', () => {
    it('gives up after 30 seconds, keeps the pair, and never redeems the refresh token', async () => {
      vi.useFakeTimers()
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      const storage = backing.connect()
      const endpoints = createEndpoints()
      const {renewals, instrumentation} = recordRenewals()
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {
        storage,
        storageKey,
        endpoints,
        instrumentation,
      })
      // Another instance holds the lock and doesn't let go
      const otherInstance = deferred<void>()
      void storage.withLock(`${storageKey}_refresh`, () => otherInstance.promise)

      const renewal = session.renew('access-1')
      const settled = expect(renewal).rejects.toThrow('Timed out waiting')
      await vi.advanceTimersByTimeAsync(30_000)
      await settled

      expect(session.get()).toMatchObject({accessToken: 'access-1'})
      expect(renewals).toMatchObject([{cause: 'requested', result: 'failed'}])
      otherInstance.resolve()
      await vi.runAllTimersAsync()
      expect(endpoints.refresh).not.toHaveBeenCalled()
    })

    it('waits as long as another instance takes when that is under 30 seconds', async () => {
      vi.useFakeTimers()
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      const storage = backing.connect()
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {storage, storageKey})
      const otherInstance = deferred<void>()
      void storage.withLock(`${storageKey}_refresh`, () => otherInstance.promise)

      const renewal = session.renew('access-1')
      await vi.advanceTimersByTimeAsync(29_999)
      otherInstance.resolve()

      await expect(renewal).resolves.toMatchObject({accessToken: 'access-2'})
    })
  })

  describe('rejected', () => {
    it('renews a rejected current token and tells the caller to retry with the new one', async () => {
      const endpoints = createEndpoints()
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})

      await expect(session.rejected('access-1')).resolves.toEqual({
        type: 'renewed',
        token: 'access-2',
      })
      expect(endpoints.refresh).toHaveBeenCalledTimes(1)
    })

    it("passes the caller's reason to the renewal it starts", async () => {
      const onRenewal = vi.fn()
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {instrumentation: {onRenewal}})

      await session.rejected('access-1', {reason: 'rejected-probe'})

      expect(onRenewal).toHaveBeenCalledWith({cause: 'requested', reason: 'rejected-probe'})
    })

    it('hands out the pair that already replaced a rejected token, without a request', async () => {
      const endpoints = createEndpoints()
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})
      await session.renew('access-1')

      await expect(session.rejected('access-1')).resolves.toEqual({
        type: 'renewed',
        token: 'access-2',
      })
      expect(endpoints.refresh).toHaveBeenCalledTimes(1)
    })

    describe('renews instead of ending the session', () => {
      const counting = () =>
        createEndpoints({
          refresh: vi.fn(async ({refreshToken}) => {
            const n = Number(refreshToken.split('-')[1]) + 1
            return tokenResponse(`access-${n}`, `refresh-${n}`)
          }),
        })

      it('when a token a rejection renewed to expires later', async () => {
        vi.useFakeTimers()
        const endpoints = counting()
        const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})
        await session.rejected('access-1')

        // Hours later, in a tab whose background renewals waited: the token has simply expired.
        vi.setSystemTime(Date.now() + 2 * 3_600_000)
        await expect(session.rejected('access-2', {code: 'SIO-401-AEX'})).resolves.toEqual({
          type: 'renewed',
          token: 'access-3',
        })
      })

      it('when the rejected token was renewed in the background, not for a rejection', async () => {
        const endpoints = counting()
        const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})
        await session.renew('access-1')
        // A request sent before that renewal gets the newer token, without a request.
        await session.rejected('access-1')

        await expect(session.rejected('access-2', {code: 'SIO-401-ANF'})).resolves.toEqual({
          type: 'renewed',
          token: 'access-3',
        })
      })

      it("when the API doesn't say the session is invalid", async () => {
        const endpoints = counting()
        const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})
        await session.rejected('access-1')

        await expect(session.rejected('access-2')).resolves.toEqual({
          type: 'renewed',
          token: 'access-3',
        })
      })
    })

    it('ends the session when the API rejects a token a renewal just issued', async () => {
      const endpoints = createEndpoints()
      const tokens = pair('access-1', 'refresh-1')
      const {session, options, storage} = sessionWith(tokens, {endpoints})
      const ended = collect<OAuthSessionEnd>(session.ended)
      await session.rejected('access-1')

      await expect(session.rejected('access-2', {code: 'SIO-401-AEX'})).resolves.toEqual({
        type: 'signed-out',
        reason: 'session-expired',
      })

      expect(session.get()).toBeUndefined()
      expect(storage.getItem(options.storageKey)).toBeNull()
      expect(ended).toEqual([{reason: 'session-expired', signedInAt: tokens.signedInAt}])
      expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'access-2'})
    })

    it('says signed-out when the renewal finds the refresh token refused', async () => {
      const endpoints = createEndpoints({
        refresh: vi
          .fn()
          .mockRejectedValue(new OAuthTokenRequestError(400, {error: 'invalid_grant'})),
      })
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})

      await expect(session.rejected('access-1')).resolves.toEqual({
        type: 'signed-out',
        reason: 'refresh-refused',
      })
      expect(session.get()).toBeUndefined()
    })

    it('rejects, and keeps the pair, when the renewal fails for another reason', async () => {
      const endpoints = createEndpoints({
        refresh: vi.fn().mockRejectedValue(new TypeError('offline')),
      })
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})

      await expect(session.rejected('access-1')).rejects.toThrow('offline')
      expect(session.get()).toMatchObject({accessToken: 'access-1'})
    })

    it('tells apart two sign-ins in the same millisecond', async () => {
      vi.useFakeTimers({now: 1_000_000})
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      const endpoints = createEndpoints()
      const thisTab = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey, endpoints}),
      )
      const otherTab = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey}),
      )
      await thisTab.beginSignIn().complete(tokenResponse('access-1', 'refresh-1'))
      // Someone else signs in, in the same millisecond.
      await otherTab.beginSignIn().complete(tokenResponse('access-other', 'refresh-other'))

      await expect(thisTab.rejected('access-1', {code: 'SIO-401-ANF'})).resolves.toEqual({
        type: 'mismatch',
      })
      expect(endpoints.refresh).not.toHaveBeenCalled()
    })

    it('still knows its sign-in after a tab on an earlier SDK version renewed it without the id', async () => {
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      const endpoints = createEndpoints()
      const thisTab = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey, endpoints}),
      )
      const signedIn = await thisTab.beginSignIn().complete(tokenResponse('access-1', 'refresh-1'))
      // The earlier version renews the pair and stores it without the fields it doesn't know.
      backing.items.set(
        storageKey,
        JSON.stringify(pair('access-2', 'refresh-2', {signedInAt: signedIn!.signedInAt})),
      )

      await expect(thisTab.rejected('access-1')).resolves.toEqual({
        type: 'renewed',
        token: 'access-2',
      })
      expect(endpoints.refresh).not.toHaveBeenCalled()
    })

    it('says signed-out when another instance signs out while its renewal waits', async () => {
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      backing.items.set(storageKey, JSON.stringify(pair('access-1', 'refresh-1')))
      const response = deferred<OAuthTokenResponse>()
      const endpoints = createEndpoints({refresh: vi.fn(() => response.promise)})
      const thisTab = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey, endpoints}),
      )
      const otherTab = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey}),
      )

      const answer = thisTab.rejected('access-1')
      await vi.waitFor(() => expect(endpoints.refresh).toHaveBeenCalled())
      await otherTab.end()
      response.resolve(tokenResponse('access-2', 'refresh-2'))

      await expect(answer).resolves.toEqual({type: 'signed-out'})
    })

    it("fails, and ends nothing, when it can't read storage to see what changed", async () => {
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      onTestFinished(() => consoleError.mockRestore())
      const shared = backing.connect()
      let unreadable = false
      // An instance that never hears of the others' changes, and whose storage fails to read.
      const thisTab = createOAuthSessionInternal(
        sessionOptions({
          storageKey,
          storage: {
            ...shared,
            getItem: (key) => {
              if (unreadable) throw new Error('The storage failed to read.')
              return shared.getItem(key)
            },
            changes: NEVER,
          },
        }),
      )
      const otherTab = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey}),
      )
      await thisTab.beginSignIn().complete(tokenResponse('access-1', 'refresh-1'))
      await thisTab.rejected('access-1')
      // Someone else signs in, in the other tab.
      await otherTab.beginSignIn().complete(tokenResponse('access-other', 'refresh-other'))

      unreadable = true
      await expect(thisTab.rejected('access-2', {code: 'SIO-401-ANF'})).rejects.toThrow(
        'The storage failed to read.',
      )
      unreadable = false

      expect(JSON.parse(backing.items.get(storageKey)!)).toMatchObject({
        accessToken: 'access-other',
      })
    })

    it('says signed-out when there is no current sign-in', async () => {
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      backing.items.set(storageKey, JSON.stringify(pair('access-1', 'refresh-1')))
      const endpoints = createEndpoints()
      const thisTab = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey, endpoints}),
      )
      const otherTab = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey}),
      )
      await otherTab.end()

      // The reason is the other tab's to know.
      await expect(thisTab.rejected('access-1', {code: 'SIO-401-ANF'})).resolves.toEqual({
        type: 'signed-out',
      })
      expect(endpoints.refresh).not.toHaveBeenCalled()
    })

    it('says why the sign-in of the token ended, when this instance ended it', async () => {
      const endpoints = createEndpoints({
        refresh: vi
          .fn()
          .mockRejectedValue(new OAuthTokenRequestError(400, {error: 'invalid_grant'})),
      })
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})
      await session.rejected('access-1')

      // A request that went out with the same token comes back later.
      await expect(session.rejected('access-1')).resolves.toEqual({
        type: 'signed-out',
        reason: 'refresh-refused',
      })
    })

    it('says mismatch for a token the session never held, and changes nothing', async () => {
      const endpoints = createEndpoints()
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})
      const ended = collect<OAuthSessionEnd>(session.ended)

      await expect(session.rejected('someone-elses', {code: 'SIO-401-ANF'})).resolves.toEqual({
        type: 'mismatch',
      })
      expect(session.get()).toMatchObject({accessToken: 'access-1'})
      expect(endpoints.refresh).not.toHaveBeenCalled()
      expect(ended).toEqual([])
    })

    it.each([
      ['has taken over', backingChanges],
      ["hasn't heard of", () => NEVER],
    ] as const)(
      'leaves a newer sign-in alone when the old token is rejected in an instance that %s it',
      async (_case, changesOf) => {
        const storageKey = nextKey()
        const backing = createSharedBacking(storageKey)
        backing.items.set(storageKey, JSON.stringify(pair('access-1', 'refresh-1')))
        const endpoints = createEndpoints()
        const shared = backing.connect()
        const thisTab = createOAuthSessionInternal(
          sessionOptions({storageKey, endpoints, storage: {...shared, changes: changesOf(shared)}}),
        )
        const otherTab = createOAuthSessionInternal(
          sessionOptions({storage: backing.connect(), storageKey}),
        )
        await otherTab.beginSignIn().complete(tokenResponse('access-new', 'refresh-new'))
        // Lets the change notice arrive, which the shared storage delivers on the asap scheduler.
        await new Promise((resolve) => asapScheduler.schedule(resolve))
        const ended = collect<OAuthSessionEnd>(thisTab.ended)

        // A request this tab sent with the old token comes back rejected.
        await expect(thisTab.rejected('access-1', {code: 'SIO-401-ANF'})).resolves.toEqual({
          type: 'mismatch',
        })

        expect(JSON.parse(backing.items.get(storageKey)!)).toMatchObject({
          accessToken: 'access-new',
        })
        expect(otherTab.get()).toMatchObject({accessToken: 'access-new'})
        expect(thisTab.get()).toMatchObject({accessToken: 'access-new'})
        expect(endpoints.revoke).not.toHaveBeenCalled()
        expect(ended).toEqual([])
      },
    )
  })

  describe('end', () => {
    it('resolves once the revoke requests have answered', async () => {
      vi.useFakeTimers()
      const revoked = deferred<void>()
      const endpoints = createEndpoints({revoke: vi.fn(() => revoked.promise)})
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})
      let settled = false

      const ending = session.end().then(() => {
        settled = true
      })
      await vi.runAllTimersAsync()
      expect(settled).toBe(false)
      revoked.resolve()
      await ending

      expect(settled).toBe(true)
    })

    it('resolves even when a revoke request fails', async () => {
      const endpoints = createEndpoints({revoke: vi.fn().mockRejectedValue(new Error('offline'))})
      const {session} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})

      await expect(session.end()).resolves.toBeUndefined()
    })

    it('clears the pair everywhere, revokes it and reports a sign-out', async () => {
      const endpoints = createEndpoints()
      const tokens = pair('access-1', 'refresh-1')
      const {session, options, storage} = sessionWith(tokens, {endpoints})
      const ended = collect<OAuthSessionEnd>(session.ended)

      void session.end()

      expect(session.get()).toBeUndefined()
      expect(storage.getItem(options.storageKey)).toBeNull()
      await expect(tokenOf(session)).resolves.toBeUndefined()
      expect(ended).toEqual([{reason: 'user-signed-out', signedInAt: tokens.signedInAt}])
      expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'access-1'})
      expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'refresh-1'})
    })

    it('reports a sign-out, and nothing when there was no pair', () => {
      const {session} = sessionWith(pair('access-1', 'refresh-1'))
      const ended = collect<OAuthSessionEnd>(session.ended)

      session.end()
      session.end()

      expect(ended).toMatchObject([{reason: 'user-signed-out'}])
    })

    it('reaches the other instances', async () => {
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      backing.items.set(storageKey, JSON.stringify(pair('access-1', 'refresh-1')))
      const instanceA = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey}),
      )
      const instanceB = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey}),
      )

      instanceA.end()

      await firstValueFrom(instanceB.tokens.pipe(filter((tokens) => tokens === undefined)))
      expect(instanceB.get()).toBeUndefined()
    })
  })

  describe('a pair of a session this instance ended', () => {
    function endedInThisInstance(tokens: OAuthSessionPair) {
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      const endpoints = createEndpoints()
      const {session} = sessionWith(tokens, {storage: backing.connect(), storageKey, endpoints})
      const otherInstance = backing.connect()
      void session.end()
      vi.mocked(endpoints.revoke).mockClear()
      return {session, endpoints, otherInstance, storageKey}
    }

    it('is cleared and revoked when another instance stores it after the sign-out', async () => {
      const tokens = pair('access-1', 'refresh-1')
      const {session, endpoints, otherInstance, storageKey} = endedInThisInstance(tokens)

      // An instance that missed the sign-out finishes a renewal of the same sign-in
      otherInstance.setItem(storageKey, JSON.stringify(pair('access-2', 'refresh-2', tokens)))

      await vi.waitFor(() => expect(endpoints.revoke).toHaveBeenCalled())
      expect(session.get()).toBeUndefined()
      expect(otherInstance.getItem(storageKey)).toBeNull()
    })

    it('is told apart by its refresh token when it has no sign-in time', async () => {
      const {session, endpoints, otherInstance, storageKey} = endedInThisInstance(
        pair('access-1', 'refresh-1', {signedInAt: undefined}),
      )

      otherInstance.setItem(
        storageKey,
        JSON.stringify(pair('access-2', 'refresh-1', {signedInAt: undefined})),
      )

      await vi.waitFor(() => expect(endpoints.revoke).toHaveBeenCalled())
      expect(session.get()).toBeUndefined()
    })

    it('leaves a new sign-in without a sign-in time alone', async () => {
      const {session, endpoints, otherInstance, storageKey} = endedInThisInstance(
        pair('access-1', 'refresh-1', {signedInAt: undefined}),
      )

      // A tab on an SDK version that doesn't record sign-in times signs someone in
      otherInstance.setItem(
        storageKey,
        JSON.stringify(pair('access-new', 'refresh-new', {signedInAt: undefined})),
      )

      await vi.waitFor(() => expect(session.get()).toMatchObject({accessToken: 'access-new'}))
      expect(endpoints.revoke).not.toHaveBeenCalled()
    })
  })

  describe('storage', () => {
    it('shares a sign-in with the instances on the same shared storage', async () => {
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      const thisTab = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey}),
      )
      const otherTab = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey}),
      )

      await thisTab.beginSignIn().complete(tokenResponse('access-1', 'refresh-1'))

      await firstValueFrom(otherTab.tokens.pipe(filter((tokens) => tokens !== undefined)))
      expect(otherTab.get()).toMatchObject({accessToken: 'access-1'})
    })

    it('stores a pair in shared storage only while holding the lock', async () => {
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      const session = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey}),
      )

      const started = await session.beginSignIn().complete(tokenResponse('access-1', 'refresh-1'))
      await session.renew(started!.accessToken)

      expect(backing.lockedWrites).toEqual([true, true])
    })

    it('lets another instance finish its renewal before a sign-in replaces and revokes that pair', async () => {
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      backing.items.set(storageKey, JSON.stringify(pair('access-1', 'refresh-1')))
      const response = deferred<OAuthTokenResponse>()
      const endpoints = createEndpoints({refresh: vi.fn(() => response.promise)})
      const renewingTab = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey, endpoints}),
      )
      const signingInTab = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey, endpoints}),
      )

      const renewal = renewingTab.renew('access-1')
      await vi.waitFor(() => expect(endpoints.refresh).toHaveBeenCalled())
      const signIn = signingInTab.beginSignIn().complete(tokenResponse('access-3', 'refresh-3'))
      response.resolve(tokenResponse('access-2', 'refresh-2'))

      await expect(renewal).resolves.toMatchObject({accessToken: 'access-2'})
      await expect(signIn).resolves.toMatchObject({accessToken: 'access-3'})
      expect(JSON.parse(backing.items.get(storageKey)!)).toMatchObject({accessToken: 'access-3'})
      expect(backing.lockedWrites).toEqual([true, true])
      expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'access-2'})
      expect(endpoints.revoke).toHaveBeenCalledWith({clientId: CLIENT_ID, token: 'refresh-2'})
    })

    it('keeps the pair to this instance without shared storage', async () => {
      const storageKey = nextKey()
      const thisTab = createOAuthSessionInternal(sessionOptions({storageKey}))
      const otherTab = createOAuthSessionInternal(sessionOptions({storageKey}))

      await thisTab.beginSignIn().complete(tokenResponse('access-1', 'refresh-1'))

      expect(thisTab.get()).toMatchObject({accessToken: 'access-1'})
      expect(otherTab.get()).toBeUndefined()
    })

    it('traces a token without a sign-in time through the renewals it made', async () => {
      const {session} = sessionWith(pair('access-1', 'refresh-1', {signedInAt: undefined}))
      await session.renew('access-1')
      expect(session.get()).toMatchObject({accessToken: 'access-2', signedInAt: undefined})

      expect(session.inspect('access-1')).toEqual({status: 'replaced'})
      expect(session.inspect('access-2')).toEqual({status: 'current'})
    })

    it("can't trace a token without a sign-in time to a pair another instance stored", async () => {
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      const {session, storage} = sessionWith(
        pair('access-1', 'refresh-1', {signedInAt: undefined}),
        {
          storage: backing.connect(),
          storageKey,
        },
      )
      storage.setItem(
        storageKey,
        JSON.stringify(pair('access-other', 'refresh-other', {signedInAt: undefined})),
      )
      await session.renew('access-1')
      expect(session.get()).toMatchObject({accessToken: 'access-other'})

      expect(session.inspect('access-1')).toEqual({status: 'session-ended'})
    })

    it('remembers only the most recent access tokens it held', async () => {
      // A request is never sent with a token that many renewals old, so the oldest can go
      let issued = 1
      const endpoints = createEndpoints({
        refresh: vi.fn(async () => {
          issued++
          return tokenResponse(`access-${issued}`, `refresh-${issued}`)
        }),
      })
      const {session} = sessionWith(pair('access-1', 'refresh-1', {signedInAt: 1}), {endpoints})

      for (let renewal = 0; renewal < 60; renewal++) await session.renew(session.get()!.accessToken)

      expect(session.inspect('access-1')).toBeUndefined()
      expect(session.inspect('access-50')).toEqual({status: 'replaced'})
      expect(session.inspect('access-61')).toEqual({status: 'current'})
    })

    it('tells which sign-in an access token it held belongs to', async () => {
      const {session} = sessionWith(pair('access-1', 'refresh-1', {signedInAt: 42}))

      await session.renew('access-1')
      expect(session.inspect('access-2')).toEqual({status: 'current'})
      expect(session.inspect('access-1')).toEqual({status: 'replaced'})
      expect(session.inspect('someone-elses')).toBeUndefined()

      session.end()
      expect(session.inspect('access-2')).toEqual({status: 'session-ended'})
      await session.beginSignIn().complete(tokenResponse('access-3', 'refresh-3'))
      expect(session.inspect('access-2')).toEqual({status: 'session-ended'})
      expect(session.inspect('access-3')).toEqual({status: 'current'})
    })
  })

  describe('keepAlive', () => {
    it('renews at the scheduled time while held', async () => {
      vi.useFakeTimers()
      const endpoints = createEndpoints()
      const {renewals, instrumentation} = recordRenewals()
      const {session} = sessionWith(
        pair('access-1', 'refresh-1', {refreshAt: Date.now() + 10_000}),
        {endpoints, instrumentation},
      )
      const stop = session.keepAlive()

      await vi.advanceTimersByTimeAsync(9_999)
      expect(endpoints.refresh).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(endpoints.refresh).toHaveBeenCalledTimes(1)
      expect(session.get()).toMatchObject({accessToken: 'access-2'})
      expect(renewals).toEqual([{cause: 'scheduled', result: 'renewed'}])
      stop()
    })

    it('keeps renewing while any holder remains', async () => {
      vi.useFakeTimers()
      const endpoints = createEndpoints({
        refresh: vi.fn(async ({refreshToken}) => {
          const n = Number(refreshToken.split('-')[1]) + 1
          return tokenResponse(`access-${n}`, `refresh-${n}`, {expires_in: 20})
        }),
      })
      const {session} = sessionWith(
        pair('access-1', 'refresh-1', {refreshAt: Date.now() + 1_000}),
        {endpoints},
      )
      const stopA = session.keepAlive()
      const stopB = session.keepAlive()

      stopA()
      // Stopping twice is harmless, and does not release the other holder.
      stopA()
      await vi.advanceTimersByTimeAsync(1_000)
      expect(endpoints.refresh).toHaveBeenCalledTimes(1)

      stopB()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(endpoints.refresh).toHaveBeenCalledTimes(1)
    })

    it('renews when the host stops being idle with a renewal overdue', async () => {
      vi.useFakeTimers()
      const {host, setIdle} = createHost()
      const endpoints = createEndpoints()
      const {renewals, instrumentation} = recordRenewals()
      const {session} = sessionWith(
        pair('access-1', 'refresh-1', {refreshAt: Date.now() + 60_000}),
        {endpoints, host, instrumentation},
      )
      const stop = session.keepAlive()
      await vi.advanceTimersByTimeAsync(0)

      // The machine sleeps past the renewal time: the clock moves on, but no timer fires.
      vi.setSystemTime(Date.now() + 3_600_000)
      setIdle(true)
      await vi.advanceTimersByTimeAsync(0)
      expect(endpoints.refresh).not.toHaveBeenCalled()

      setIdle(false)
      await vi.advanceTimersByTimeAsync(0)
      expect(endpoints.refresh).toHaveBeenCalledTimes(1)
      expect(renewals).toEqual([{cause: 'active', result: 'renewed'}])
      stop()
    })

    it('renews once while the host is idle, then when it is no longer idle', async () => {
      vi.useFakeTimers()
      const {host, setIdle} = createHost(true)
      const endpoints = createEndpoints({
        refresh: vi.fn(async ({refreshToken}) => {
          const n = Number(refreshToken.split('-')[1]) + 1
          // Short-lived, so the next renewal falls due quickly.
          return tokenResponse(`access-${n}`, `refresh-${n}`, {expires_in: 20})
        }),
      })
      const {session} = sessionWith(
        pair('access-1', 'refresh-1', {refreshAt: Date.now() + 1_000}),
        {endpoints, host},
      )
      const stop = session.keepAlive()

      await vi.advanceTimersByTimeAsync(1_000)
      expect(endpoints.refresh).toHaveBeenCalledTimes(1)
      // The next renewal falls due while still idle, and waits.
      await vi.advanceTimersByTimeAsync(60_000)
      expect(endpoints.refresh).toHaveBeenCalledTimes(1)

      setIdle(false)
      await vi.advanceTimersByTimeAsync(0)
      expect(endpoints.refresh).toHaveBeenCalledTimes(2)
      stop()
    })

    it('tries a failed renewal again after 2, 4 and 8 seconds until it lands', async () => {
      vi.useFakeTimers()
      const refresh = vi
        .fn<OAuthSessionEndpoints['refresh']>()
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockRejectedValueOnce(new OAuthTokenRequestError(503, {}))
        .mockResolvedValue(tokenResponse('access-2', 'refresh-2'))
      const {session} = sessionWith(
        pair('access-1', 'refresh-1', {refreshAt: Date.now() + 10_000}),
        {endpoints: createEndpoints({refresh})},
      )
      const stop = session.keepAlive()

      await vi.advanceTimersByTimeAsync(10_000)
      expect(refresh).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(2_000)
      expect(refresh).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(4_000)
      expect(refresh).toHaveBeenCalledTimes(3)
      await vi.advanceTimersByTimeAsync(7_999)
      expect(refresh).toHaveBeenCalledTimes(3)
      await vi.advanceTimersByTimeAsync(1)
      expect(refresh).toHaveBeenCalledTimes(4)
      expect(session.get()).toMatchObject({accessToken: 'access-2'})
      stop()
    })

    it('stops trying a failed renewal once another sign-in replaced the pair', async () => {
      vi.useFakeTimers()
      const storageKey = nextKey()
      const backing = createSharedBacking(storageKey)
      backing.items.set(
        storageKey,
        JSON.stringify(pair('access-1', 'refresh-1', {refreshAt: Date.now() + 10_000})),
      )
      const refresh = vi
        .fn<OAuthSessionEndpoints['refresh']>()
        .mockRejectedValue(new OAuthTokenRequestError(503, {}))
      const session = createOAuthSessionInternal(
        sessionOptions({
          storage: backing.connect(),
          storageKey,
          endpoints: createEndpoints({refresh}),
        }),
      )
      const otherTab = createOAuthSessionInternal(
        sessionOptions({storage: backing.connect(), storageKey}),
      )
      const stop = session.keepAlive()
      await vi.advanceTimersByTimeAsync(10_000)
      expect(refresh).toHaveBeenCalledTimes(1)

      // The user signs in again in another tab while this tab waits to try again.
      await otherTab.beginSignIn().complete(tokenResponse('access-new', 'refresh-new'))
      await vi.advanceTimersByTimeAsync(0)
      expect(session.get()).toMatchObject({accessToken: 'access-new'})

      await vi.advanceTimersByTimeAsync(60_000)
      await expect(tokenOf(session)).resolves.toBe('access-new')
      stop()
    })

    it('keeps one renewal trying at a time when the host stops being idle again and again', async () => {
      // Offline, with a renewal overdue: every time the host stops being idle, the renewal starts
      // again at once, but only one keeps trying, with its own backoff.
      vi.useFakeTimers()
      const refresh = vi
        .fn<OAuthSessionEndpoints['refresh']>()
        .mockRejectedValue(new TypeError('Failed to fetch'))
      const {host, setIdle} = createHost()
      const {session} = sessionWith(pair('access-1', 'refresh-1', {refreshAt: Date.now() - 1}), {
        endpoints: createEndpoints({refresh}),
        host,
      })
      const stop = session.keepAlive()
      await vi.advanceTimersByTimeAsync(0)
      expect(refresh).toHaveBeenCalledTimes(1)

      // Shown again after 3 and 4 seconds
      for (const wait of [3_000, 1_000]) {
        await vi.advanceTimersByTimeAsync(wait)
        setIdle(true)
        setIdle(false)
        await vi.advanceTimersByTimeAsync(0)
      }
      const afterWakes = refresh.mock.calls.length
      // From the last wake on: tries after 2, 4 and 8 seconds, from one renewal
      await vi.advanceTimersByTimeAsync(14_000)
      expect(refresh.mock.calls.length - afterWakes).toBe(3)
      stop()
    })

    it('stops trying once the session ends', async () => {
      vi.useFakeTimers()
      const refresh = vi
        .fn<OAuthSessionEndpoints['refresh']>()
        .mockRejectedValue(new TypeError('Failed to fetch'))
      const {session} = sessionWith(
        pair('access-1', 'refresh-1', {refreshAt: Date.now() + 10_000}),
        {endpoints: createEndpoints({refresh})},
      )
      const stop = session.keepAlive()
      await vi.advanceTimersByTimeAsync(10_000)
      expect(refresh).toHaveBeenCalledTimes(1)

      session.end()
      await vi.advanceTimersByTimeAsync(120_000)

      expect(refresh).toHaveBeenCalledTimes(1)
      stop()
    })

    it('stops trying when the last holder lets go', async () => {
      vi.useFakeTimers()
      const refresh = vi
        .fn<OAuthSessionEndpoints['refresh']>()
        .mockRejectedValue(new TypeError('Failed to fetch'))
      const {session} = sessionWith(
        pair('access-1', 'refresh-1', {refreshAt: Date.now() + 10_000}),
        {endpoints: createEndpoints({refresh})},
      )
      const stop = session.keepAlive()
      await vi.advanceTimersByTimeAsync(10_000)

      stop()
      await vi.advanceTimersByTimeAsync(120_000)

      expect(refresh).toHaveBeenCalledTimes(1)
    })

    it('reads whether the host is idle when a renewal falls due', async () => {
      vi.useFakeTimers()
      const {host, setIdle} = createHost()
      const refresh = vi
        .fn<OAuthSessionEndpoints['refresh']>()
        .mockResolvedValueOnce(tokenResponse('access-2', 'refresh-2'))
        .mockResolvedValueOnce(tokenResponse('access-3', 'refresh-3'))
      const {session} = sessionWith(
        pair('access-1', 'refresh-1', {refreshAt: Date.now() + 1_000}),
        {endpoints: createEndpoints({refresh}), host},
      )
      const stop = session.keepAlive()
      setIdle(true)

      // Due while idle: renews once, then waits until the host is no longer idle
      await vi.advanceTimersByTimeAsync(1_000)
      expect(refresh).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(3_600_000)
      expect(refresh).toHaveBeenCalledTimes(1)
      stop()
    })

    it('does not renew without a holder', async () => {
      vi.useFakeTimers()
      const endpoints = createEndpoints()
      sessionWith(pair('access-1', 'refresh-1', {refreshAt: Date.now() + 1_000}), {endpoints})

      await vi.advanceTimersByTimeAsync(10_000)

      expect(endpoints.refresh).not.toHaveBeenCalled()
    })
  })

  describe('dispose', () => {
    it('lets a renewal in flight store its pair', async () => {
      const response = deferred<OAuthTokenResponse>()
      const endpoints = createEndpoints({refresh: vi.fn(() => response.promise)})
      const {session, storage, options} = sessionWith(pair('access-1', 'refresh-1'), {endpoints})

      const renewal = session.renew('access-1')
      await vi.waitFor(() => expect(endpoints.refresh).toHaveBeenCalled())
      session.dispose()
      response.resolve(tokenResponse('access-2', 'refresh-2'))

      await expect(renewal).resolves.toMatchObject({accessToken: 'access-2'})
      expect(JSON.parse(storage.getItem(options.storageKey)!)).toMatchObject({
        accessToken: 'access-2',
      })
      expect(endpoints.revoke).not.toHaveBeenCalled()
    })

    it('completes its streams, stops renewing and refuses further use, but keeps the pair', async () => {
      vi.useFakeTimers()
      const endpoints = createEndpoints()
      const {session, storage, options} = sessionWith(
        pair('access-1', 'refresh-1', {refreshAt: Date.now() + 1_000}),
        {endpoints},
      )
      const completed: string[] = []
      session.tokens.subscribe({complete: () => completed.push('tokens')})
      session.auth.subscribe({complete: () => completed.push('auth')})
      session.ended.subscribe({complete: () => completed.push('ended')})
      session.keepAlive()

      session.dispose()
      await vi.advanceTimersByTimeAsync(10_000)

      expect(endpoints.refresh).not.toHaveBeenCalled()
      expect(completed.sort()).toEqual(['auth', 'ended', 'tokens'])
      // Not a logout: the pair stays for the other instances and the next load.
      expect(storage.getItem(options.storageKey)).not.toBeNull()
      await expect(session.renew('access-1')).rejects.toThrow('disposed')
      expect(() => session.beginSignIn()).toThrow('disposed')
      await expect(session.end()).rejects.toThrow('disposed')
    })
  })
})

describe('the session directory', () => {
  // So it can move to `@sanity/client` as it is, and hosts other than the SDK can use it.
  it('imports nothing but rxjs and its own files', () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const sources = readdirSync(dir).filter(
      (name) => name.endsWith('.ts') && !name.endsWith('.test.ts'),
    )
    expect(sources.length).toBeGreaterThan(0)
    for (const name of sources) {
      const specifiers = [
        // `from '…'`, side-effect `import '…'` and `import('…')`, in either quotes.
        ...readFileSync(join(dir, name), 'utf8').matchAll(
          /\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g,
        ),
      ].map((match) => match[1])
      for (const specifier of specifiers) {
        expect(
          specifier === 'rxjs' || specifier === 'rxjs/operators' || /^\.\/[^/]+$/.test(specifier),
          `${name} imports ${specifier}`,
        ).toBe(true)
      }
    }
  })
})
