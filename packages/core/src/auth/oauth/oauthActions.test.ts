import {type ClientConfig, ClientError, type SanityClient} from '@sanity/client'
import {type CurrentUser} from '@sanity/types'
import {NEVER} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest'

import {createSanityInstance, type SanityInstance} from '../../store/createSanityInstance'
import {initTelemetry} from '../../telemetry/initTelemetry'
import {createTelemetryManager, type TelemetryManager} from '../../telemetry/telemetryManager'
import {AuthError} from '../authError'
import {AuthStateType} from '../authStateType'
import {
  getAuthState,
  getClientAuthState,
  getCurrentUserState,
  getOAuthRequestHandler,
  getRefreshInFlightState,
  getSignInIdState,
  getTokenState,
} from '../authStore'
import {logout} from '../logout'
import {subscribeToStateAndFetchCurrentUser} from '../subscribeToStateAndFetchCurrentUser'
import {
  getOAuthTokensState,
  handleOAuthCallback,
  OAUTH_RETURN_TO_KEY,
  OAUTH_VERIFIER_KEY,
  refreshOAuthTokens,
  revokeOAuthTokens,
  startOAuthAuthorization,
} from './oauthActions'
import {OAUTH_STATE_KEY, OAUTH_TOKENS_KEY} from './oauthAuth'
import {deserializeTokens, serializeTokens} from './oauthClient'
import {OAuthError} from './oauthError'
import {readKeptOAuthEvents} from './oauthTelemetry'
import {type OAuthTokens} from './types'

const readStored = (storage: Storage) => deserializeTokens(storage.getItem(OAUTH_TOKENS_KEY))
const authErrorOf = (instance: SanityInstance) => {
  const authState = getAuthState(instance).getCurrent()
  return authState.type === AuthStateType.ERROR ? authState.error : undefined
}

vi.mock('../subscribeToStateAndFetchCurrentUser')
// Telemetry runs on localhost, which these tests stand in for
vi.mock('../../telemetry/environment', () => ({getTelemetryEnvironment: () => 'development'}))
vi.mock('../../telemetry/telemetryManager')
vi.mock('../../utils/logger', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../utils/logger')>()
  return {
    ...original,
    createLogger: vi.fn(() => ({
      info: vi.fn(),
      debug: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      trace: vi.fn(),
    })),
  }
})

const oauthConfig = {
  clientId: 'client-abc',
  redirectUri: 'https://app.example.com/callback',
  organizationId: 'org123',
}

const oauthConfigNoOrg = {
  clientId: 'client-abc',
  redirectUri: 'https://app.example.com/callback',
}

const seededTokens: OAuthTokens = {
  accessToken: 'stored-access',
  tokenType: 'bearer',
  expiresIn: 3600,
  expiresAt: new Date('2030-01-01T00:00:00.000Z'),
  refreshToken: 'stored-refresh',
}

const tokenResponse = {
  access_token: 'new-access',
  token_type: 'bearer',
  expires_in: 3600,
  refresh_token: 'new-refresh',
}

function createMemoryStorage(seed?: Record<string, string>): Storage {
  const map = new Map<string, string>(Object.entries(seed ?? {}))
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

function deferred<T>(): {
  promise: Promise<T>
  resolve: (v: T) => void
  reject: (e: unknown) => void
} {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return {promise, resolve, reject}
}

let instance: SanityInstance | undefined

interface SetupOptions {
  request?: ReturnType<typeof vi.fn>
  storageSeed?: Record<string, string>
  /** Storage another instance used, as a second tab on the same origin would share it. */
  storageArea?: Storage
  sessionSeed?: Record<string, string>
  initialLocationHref?: string
  withOAuthConfig?: boolean
  oauthConfig?: {clientId: string; redirectUri: string; organizationId?: string}
  apiHost?: string
  requestTagPrefix?: string
}

function setup(options: SetupOptions = {}) {
  const request = options.request ?? vi.fn().mockResolvedValue(tokenResponse)
  const clientFactory = vi.fn((_config: ClientConfig) => ({request}) as unknown as SanityClient)
  const storageArea = options.storageArea ?? createMemoryStorage(options.storageSeed)
  const session = createMemoryStorage(options.sessionSeed)
  vi.stubGlobal('sessionStorage', session)

  instance = createSanityInstance({
    projectId: 'p',
    dataset: 'd',
    ...(options.requestTagPrefix && {requestTagPrefix: options.requestTagPrefix}),
    auth: {
      clientFactory,
      storageArea,
      initialLocationHref: options.initialLocationHref ?? 'https://app.example.com/',
      ...(options.apiHost && {apiHost: options.apiHost}),
      ...(options.withOAuthConfig === false ? {} : {oauth: options.oauthConfig ?? oauthConfig}),
    },
  })

  return {request, clientFactory, storageArea, session}
}

function parseBody(body: unknown): URLSearchParams {
  return new URLSearchParams(body as string)
}

const signedInUser = {id: 'user-1'} as CurrentUser

// Stands in for the `/users/me` fetch: a signed-in state without a user gets one, a moment later
function fakeCurrentUserFetch() {
  vi.mocked(subscribeToStateAndFetchCurrentUser).mockImplementation(({state}) =>
    state.observable.subscribe(({authState}) => {
      if (authState.type !== AuthStateType.LOGGED_IN || authState.currentUser) return
      void Promise.resolve().then(() =>
        state.set('fetchedCurrentUser', {authState: {...authState, currentUser: signedInUser}}),
      )
    }),
  )
}

// The current user each time it changes, once the first user is known
async function recordCurrentUsers(): Promise<unknown[]> {
  const users: unknown[] = []
  const subscription = getCurrentUserState(instance!).observable.subscribe((current) =>
    users.push(current),
  )
  onTestFinished(() => subscription.unsubscribe())
  await vi.waitFor(() => expect(users.at(-1)).toBe(signedInUser))
  users.length = 0
  return users
}

beforeEach(() => {
  vi.mocked(subscribeToStateAndFetchCurrentUser).mockReturnValue(NEVER.subscribe())
})

afterEach(() => {
  instance?.dispose()
  instance = undefined
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('startOAuthAuthorization', () => {
  it('persists verifier/state and navigates to the authorize URL', async () => {
    const assign = vi.fn()
    vi.stubGlobal('window', {location: {assign}})
    const {session} = setup({initialLocationHref: 'https://app.example.com/'})

    await startOAuthAuthorization(instance!)

    expect(session.getItem(OAUTH_VERIFIER_KEY)).toBeTruthy()
    expect(session.getItem(OAUTH_STATE_KEY)).toBeTruthy()

    expect(assign).toHaveBeenCalledTimes(1)
    const url = new URL(assign.mock.calls[0][0])
    expect(url.pathname).toBe('/v1/auth/oauth/authorize')
    expect(url.searchParams.get('response_type')).toBe('code')
    expect(url.searchParams.get('client_id')).toBe('client-abc')
    expect(url.searchParams.get('redirect_uri')).toBe(oauthConfig.redirectUri)
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('code_challenge')).toBeTruthy()
    expect(url.searchParams.get('state')).toBe(session.getItem(OAUTH_STATE_KEY))
    expect(url.searchParams.getAll('resource')).toEqual(['urn:io.sanity:organization:org123'])
  })

  it('leaves straight away when no sign-out is still revoking its tokens', async () => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']})
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const assign = vi.fn()
    vi.stubGlobal('window', {location: {assign}})
    setup()

    await startOAuthAuthorization(instance!)

    expect(assign).toHaveBeenCalledTimes(1)
  })

  it('stashes the current location to return to, keeping app params intact', async () => {
    const href = 'https://app.example.com/documents/abc?state=draft&code=x#h'
    vi.stubGlobal('window', {location: {assign: vi.fn(), href}})
    vi.stubGlobal('location', {href})
    const {session} = setup()

    await startOAuthAuthorization(instance!)

    expect(session.getItem(OAUTH_RETURN_TO_KEY)).toBe(href)
  })

  it('strips stale OAuth params from the stashed location when already on the callback route', async () => {
    const href = 'https://app.example.com/callback?x=1&code=old&state=old'
    vi.stubGlobal('window', {location: {assign: vi.fn(), href}})
    vi.stubGlobal('location', {href})
    const {session} = setup()

    await startOAuthAuthorization(instance!)

    expect(session.getItem(OAUTH_RETURN_TO_KEY)).toBe('https://app.example.com/callback?x=1')
  })

  it('omits the resource param when no organizationId is configured', async () => {
    const assign = vi.fn()
    vi.stubGlobal('window', {location: {assign}})
    setup({initialLocationHref: 'https://app.example.com/', oauthConfig: oauthConfigNoOrg})

    await startOAuthAuthorization(instance!)

    const url = new URL(assign.mock.calls[0][0])
    expect(url.searchParams.has('resource')).toBe(false)
  })

  it('throws when OAuth is not configured', async () => {
    setup({withOAuthConfig: false})
    await expect(startOAuthAuthorization(instance!)).rejects.toThrow(/OAuth is not configured/)
  })

  describe('asking for the login form', () => {
    const signedIn = {storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)}}
    const callbackWith = (params: string) =>
      `https://app.example.com/callback?${params}&state=state-xyz`
    const pendingSignIn = {[OAUTH_STATE_KEY]: 'state-xyz', [OAUTH_VERIFIER_KEY]: 'verifier-1'}

    async function nextSignInPrompt(): Promise<string | null> {
      const assign = vi.fn()
      vi.stubGlobal('window', {location: {assign}})
      await startOAuthAuthorization(instance!)
      return new URL(assign.mock.calls[0][0]).searchParams.get('prompt')
    }

    async function endSessionOnItsOwn(request: ReturnType<typeof vi.fn>) {
      request.mockRejectedValueOnce(
        new ClientError({statusCode: 400, headers: {}, body: {error: 'invalid_grant'}}),
      )
      await refreshOAuthTokens(instance!).catch(() => {})
      expect(getAuthState(instance!).getCurrent().type).toBe(AuthStateType.LOGGED_OUT)
    }

    it('asks for it on the first sign-in after the user signs out', async () => {
      setup(signedIn)

      await logout(instance!)

      expect(await nextSignInPrompt()).toBe('login')
    })

    it.each(['invalid_target', 'access_denied'])(
      'asks for it on the next sign-in after the server refuses the account with %s',
      async (refusal) => {
        const href = callbackWith(`error=${refusal}`)
        setup({sessionSeed: pendingSignIn, initialLocationHref: href})

        await handleOAuthCallback(instance!, href)

        expect(await nextSignInPrompt()).toBe('login')
      },
    )

    it("doesn't ask for it on a first sign-in", async () => {
      setup()

      expect(await nextSignInPrompt()).toBeNull()
    })

    it.each(['invalid_request', 'server_error'])(
      "doesn't ask for it after the server refuses the sign-in with %s, which another account can't fix",
      async (refusal) => {
        const href = callbackWith(`error=${refusal}`)
        setup({sessionSeed: pendingSignIn, initialLocationHref: href})

        await handleOAuthCallback(instance!, href)

        expect(await nextSignInPrompt()).toBeNull()
      },
    )

    it('asks for it in another tab after the user signs out in this one', async () => {
      const {storageArea} = setup(signedIn)
      await logout(instance!)
      instance!.dispose()

      setup({storageArea})

      expect(await nextSignInPrompt()).toBe('login')
    })

    it('keeps asking for it until a sign-in completes, since the user may abandon one', async () => {
      setup(signedIn)
      await logout(instance!)

      expect(await nextSignInPrompt()).toBe('login')
      expect(await nextSignInPrompt()).toBe('login')
    })

    it('asks for it after the user signs out by revoking the tokens', async () => {
      setup(signedIn)

      await revokeOAuthTokens(instance!)

      expect(await nextSignInPrompt()).toBe('login')
    })

    it.each(['session-expired', 'retry'] as const)(
      "doesn't ask for it when the user is signed out with the reason %s",
      async (reason) => {
        setup(signedIn)

        await logout(instance!, {reason})

        expect(await nextSignInPrompt()).toBeNull()
      },
    )

    it.each([
      {callback: "another sign-in's", query: 'state=state-other', pending: pendingSignIn},
      {callback: 'a stateless', query: '', pending: undefined},
    ])(
      "doesn't ask for it after $callback callback URL says the account was refused",
      async ({query, pending}) => {
        const href = `https://app.example.com/callback?error=access_denied&${query}`
        setup({sessionSeed: pending, initialLocationHref: href})

        await handleOAuthCallback(instance!, href)

        expect(await nextSignInPrompt()).toBeNull()
      },
    )

    it("doesn't ask for it after a refusal arrives while the user is still signed in", async () => {
      const href = callbackWith('error=access_denied')
      setup({...signedIn, sessionSeed: pendingSignIn, initialLocationHref: href})

      await handleOAuthCallback(instance!, href)

      expect(await nextSignInPrompt()).toBeNull()
    })

    it('keeps asking for it after a sign-out when the next sign-in ends in a server error', async () => {
      setup({...signedIn, sessionSeed: pendingSignIn})
      await logout(instance!)

      await handleOAuthCallback(instance!, callbackWith('error=server_error'))

      expect(await nextSignInPrompt()).toBe('login')
    })

    it('keeps asking for it after a sign-out when the next code exchange fails', async () => {
      const {request} = setup({...signedIn, sessionSeed: pendingSignIn})
      await logout(instance!)
      request.mockRejectedValueOnce(
        new ClientError({statusCode: 400, headers: {}, body: {error: 'invalid_grant'}}),
      )

      await handleOAuthCallback(instance!, callbackWith('code=auth-code'))

      expect(await nextSignInPrompt()).toBe('login')
    })

    // Like a full localStorage: the flag can't be written, but reads and removals still work
    function storageRefusingWrites(seed?: Record<string, string>): Storage {
      const storage = createMemoryStorage(seed)
      storage.setItem = () => {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
      }
      return storage
    }

    it('still signs the user out when storage refuses the login-form flag', async () => {
      const storageArea = storageRefusingWrites({[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)})
      setup({storageArea})

      await logout(instance!)

      expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_OUT})
      expect(readStored(storageArea)).toBeNull()
    })

    it('still shows the refusal when storage refuses the login-form flag', async () => {
      const href = callbackWith('error=access_denied')
      setup({
        storageArea: storageRefusingWrites(),
        sessionSeed: pendingSignIn,
        initialLocationHref: href,
      })

      await handleOAuthCallback(instance!, href)

      expect(getAuthState(instance!).getCurrent().type).toBe(AuthStateType.ERROR)
    })

    it("doesn't ask for it when the session ends without the user signing out", async () => {
      const {request} = setup(signedIn)

      await endSessionOnItsOwn(request)

      expect(await nextSignInPrompt()).toBeNull()
    })

    it('stops asking for it once a sign-in completes', async () => {
      const {request} = setup({...signedIn, sessionSeed: pendingSignIn})
      await logout(instance!)
      await handleOAuthCallback(instance!, callbackWith('code=auth-code'))
      expect(getAuthState(instance!).getCurrent().type).toBe(AuthStateType.LOGGED_IN)

      await endSessionOnItsOwn(request)

      expect(await nextSignInPrompt()).toBeNull()
    })
  })

  describe('right after a sign-out, whose revoke requests leaving the page would cancel', () => {
    async function signOut(revokeResponse: Promise<void>) {
      vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']})
      onTestFinished(() => {
        vi.useRealTimers()
      })
      const assign = vi.fn()
      vi.stubGlobal('window', {location: {assign}})
      const {session} = setup({
        request: vi.fn().mockReturnValue(revokeResponse),
        storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
      })
      await logout(instance!)
      return {assign, session}
    }

    it('waits for them to answer before leaving', async () => {
      const revokeResponse = deferred<void>()
      const {assign, session} = await signOut(revokeResponse.promise)

      const authorizing = startOAuthAuthorization(instance!)
      // Stored once the code challenge is ready, just before the page would leave
      await vi.waitFor(() => expect(session.getItem(OAUTH_STATE_KEY)).toBeTruthy())
      await vi.advanceTimersByTimeAsync(1_500)
      expect(assign).not.toHaveBeenCalled()

      revokeResponse.resolve()
      await authorizing
      expect(assign).toHaveBeenCalledTimes(1)
    })

    it('leaves after 2 seconds when they have not answered', async () => {
      const {assign, session} = await signOut(new Promise<never>(() => {}))

      const authorizing = startOAuthAuthorization(instance!)
      await vi.waitFor(() => expect(session.getItem(OAUTH_STATE_KEY)).toBeTruthy())
      await vi.advanceTimersByTimeAsync(2_000)
      await authorizing

      expect(assign).toHaveBeenCalledTimes(1)
    })

    it('leaves only for the latest sign-in when one is started twice', async () => {
      const {assign, session} = await signOut(new Promise<never>(() => {}))

      const first = startOAuthAuthorization(instance!)
      await vi.waitFor(() => expect(session.getItem(OAUTH_STATE_KEY)).toBeTruthy())
      const firstState = session.getItem(OAUTH_STATE_KEY)
      const second = startOAuthAuthorization(instance!)
      await vi.waitFor(() => expect(session.getItem(OAUTH_STATE_KEY)).not.toBe(firstState))
      await vi.advanceTimersByTimeAsync(2_000)
      await Promise.all([first, second])

      // An earlier sign-in's `state` would no longer match the one stored for the callback
      expect(assign).toHaveBeenCalledTimes(1)
      expect(new URL(assign.mock.calls[0][0]).searchParams.get('state')).toBe(
        session.getItem(OAUTH_STATE_KEY),
      )
    })
  })
})

