import {
  type Auth as ClientAuth,
  type ClientConfig,
  ClientError,
  createClient,
  type SanityClient,
} from '@sanity/client'
import {type CurrentUser} from '@sanity/types'
import {BehaviorSubject, NEVER, type Observable, of, type Subscription, throwError} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {type AuthSource} from '../config/sanityConfig'
import {uninstallTestMessageBus} from '../dashboard/messageBus/__fixtures__/uninstallTestMessageBus'
import {installMessageBus} from '../dashboard/messageBus/bus'
import {getDashboardOrganizationId} from '../dashboard/messageBus/topicStore'
import {createSanityInstance, type SanityInstance} from '../store/createSanityInstance'
import {AuthStateType} from './authStateType'
import {
  authStore,
  getAuthMethodState,
  getAuthState,
  getClientAuthState,
  getCurrentUserState,
  getLoginUrlState,
  getTokenState,
  setAuthToken,
} from './authStore'
import {handleAuthCallback} from './handleAuthCallback'
import {checkForCookieAuth, getStudioTokenFromLocalStorage} from './studioModeAuth'
import {subscribeToStateAndFetchCurrentUser} from './subscribeToStateAndFetchCurrentUser'
import {subscribeToStorageEventsAndSetToken} from './subscribeToStorageEventsAndSetToken'
import {
  createLoggedInAuthState,
  getAuthCode,
  getTokenFromLocation,
  getTokenFromStorage,
  NO_CREDENTIAL,
} from './utils'

vi.mock('./utils', async (importOriginal) => {
  const original = await importOriginal<typeof import('./utils')>()
  return {
    ...original,
    getAuthCode: vi.fn(),
    getTokenFromStorage: vi.fn(),
    getTokenFromLocation: vi.fn(),
  }
})

vi.mock('./studioModeAuth', async (importOriginal) => {
  const original = await importOriginal<typeof import('./studioModeAuth')>()
  return {
    ...original,
    getStudioTokenFromLocalStorage: vi.fn(),
    checkForCookieAuth: vi.fn(),
  }
})