describe('handleOAuthCallback', () => {
  const callbackHref = 'https://app.example.com/callback?code=auth-code&state=state-xyz'

  it('exchanges the code, persists tokens, clears artifacts and logs in', async () => {
    const {request, storageArea, session, clientFactory} = setup({
      apiHost: 'https://api.sanity.work',
      sessionSeed: {[OAUTH_STATE_KEY]: 'state-xyz', [OAUTH_VERIFIER_KEY]: 'verifier-1'},
    })

    const result = await handleOAuthCallback(instance!, callbackHref)

    expect(result).toBe('https://app.example.com/callback')
    expect(clientFactory).toHaveBeenCalledWith(
      expect.objectContaining({apiHost: 'https://api.sanity.work'}),
    )
    expect(request).toHaveBeenCalledTimes(1)
    const call = request.mock.calls[0][0]
    expect(call).toMatchObject({
      method: 'POST',
      url: '/auth/oauth/token',
      headers: {'content-type': 'application/x-www-form-urlencoded'},
      tag: 'oauth.token',
    })
    const body = parseBody(call.body)
    expect(body.get('grant_type')).toBe('authorization_code')
    expect(body.get('code')).toBe('auth-code')
    expect(body.get('code_verifier')).toBe('verifier-1')
    expect(body.get('redirect_uri')).toBe(oauthConfig.redirectUri)
    expect(body.get('client_id')).toBe('client-abc')
    expect(body.get('resource')).toBe('urn:io.sanity:organization:org123')

    // Other tabs tell this session from a later sign-in by when it started
    expect(readStored(storageArea)).toMatchObject({
      accessToken: 'new-access',
      signedInAt: expect.any(Number),
    })
    expect(session.getItem(OAUTH_VERIFIER_KEY)).toBeNull()
    expect(session.getItem(OAUTH_STATE_KEY)).toBeNull()

    expect(getAuthState(instance!).getCurrent()).toMatchObject({
      type: AuthStateType.LOGGED_IN,
      token: 'new-access',
    })
  })

  it('returns the stashed same-origin location after a successful exchange', async () => {
    const returnTo = 'https://app.example.com/documents/abc?x=1'
    const {session} = setup({
      sessionSeed: {
        [OAUTH_STATE_KEY]: 'state-xyz',
        [OAUTH_VERIFIER_KEY]: 'verifier-1',
        [OAUTH_RETURN_TO_KEY]: returnTo,
      },
    })

    expect(await handleOAuthCallback(instance!, callbackHref)).toBe(returnTo)
    expect(session.getItem(OAUTH_RETURN_TO_KEY)).toBeNull()
  })

  it('ignores a stashed location on a different origin', async () => {
    setup({
      sessionSeed: {
        [OAUTH_STATE_KEY]: 'state-xyz',
        [OAUTH_VERIFIER_KEY]: 'verifier-1',
        [OAUTH_RETURN_TO_KEY]: 'https://evil.example.com/',
      },
    })

    expect(await handleOAuthCallback(instance!, callbackHref)).toBe(
      'https://app.example.com/callback',
    )
  })

  it('ignores a stashed location that is not a URL', async () => {
    setup({
      sessionSeed: {
        [OAUTH_STATE_KEY]: 'state-xyz',
        [OAUTH_VERIFIER_KEY]: 'verifier-1',
        [OAUTH_RETURN_TO_KEY]: 'not a url',
      },
    })

    expect(await handleOAuthCallback(instance!, callbackHref)).toBe(
      'https://app.example.com/callback',
    )
  })

  it('does not restore the stashed location on a state mismatch', async () => {
    const {session} = setup({
      sessionSeed: {
        [OAUTH_STATE_KEY]: 'different',
        [OAUTH_VERIFIER_KEY]: 'verifier-1',
        [OAUTH_RETURN_TO_KEY]: 'https://app.example.com/deep',
      },
    })

    expect(await handleOAuthCallback(instance!, callbackHref)).toBe(
      'https://app.example.com/callback',
    )
    expect(session.getItem(OAUTH_RETURN_TO_KEY)).toBeNull()
  })

  it('does not restore the stashed location on an ?error= callback', async () => {
    const {session} = setup({sessionSeed: {[OAUTH_RETURN_TO_KEY]: 'https://app.example.com/deep'}})

    const result = await handleOAuthCallback(
      instance!,
      'https://app.example.com/callback?error=access_denied',
    )

    expect(result).toBe('https://app.example.com/callback')
    expect(session.getItem(OAUTH_RETURN_TO_KEY)).toBeNull()
  })

  it('does not perform a second exchange on a duplicate concurrent invocation', async () => {
    const pending = deferred<typeof tokenResponse>()
    const request = vi.fn().mockReturnValue(pending.promise)
    setup({
      request,
      sessionSeed: {[OAUTH_STATE_KEY]: 'state-xyz', [OAUTH_VERIFIER_KEY]: 'verifier-1'},
    })

    const first = handleOAuthCallback(instance!, callbackHref)
    const second = await handleOAuthCallback(instance!, callbackHref)

    expect(second).toBe(false)
    expect(request).toHaveBeenCalledTimes(1)

    pending.resolve(tokenResponse)
    expect(await first).toBe('https://app.example.com/callback')
  })

  it('does not clobber LOGGED_IN when called again with a stale callback URL', async () => {
    const {request} = setup({
      sessionSeed: {[OAUTH_STATE_KEY]: 'state-xyz', [OAUTH_VERIFIER_KEY]: 'verifier-1'},
    })

    expect(await handleOAuthCallback(instance!, callbackHref)).toBe(
      'https://app.example.com/callback',
    )
    // Artifacts are now cleared; a repeat with the same URL fails state validation.
    // Seed fresh artifacts as if a re-authorization started in this tab: the
    // ignored stale callback must not wipe them.
    sessionStorage.setItem(OAUTH_STATE_KEY, 'state-next')
    sessionStorage.setItem(OAUTH_VERIFIER_KEY, 'verifier-next')
    const result = await handleOAuthCallback(instance!, callbackHref)

    expect(result).toBe('https://app.example.com/callback')
    expect(request).toHaveBeenCalledTimes(1)
    expect(getAuthState(instance!).getCurrent()).toMatchObject({
      type: AuthStateType.LOGGED_IN,
      token: 'new-access',
    })
    expect(sessionStorage.getItem(OAUTH_STATE_KEY)).toBe('state-next')
    expect(sessionStorage.getItem(OAUTH_VERIFIER_KEY)).toBe('verifier-next')
  })

  it('finishes a new sign-in on the callback even when the browser still stores an older session', async () => {
    // The older session may be one Sanity has since rejected, signed out in memory only
    const {storageArea} = setup({
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
      sessionSeed: {[OAUTH_STATE_KEY]: 'state-xyz', [OAUTH_VERIFIER_KEY]: 'verifier-1'},
      initialLocationHref: callbackHref,
    })

    // Only LOGGING_IN mounts the callback screen that exchanges the code
    expect(getAuthState(instance!).getCurrent()).toEqual({
      type: AuthStateType.LOGGING_IN,
      isExchangingToken: false,
    })
    await handleOAuthCallback(instance!, callbackHref)
    expect(getAuthState(instance!).getCurrent()).toMatchObject({
      type: AuthStateType.LOGGED_IN,
      token: 'new-access',
    })
    expect(readStored(storageArea)).toMatchObject({accessToken: 'new-access'})
  })

  it('surfaces an ?error= callback as ERROR without exchanging', async () => {
    const {request} = setup()

    const result = await handleOAuthCallback(
      instance!,
      'https://app.example.com/callback?error=access_denied&error_description=denied',
    )

    expect(result).toBe('https://app.example.com/callback')
    expect(request).not.toHaveBeenCalled()
    expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.ERROR})
  })

  it("keeps the authorization server's error code and description on the error", async () => {
    setup()

    await handleOAuthCallback(
      instance!,
      'https://app.example.com/callback?error=invalid_target&error_description=The+requested+sanity+resource+is+invalid',
    )

    const error = authErrorOf(instance!)
    expect(error).toBeInstanceOf(OAuthError)
    expect(error).toMatchObject({
      code: 'invalid_target',
      description: 'The requested sanity resource is invalid',
      message: 'invalid_target: The requested sanity resource is invalid',
    })
  })

  it('ignores an ?error= callback when a session is already established', async () => {
    setup({
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
      sessionSeed: {[OAUTH_STATE_KEY]: 'state-next', [OAUTH_VERIFIER_KEY]: 'verifier-next'},
    })

    const result = await handleOAuthCallback(
      instance!,
      'https://app.example.com/callback?error=access_denied',
    )

    expect(result).toBe('https://app.example.com/callback')
    expect(getAuthState(instance!).getCurrent()).toMatchObject({
      type: AuthStateType.LOGGED_IN,
      token: seededTokens.accessToken,
    })
    expect(sessionStorage.getItem(OAUTH_STATE_KEY)).toBe('state-next')
  })

  it.each([
    ['without a description', 'https://app.example.com/callback?error=access_denied'],
    [
      'with an empty description',
      'https://app.example.com/callback?error=access_denied&error_description=',
    ],
  ])('surfaces an ?error= callback %s as just its code', async (_, href) => {
    setup()

    await handleOAuthCallback(instance!, href)

    const error = authErrorOf(instance!)
    expect(error).toBeInstanceOf(OAuthError)
    expect(error).toMatchObject({
      code: 'access_denied',
      description: undefined,
      message: 'access_denied',
    })
  })

  it('rejects a state mismatch as ERROR without exchanging', async () => {
    const {request} = setup({
      sessionSeed: {[OAUTH_STATE_KEY]: 'different', [OAUTH_VERIFIER_KEY]: 'verifier-1'},
    })

    const result = await handleOAuthCallback(instance!, callbackHref)

    expect(result).toBe('https://app.example.com/callback')
    expect(request).not.toHaveBeenCalled()
    expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.ERROR})
    // A failure in this tab, not a refusal from the server
    expect(authErrorOf(instance!)).toBeInstanceOf(AuthError)
    expect(authErrorOf(instance!)).not.toBeInstanceOf(OAuthError)
  })

  it('errors when the code verifier is missing', async () => {
    const {request} = setup({sessionSeed: {[OAUTH_STATE_KEY]: 'state-xyz'}})

    const result = await handleOAuthCallback(instance!, callbackHref)

    expect(result).toBe('https://app.example.com/callback')
    expect(request).not.toHaveBeenCalled()
    expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.ERROR})
  })

  it('returns false when there is no code in the URL', async () => {
    const {request} = setup()
    const result = await handleOAuthCallback(instance!, 'https://app.example.com/callback')
    expect(result).toBe(false)
    expect(request).not.toHaveBeenCalled()
  })

  it('omits the resource param when no organizationId is configured', async () => {
    const {request} = setup({
      oauthConfig: oauthConfigNoOrg,
      sessionSeed: {[OAUTH_STATE_KEY]: 'state-xyz', [OAUTH_VERIFIER_KEY]: 'verifier-1'},
    })

    await handleOAuthCallback(instance!, callbackHref)

    const body = parseBody(request.mock.calls[0][0].body)
    expect(body.has('resource')).toBe(false)
  })

  it('sets ERROR with an AuthError when the token exchange fails', async () => {
    const exchangeError = new Error('boom')
    const request = vi.fn().mockRejectedValue(exchangeError)
    const {session} = setup({
      request,
      sessionSeed: {[OAUTH_STATE_KEY]: 'state-xyz', [OAUTH_VERIFIER_KEY]: 'verifier-1'},
    })

    const result = await handleOAuthCallback(instance!, callbackHref)

    expect(result).toBe('https://app.example.com/callback')
    expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.ERROR})
    expect(session.getItem(OAUTH_VERIFIER_KEY)).toBeNull()
    expect(authErrorOf(instance!)).toBeInstanceOf(AuthError)
    expect(authErrorOf(instance!)).toMatchObject({message: 'boom', cause: exchangeError})
  })
})

describe('refreshOAuthTokens', () => {
  it('refreshes tokens and persists them', async () => {
    const {request, storageArea} = setup({
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
    })

    const result = await refreshOAuthTokens(instance!)

    expect(request).toHaveBeenCalledTimes(1)
    const body = parseBody(request.mock.calls[0][0].body)
    expect(body.get('grant_type')).toBe('refresh_token')
    expect(body.get('refresh_token')).toBe('stored-refresh')
    expect(body.get('client_id')).toBe('client-abc')
    expect(body.get('resource')).toBe('urn:io.sanity:organization:org123')

    expect(result).toMatchObject({accessToken: 'new-access'})
    expect(result).not.toHaveProperty('refreshToken')
    // Storage retains the refresh token so core can refresh again later.
    expect(readStored(storageArea)).toMatchObject({
      accessToken: 'new-access',
      refreshToken: 'new-refresh',
    })
  })

  it('rejects rather than throws when OAuth is not configured', async () => {
    instance = createSanityInstance({projectId: 'p', dataset: 'd'})

    let refresh: Promise<unknown> | undefined
    expect(() => {
      refresh = refreshOAuthTokens(instance!)
    }).not.toThrow()
    await expect(refresh).rejects.toThrow(/OAuth is not configured/)
  })

  it('omits the resource param when no organizationId is configured', async () => {
    const {request} = setup({
      oauthConfig: oauthConfigNoOrg,
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
    })

    await refreshOAuthTokens(instance!)

    const body = parseBody(request.mock.calls[0][0].body)
    expect(body.has('resource')).toBe(false)
  })

  it('appends configured requestTagPrefix before auth on OAuth requests', async () => {
    const {clientFactory} = setup({
      requestTagPrefix: 'workbench',
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
    })

    await refreshOAuthTokens(instance!)

    expect(clientFactory).toHaveBeenCalledWith(
      expect.objectContaining({
        requestTagPrefix: 'sanity.sdk.workbench.auth',
      }),
    )
  })

  it('shares a single in-flight request across concurrent callers', async () => {
    const pending = deferred<typeof tokenResponse>()
    const request = vi.fn().mockReturnValue(pending.promise)
    setup({
      request,
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
    })

    const a = refreshOAuthTokens(instance!)
    const b = refreshOAuthTokens(instance!)

    pending.resolve(tokenResponse)
    const [ra, rb] = await Promise.all([a, b])

    expect(request).toHaveBeenCalledTimes(1)
    expect(ra).toBe(rb)
    expect(ra).toMatchObject({accessToken: 'new-access'})
  })

  it('keeps the previous refresh token when the endpoint omits one', async () => {
    const request = vi.fn().mockResolvedValue({
      access_token: 'new-access',
      token_type: 'bearer',
      expires_in: 3600,
    })
    const {storageArea} = setup({
      request,
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
    })

    await refreshOAuthTokens(instance!)

    expect(readStored(storageArea)).toMatchObject({refreshToken: 'stored-refresh'})
  })

  describe('when the token endpoint gives the refresh token a timeout (`refresh_token_timeout`)', () => {
    const NOW = new Date('2029-12-31T23:00:00.000Z').getTime()
    const withTimeout = {...tokenResponse, refresh_token_timeout: 600}

    beforeEach(() => {
      vi.useFakeTimers({toFake: ['Date']})
      vi.setSystemTime(NOW)
    })
    afterEach(() => vi.useRealTimers())

    it('signs out without a request once the refresh token has timed out', async () => {
      const request = vi.fn().mockResolvedValue(withTimeout)
      const {storageArea} = setup({
        request,
        storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
      })
      await refreshOAuthTokens(instance!)

      vi.setSystemTime(NOW + 600_000)
      const result = await refreshOAuthTokens(instance!)

      expect(result).toBeNull()
      expect(request).toHaveBeenCalledTimes(1)
      expect(readStored(storageArea)).toBeNull()
      expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_OUT})
    })

    it('remembers the timeout after a reload', async () => {
      const {storageArea} = setup({
        request: vi.fn().mockResolvedValue(withTimeout),
        storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
      })
      await refreshOAuthTokens(instance!)
      instance!.dispose()

      const {request} = setup({
        storageSeed: {[OAUTH_TOKENS_KEY]: storageArea.getItem(OAUTH_TOKENS_KEY)!},
      })
      vi.setSystemTime(NOW + 600_000)

      expect(await refreshOAuthTokens(instance!)).toBeNull()
      expect(request).not.toHaveBeenCalled()
    })

    it('keeps the timeout when a refresh keeps the refresh token', async () => {
      // A third request gets an answer too, so sending one fails the count instead of crashing
      const request = vi
        .fn()
        .mockResolvedValue(tokenResponse)
        .mockResolvedValueOnce(withTimeout)
        .mockResolvedValueOnce({
          access_token: 'newer-access',
          token_type: 'bearer',
          expires_in: 3600,
        })
      setup({request, storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)}})
      await refreshOAuthTokens(instance!)
      vi.setSystemTime(NOW + 300_000)
      await refreshOAuthTokens(instance!)

      vi.setSystemTime(NOW + 600_000)

      expect(await refreshOAuthTokens(instance!)).toBeNull()
      expect(request).toHaveBeenCalledTimes(2)
    })

    it('keeps renewing a new refresh token that came without a timeout', async () => {
      const request = vi
        .fn()
        .mockResolvedValueOnce(withTimeout)
        .mockResolvedValueOnce({...tokenResponse, refresh_token: 'rotated-refresh'})
        .mockResolvedValueOnce(tokenResponse)
      setup({request, storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)}})
      await refreshOAuthTokens(instance!)
      vi.setSystemTime(NOW + 300_000)
      await refreshOAuthTokens(instance!)

      vi.setSystemTime(NOW + 600_000)
      await refreshOAuthTokens(instance!)

      expect(request).toHaveBeenCalledTimes(3)
      expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_IN})
    })
  })

  it('keeps the reason a session ended when a refresh comes after it', async () => {
    setup({storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)}})
    await logout(instance!)

    await refreshOAuthTokens(instance!)

    expect(getAuthState(instance!).getCurrent()).toMatchObject({
      type: AuthStateType.LOGGED_OUT,
      reason: 'user-signed-out',
    })
  })

  it('keeps the reason a refresh ended the session when the user signs out after it', async () => {
    setup({
      storageSeed: {
        [OAUTH_TOKENS_KEY]: serializeTokens({...seededTokens, refreshToken: undefined}),
      },
    })
    await refreshOAuthTokens(instance!)

    await logout(instance!)

    expect(getAuthState(instance!).getCurrent()).toMatchObject({
      type: AuthStateType.LOGGED_OUT,
      reason: 'refresh-refused',
    })
  })

  it('logs out when there is no refresh token', async () => {
    const noRefresh = {...seededTokens, refreshToken: undefined}
    const {request, storageArea} = setup({
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(noRefresh)},
    })

    const result = await refreshOAuthTokens(instance!)

    expect(result).toBeNull()
    expect(request).not.toHaveBeenCalled()
    expect(readStored(storageArea)).toBeNull()
    expect(getAuthState(instance!).getCurrent()).toMatchObject({
      type: AuthStateType.LOGGED_OUT,
      reason: 'refresh-refused',
    })
  })

  // Today the token endpoint sends its generic error shape, with the code only at the start of `message`
  it.each([
    [
      'a refused refresh token in the RFC 6749 body',
      400,
      {error: 'invalid_grant'},
      'refresh-refused',
    ],
    // RFC 6749 lets a token endpoint answer invalid_client with a 401
    ['a deleted client in the RFC 6749 body', 401, {error: 'invalid_client'}, 'client-invalid'],
    [
      'a client that may no longer renew in the RFC 6749 body',
      400,
      {error: 'unauthorized_client'},
      'client-unauthorized',
    ],
    [
      'a refused refresh token (invalid_grant)',
      400,
      {statusCode: 400, error: 'Bad Request', message: 'Invalid grant: refresh token is invalid'},
      'refresh-refused',
    ],
    [
      // deleting a client destroys its sessions and refresh tokens
      'a deleted client (invalid_client)',
      400,
      {statusCode: 400, error: 'Bad Request', message: 'Invalid client: client is invalid'},
      'client-invalid',
    ],
    [
      // an admin removed the refresh_token grant to stop renewals
      'a client that may no longer renew (unauthorized_client)',
      400,
      {
        statusCode: 400,
        error: 'Bad Request',
        message: 'Unauthorized client: `grant_type` is invalid',
      },
      'client-unauthorized',
    ],
  ])(
    'clears tokens and logs out when the token endpoint answers with %s',
    async (_, statusCode, body, reason) => {
      const refused = new ClientError({statusCode, headers: {}, body})
      const request = vi.fn().mockRejectedValue(refused)
      const {storageArea} = setup({
        request,
        storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
      })

      await expect(refreshOAuthTokens(instance!)).rejects.toBe(refused)
      expect(readStored(storageArea)).toBeNull()
      expect(getAuthState(instance!).getCurrent()).toMatchObject({
        type: AuthStateType.LOGGED_OUT,
        reason,
      })
    },
  )

  // The 400s are what the token endpoint sends; a 403 or 404 can come from a proxy in front of it
  it.each([
    [
      'a missing parameter (invalid_request)',
      400,
      'Bad Request',
      'Missing parameter: `refresh_token`',
    ],
    [
      'a grant type it does not support (unsupported_grant_type)',
      400,
      'Bad Request',
      'Unsupported grant type: `grant_type` is invalid',
    ],
    ['a 403', 403, 'Forbidden', 'Forbidden'],
    ['a 404', 404, 'Not Found', 'Not Found'],
  ])(
    'keeps the session when the token endpoint answers with %s',
    async (_, statusCode, error, message) => {
      const body = {statusCode, error, message}
      const failure = new ClientError({statusCode, headers: {}, body})
      const request = vi.fn().mockRejectedValue(failure)
      const {storageArea} = setup({
        request,
        storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
      })

      await expect(refreshOAuthTokens(instance!)).rejects.toBe(failure)
      expect(readStored(storageArea)).toMatchObject({accessToken: 'stored-access'})
      expect(getAuthState(instance!).getCurrent()).toMatchObject({token: 'stored-access'})

      // the next renewal spends the same refresh token again
      await expect(refreshOAuthTokens(instance!)).rejects.toBe(failure)
      expect(request).toHaveBeenCalledTimes(2)
      expect(request.mock.calls[1]![0].body).toContain('refresh_token=stored-refresh')
    },
  )

  it('keeps the signed-in user through a refresh, so nothing waits for /users/me again', async () => {
    fakeCurrentUserFetch()
    setup({storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)}})
    const users = await recordCurrentUsers()

    await refreshOAuthTokens(instance!)

    expect(getAuthState(instance!).getCurrent()).toMatchObject({token: 'new-access'})
    expect(users).not.toContain(null)
  })

  it('reports a refresh in flight until the new token has landed', async () => {
    const pending = deferred<typeof tokenResponse>()
    onTestFinished(() => pending.resolve(tokenResponse))
    setup({
      request: vi.fn().mockReturnValue(pending.promise),
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
    })
    const seen: [boolean, string | null][] = []
    const subscription = getRefreshInFlightState(instance!).observable.subscribe((inFlight) =>
      seen.push([inFlight, getTokenState(instance!).getCurrent()]),
    )
    onTestFinished(() => subscription.unsubscribe())

    const refresh = refreshOAuthTokens(instance!)
    pending.resolve(tokenResponse)
    await refresh

    expect(seen).toEqual([
      [false, 'stored-access'],
      [true, 'stored-access'],
      [false, 'new-access'],
    ])
  })

  it('keeps the session on a transient refresh failure', async () => {
    const networkError = new Error('network down')
    const request = vi.fn().mockRejectedValue(networkError)
    const {storageArea} = setup({
      request,
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
    })

    await expect(refreshOAuthTokens(instance!)).rejects.toBe(networkError)
    // Tokens are preserved and the user stays logged in for a retry.
    expect(readStored(storageArea)).toMatchObject({accessToken: 'stored-access'})
    expect(getOAuthTokensState(instance!).getCurrent()).toMatchObject({
      accessToken: 'stored-access',
    })
  })

  it('keeps the session on a 429 rate-limit refresh failure', async () => {
    const rateLimited = new ClientError({
      statusCode: 429,
      headers: {},
      body: {error: 'rate_limited'},
    })
    const request = vi.fn().mockRejectedValue(rateLimited)
    const {storageArea} = setup({
      request,
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
    })

    await expect(refreshOAuthTokens(instance!)).rejects.toBe(rateLimited)
    expect(readStored(storageArea)).toMatchObject({accessToken: 'stored-access'})
  })

  async function startPendingRefresh(revokeResponse: Promise<void> = Promise.resolve()) {
    const pending = deferred<typeof tokenResponse>()
    onTestFinished(() => pending.resolve(tokenResponse))
    const request = vi.fn((req: {url: string; body: unknown}) =>
      req.url === '/auth/oauth/token' ? pending.promise : revokeResponse,
    )
    const {storageArea} = setup({
      request,
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
    })
    const refresh = refreshOAuthTokens(instance!)
    // the request goes out once the Web Lock is granted
    await vi.waitFor(() => expect(request).toHaveBeenCalled())
    const respond = async () => {
      pending.resolve(tokenResponse)
      await refresh.catch(() => {})
    }
    return {respond, request, storageArea}
  }

  describe('when the token endpoint refuses a refresh after the session ended', () => {
    async function startRefusedRefresh() {
      const pending = deferred<typeof tokenResponse>()
      onTestFinished(() => pending.resolve(tokenResponse))
      const request = vi.fn((req: {url: string; body: unknown}) =>
        req.url === '/auth/oauth/token' ? pending.promise : Promise.resolve(),
      )
      const {storageArea} = setup({
        request,
        storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
      })
      const refresh = refreshOAuthTokens(instance!)
      await vi.waitFor(() => expect(request).toHaveBeenCalled())
      const refuse = async () => {
        pending.reject(
          new ClientError({statusCode: 400, headers: {}, body: {error: 'invalid_grant'}}),
        )
        await refresh.catch(() => {})
      }
      return {refuse, storageArea}
    }

    it('keeps the reason of a sign-out that revoked the refresh token first', async () => {
      const {refuse} = await startRefusedRefresh()

      await logout(instance!)
      await refuse()

      expect(getAuthState(instance!).getCurrent()).toMatchObject({
        type: AuthStateType.LOGGED_OUT,
        reason: 'user-signed-out',
      })
    })

    it('keeps the tokens of a sign-in another tab stored meanwhile', async () => {
      const {refuse, storageArea} = await startRefusedRefresh()
      const signedInElsewhere = {
        ...seededTokens,
        refreshToken: 'other-tab-refresh',
        signInId: 'other',
      }

      storageArea.setItem(OAUTH_TOKENS_KEY, serializeTokens(signedInElsewhere))
      await refuse()

      expect(readStored(storageArea)).toMatchObject({refreshToken: 'other-tab-refresh'})
    })
  })

  describe('when this tab clears the stored tokens, which fires no storage event', () => {
    it('logs them out once the response arrives', async () => {
      const {respond, storageArea} = await startPendingRefresh()

      storageArea.clear()
      await respond()

      expect(readStored(storageArea)).toBeNull()
      expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_OUT})
      expect(getOAuthTokensState(instance!).getCurrent()).toBeNull()
    })

    it('logs them out when the tokens were cleared before the refresh started', async () => {
      const {storageArea} = setup({
        storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
      })
      expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_IN})

      storageArea.clear()
      await refreshOAuthTokens(instance!)

      expect(readStored(storageArea)).toBeNull()
      expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_OUT})
    })
  })

  describe('when the user logs out while it is in flight', () => {
    it('keeps them logged out once the response arrives', async () => {
      const {respond, storageArea} = await startPendingRefresh()

      await logout(instance!)
      await respond()

      expect(readStored(storageArea)).toBeNull()
      expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_OUT})
    })

    it('revokes the refresh token the response issued', async () => {
      const {respond, request} = await startPendingRefresh()

      await logout(instance!)
      await respond()

      const revoked = request.mock.calls
        .filter(([req]) => req.url === '/auth/oauth/revoke')
        .map(([req]) => parseBody(req.body).get('token'))
      expect(revoked).toContain('new-refresh')
    })

    it('keeps them logged out when the response arrives before the logout has revoked their tokens', async () => {
      const revokeResponse = deferred<void>()
      onTestFinished(() => revokeResponse.resolve())
      const {respond, storageArea} = await startPendingRefresh(revokeResponse.promise)

      const loggingOut = logout(instance!)
      await respond()

      expect(readStored(storageArea)).toBeNull()
      expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_OUT})
      revokeResponse.resolve()
      await loggingOut
    })

    it('revokes the refresh token the response issued before the logout has revoked their tokens', async () => {
      const revokeResponse = deferred<void>()
      onTestFinished(() => revokeResponse.resolve())
      const {respond, request} = await startPendingRefresh(revokeResponse.promise)

      const loggingOut = logout(instance!)
      await respond()
      revokeResponse.resolve()
      await loggingOut

      const revoked = request.mock.calls
        .filter(([req]) => req.url === '/auth/oauth/revoke')
        .map(([req]) => parseBody(req.body).get('token'))
      expect(revoked).toContain('new-refresh')
    })

    it('keeps them logged out when the logout happened in another tab', async () => {
      vi.stubGlobal('window', new EventTarget())
      const {respond, storageArea} = await startPendingRefresh()

      // the other tab revokes and clears the shared key
      storageArea.removeItem(OAUTH_TOKENS_KEY)
      window.dispatchEvent(
        Object.assign(new Event('storage'), {storageArea, key: OAUTH_TOKENS_KEY}),
      )
      expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_OUT})
      await respond()

      expect(readStored(storageArea)).toBeNull()
      expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_OUT})
    })
  })

  describe('across tabs', () => {
    // Node 22 has no `navigator.locks`; tabs on one origin share one queue per lock name.
    beforeEach(() => {
      const queues = new Map<string, Promise<unknown>>()
      vi.stubGlobal('navigator', {
        locks: {
          request: (name: string, ...args: unknown[]) => {
            const callback = args.at(-1) as () => Promise<unknown>
            const result = (queues.get(name) ?? Promise.resolve()).then(() => callback())
            queues.set(
              name,
              result.catch(() => {}),
            )
            return result
          },
        },
      })
    })

    const otherTabTokens = (expiresAt: Date): OAuthTokens => ({
      ...seededTokens,
      accessToken: 'other-tab-access',
      refreshToken: 'other-tab-refresh',
      expiresAt,
    })

    it('waits for another tab’s refresh and adopts the tokens it stored', async () => {
      const {request, storageArea} = setup({
        storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
      })
      // another tab is mid-refresh, holding the lock
      const otherTabDone = deferred<void>()
      await new Promise<void>((granted) => {
        void navigator.locks.request('sanity-oauth-refresh:client-abc', () => {
          granted()
          return otherTabDone.promise
        })
      })

      const refresh = refreshOAuthTokens(instance!)
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(request).not.toHaveBeenCalled()

      // it rotates the refresh token, then releases the lock
      storageArea.setItem(
        OAUTH_TOKENS_KEY,
        serializeTokens(otherTabTokens(new Date(Date.now() + 3600_000))),
      )
      otherTabDone.resolve()

      expect(await refresh).toMatchObject({accessToken: 'other-tab-access'})
      expect(request).not.toHaveBeenCalled()
      expect(getOAuthTokensState(instance!).getCurrent()).toMatchObject({
        accessToken: 'other-tab-access',
      })
    })

    it('drops the signed-in user when it adopts tokens another tab stored, which may be another account', async () => {
      fakeCurrentUserFetch()
      const {storageArea} = setup({
        storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
      })
      const users = await recordCurrentUsers()
      const otherTabDone = deferred<void>()
      await new Promise<void>((granted) => {
        void navigator.locks.request('sanity-oauth-refresh:client-abc', () => {
          granted()
          return otherTabDone.promise
        })
      })

      const refresh = refreshOAuthTokens(instance!)
      await new Promise((resolve) => setTimeout(resolve, 0))
      storageArea.setItem(
        OAUTH_TOKENS_KEY,
        serializeTokens(otherTabTokens(new Date(Date.now() + 3600_000))),
      )
      otherTabDone.resolve()
      await refresh

      expect(users).toContain(null)
    })

    it('adopts the tokens another tab stored when its storage event arrives while waiting', async () => {
      vi.stubGlobal('window', new EventTarget())
      const {request, storageArea} = setup({
        storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
      })
      const otherTabDone = deferred<void>()
      await new Promise<void>((granted) => {
        void navigator.locks.request('sanity-oauth-refresh:client-abc', () => {
          granted()
          return otherTabDone.promise
        })
      })

      const refresh = refreshOAuthTokens(instance!)
      await new Promise((resolve) => setTimeout(resolve, 0))
      storageArea.setItem(
        OAUTH_TOKENS_KEY,
        serializeTokens(otherTabTokens(new Date(Date.now() + 3600_000))),
      )
      window.dispatchEvent(
        Object.assign(new Event('storage'), {storageArea, key: OAUTH_TOKENS_KEY}),
      )
      otherTabDone.resolve()

      expect(await refresh).toMatchObject({accessToken: 'other-tab-access'})
      expect(request).not.toHaveBeenCalled()
    })

    it('keeps the current session while refreshing with tokens another tab stored that have expired', async () => {
      const pending = deferred<typeof tokenResponse>()
      onTestFinished(() => pending.resolve(tokenResponse))
      const {storageArea} = setup({
        request: vi.fn().mockReturnValue(pending.promise),
        storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
      })
      expect(getAuthState(instance!).getCurrent()).toMatchObject({token: 'stored-access'})
      storageArea.setItem(
        OAUTH_TOKENS_KEY,
        serializeTokens(otherTabTokens(new Date('2020-01-01T00:00:00.000Z'))),
      )

      const refresh = refreshOAuthTokens(instance!)
      await new Promise((resolve) => setTimeout(resolve, 0))

      // an expired token in the auth state would refetch the current user and fail with a 401
      expect(getAuthState(instance!).getCurrent()).toMatchObject({token: 'stored-access'})
      pending.resolve(tokenResponse)
      await refresh
      expect(getAuthState(instance!).getCurrent()).toMatchObject({token: 'new-access'})
    })

    it('refreshes with the refresh token another tab stored when that access token has expired too', async () => {
      const {request, storageArea} = setup({
        storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
      })
      expect(getOAuthTokensState(instance!).getCurrent()).toMatchObject({
        accessToken: 'stored-access',
      })
      storageArea.setItem(
        OAUTH_TOKENS_KEY,
        serializeTokens(otherTabTokens(new Date('2020-01-01T00:00:00.000Z'))),
      )

      await refreshOAuthTokens(instance!)

      expect(parseBody(request.mock.calls[0][0].body).get('refresh_token')).toBe(
        'other-tab-refresh',
      )
    })

    it('keeps the session another tab signed in to while its request was out', async () => {
      vi.stubGlobal('window', new EventTarget())
      const {respond, storageArea} = await startPendingRefresh()

      storageArea.setItem(
        OAUTH_TOKENS_KEY,
        serializeTokens(otherTabTokens(new Date(Date.now() + 3600_000))),
      )
      window.dispatchEvent(
        Object.assign(new Event('storage'), {storageArea, key: OAUTH_TOKENS_KEY}),
      )
      await respond()

      expect(readStored(storageArea)).toMatchObject({accessToken: 'other-tab-access'})
      expect(getAuthState(instance!).getCurrent()).toMatchObject({
        type: AuthStateType.LOGGED_IN,
        token: 'other-tab-access',
      })
    })
  })

  describe('client credential', () => {
    const isSettled = async (promise: Promise<unknown>) =>
      Promise.race([promise.then(() => true), new Promise((r) => setTimeout(r, 0, false))])

    it('holds client requests until the refresh lands, then hands them the new token', async () => {
      const pending = deferred<typeof tokenResponse>()
      onTestFinished(() => pending.resolve(tokenResponse))
      setup({
        request: vi.fn().mockReturnValue(pending.promise),
        storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
      })
      const credential = getClientAuthState(instance!)
      expect(await credential.getCurrent()).toEqual({token: 'stored-access'})

      const refresh = refreshOAuthTokens(instance!)
      const duringRefresh = credential.getCurrent()
      expect(await isSettled(duringRefresh)).toBe(false)

      pending.resolve(tokenResponse)
      await refresh
      expect(await duringRefresh).toEqual({token: 'new-access'})
      expect(await credential.getCurrent()).toEqual({token: 'new-access'})
    })

    it('hands client requests the current token after a transient failure', async () => {
      setup({
        request: vi.fn().mockRejectedValue(new Error('network down')),
        storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
      })
      const refresh = refreshOAuthTokens(instance!)
      const duringRefresh = getClientAuthState(instance!).getCurrent()

      await expect(refresh).rejects.toThrow('network down')
      expect(await duringRefresh).toEqual({token: 'stored-access'})
    })

    it('follows later changes after a refresh, through to signing out', async () => {
      setup({storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)}})
      await refreshOAuthTokens(instance!)

      await revokeOAuthTokens(instance!)

      expect(await getClientAuthState(instance!).getCurrent()).toBeUndefined()
    })

    it('sends client requests anonymously after a refresh logs the user out', async () => {
      const invalidGrant = new ClientError({
        statusCode: 400,
        headers: {},
        body: {error: 'invalid_grant'},
      })
      setup({
        request: vi.fn().mockRejectedValue(invalidGrant),
        storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
      })
      const refresh = refreshOAuthTokens(instance!)
      const duringRefresh = getClientAuthState(instance!).getCurrent()

      await expect(refresh).rejects.toBe(invalidGrant)
      expect(await duringRefresh).toBeUndefined()
    })
  })
})