vi.mock('./subscribeToStateAndFetchCurrentUser')
vi.mock('./subscribeToStorageEventsAndSetToken')
// Mock logger to prevent actual logging during tests
vi.mock('../utils/logger', async (importOriginal) => {
  const original = await importOriginal<typeof import('../utils/logger')>()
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

// Import createLogger after mocking
// eslint-disable-next-line import-x/first
import {createLogger} from '../utils/logger'

describe('authStore', () => {
  // Global beforeEach and afterEach for all tests
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(subscribeToStateAndFetchCurrentUser).mockImplementation(() => NEVER.subscribe())
    vi.mocked(subscribeToStorageEventsAndSetToken).mockImplementation(() => NEVER.subscribe())
    vi.mocked(getStudioTokenFromLocalStorage).mockReturnValue(null)
    vi.mocked(checkForCookieAuth).mockResolvedValue(false)
    vi.mocked(getTokenFromStorage).mockReturnValue(null)
    vi.mocked(getAuthCode).mockReturnValue(null)
  })

  describe('getInitialState', () => {
    let instance: ReturnType<typeof createSanityInstance>
    const storageKey = '__sanity_auth_token'

    beforeEach(() => {
      vi.mocked(getTokenFromStorage).mockReturnValue(null)
      vi.mocked(getAuthCode).mockReturnValue(null)
      vi.mocked(getTokenFromLocation).mockReturnValue(null)
    })

    afterEach(() => {
      instance?.dispose()
    })

    it('uses staging apiHost when __SANITY_STAGING__ is true and no explicit apiHost', () => {
      vi.stubGlobal('__SANITY_STAGING__', true)

      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
      })

      const {options} = authStore.getInitialState(instance, null)
      expect(options.apiHost).toBe('https://api.sanity.work')

      vi.unstubAllGlobals()
    })

    it('prefers explicit apiHost over __SANITY_STAGING__', () => {
      vi.stubGlobal('__SANITY_STAGING__', true)

      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        auth: {apiHost: 'https://custom.host'},
      })

      const {options} = authStore.getInitialState(instance, null)
      expect(options.apiHost).toBe('https://custom.host')

      vi.unstubAllGlobals()
    })

    it('sets initial options onto state', () => {
      const apiHost = 'test-api-host'
      const callbackUrl = '/login/callback'
      const providers = [
        {name: 'test-provider', id: 'test', title: 'Test', url: 'https://example.com'},
      ]
      const token = 'provided-token'
      const clientFactory = (config: ClientConfig) => createClient(config)
      const initialLocationHref = 'https://example.com'
      const storageArea = {} as Storage

      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        auth: {
          apiHost,
          callbackUrl,
          providers,
          token,
          clientFactory,
          initialLocationHref,
          storageArea,
        },
      })

      const {options, dashboardContext} = authStore.getInitialState(instance, null)

      expect(options.apiHost).toBe(apiHost)
      expect(options.callbackUrl).toBe(callbackUrl)
      expect(options.customProviders).toBe(providers)
      expect(options.providedToken).toBe(token)
      expect(options.clientFactory).toBe(clientFactory)
      expect(options.initialLocationHref).toBe(initialLocationHref)
      expect(options.storageKey).toBe(storageKey)
      expect(options.storageArea).toBe(storageArea)
      expect(dashboardContext).toStrictEqual({})
    })

    it('parses dashboardContext from initialLocationHref', () => {
      const context = {mode: 'test', env: 'staging', orgId: 'abc'}
      const initialLocationHref = `https://example.com/?_context=${encodeURIComponent(JSON.stringify(context))}`
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        auth: {initialLocationHref},
      })

      const {dashboardContext, authState} = authStore.getInitialState(instance, null)
      expect(dashboardContext).toEqual(context)
      expect(authState.type).toBe(AuthStateType.LOGGED_OUT)
    })

    it('parses dashboardContext and removes sid property', () => {
      const context = {mode: 'test', env: 'staging', orgId: 'abc', sid: 'ignore-me'}
      const expectedContext = {mode: 'test', env: 'staging', orgId: 'abc'}
      const initialLocationHref = `https://example.com/?_context=${encodeURIComponent(JSON.stringify(context))}`
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        auth: {initialLocationHref},
      })

      const {dashboardContext, authState} = authStore.getInitialState(instance, null)
      expect(dashboardContext).toEqual(expectedContext)
      expect(authState.type).toBe(AuthStateType.LOGGED_OUT)
    })

    it('handles invalid JSON in _context gracefully', () => {
      const initialLocationHref = `https://example.com/?_context=invalid-json`
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        auth: {initialLocationHref},
      })

      const {dashboardContext, authState} = authStore.getInitialState(instance, null)
      expect(dashboardContext).toStrictEqual({})
      expect(authState.type).toBe(AuthStateType.LOGGED_OUT)
      expect(errorSpy).toHaveBeenCalledWith(
        'Failed to parse dashboard context from initial location:',
        expect.any(Error),
      )
      errorSpy.mockRestore()
    })

    it('rejects array _context and falls back to standalone mode', () => {
      const initialLocationHref = `https://example.com/?_context=${encodeURIComponent(JSON.stringify(['a', 'b']))}`
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        auth: {initialLocationHref},
      })

      const {dashboardContext, authState} = authStore.getInitialState(instance, null)
      // Array should not be treated as dashboard context — falls through to standalone
      expect(dashboardContext).toStrictEqual({})
      expect(authState.type).toBe(AuthStateType.LOGGED_OUT)
    })

    it('rejects empty object _context and falls back to standalone mode', () => {
      const initialLocationHref = `https://example.com/?_context=${encodeURIComponent(JSON.stringify({}))}`
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        auth: {initialLocationHref},
      })

      const {dashboardContext, authState} = authStore.getInitialState(instance, null)
      // Empty object not treated as dashboard — falls through to standalone
      expect(dashboardContext).toStrictEqual({})
      expect(authState.type).toBe(AuthStateType.LOGGED_OUT)
    })

    it('sets to logged in if provided token is present (even in dashboard)', () => {
      const token = 'provided-token'
      const context = {mode: 'dashboard'}
      const initialLocationHref = `https://example.com/?_context=${encodeURIComponent(JSON.stringify(context))}`
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        auth: {
          token,
          initialLocationHref,
        },
      })

      const {authState, dashboardContext} = authStore.getInitialState(instance, null)
      expect(authState).toMatchObject({type: AuthStateType.LOGGED_IN, token})
      expect(dashboardContext).toEqual(context)
    })

    it('sets to logging in if `getAuthCode` returns a code (even in dashboard)', () => {
      const context = {orgId: 'org1'}
      const initialLocationHref = `https://example.com/?_context=${encodeURIComponent(JSON.stringify(context))}`
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        auth: {initialLocationHref},
      })

      vi.mocked(getAuthCode).mockReturnValue('auth-code')

      const {authState, dashboardContext} = authStore.getInitialState(instance, null)
      expect(authState).toMatchObject({type: AuthStateType.LOGGING_IN})
      expect(dashboardContext).toEqual(context)
    })

    it('sets to logged in from storage token when NOT in dashboard', () => {
      const storageToken = 'storage-token'
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
      })

      vi.mocked(getAuthCode).mockReturnValue(null)
      vi.mocked(getTokenFromStorage).mockReturnValue(storageToken)

      const {authState, dashboardContext} = authStore.getInitialState(instance, null)
      expect(authState).toMatchObject({type: AuthStateType.LOGGED_IN, token: storageToken})
      expect(dashboardContext).toStrictEqual({})
    })

    it('sets to logged out (ignores storage token) when IN dashboard', () => {
      const storageToken = 'storage-token'
      const context = {mode: 'dashboard'}
      const initialLocationHref = `https://example.com/?_context=${encodeURIComponent(JSON.stringify(context))}`
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        auth: {initialLocationHref},
      })

      vi.mocked(getAuthCode).mockReturnValue(null)
      vi.mocked(getTokenFromStorage).mockReturnValue(storageToken)

      const {authState, dashboardContext} = authStore.getInitialState(instance, null)
      expect(authState).toMatchObject({type: AuthStateType.LOGGED_OUT})
      expect(dashboardContext).toEqual(context)
    })

    it('sets the state to logged out when no token, code, or context', () => {
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
      })

      vi.mocked(getAuthCode).mockReturnValue(null)
      vi.mocked(getTokenFromStorage).mockReturnValue(null)

      const {authState, dashboardContext} = authStore.getInitialState(instance, null)
      expect(authState).toMatchObject({type: AuthStateType.LOGGED_OUT})
      expect(dashboardContext).toStrictEqual({})
    })

    it('sets to logged in using studio token when studio config is provided and token exists', () => {
      const studioToken = 'studio-token'
      const projectId = 'studio-project'
      const studioStorageKey = `__studio_auth_token_${projectId}`
      const mockStorage = {
        getItem: vi.fn(),
        setItem: vi.fn(),
        removeItem: vi.fn(),
      } as unknown as Storage // Mock storage
      vi.mocked(getStudioTokenFromLocalStorage).mockReturnValue(studioToken)

      instance = createSanityInstance({
        projectId,
        dataset: 'd',
        studio: {},
        auth: {storageArea: mockStorage}, // Provide mock storage
      })

      const {authState, options} = authStore.getInitialState(instance, null)
      expect(getStudioTokenFromLocalStorage).toHaveBeenCalledWith(mockStorage, studioStorageKey)
      expect(authState).toMatchObject({type: AuthStateType.LOGGED_IN, token: studioToken})
      expect(options.authMethod).toBe('localstorage')
    })

    it('only exposes oauth options when the resolved mode is oauth', () => {
      const oauth = {
        clientId: 'client-abc',
        redirectUri: 'https://app.example.com/callback',
        organizationId: 'org123',
      }
      vi.mocked(getStudioTokenFromLocalStorage).mockReturnValue(null)
      vi.mocked(getTokenFromStorage).mockReturnValue(null)

      // studio takes precedence over oauth, so oauth options must be dropped
      instance = createSanityInstance({projectId: 'p', dataset: 'd', studio: {}, auth: {oauth}})
      expect(authStore.getInitialState(instance, null).options.oauth).toBeUndefined()
      instance.dispose()

      instance = createSanityInstance({projectId: 'p', dataset: 'd', auth: {oauth}})
      expect(authStore.getInitialState(instance, null).options.oauth).toEqual(oauth)
    })

    it('logs auth initialized in logged out state when no token available', () => {
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
      })

      vi.mocked(getAuthCode).mockReturnValue(null)
      vi.mocked(getTokenFromStorage).mockReturnValue(null)
      vi.mocked(getTokenFromLocation).mockReturnValue(null)

      const {authState} = authStore.getInitialState(instance, null)
      expect(authState.type).toBe(AuthStateType.LOGGED_OUT)
      // Logger should have been called
      expect(createLogger).toHaveBeenCalled()
    })

    it('logs when auth initialized with storage token', () => {
      const storageToken = 'storage-token'
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
      })

      vi.mocked(getAuthCode).mockReturnValue(null)
      vi.mocked(getTokenFromStorage).mockReturnValue(storageToken)
      vi.mocked(getTokenFromLocation).mockReturnValue(null)

      const {authState} = authStore.getInitialState(instance, null)
      expect(authState).toMatchObject({type: AuthStateType.LOGGED_IN, token: storageToken})
      // Logger should have been called
      expect(createLogger).toHaveBeenCalled()
    })

    it('logs when auth initialized with logging in state', () => {
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
      })

      vi.mocked(getAuthCode).mockReturnValue('test-code')
      vi.mocked(getTokenFromLocation).mockReturnValue(null)

      const {authState} = authStore.getInitialState(instance, null)
      expect(authState.type).toBe(AuthStateType.LOGGING_IN)
      // Logger should have been called
      expect(createLogger).toHaveBeenCalled()
    })

    it('checks for cookie auth during initialize when studio config is provided and no studio token exists', () => {
      const projectId = 'studio-project'
      const studioStorageKey = `__studio_auth_token_${projectId}`
      const mockStorage = {
        getItem: vi.fn(),
        setItem: vi.fn(),
        removeItem: vi.fn(),
      } as unknown as Storage // Mock storage
      vi.mocked(getStudioTokenFromLocalStorage).mockReturnValue(null)
      vi.mocked(checkForCookieAuth).mockResolvedValue(true)

      instance = createSanityInstance({
        projectId,
        dataset: 'd',
        studio: {},
        auth: {storageArea: mockStorage},
      })

      // Verify initial state without async cookie probe
      const {authState: initialAuthState} = authStore.getInitialState(instance, null)
      expect(initialAuthState.type).toBe(AuthStateType.LOGGED_OUT)
      expect(getStudioTokenFromLocalStorage).toHaveBeenCalledWith(mockStorage, studioStorageKey)

      // Trigger store creation + initialize
      getAuthState(instance)

      expect(checkForCookieAuth).toHaveBeenCalledWith(
        projectId,
        expect.any(Function),
        'sanity.sdk.auth',
      )
    })

    it('forwards configured requestTagPrefix to cookie auth checks in studio mode', () => {
      const projectId = 'studio-project'
      const mockStorage = {} as Storage

      vi.mocked(getStudioTokenFromLocalStorage).mockReturnValue(null)
      vi.mocked(checkForCookieAuth).mockResolvedValue(true)

      instance = createSanityInstance({
        projectId,
        dataset: 'd',
        requestTagPrefix: 'workbench',
        studio: {},
        auth: {storageArea: mockStorage},
      })

      getAuthState(instance)

      expect(checkForCookieAuth).toHaveBeenCalledWith(
        projectId,
        expect.any(Function),
        'sanity.sdk.workbench.auth',
      )
    })

    it('starts in LOGGING_IN state when studio config with tokenSource is provided', () => {
      const mockTokenSource = {
        subscribe: vi.fn(() => ({unsubscribe: vi.fn()})),
      }

      instance = createSanityInstance({
        projectId: 'studio-project',
        dataset: 'production',
        studio: {
          auth: {token: mockTokenSource},
        },
      })

      const {authState} = authStore.getInitialState(instance, null)
      expect(authState.type).toBe(AuthStateType.LOGGING_IN)
      // Should not try localStorage or cookie auth
      expect(getStudioTokenFromLocalStorage).not.toHaveBeenCalled()
    })

    it('resolves to studio mode when studio config is provided (without studioMode flag)', () => {
      instance = createSanityInstance({
        projectId: 'studio-project',
        dataset: 'production',
        studio: {},
      })

      const {authState} = authStore.getInitialState(instance, null)
      // Without tokenSource, falls back to localStorage discovery like studioMode
      expect(authState.type).toBe(AuthStateType.LOGGED_OUT)
      expect(getStudioTokenFromLocalStorage).toHaveBeenCalled()
    })

    it('subscribes to tokenSource during initialize when studio config is provided', () => {
      const mockUnsubscribe = vi.fn()
      const mockSubscribe = vi.fn(() => ({unsubscribe: mockUnsubscribe}))
      const mockTokenSource = {subscribe: mockSubscribe}

      instance = createSanityInstance({
        projectId: 'studio-project',
        dataset: 'production',
        studio: {
          auth: {token: mockTokenSource},
        },
      })

      // Trigger store creation + initialize
      getAuthState(instance)

      expect(mockSubscribe).toHaveBeenCalledWith({next: expect.any(Function)})
      // Should NOT start cookie auth or storage event subscriptions
      expect(checkForCookieAuth).not.toHaveBeenCalled()
    })

    it("hands clients each token from the Studio's token source as a resolved credential", async () => {
      let tokenObserver!: {next: (token: string | null) => void}
      const tokenSource = {
        subscribe: (observer: {next: (token: string | null) => void}) => {
          tokenObserver = observer
          return {unsubscribe: vi.fn()}
        },
      }
      instance = createSanityInstance({
        projectId: 'studio-project',
        dataset: 'production',
        studio: {auth: {token: tokenSource}},
      })
      getAuthState(instance)

      tokenObserver.next('token-1')
      await expect(getClientAuthState(instance).getCurrent()).resolves.toEqual({token: 'token-1'})
      tokenObserver.next('token-2')
      await expect(getClientAuthState(instance).getCurrent()).resolves.toEqual({token: 'token-2'})
    })

    it('treats null token as cookie auth when studio reports authenticated', () => {
      let tokenObserver!: {next: (token: string | null) => void}
      const mockSubscribe = vi.fn((observer: {next: (token: string | null) => void}) => {
        tokenObserver = observer
        return {unsubscribe: vi.fn()}
      })
      const mockTokenSource = {subscribe: mockSubscribe}

      instance = createSanityInstance({
        projectId: 'studio-project',
        dataset: 'production',
        studio: {
          authenticated: true,
          auth: {token: mockTokenSource},
        },
      })

      getAuthState(instance)
      tokenObserver.next(null)

      expect(getAuthState(instance).getCurrent()).toMatchObject({
        type: AuthStateType.LOGGED_IN,
        token: '',
      })
      expect(getAuthMethodState(instance).getCurrent()).toBe('cookie')
      expect(checkForCookieAuth).not.toHaveBeenCalled()
    })

    it('sets logged out when token is null and studio is not authenticated', () => {
      let tokenObserver!: {next: (token: string | null) => void}
      const mockSubscribe = vi.fn((observer: {next: (token: string | null) => void}) => {
        tokenObserver = observer
        return {unsubscribe: vi.fn()}
      })
      const mockTokenSource = {subscribe: mockSubscribe}

      instance = createSanityInstance({
        projectId: 'studio-project',
        dataset: 'production',
        studio: {
          authenticated: false,
          auth: {token: mockTokenSource},
        },
      })

      getAuthState(instance)
      tokenObserver.next(null)

      expect(getAuthState(instance).getCurrent()).toMatchObject({
        type: AuthStateType.LOGGED_OUT,
      })
      expect(getAuthMethodState(instance).getCurrent()).toBeUndefined()
      expect(checkForCookieAuth).not.toHaveBeenCalled()
    })

    it('switches to the renewed token when the Studio token source emits one', () => {
      // Studio broadcasts the new token to every open tab when the user logs in
      // again in any of them, so a tab with an expired session receives it
      // without reloading
      let tokenObserver!: {next: (token: string | null) => void}
      const mockSubscribe = vi.fn((observer: {next: (token: string | null) => void}) => {
        tokenObserver = observer
        return {unsubscribe: vi.fn()}
      })
      const mockTokenSource = {subscribe: mockSubscribe}

      instance = createSanityInstance({
        projectId: 'studio-project',
        dataset: 'production',
        studio: {
          auth: {token: mockTokenSource},
        },
      })

      getAuthState(instance)
      tokenObserver.next('expired-session-token')
      expect(getTokenState(instance).getCurrent()).toBe('expired-session-token')

      tokenObserver.next('renewed-session-token')

      expect(getAuthState(instance).getCurrent()).toMatchObject({
        type: AuthStateType.LOGGED_IN,
        token: 'renewed-session-token',
      })
      expect(getTokenState(instance).getCurrent()).toBe('renewed-session-token')
    })

    it('falls back to default auth (storage token) when studio mode is disabled', () => {
      const storageToken = 'regular-storage-token'
      vi.mocked(getTokenFromStorage).mockReturnValue(storageToken)

      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
      })

      const {authState, options} = authStore.getInitialState(instance, null)
      expect(getStudioTokenFromLocalStorage).not.toHaveBeenCalled()
      expect(checkForCookieAuth).not.toHaveBeenCalled()
      expect(getTokenFromStorage).toHaveBeenCalled()
      expect(authState).toMatchObject({type: AuthStateType.LOGGED_IN, token: storageToken})
      expect(options.authMethod).toBe('localstorage')
    })
    it('sets to logging in if getTokenFromLocation returns a token', () => {
      const initialLocationHref = 'https://example.com/#token=hash-token'
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        auth: {initialLocationHref},
      })

      vi.mocked(getAuthCode).mockReturnValue(null)
      vi.mocked(getTokenFromLocation).mockReturnValue('hash-token')

      const {authState} = authStore.getInitialState(instance, null)
      expect(authState).toMatchObject({
        type: AuthStateType.LOGGING_IN,
        isExchangingToken: false,
      })
      expect(getTokenFromLocation).toHaveBeenCalledWith(initialLocationHref)
    })
  })

  describe('initialize', () => {
    let mockLocalStorage: Storage
    let instance: ReturnType<typeof createSanityInstance>
    let stateUnsubscribe: ReturnType<typeof vi.fn>
    let storageEventsUnsubscribe: ReturnType<typeof vi.fn>

    beforeEach(() => {
      // Create fresh mock localStorage for each test
      mockLocalStorage = {
        getItem: vi.fn(),
        setItem: vi.fn(),
        removeItem: vi.fn(),
        clear: vi.fn(),
        key: vi.fn(),
        length: 0,
        // Define getter to match real Storage objects
        get constructor() {
          return Storage
        },
      } as unknown as Storage

      stateUnsubscribe = vi.fn()
      storageEventsUnsubscribe = vi.fn()

      vi.mocked(subscribeToStateAndFetchCurrentUser).mockReturnValue({
        unsubscribe: stateUnsubscribe,
      } as unknown as Subscription)

      vi.mocked(subscribeToStorageEventsAndSetToken).mockReturnValue({
        unsubscribe: storageEventsUnsubscribe,
      } as unknown as Subscription)
    })

    afterEach(() => {
      instance?.dispose()
    })

    it('subscribes to state and storage events and unsubscribes on dispose', () => {
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        auth: {storageArea: mockLocalStorage},
      })

      Object.defineProperty(mockLocalStorage, 'constructor', {
        get: () => Storage,
      })

      expect(subscribeToStateAndFetchCurrentUser).not.toHaveBeenCalled()
      expect(subscribeToStorageEventsAndSetToken).not.toHaveBeenCalled()

      // call a bound action to lazily create the store
      getAuthState(instance)

      expect(subscribeToStateAndFetchCurrentUser).toHaveBeenCalled()
      expect(subscribeToStorageEventsAndSetToken).toHaveBeenCalled()

      instance.dispose()

      expect(stateUnsubscribe).toHaveBeenCalled()
      expect(storageEventsUnsubscribe).toHaveBeenCalled()
    })

    it('does not subscribe to storage events when not using storage area', () => {
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        auth: {storageArea: undefined},
      })

      getAuthState(instance)

      expect(subscribeToStateAndFetchCurrentUser).toHaveBeenCalled()
      expect(subscribeToStorageEventsAndSetToken).not.toHaveBeenCalled()

      instance.dispose()

      expect(stateUnsubscribe).toHaveBeenCalled()
      expect(storageEventsUnsubscribe).not.toHaveBeenCalled()
    })

    it('logs when checking for cookie auth in studio mode', async () => {
      const projectId = 'studio-project'
      const mockStorage = {
        getItem: vi.fn(),
        setItem: vi.fn(),
        removeItem: vi.fn(),
      } as unknown as Storage
      vi.mocked(getStudioTokenFromLocalStorage).mockReturnValue(null)
      vi.mocked(checkForCookieAuth).mockResolvedValue(true)

      instance = createSanityInstance({
        projectId,
        dataset: 'd',
        studio: {},
        auth: {storageArea: mockStorage},
      })

      // Trigger store initialization
      getAuthState(instance)

      // Wait for async cookie check
      await vi.waitFor(() => {
        expect(checkForCookieAuth).toHaveBeenCalledWith(
          projectId,
          expect.any(Function),
          'sanity.sdk.auth',
        )
      })

      // Logger should have been called during initialization
      expect(createLogger).toHaveBeenCalled()
    })
  })

  describe('getCurrentUserState', () => {
    let instance: ReturnType<typeof createSanityInstance>
    let currentUser: CurrentUser

    beforeEach(() => {
      currentUser = {id: 'example-user'} as CurrentUser
    })

    afterEach(() => {
      instance?.dispose()
    })

    it('returns the current user if logged in and current user is non-null', () => {
      vi.mocked(subscribeToStateAndFetchCurrentUser).mockImplementation(({state}) => {
        state.set('setCurrentUser', {
          authState: {
            type: AuthStateType.LOGGED_IN,
            token: 'token',
            currentUser,
          },
        })

        return NEVER.subscribe()
      })

      instance = createSanityInstance({projectId: 'p', dataset: 'd'})

      const {getCurrent} = getCurrentUserState(instance)

      // pureness check
      expect(getCurrent()).toBe(getCurrent())
    })

    it('returns null otherwise', () => {
      instance = createSanityInstance({projectId: 'p', dataset: 'd'})
      const {getCurrent} = getCurrentUserState(instance)
      expect(getCurrent()).toBe(null)
    })

    async function setupWithUsers(users: Record<string, Observable<CurrentUser>>) {
      const actual = await vi.importActual<typeof import('./subscribeToStateAndFetchCurrentUser')>(
        './subscribeToStateAndFetchCurrentUser',
      )
      vi.mocked(subscribeToStateAndFetchCurrentUser).mockImplementation(
        actual.subscribeToStateAndFetchCurrentUser,
      )
      const clientFactory = (config: ClientConfig) =>
        ({observable: {request: () => users[config.token!]}}) as unknown as SanityClient
      instance = createSanityInstance({projectId: 'p', dataset: 'd', auth: {clientFactory}})
    }

    it('returns the new user after setAuthToken sets a token for another user', async () => {
      await setupWithUsers({
        'token-a': of({id: 'user-a'} as CurrentUser),
        'token-b': of({id: 'user-b'} as CurrentUser),
      })
      const {getCurrent} = getCurrentUserState(instance)

      setAuthToken(instance, 'token-a')
      expect(getCurrent()?.id).toBe('user-a')

      setAuthToken(instance, 'token-b')
      expect(getCurrent()?.id).toBe('user-b')
    })

    it('keeps the user while setAuthToken refreshes the token', async () => {
      const user = {id: 'user-a'} as CurrentUser
      await setupWithUsers({'token-a': of(user), 'token-a-refreshed': NEVER})
      const {getCurrent} = getCurrentUserState(instance)
      setAuthToken(instance, 'token-a')

      setAuthToken(instance, 'token-a-refreshed')

      expect(getCurrent()).toBe(user)
    })

    it('keeps the same user object once the refreshed token returns that user', async () => {
      const user = {id: 'user-a'} as CurrentUser
      await setupWithUsers({
        'token-a': of(user),
        'token-a-refreshed': of({id: 'user-a'} as CurrentUser),
      })
      const {getCurrent} = getCurrentUserState(instance)
      setAuthToken(instance, 'token-a')

      setAuthToken(instance, 'token-a-refreshed')

      expect(getCurrent()).toBe(user)
    })

    it('keeps the session when fetching the user for a refreshed token fails with a 403', async () => {
      const user = {id: 'user-a'} as CurrentUser
      const forbidden = new ClientError({statusCode: 403, headers: {}, body: {}})
      await setupWithUsers({'token-a': of(user), 'token-a-refreshed': throwError(() => forbidden)})
      setAuthToken(instance, 'token-a')

      setAuthToken(instance, 'token-a-refreshed')

      expect(getAuthState(instance).getCurrent()).toStrictEqual({
        type: AuthStateType.LOGGED_IN,
        token: 'token-a-refreshed',
        currentUser: user,
      })
    })

    it('sets an auth error when the refreshed token is rejected with a 401', async () => {
      const unauthorized = new ClientError({statusCode: 401, headers: {}, body: {}})
      await setupWithUsers({
        'token-a': of({id: 'user-a'} as CurrentUser),
        'token-a-refreshed': throwError(() => unauthorized),
      })
      setAuthToken(instance, 'token-a')

      setAuthToken(instance, 'token-a-refreshed')

      expect(getAuthState(instance).getCurrent()).toStrictEqual({
        type: AuthStateType.ERROR,
        error: unauthorized,
      })
    })
  })

  describe('getTokenState', () => {
    let instance: ReturnType<typeof createSanityInstance>

    afterEach(() => {
      instance?.dispose()
    })

    it('returns the token if logged in', () => {
      const token = 'hard-coded-token'
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        auth: {token},
      })
      const tokenState = getTokenState(instance)
      expect(tokenState.getCurrent()).toBe(token)

      // pureness check
      expect(tokenState.getCurrent()).toBe(tokenState.getCurrent())
    })

    it('returns null otherwise', () => {
      instance = createSanityInstance({projectId: 'p', dataset: 'd'})

      const tokenState = getTokenState(instance)
      expect(tokenState.getCurrent()).toBe(null)

      // pureness check
      expect(tokenState.getCurrent()).toBe(tokenState.getCurrent())
    })
  })

  describe('getClientAuthState', () => {
    let instance: ReturnType<typeof createSanityInstance>

    afterEach(() => {
      instance?.dispose()
    })

    it('gives clients the token when logged in', async () => {
      instance = createSanityInstance({projectId: 'p', dataset: 'd', auth: {token: 'token'}})
      expect(await getClientAuthState(instance).getCurrent()).toEqual({token: 'token'})
    })

    it('gives clients no credential when logged out', () => {
      instance = createSanityInstance({projectId: 'p', dataset: 'd'})
      expect(getClientAuthState(instance).getCurrent()).toBe(NO_CREDENTIAL)
    })

    it('gives clients cookies in cookie mode', async () => {
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        studio: {
          authenticated: true,
          auth: {token: {subscribe: (observer) => (observer.next(null), {unsubscribe() {}})}},
        },
      })
      getAuthState(instance)

      expect(await getClientAuthState(instance).getCurrent()).toEqual({withCredentials: true})
    })

    it('does not emit when the current user loads, so clients keep their streams', () => {
      let loadUser!: () => void
      vi.mocked(subscribeToStateAndFetchCurrentUser).mockImplementation(({state}) => {
        loadUser = () =>
          state.set('setCurrentUser', {
            authState: createLoggedInAuthState('token', {id: 'user'} as CurrentUser),
          })
        return NEVER.subscribe()
      })
      instance = createSanityInstance({projectId: 'p', dataset: 'd', auth: {token: 'token'}})
      const emissions: unknown[] = []
      const subscription = getClientAuthState(instance).observable.subscribe((credential) =>
        emissions.push(credential),
      )

      loadUser()

      expect(getCurrentUserState(instance).getCurrent()).toEqual({id: 'user'})
      expect(emissions).toHaveLength(1)
      subscription.unsubscribe()
    })
  })

  describe('with a Studio auth source', () => {
    let instance: SanityInstance
    let credential$: BehaviorSubject<Promise<ClientAuth>>

    afterEach(() => {
      instance?.dispose()
    })

    beforeEach(() => {
      credential$ = new BehaviorSubject(Promise.resolve<ClientAuth>({token: 'studio-token'}))
    })

    function deferred() {
      let resolve!: (credential: ClientAuth) => void
      let reject!: (error: unknown) => void
      const promise = new Promise<ClientAuth>((res, rej) => {
        resolve = res
        reject = rej
      })
      return {promise, resolve, reject}
    }

    function createStudioInstance() {
      instance = createSanityInstance({
        projectId: 'studio-project',
        dataset: 'production',
        studio: {auth: credential$},
      })
      getAuthState(instance)
    }

    /** Loads `user` as the current user, as the `/users/me` fetch would. */
    function captureUserLoader() {
      let loadUser!: (user: CurrentUser) => void
      vi.mocked(subscribeToStateAndFetchCurrentUser).mockImplementation(({state}) => {
        loadUser = (user) =>
          state.set('setCurrentUser', (prev) => ({
            authState:
              prev.authState.type === AuthStateType.LOGGED_IN
                ? {...prev.authState, currentUser: user}
                : prev.authState,
          }))
        return NEVER.subscribe()
      })
      return (user: CurrentUser) => loadUser(user)
    }

    async function settledOn(token: string) {
      await vi.waitFor(() => expect(getTokenState(instance).getCurrent()).toBe(token))
    }

    it('starts logging in, then follows the credential the Studio settles on', async () => {
      credential$ = new BehaviorSubject(Promise.resolve<ClientAuth>({token: 'studio-token'}))
      createStudioInstance()

      expect(getAuthState(instance).getCurrent().type).toBe(AuthStateType.LOGGING_IN)
      await settledOn('studio-token')
      expect(getAuthState(instance).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_IN})
      expect(getStudioTokenFromLocalStorage).not.toHaveBeenCalled()
      expect(checkForCookieAuth).not.toHaveBeenCalled()
    })

    it('makes requests wait while the Studio renews the credential', async () => {
      createStudioInstance()
      await settledOn('studio-token')
      const renewal = deferred()

      credential$.next(renewal.promise)
      const clientCredential = getClientAuthState(instance).getCurrent()
      const resolved = vi.fn()
      void clientCredential.then(resolved)
      vi.useFakeTimers()
      await vi.runAllTimersAsync()
      vi.useRealTimers()

      expect(resolved).not.toHaveBeenCalled()
      expect(getTokenState(instance).getCurrent()).toBe('studio-token')

      renewal.resolve({token: 'renewed-token'})

      await expect(clientCredential).resolves.toEqual({token: 'renewed-token'})
      await settledOn('renewed-token')
    })

    it('passes each Studio credential on to clients once, and nothing when it settles', async () => {
      createStudioInstance()
      await settledOn('studio-token')
      const emissions: Promise<ClientAuth>[] = []
      const subscription = getClientAuthState(instance).observable.subscribe((credential) =>
        emissions.push(credential),
      )
      const renewal = deferred()

      credential$.next(renewal.promise)
      credential$.next(Promise.resolve({token: 'renewed-token'}))
      await settledOn('renewed-token')
      renewal.resolve({token: 'renewed-token'})

      // The current credential, then one per Studio emission
      expect(emissions).toHaveLength(3)
      subscription.unsubscribe()
    })

    it('keeps the newer credential when an older pending one settles later', async () => {
      createStudioInstance()
      const stale = deferred()

      credential$.next(stale.promise)
      credential$.next(Promise.resolve({token: 'newer-token'}))
      await settledOn('newer-token')
      stale.resolve({token: 'stale-token'})

      await expect(stale.promise).resolves.toEqual({token: 'stale-token'})
      expect(getTokenState(instance).getCurrent()).toBe('newer-token')
    })

    it('keeps the current credential when the Studio promise rejects, so client streams go on', async () => {
      createStudioInstance()
      await settledOn('studio-token')
      const failed = deferred()

      credential$.next(failed.promise)
      const clientCredential = getClientAuthState(instance).getCurrent()
      failed.reject(new Error('renewal failed'))

      await expect(clientCredential).resolves.toEqual({token: 'studio-token'})
      expect(getTokenState(instance).getCurrent()).toBe('studio-token')
    })

    it('keeps the last credential when the Studio source fails', async () => {
      createStudioInstance()
      await settledOn('studio-token')

      credential$.error(new Error('source failed'))

      expect(getTokenState(instance).getCurrent()).toBe('studio-token')
      await expect(getClientAuthState(instance).getCurrent()).resolves.toEqual({
        token: 'studio-token',
      })
    })

    it('signs out when the Studio credential settles on undefined', async () => {
      createStudioInstance()
      await settledOn('studio-token')

      credential$.next(Promise.resolve(undefined))

      await vi.waitFor(() =>
        expect(getAuthState(instance).getCurrent().type).toBe(AuthStateType.LOGGED_OUT),
      )
    })

    it('hands clients no credential once the Studio signs out, as without a token', async () => {
      createStudioInstance()
      await settledOn('studio-token')

      credential$.next(Promise.resolve(undefined))

      await vi.waitFor(() => expect(getClientAuthState(instance).getCurrent()).toBe(NO_CREDENTIAL))
    })

    it('fails, instead of logging in forever, when the first Studio credential rejects', async () => {
      credential$ = new BehaviorSubject(Promise.reject<ClientAuth>(new Error('no credential')))
      createStudioInstance()

      await vi.waitFor(() =>
        expect(getAuthState(instance).getCurrent().type).toBe(AuthStateType.ERROR),
      )
    })

    it('fails, instead of logging in forever, when the Studio source fails before it settles', async () => {
      const failing = {
        subscribe: (observer: {next: (credential: Promise<ClientAuth>) => void}) => {
          const subscriber = observer as {error?: (error: unknown) => void}
          subscriber.error?.(new Error('source failed'))
          return {unsubscribe: () => {}}
        },
      }
      instance = createSanityInstance({
        projectId: 'studio-project',
        dataset: 'production',
        studio: {auth: failing},
      })
      getAuthState(instance)

      await vi.waitFor(() =>
        expect(getAuthState(instance).getCurrent().type).toBe(AuthStateType.ERROR),
      )
    })

    it('says to pass {token} when the Studio passes a token source as its auth source', async () => {
      // A JavaScript caller can pass a token source where the auth source goes
      const tokenSource: AuthSource = {
        subscribe(observer) {
          Reflect.apply(observer.next, observer, ['studio-token'])
          return {unsubscribe() {}}
        },
      }
      instance = createSanityInstance({
        projectId: 'studio-project',
        dataset: 'production',
        studio: {auth: tokenSource},
      })
      getAuthState(instance)

      await vi.waitFor(() =>
        expect(getAuthState(instance).getCurrent()).toMatchObject({
          type: AuthStateType.ERROR,
          error: expect.objectContaining({message: expect.stringContaining('{token}')}),
        }),
      )
    })

    it('treats a credential without a token as cookie auth', async () => {
      credential$ = new BehaviorSubject(Promise.resolve<ClientAuth>({withCredentials: true}))
      createStudioInstance()

      await vi.waitFor(() => expect(getAuthMethodState(instance).getCurrent()).toBe('cookie'))
      expect(getAuthState(instance).getCurrent()).toMatchObject({type: AuthStateType.LOGGED_IN})
      await expect(getClientAuthState(instance).getCurrent()).resolves.toEqual({
        withCredentials: true,
      })
    })

    it('keeps the current user across a renewal', async () => {
      const loadUser = captureUserLoader()
      createStudioInstance()
      await settledOn('studio-token')
      loadUser({id: 'user-a'} as CurrentUser)

      credential$.next(Promise.resolve({token: 'renewed-token'}))
      await settledOn('renewed-token')

      expect(getCurrentUserState(instance).getCurrent()).toEqual({id: 'user-a'})
    })

    it('hands clients nothing new when the Studio emits the same promise again', async () => {
      const current = Promise.resolve<ClientAuth>({token: 'studio-token'})
      credential$ = new BehaviorSubject(current)
      createStudioInstance()
      await settledOn('studio-token')
      const emissions: Promise<ClientAuth>[] = []
      const subscription = getClientAuthState(instance).observable.subscribe((credential) =>
        emissions.push(credential),
      )

      credential$.next(current)
      await current

      expect(emissions).toHaveLength(1)
      subscription.unsubscribe()
    })

    it('keeps the credential the Studio settled on when a renewal rejects after an error', async () => {
      let fail!: () => void
      vi.mocked(subscribeToStateAndFetchCurrentUser).mockImplementation(({state}) => {
        fail = () =>
          state.set('fetchCurrentUserFailed', {
            authState: {type: AuthStateType.ERROR, error: new Error('users/me failed')},
          })
        return NEVER.subscribe()
      })
      createStudioInstance()
      await settledOn('studio-token')
      fail()
      const failed = deferred()

      credential$.next(failed.promise)
      const clientCredential = getClientAuthState(instance).getCurrent()
      failed.reject(new Error('renewal failed'))

      await expect(clientCredential).resolves.toEqual({token: 'studio-token'})
      expect(getAuthState(instance).getCurrent().type).toBe(AuthStateType.ERROR)
    })

    function failCurrentUserFetch() {
      let fail!: () => void
      vi.mocked(subscribeToStateAndFetchCurrentUser).mockImplementation(({state}) => {
        fail = () =>
          state.set('fetchCurrentUserFailed', {
            authState: {type: AuthStateType.ERROR, error: new Error('users/me failed')},
          })
        return NEVER.subscribe()
      })
      return () => fail()
    }

    it('stays in the error state when the Studio settles on the same credential again', async () => {
      const fail = failCurrentUserFetch()
      createStudioInstance()
      await settledOn('studio-token')
      fail()

      const again = Promise.resolve<ClientAuth>({token: 'studio-token'})
      credential$.next(again)
      await again

      expect(getAuthState(instance).getCurrent().type).toBe(AuthStateType.ERROR)
    })

    it('logs in again when the Studio settles on a new credential after an error', async () => {
      const fail = failCurrentUserFetch()
      createStudioInstance()
      await settledOn('studio-token')
      fail()

      credential$.next(Promise.resolve({token: 'renewed-token'}))

      await settledOn('renewed-token')
      expect(getAuthState(instance).getCurrent().type).toBe(AuthStateType.LOGGED_IN)
    })

    it('hands clients no credential when a renewal rejects after the Studio signed out', async () => {
      createStudioInstance()
      await settledOn('studio-token')
      credential$.next(Promise.resolve(undefined))
      await vi.waitFor(() => expect(getClientAuthState(instance).getCurrent()).toBe(NO_CREDENTIAL))
      const failed = deferred()

      credential$.next(failed.promise)
      failed.reject(new Error('renewal failed'))

      await vi.waitFor(() => expect(getClientAuthState(instance).getCurrent()).toBe(NO_CREDENTIAL))
    })

    it('logs in again when a valid credential follows a failed first one', async () => {
      credential$ = new BehaviorSubject(Promise.reject<ClientAuth>(new Error('no credential')))
      createStudioInstance()
      await vi.waitFor(() =>
        expect(getAuthState(instance).getCurrent().type).toBe(AuthStateType.ERROR),
      )

      credential$.next(Promise.resolve({token: 'studio-token'}))

      await settledOn('studio-token')
      expect(getAuthState(instance).getCurrent().type).toBe(AuthStateType.LOGGED_IN)
    })

    it('stops following the Studio source when the instance is disposed', async () => {
      createStudioInstance()
      await settledOn('studio-token')

      instance.dispose()

      expect(credential$.observed).toBe(false)
    })
  })

  describe('getLoginUrlsState', () => {
    let instance: ReturnType<typeof createSanityInstance>

    afterEach(() => {
      instance?.dispose()
    })

    it('returns the default login url', () => {
      instance = createSanityInstance({projectId: 'p', dataset: 'd'})

      const loginUrlState = getLoginUrlState(instance)
      expect(loginUrlState.getCurrent()).toBe(
        'https://www.sanity.io/login?origin=http%3A%2F%2Flocalhost%2F&type=stampedToken&withSid=true',
      )
    })
  })

  describe('getAuthState', () => {
    let instance: ReturnType<typeof createSanityInstance>

    afterEach(() => {
      instance?.dispose()
    })

    it('returns the current state in `authState`', () => {
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        auth: {token: 'hard-coded-token'},
      })

      const {getCurrent} = getAuthState(instance)
      expect(getCurrent()).toEqual({
        currentUser: null,
        token: 'hard-coded-token',
        type: 'logged-in',
      })

      // pureness check
      expect(getCurrent()).toBe(getCurrent())
    })
  })

  describe('getDashboardOrganizationId', () => {
    let instance: ReturnType<typeof createSanityInstance>

    beforeEach(() => {
      vi.mocked(getAuthCode).mockReturnValue('test-auth-code')
    })

    afterEach(() => {
      instance?.dispose()
    })

    it('returns the organization id if present in initial context', () => {
      const context = {orgId: 'initial-org-id'}
      const initialLocationHref = `https://example.com/?_context=${encodeURIComponent(JSON.stringify(context))}`
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        auth: {initialLocationHref},
      })

      // No callback needed, check initial state
      const organizationId = getDashboardOrganizationId(instance)
      expect(organizationId.getCurrent()).toBe('initial-org-id')
    })

    it('returns the organization id from callback context if handling callback', async () => {
      const initialContext = {orgId: 'initial-org-id'}
      const initialLocationHref = `https://example.com/?_context=${encodeURIComponent(JSON.stringify(initialContext))}`
      const callbackContext = {orgId: 'callback-org-id', mode: 'test'} // Context from callback URL
      const mockClient = {request: vi.fn().mockResolvedValue({token: 'test-token', label: 'tes'})}
      const authCode = 'test-auth-code'

      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        auth: {
          clientFactory: () => mockClient as unknown as SanityClient,
          initialLocationHref, // Set initial context
        },
      })

      // Mock getAuthCode to return a code for the callback URL
      vi.mocked(getAuthCode).mockReturnValue(authCode)

      // Create a callback URL with the different _context and the sid
      const callbackUrl = `https://example.com/login/callback?sid=${authCode}&_context=${encodeURIComponent(JSON.stringify(callbackContext))}`

      // Ensure initial state has initial orgId
      const initialOrgId = getDashboardOrganizationId(instance)
      expect(initialOrgId.getCurrent()).toBe('initial-org-id')

      // Call handleCallback with the callback URL
      await handleAuthCallback(instance, callbackUrl)

      // Check that the orgId from the callback context is now set
      const finalOrgId = getDashboardOrganizationId(instance)
      expect(finalOrgId.getCurrent()).toBe('callback-org-id')
    })

    it('returns undefined orgId if not present', () => {
      const context = {mode: 'test'} // No orgId
      const initialLocationHref = `https://example.com/?_context=${encodeURIComponent(JSON.stringify(context))}`
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        auth: {initialLocationHref},
      })

      const organizationId = getDashboardOrganizationId(instance)
      expect(organizationId.getCurrent()).toBeUndefined()
    })
  })

  describe('under the message bus', () => {
    let instance: ReturnType<typeof createSanityInstance>

    beforeEach(() => {
      vi.stubGlobal('__SANITY_APP_ID__', 'app')
      installMessageBus({appId: 'dashboard'})
      const storageArea = {getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn()}
      instance = createSanityInstance({
        projectId: 'p',
        dataset: 'd',
        auth: {storageArea: storageArea as unknown as Storage},
      })
    })

    afterEach(() => {
      instance.dispose()
      uninstallTestMessageBus()
      vi.unstubAllGlobals()
    })

    it('sets to logged out without storage (ignores the configured storage and its token)', () => {
      vi.mocked(getAuthCode).mockReturnValue(null)
      vi.mocked(getTokenFromStorage).mockReturnValue('storage-token')

      const {authState, options} = authStore.getInitialState(instance, null)
      expect(authState).toMatchObject({type: AuthStateType.LOGGED_OUT})
      expect(options.storageArea).toBeUndefined()
    })

    it('does not subscribe to storage events', () => {
      getAuthState(instance)

      expect(subscribeToStateAndFetchCurrentUser).toHaveBeenCalled()
      expect(subscribeToStorageEventsAndSetToken).not.toHaveBeenCalled()
    })
  })

  describe('createLoggedInAuthState', () => {
    beforeEach(() => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'))
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('sets lastTokenRefresh for stamped tokens', () => {
      const state = createLoggedInAuthState('sk-stamped-token-st123', null)

      expect(state).toEqual({
        type: AuthStateType.LOGGED_IN,
        token: 'sk-stamped-token-st123',
        currentUser: null,
        lastTokenRefresh: Date.now(),
      })
    })

    it('does not set lastTokenRefresh for non-stamped tokens', () => {
      const state = createLoggedInAuthState('sk-regular-token', null)

      expect(state).toEqual({
        type: AuthStateType.LOGGED_IN,
        token: 'sk-regular-token',
        currentUser: null,
      })
      expect(state.lastTokenRefresh).toBeUndefined()
    })

    it('preserves an existing lastTokenRefresh when provided', () => {
      const existingTimestamp = Date.now() - 5000
      const state = createLoggedInAuthState('sk-stamped-token-st123', null, existingTimestamp)

      expect(state.lastTokenRefresh).toBe(existingTimestamp)
    })

    it('passes through the currentUser', () => {
      const user = {id: 'user-1', name: 'Test'} as CurrentUser
      const state = createLoggedInAuthState('sk-stamped-token-st123', user)

      expect(state.currentUser).toBe(user)
    })

    it('handles null currentUser', () => {
      const state = createLoggedInAuthState('sk-stamped-token-st123', null)

      expect(state.currentUser).toBeNull()
    })

    it('does not set lastTokenRefresh when explicitly undefined for non-stamped token', () => {
      const state = createLoggedInAuthState('sk-regular-token', null, undefined)

      expect(state.lastTokenRefresh).toBeUndefined()
    })
  })
})