describe('scheduled refresh', () => {
  it('refreshes the access token a minute before it expires, with no app code', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const expiresInAnHour = {
      ...seededTokens,
      expiresIn: 3600,
      expiresAt: new Date(Date.now() + 3600_000),
    }
    const {request} = setup({storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(expiresInAnHour)}})
    expect(getAuthState(instance!).getCurrent()).toMatchObject({token: 'stored-access'})

    await vi.advanceTimersByTimeAsync(3540_000 - 1)
    expect(request).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)

    expect(request).toHaveBeenCalledTimes(1)
    expect(getAuthState(instance!).getCurrent()).toMatchObject({token: 'new-access'})
  })

  it('signs out at the next retry when the organization refuses the new session', async () => {
    // the token endpoint revokes the refresh token before the organization refuses the new
    // session, and that refusal's message doesn't start with "Invalid grant:", so only the retry
    // shows it
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const expiresInAnHour = {
      ...seededTokens,
      expiresIn: 3600,
      expiresAt: new Date(Date.now() + 3600_000),
    }
    const refused = (message: string) =>
      new ClientError({
        statusCode: 400,
        headers: {},
        body: {statusCode: 400, error: 'Bad Request', message},
      })
    const request = vi
      .fn()
      .mockRejectedValueOnce(refused('The requested resource is not available'))
      .mockRejectedValue(refused('Invalid grant: refresh token is invalid'))
    const {storageArea} = setup({
      request,
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(expiresInAnHour)},
    })
    expect(getAuthState(instance!).getCurrent()).toMatchObject({token: 'stored-access'})

    await vi.advanceTimersByTimeAsync(3540_000)
    expect(request).toHaveBeenCalledTimes(1)
    expect(getAuthState(instance!).getCurrent()).toMatchObject({token: 'stored-access'})

    // the first retry waits two seconds
    await vi.advanceTimersByTimeAsync(2000)
    expect(request).toHaveBeenCalledTimes(2)
    expect(readStored(storageArea)).toBeNull()
    expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_OUT})
  })

  it('signs out once the access token expires while renewals keep failing with a 4xx', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const expiresInAnHour = {
      ...seededTokens,
      expiresIn: 3600,
      expiresAt: new Date(Date.now() + 3600_000),
    }
    const request = vi.fn().mockRejectedValue(
      new ClientError({
        statusCode: 403,
        headers: {},
        body: {statusCode: 403, error: 'Forbidden', message: 'Forbidden'},
      }),
    )
    const {storageArea} = setup({
      request,
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(expiresInAnHour)},
    })
    expect(getAuthState(instance!).getCurrent()).toMatchObject({token: 'stored-access'})

    // the renewal a minute before expiry, then retries 2, 6, 14 and 30 seconds after it
    await vi.advanceTimersByTimeAsync(3540_000 + 61_999)
    expect(request).toHaveBeenCalledTimes(5)
    expect(readStored(storageArea)).toMatchObject({accessToken: 'stored-access'})

    // the retry 62 seconds after it comes after expiry
    await vi.advanceTimersByTimeAsync(1)
    expect(request).toHaveBeenCalledTimes(6)
    expect(readStored(storageArea)).toBeNull()
    expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_OUT})
  })

  it('signs out at startup when renewing the expired access token fails with a 4xx', async () => {
    const {storageArea} = setup({
      request: vi.fn().mockRejectedValue(
        new ClientError({
          statusCode: 404,
          headers: {},
          body: {statusCode: 404, error: 'Not Found', message: 'Not Found'},
        }),
      ),
      storageSeed: {
        [OAUTH_TOKENS_KEY]: serializeTokens({...seededTokens, expiresAt: new Date(Date.now() - 1)}),
      },
    })

    // reading the store starts it, which sends the startup refresh
    getAuthState(instance!).getCurrent()

    await vi.waitFor(() =>
      expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_OUT}),
    )
    expect(readStored(storageArea)).toBeNull()
  })
})

describe('revokeOAuthTokens', () => {
  const revokedTokens = (request: ReturnType<typeof vi.fn>) =>
    request.mock.calls
      .filter(([req]) => req.url === '/auth/oauth/revoke')
      .map(([req]) => parseBody(req.body).get('token'))

  it('revokes the access token and the refresh token with the client_id, then clears local state', async () => {
    const {request, storageArea} = setup({
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
    })

    await revokeOAuthTokens(instance!)

    expect(revokedTokens(request).sort()).toEqual(['stored-access', 'stored-refresh'])
    for (const [call] of request.mock.calls) {
      expect(call).toMatchObject({method: 'POST', url: '/auth/oauth/revoke', tag: 'oauth.revoke'})
      expect(parseBody(call.body).get('client_id')).toBe('client-abc')
    }

    expect(readStored(storageArea)).toBeNull()
    expect(getAuthState(instance!).getCurrent()).toMatchObject({
      type: AuthStateType.LOGGED_OUT,
      reason: 'user-signed-out',
    })
  })

  it('revokes the access token when there is no refresh token', async () => {
    const {refreshToken: _refreshToken, ...accessOnly} = seededTokens
    const {request} = setup({storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(accessOnly)}})

    await revokeOAuthTokens(instance!)

    expect(revokedTokens(request)).toEqual(['stored-access'])
  })

  it('clears the stored tokens and logs out without waiting for the revoke request', async () => {
    const {request, storageArea} = setup({
      request: vi.fn(() => new Promise<never>(() => {})),
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
    })

    await revokeOAuthTokens(instance!)

    expect(request).toHaveBeenCalled()
    expect(readStored(storageArea)).toBeNull()
    expect(getAuthState(instance!).getCurrent()).toEqual({
      type: AuthStateType.LOGGED_OUT,
      isDestroyingSession: false,
      reason: 'user-signed-out',
    })
    expect(getOAuthTokensState(instance!).getCurrent()).toBeNull()
  })

  it('clears local state even when the revoke request fails', async () => {
    const request = vi.fn().mockRejectedValue(new Error('revoke failed'))
    const {storageArea} = setup({
      request,
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
    })

    await expect(revokeOAuthTokens(instance!)).resolves.toBeUndefined()
    expect(readStored(storageArea)).toBeNull()
    expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_OUT})
  })

  it('clears local state even when the client factory throws', async () => {
    const {clientFactory, storageArea} = setup({
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
    })
    clientFactory.mockImplementation(() => {
      throw new Error('bad client config')
    })

    await expect(revokeOAuthTokens(instance!)).resolves.toBeUndefined()
    expect(readStored(storageArea)).toBeNull()
    expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_OUT})
  })

  it('clears state without calling the endpoint when there is no token', async () => {
    const {request, storageArea} = setup()

    await revokeOAuthTokens(instance!)

    expect(request).not.toHaveBeenCalled()
    expect(readStored(storageArea)).toBeNull()
    expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_OUT})
  })
})

describe('getSignInIdState', () => {
  const callbackHref = 'https://app.example.com/callback?code=auth-code&state=state-xyz'

  it('stores an id for each sign-in with its tokens, so other tabs and reloads see it', async () => {
    const {storageArea} = setup({
      sessionSeed: {[OAUTH_STATE_KEY]: 'state-xyz', [OAUTH_VERIFIER_KEY]: 'verifier-1'},
    })

    await handleOAuthCallback(instance!, callbackHref)

    const stored = readStored(storageArea)
    expect(stored).toMatchObject({signInId: expect.any(String)})
    expect(getSignInIdState(instance!).getCurrent()).toBe(stored?.signInId)
  })

  it('keeps the stored id across a refresh, and is unset once signed out', async () => {
    const {storageArea} = setup({
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens({...seededTokens, signInId: 'sign-in'})},
    })
    const signInId = getSignInIdState(instance!)

    expect(signInId.getCurrent()).toBe('sign-in')
    await refreshOAuthTokens(instance!)
    expect(signInId.getCurrent()).toBe('sign-in')
    expect(readStored(storageArea)).toMatchObject({signInId: 'sign-in'})

    await logout(instance!)
    expect(signInId.getCurrent()).toBeUndefined()
  })

  it('stores an id for tokens stored without one at their first refresh, and keeps it', async () => {
    const {storageArea} = setup({storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)}})
    const signInId = getSignInIdState(instance!)
    const before = signInId.getCurrent()

    await refreshOAuthTokens(instance!)

    expect(before).toEqual(expect.any(String))
    expect(signInId.getCurrent()).toBe(before)
    expect(readStored(storageArea)).toMatchObject({signInId: before})
  })
})

describe('getOAuthTokensState', () => {
  it('exposes the current OAuth tokens without the refresh token', () => {
    setup({storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)}})
    const current = getOAuthTokensState(instance!).getCurrent()
    const {refreshToken: _refreshToken, ...expected} = seededTokens
    expect(current).toEqual(expected)
    expect(current).not.toHaveProperty('refreshToken')
  })

  it('returns the same reference while the tokens are unchanged', () => {
    // useSyncExternalStore loops forever on a snapshot that changes identity every read
    setup({storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)}})
    const source = getOAuthTokensState(instance!)
    expect(source.getCurrent()).toBe(source.getCurrent())
  })

  it('returns null when there are no OAuth tokens', () => {
    setup()
    expect(getOAuthTokensState(instance!).getCurrent()).toBeNull()
  })
})

describe('getOAuthRequestHandler', () => {
  // Issued half an hour ago, so a rejection of it is refreshed
  const storedTokens = {...seededTokens, expiresAt: new Date(Date.now() + 30 * 60_000)}
  const signedInTokens = {...storedTokens, signedInAt: Date.now() - 60 * 60_000}
  const rejectedAs = (errorCode: string) =>
    new ClientError({
      statusCode: 401,
      headers: {},
      body: {statusCode: 401, error: 'Unauthorized', message: 'Session not found', errorCode},
    })
  const invalidSession = rejectedAs('SIO-401-ANF')
  const requestWith = (token: string) => ({
    url: '/data/query/d',
    headers: {Authorization: `Bearer ${token}`},
  })

  function setupHandler(tokens: OAuthTokens = signedInTokens) {
    const {request} = setup({storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(tokens)}})
    return {request, handler: getOAuthRequestHandler(instance!)}
  }

  it.each([
    {rejected: 'a token with no session', tokens: signedInTokens, rejection: invalidSession},
    {rejected: 'an expired session', tokens: signedInTokens, rejection: rejectedAs('SIO-401-AEX')},
    {
      rejected: 'a token stored before sign-in times were recorded',
      tokens: storedTokens,
      rejection: invalidSession,
    },
  ])(
    'refreshes $rejected and sends the request again with the new token',
    async ({tokens, rejection}) => {
      const {request, handler} = setupHandler(tokens)
      const next = vi.fn().mockRejectedValueOnce(rejection).mockResolvedValueOnce({ok: true})

      await expect(handler(requestWith('stored-access'), next)).resolves.toEqual({ok: true})

      expect(request).toHaveBeenCalledTimes(1)
      expect(next).toHaveBeenLastCalledWith(
        expect.objectContaining({headers: {authorization: 'Bearer new-access'}}),
      )
    },
  )

  it("passes on a rejection the refreshed token gets too, and doesn't refresh it again", async () => {
    const {request, handler} = setupHandler()
    const next = vi.fn().mockRejectedValue(invalidSession)

    await expect(handler(requestWith('stored-access'), next)).rejects.toBe(invalidSession)
    await expect(handler(requestWith('new-access'), next)).rejects.toBe(invalidSession)

    expect(request).toHaveBeenCalledTimes(1)
  })

  it("doesn't refresh a token issued less than a minute ago, such as one another tab just refreshed", async () => {
    const {request, handler} = setupHandler({
      ...signedInTokens,
      expiresAt: new Date(Date.now() + signedInTokens.expiresIn * 1000),
    })
    const next = vi.fn().mockRejectedValue(invalidSession)

    await expect(handler(requestWith('stored-access'), next)).rejects.toBe(invalidSession)

    expect(next).toHaveBeenCalledTimes(1)
    expect(request).not.toHaveBeenCalled()
  })

  it('sends a request rejected after a refresh again with the new token, without refreshing again', async () => {
    const {request, handler} = setupHandler()
    const rejected = deferred<unknown>()
    const next = vi.fn().mockReturnValueOnce(rejected.promise).mockResolvedValueOnce({ok: true})

    const response = handler(requestWith('stored-access'), next)
    await refreshOAuthTokens(instance!)
    rejected.reject(invalidSession)

    await expect(response).resolves.toEqual({ok: true})
    expect(request).toHaveBeenCalledTimes(1)
    expect(next).toHaveBeenLastCalledWith(
      expect.objectContaining({headers: {authorization: 'Bearer new-access'}}),
    )
  })

  it("doesn't send a request again as whoever signed in while it was out", async () => {
    const {request} = setup({
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(signedInTokens)},
      sessionSeed: {[OAUTH_STATE_KEY]: 'state-xyz', [OAUTH_VERIFIER_KEY]: 'verifier-1'},
    })
    const handler = getOAuthRequestHandler(instance!)
    const rejected = deferred<unknown>()
    const next = vi.fn().mockReturnValueOnce(rejected.promise)

    const response = handler(requestWith('stored-access'), next)
    await handleOAuthCallback(
      instance!,
      'https://app.example.com/callback?code=auth-code&state=state-xyz',
    )
    rejected.reject(invalidSession)

    await expect(response).rejects.toThrow('sent in an OAuth session that has since ended')
    expect(next).toHaveBeenCalledTimes(1)
    expect(request.mock.calls.map(([call]) => parseBody(call.body).get('grant_type'))).toEqual([
      'authorization_code',
    ])
  })

  it("doesn't send a request again with a newer sign-in that the refresh takes over from another tab", async () => {
    const {request, storageArea} = setup({
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(signedInTokens)},
    })
    const handler = getOAuthRequestHandler(instance!)
    const next = vi.fn().mockImplementationOnce(() => {
      // Another tab signs someone else in, which fires no storage event in this one before the refresh
      storageArea.setItem(
        OAUTH_TOKENS_KEY,
        serializeTokens({
          ...signedInTokens,
          accessToken: 'other-user-access',
          signedInAt: signedInTokens.signedInAt + 1,
        }),
      )
      return Promise.reject(invalidSession)
    })

    await expect(handler(requestWith('stored-access'), next)).rejects.toThrow(
      'sent in an OAuth session that has since ended',
    )
    expect(next).toHaveBeenCalledTimes(1)
    expect(request).not.toHaveBeenCalled()
  })

  it("doesn't send a request again with another token when neither says when the user signed in", async () => {
    // A tab on an older SDK can sign someone else in without recording when
    const {handler} = setupHandler(storedTokens)
    const rejected = deferred<unknown>()
    const next = vi.fn().mockReturnValueOnce(rejected.promise)

    const response = handler(requestWith('stored-access'), next)
    await refreshOAuthTokens(instance!)
    rejected.reject(invalidSession)

    await expect(response).rejects.toThrow('sent in an OAuth session that has since ended')
    expect(next).toHaveBeenCalledTimes(1)
  })

  it.each([
    {carried: "the caller's own token", request: requestWith('callers-own-token')},
    {carried: 'no token', request: {url: '/data/query/d'}},
  ])('passes on the rejection of a request that carried $carried', async ({request: sent}) => {
    const {request, handler} = setupHandler()
    const next = vi.fn().mockRejectedValue(invalidSession)

    await expect(handler(sent, next)).rejects.toBe(invalidSession)

    expect(next).toHaveBeenCalledTimes(1)
    expect(request).not.toHaveBeenCalled()
  })

  it("passes on a 401 that says the user isn't a project member", async () => {
    const {request, handler} = setupHandler()
    const notAMember = new ClientError({
      statusCode: 401,
      headers: {},
      body: {error: {type: 'projectUserNotFoundError', projectID: 'p'}},
    })
    const next = vi.fn().mockRejectedValue(notAMember)

    await expect(handler(requestWith('stored-access'), next)).rejects.toBe(notAMember)

    expect(request).not.toHaveBeenCalled()
  })
})

describe('telemetry', () => {
  // A browser where the last signed-in user allowed telemetry
  const setupWithConsent = (options: SetupOptions = {}) =>
    setup({
      ...options,
      storageSeed: {__sanity_oauth_telemetry_consent: 'granted', ...options.storageSeed},
    })
  const kept = (storage: Storage) =>
    readKeptOAuthEvents(storage).map(({name, data}) => ({name, data}))
  const twoHoursAgo = () => Date.now() - 2 * 60 * 60_000
  // Node 22 has no Web Locks, Node 24 does
  const lockAvailable = typeof navigator !== 'undefined' && Boolean(navigator.locks)
  const signedInTokens = () => ({...seededTokens, signedInAt: twoHoursAgo()})
  const tokenEndpointError = (statusCode: number, message: string) =>
    new ClientError({
      statusCode,
      headers: {},
      body: {statusCode, error: 'Bad Request', message},
    })
  const rejectedSession = (errorCode: string) =>
    new ClientError({
      statusCode: 401,
      headers: {},
      body: {statusCode: 401, error: 'Unauthorized', errorCode},
    })

  // The telemetry instances start once a user who allowed it is signed in
  function startTelemetry(sendOAuthEvents: TelemetryManager['sendOAuthEvents'], consented = true) {
    vi.mocked(createTelemetryManager).mockImplementation(() => ({
      checkConsent: () => Promise.resolve(consented),
      logSessionStarted: vi.fn(),
      logHookFirstUsed: vi.fn(),
      logError: vi.fn(),
      sendOAuthEvents: vi.fn(sendOAuthEvents),
      endSession: vi.fn(),
      dispose: vi.fn(),
      hooksUsed: new Set(),
    }))
    initTelemetry(instance!, 'p')
  }
  const sentOAuthEvents = () =>
    vi
      .mocked(createTelemetryManager)
      .mock.results.flatMap(({value}) =>
        vi
          .mocked((value as TelemetryManager).sendOAuthEvents)
          .mock.calls.map(([events]) => events.map(({name, data}) => ({name, data}))),
      )

  it('sends a session that ended after the user signs in again, and stops keeping it', async () => {
    const refused = setupWithConsent({
      request: vi
        .fn()
        .mockRejectedValue(tokenEndpointError(400, 'Invalid grant: refresh token is invalid')),
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(signedInTokens())},
    })
    await expect(refreshOAuthTokens(instance!)).rejects.toThrow()
    instance!.dispose()

    // The sign-in leaves the page, so the next one starts afresh with the same storage
    const {storageArea} = setupWithConsent({
      storageSeed: {
        __sanity_oauth_telemetry: refused.storageArea.getItem('__sanity_oauth_telemetry')!,
        [OAUTH_TOKENS_KEY]: serializeTokens(seededTokens),
      },
    })
    startTelemetry(() => Promise.resolve())

    await vi.waitFor(() =>
      expect(sentOAuthEvents()).toEqual([
        [
          {name: 'SDK OAuth Session Ended', data: {reason: 'refresh-refused', sessionAge: '1-24h'}},
          {
            name: 'SDK OAuth Token Renewed',
            data: {
              trigger: 'requested',
              outcome: 'session-ended',
              durationMs: expect.any(Number),
              lockAvailable,
              failure: {failureKind: 'http', httpStatus: 400, error: 'invalid_grant'},
            },
          },
        ],
      ]),
    )
    await vi.waitFor(() => expect(kept(storageArea)).toEqual([]))
  })

  it('keeps a sign-out for the next sign-in rather than sending it without a token', async () => {
    vi.useFakeTimers({
      // rxjs's `debounceTime` reads the clock as well as scheduling a timer
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const {storageArea} = setupWithConsent({
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(signedInTokens())},
    })
    startTelemetry(() => Promise.resolve())
    await vi.dynamicImportSettled()

    await logout(instance!)
    // Past the wait before a kept event is sent
    await vi.advanceTimersByTimeAsync(1000)

    expect(sentOAuthEvents()).toEqual([])
    expect(kept(storageArea)).toEqual([
      {name: 'SDK OAuth Session Ended', data: {reason: 'user-signed-out', sessionAge: '1-24h'}},
    ])
  })

  it('sends a renewal shortly after it happens while signed in', async () => {
    vi.useFakeTimers({
      // rxjs's `debounceTime` reads the clock as well as scheduling a timer
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const {storageArea} = setupWithConsent({
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
    })
    startTelemetry(() => Promise.resolve())
    await vi.dynamicImportSettled()

    await refreshOAuthTokens(instance!)
    await vi.advanceTimersByTimeAsync(1000)

    expect(sentOAuthEvents()).toEqual([
      [expect.objectContaining({name: 'SDK OAuth Token Renewed'})],
    ])
    expect(kept(storageArea)).toEqual([])
  })

  it('drops the events of a user who declined telemetry, so the next user cannot send them', async () => {
    const {storageArea} = setupWithConsent({
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(signedInTokens())},
    })
    await refreshOAuthTokens(instance!)
    startTelemetry(() => Promise.resolve(), false)
    await vi.waitFor(() =>
      expect(storageArea.getItem('__sanity_oauth_telemetry_consent')).toBe('declined'),
    )

    await logout(instance!)

    expect(kept(storageArea)).toEqual([])
  })

  it('sends an event once, however many instances in the page run telemetry', async () => {
    vi.useFakeTimers({
      // rxjs's `debounceTime` reads the clock as well as scheduling a timer
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    setupWithConsent({storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)}})
    // An app in the Dashboard has an instance of its own, sharing the sign-in
    const app = createSanityInstance({projectId: 'p', dataset: 'd'})
    onTestFinished(() => app.dispose())
    // The intake is slow to answer, so both instances' sends would be out at once
    const answered = deferred<void>()
    onTestFinished(() => answered.resolve())
    startTelemetry(() => answered.promise)
    initTelemetry(app, 'p')
    await vi.dynamicImportSettled()

    await refreshOAuthTokens(instance!)
    await vi.advanceTimersByTimeAsync(1000)

    expect(sentOAuthEvents()).toEqual([
      [expect.objectContaining({name: 'SDK OAuth Token Renewed'})],
    ])
  })

  it('sends an event the intake did not take again with the next one', async () => {
    vi.useFakeTimers({
      // rxjs's `debounceTime` reads the clock as well as scheduling a timer
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    setupWithConsent({storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)}})
    startTelemetry(vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined))
    await vi.dynamicImportSettled()

    await refreshOAuthTokens(instance!)
    await vi.advanceTimersByTimeAsync(1000)
    await refreshOAuthTokens(instance!)
    await vi.advanceTimersByTimeAsync(1000)

    const renewed = expect.objectContaining({name: 'SDK OAuth Token Renewed'})
    expect(sentOAuthEvents()).toEqual([[renewed], [renewed, renewed]])
  })

  it('reports a sign-in from its start to the code exchange', async () => {
    const {storageArea, session} = setupWithConsent()
    await startOAuthAuthorization(instance!)
    const oauthState = session.getItem(OAUTH_STATE_KEY)

    await handleOAuthCallback(
      instance!,
      `https://app.example.com/callback?code=auth-code&state=${oauthState}`,
    )

    expect(kept(storageArea)).toEqual([
      {name: 'SDK OAuth Sign-In Started', data: {}},
      {
        name: 'SDK OAuth Code Exchange Completed',
        data: {success: true, durationMs: expect.any(Number)},
      },
    ])
  })

  it("reports a refused sign-in with its OAuth error code and none of the server's text", async () => {
    const {storageArea} = setupWithConsent()

    await handleOAuthCallback(
      instance!,
      'https://app.example.com/callback?error=invalid_target&error_description=No+access+to+org123',
    )

    expect(kept(storageArea)).toEqual([
      {
        name: 'SDK OAuth Code Exchange Completed',
        data: {success: false, durationMs: expect.any(Number), failureReason: 'invalid_target'},
      },
    ])
  })

  it("reports a failed code exchange with its OAuth error code and none of the server's text", async () => {
    const {storageArea} = setupWithConsent({
      request: vi
        .fn()
        .mockRejectedValue(tokenEndpointError(400, 'Invalid grant: code abc123 used')),
      sessionSeed: {[OAUTH_STATE_KEY]: 'state-xyz', [OAUTH_VERIFIER_KEY]: 'verifier-1'},
    })

    await handleOAuthCallback(
      instance!,
      'https://app.example.com/callback?code=auth-code&state=state-xyz',
    )

    expect(kept(storageArea)).toEqual([
      {
        name: 'SDK OAuth Code Exchange Completed',
        data: {success: false, durationMs: expect.any(Number), failureReason: 'invalid_grant'},
      },
    ])
  })

  it.each([
    {message: 'Invalid grant: refresh token is invalid', reason: 'refresh-refused'},
    {message: 'Invalid client: client not found', reason: 'client-invalid'},
    {message: 'Unauthorized client: grant not allowed', reason: 'client-unauthorized'},
  ])('reports a session the token endpoint ends as $reason', async ({message, reason}) => {
    const {storageArea} = setupWithConsent({
      request: vi.fn().mockRejectedValue(tokenEndpointError(400, message)),
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(signedInTokens())},
    })

    await expect(refreshOAuthTokens(instance!)).rejects.toThrow()

    expect(kept(storageArea)[0]).toEqual({
      name: 'SDK OAuth Session Ended',
      data: {reason, sessionAge: '1-24h'},
    })
  })

  it('reports a session whose refresh token timed out as expired, without asking the token endpoint', async () => {
    const {request, storageArea} = setupWithConsent({
      storageSeed: {
        [OAUTH_TOKENS_KEY]: serializeTokens({
          ...signedInTokens(),
          refreshTokenExpiresAt: new Date(Date.now() - 1000),
        }),
      },
    })

    await refreshOAuthTokens(instance!)

    expect(request).not.toHaveBeenCalled()
    expect(kept(storageArea)[0]).toEqual({
      name: 'SDK OAuth Session Ended',
      data: {reason: 'refresh-expired', sessionAge: '1-24h'},
    })
  })

  it('reports a session that ended while the app was closed once the app starts again', () => {
    const {storageArea} = setupWithConsent({
      storageSeed: {
        [OAUTH_TOKENS_KEY]: serializeTokens({
          ...signedInTokens(),
          expiresAt: new Date(Date.now() - 1000),
          refreshTokenExpiresAt: new Date(Date.now() - 1000),
        }),
      },
    })

    expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_OUT})
    expect(kept(storageArea)).toEqual([
      {name: 'SDK OAuth Session Ended', data: {reason: 'refresh-expired', sessionAge: '1-24h'}},
    ])
  })

  it('reports a session ended because renewals kept failing once the access token expired', async () => {
    const {storageArea} = setupWithConsent({
      request: vi.fn().mockRejectedValue(tokenEndpointError(403, 'Forbidden')),
      storageSeed: {
        [OAUTH_TOKENS_KEY]: serializeTokens({...signedInTokens(), expiresAt: new Date(0)}),
      },
    })

    await expect(refreshOAuthTokens(instance!)).rejects.toThrow()

    expect(kept(storageArea)[0]).toEqual({
      name: 'SDK OAuth Session Ended',
      data: {reason: 'refresh-failed-after-expiry', sessionAge: '1-24h'},
    })
  })

  it("still ends the session when the token endpoint's error message is not text", async () => {
    const refused = new ClientError({
      statusCode: 400,
      headers: {},
      body: {statusCode: 400, error: 'Bad Request', message: {reason: 'revoked'}},
    })
    const {storageArea} = setupWithConsent({
      request: vi.fn().mockRejectedValue(refused),
      // Expired, so the refusal ends the session
      storageSeed: {
        [OAUTH_TOKENS_KEY]: serializeTokens({...signedInTokens(), expiresAt: new Date(0)}),
      },
    })

    await expect(refreshOAuthTokens(instance!)).rejects.toBe(refused)

    expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_OUT})
    expect(kept(storageArea)[0]).toEqual({
      name: 'SDK OAuth Session Ended',
      data: {reason: 'refresh-failed-after-expiry', sessionAge: '1-24h'},
    })
  })

  it('reports no session end for a refresh while nobody is signed in', async () => {
    const {storageArea} = setupWithConsent()

    await refreshOAuthTokens(instance!)

    expect(kept(storageArea).map(({name}) => name)).not.toContain('SDK OAuth Session Ended')
  })

  it("reports a renewal and the new token's lifetime", async () => {
    const {storageArea} = setupWithConsent({
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
    })

    await refreshOAuthTokens(instance!)

    expect(kept(storageArea)).toEqual([
      {
        name: 'SDK OAuth Token Renewed',
        data: {
          trigger: 'requested',
          outcome: 'renewed',
          durationMs: expect.any(Number),
          lockAvailable,
          accessTokenLifetime: '30m-2h',
        },
      },
    ])
  })

  it('reports a renewal that failed and kept the session', async () => {
    const {storageArea} = setupWithConsent({
      request: vi.fn().mockRejectedValue(new TypeError('fetch failed')),
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(seededTokens)},
    })

    await expect(refreshOAuthTokens(instance!)).rejects.toThrow()

    expect(kept(storageArea)).toEqual([
      {
        name: 'SDK OAuth Token Renewed',
        data: {
          trigger: 'requested',
          outcome: 'failed',
          durationMs: expect.any(Number),
          lockAvailable,
          failure: {failureKind: 'network'},
        },
      },
    ])
  })

  it("reports a sign-out as the user's own", async () => {
    const {storageArea} = setupWithConsent({
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(signedInTokens())},
    })

    await logout(instance!)

    expect(kept(storageArea)).toEqual([
      {name: 'SDK OAuth Session Ended', data: {reason: 'user-signed-out', sessionAge: '1-24h'}},
    ])
  })

  it('reports no sign-out of its own when the app signs the user out for a reason', async () => {
    const {storageArea} = setupWithConsent({
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(signedInTokens())},
    })

    await logout(instance!, {reason: 'session-expired'})

    expect(kept(storageArea)).toEqual([])
  })

  it('reports a session the API rejects as expired, and not the sign-out from the error screen after it', async () => {
    vi.mocked(subscribeToStateAndFetchCurrentUser).mockImplementation(({state}) =>
      state.observable.subscribe(({authState}) => {
        if (authState.type !== AuthStateType.LOGGED_IN) return
        state.set('setError', {
          authState: {type: AuthStateType.ERROR, error: rejectedSession('SIO-401-AEX')},
        })
      }),
    )
    const {storageArea} = setupWithConsent({
      storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(signedInTokens())},
    })
    await vi.waitFor(() =>
      expect(getAuthState(instance!).getCurrent()).toMatchObject({type: AuthStateType.ERROR}),
    )

    await logout(instance!)

    expect(kept(storageArea)).toEqual([
      {name: 'SDK OAuth Session Ended', data: {reason: 'session-expired', sessionAge: '1-24h'}},
    ])
  })

  it.each([
    {retry: 'goes through', retried: {ok: true}, recovered: true},
    {retry: 'is rejected too', retried: rejectedSession('SIO-401-ANF'), recovered: false},
  ])(
    'reports a request sent again after a renewal, and whether it $retry',
    async ({retried, recovered}) => {
      const tokens = {...seededTokens, expiresAt: new Date(Date.now() + 30 * 60_000)}
      const {storageArea} = setupWithConsent({
        storageSeed: {[OAUTH_TOKENS_KEY]: serializeTokens(tokens)},
      })
      const next = vi
        .fn()
        .mockRejectedValueOnce(rejectedSession('SIO-401-ANF'))
        [recovered ? 'mockResolvedValueOnce' : 'mockRejectedValueOnce'](retried)

      await getOAuthRequestHandler(instance!)(
        {url: '/data/query/d', headers: {Authorization: 'Bearer stored-access'}},
        next,
      ).catch(() => {})

      expect(kept(storageArea).at(-1)).toEqual({
        name: 'SDK OAuth Request Retried',
        data: {renewed: true, recovered},
      })
    },
  )
})
