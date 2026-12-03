import {createClient, type SanityClient} from '@sanity/client'
import {BehaviorSubject, Subject} from 'rxjs'
import {beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest'

import {getAuthMethodState, getClientAuthState, getTokenState} from '../auth/authStore'
import {createSanityInstance, type SanityInstance} from '../store/createSanityInstance'
import {isTelemetryEnabled} from '../telemetry/environment'
import {drainPerformanceSummaries} from '../telemetry/performance'
import {getClient, getClientState} from './clientStore'

// Mock dependencies
vi.mock('@sanity/client')

vi.mock('../auth/authStore')

vi.mock('../telemetry/environment', () => ({
  isTelemetryEnabled: vi.fn(() => false),
}))

let instance: SanityInstance
let authMethod$: Subject<'cookie' | 'localstorage' | undefined>
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(isTelemetryEnabled).mockReturnValue(false)

  // Initialize Subjects ONCE per test run before mocks use them
  authMethod$ = new Subject<'cookie' | 'localstorage' | undefined>()

  vi.mocked(getTokenState).mockReturnValue({
    getCurrent: vi.fn().mockReturnValue('initial-token'),
    subscribe: vi.fn(),
    observable: new Subject(),
  })
  vi.mocked(getAuthMethodState).mockReturnValue({
    // Mock initial state value if needed by other parts of setup
    getCurrent: vi.fn().mockReturnValue(undefined),
    subscribe: vi.fn(),
    observable: authMethod$, // Consistently return the module-scope Subject
  })
  vi.mocked(createClient).mockImplementation(
    (clientConfig) => ({config: () => clientConfig}) as SanityClient,
  )
  instance = createSanityInstance({
    projectId: 'test-project',
    dataset: 'test-dataset',
  })
})

afterEach(() => {
  instance.dispose()
})

describe('clientStore', () => {
  describe('getClient', () => {
    it('should create a client with default configuration', () => {
      const client = getClient(instance, {apiVersion: '2024-11-12'})

      const defaultConfiguration = {
        useCdn: false,
        ignoreBrowserTokenWarning: true,
        allowReconfigure: false,
        requestTagPrefix: 'sanity.sdk',
        useProjectHostname: true,
        projectId: 'test-project',
        dataset: 'test-dataset',
        token: 'initial-token',
      }

      expect(vi.mocked(createClient)).toHaveBeenCalledWith({
        ...defaultConfiguration,
        apiVersion: '2024-11-12',
      })
      expect(client.config()).toEqual({
        ...defaultConfiguration,
        apiVersion: '2024-11-12',
      })
    })

    it('should pass staging apiHost when __SANITY_STAGING__ is true and no explicit apiHost', () => {
      vi.stubGlobal('__SANITY_STAGING__', true)

      getClient(instance, {apiVersion: '2024-11-12'})

      expect(vi.mocked(createClient)).toHaveBeenCalledWith(
        expect.objectContaining({
          apiHost: 'https://api.sanity.work',
        }),
      )

      vi.unstubAllGlobals()
    })

    it.each([
      [
        'to <projectId>.<apiHost> by default',
        undefined,
        'https://test-project.proxy.example/api/document/space/v2024-11-12',
      ],
      [
        'to apiHost as-is when useProjectHostname is false',
        false,
        'https://proxy.example/api/document/space/v2024-11-12',
      ],
    ])('should send project requests %s', async (_, useProjectHostname, url) => {
      const {createClient: createRealClient} =
        await vi.importActual<typeof import('@sanity/client')>('@sanity/client')
      const proxyInstance = createSanityInstance({
        projectId: 'test-project',
        dataset: 'test-dataset',
        useProjectHostname,
        auth: {apiHost: 'https://proxy.example/api/document/space'},
      })
      onTestFinished(() => proxyInstance.dispose())

      getClient(proxyInstance, {apiVersion: '2024-11-12'})

      expect(createRealClient(vi.mocked(createClient).mock.calls[0][0]).config().url).toBe(url)
    })

    it('should append instance requestTagPrefix under sanity.sdk', () => {
      const taggedInstance = createSanityInstance({
        projectId: 'test-project',
        dataset: 'test-dataset',
        requestTagPrefix: 'workbench',
      })
      onTestFinished(() => taggedInstance.dispose())

      const client = getClient(taggedInstance, {apiVersion: '2024-11-12'})

      expect(client.config().requestTagPrefix).toBe('sanity.sdk.workbench')
    })

    it('should allow per-client requestTagPrefix to override the instance prefix', () => {
      const taggedInstance = createSanityInstance({
        projectId: 'test-project',
        dataset: 'test-dataset',
        requestTagPrefix: 'workbench',
      })
      onTestFinished(() => taggedInstance.dispose())

      const client = getClient(taggedInstance, {
        apiVersion: '2024-11-12',
        requestTagPrefix: 'custom.prefix',
      })

      expect(client.config().requestTagPrefix).toBe('custom.prefix')
    })

    it('should cache clients separately when instances configure different requestTagPrefix values', () => {
      const workbenchInstance = createSanityInstance({
        projectId: 'test-project',
        dataset: 'test-dataset',
        requestTagPrefix: 'workbench',
      })
      onTestFinished(() => workbenchInstance.dispose())

      const defaultClient = getClient(instance, {apiVersion: '2024-11-12'})
      const workbenchClient = getClient(workbenchInstance, {apiVersion: '2024-11-12'})

      expect(defaultClient).not.toBe(workbenchClient)
      expect(defaultClient.config().requestTagPrefix).toBe('sanity.sdk')
      expect(workbenchClient.config().requestTagPrefix).toBe('sanity.sdk.workbench')
    })

    it('should throw when using disallowed configuration keys', () => {
      expect(() =>
        getClient(instance, {
          apiVersion: '2024-11-12',
          // @ts-expect-error Testing invalid key
          illegalKey: 'foo',
        }),
      ).toThrowError(/unsupported properties: illegalKey/)
    })

    it('should throw a helpful error when called without options', () => {
      expect(() =>
        // @ts-expect-error Testing missing options
        getClient(instance, undefined),
      ).toThrowError(/requires a configuration object with at least an "apiVersion" property/)
    })

    it('should throw a helpful error when called with null options', () => {
      expect(() =>
        // @ts-expect-error Testing null options
        getClient(instance, null),
      ).toThrowError(/requires a configuration object with at least an "apiVersion" property/)
    })

    it('should reuse clients with identical configurations', () => {
      const options = {apiVersion: '2024-11-12', useCdn: true}
      const client1 = getClient(instance, options)
      const client2 = getClient(instance, options)

      expect(client1).toBe(client2)
      expect(vi.mocked(createClient)).toHaveBeenCalledTimes(1)
    })

    it('should create new clients when configuration changes', () => {
      const client1 = getClient(instance, {apiVersion: '2024-11-12'})
      const client2 = getClient(instance, {apiVersion: '2023-08-01'})

      expect(client1).not.toBe(client2)
      expect(vi.mocked(createClient)).toHaveBeenCalledTimes(2)
    })
  })

  describe('token handling', () => {
    it('should reset clients when token changes', () => {
      // Initial client with first token
      const tokenState = getTokenState(instance)
      vi.mocked(tokenState.getCurrent).mockReturnValue('first-token')
      const client1 = getClient(instance, {apiVersion: '2024-11-12'})

      // Simulate token change
      vi.mocked(tokenState.getCurrent).mockReturnValue('new-token')
      const token$ = tokenState.observable as Subject<string>
      token$.next('new-token')

      // New client should be created with new token
      const client2 = getClient(instance, {apiVersion: '2024-11-12'})

      expect(client1).not.toBe(client2)
      expect(vi.mocked(createClient)).toHaveBeenCalledWith(
        expect.objectContaining({
          token: 'new-token',
        }),
      )
    })

    it('uses the new token before the client store hears of the change', () => {
      const tokenState = getTokenState(instance)
      getClient(instance, {apiVersion: '2024-11-12'})

      // the auth store has the new token, but has not notified the client store yet
      vi.mocked(tokenState.getCurrent).mockReturnValue('new-token')

      expect(getClient(instance, {apiVersion: '2024-11-12'}).config().token).toBe('new-token')
    })
  })

  describe('getClientState', () => {
    it('should provide a state source that emits client changes', async () => {
      // Get initial client state with a specific configuration
      const state = getClientState(instance, {apiVersion: '2024-11-12'})

      // Get initial client
      const initialClient = state.getCurrent()
      expect(initialClient).toBeDefined()

      // Setup a spy to track emissions from the observable
      const nextSpy = vi.fn()
      const subscription = state.observable.subscribe(nextSpy)

      // Should have emitted once initially
      expect(nextSpy).toHaveBeenCalledTimes(1)
      expect(nextSpy).toHaveBeenCalledWith(initialClient)

      // Simulate token change
      const tokenState = getTokenState(instance)
      vi.mocked(tokenState.getCurrent).mockReturnValue('updated-token')
      const token$ = tokenState.observable as Subject<string>
      token$.next('updated-token')

      // Should emit a new client instance
      expect(nextSpy).toHaveBeenCalledTimes(2)

      // The new client should be different from the initial one
      const updatedClient = nextSpy.mock.calls[1][0]
      expect(updatedClient).not.toBe(initialClient)

      // The updated client should have the new token
      expect(updatedClient.config()).toEqual(
        expect.objectContaining({
          token: 'updated-token',
        }),
      )

      // Clean up subscription
      subscription.unsubscribe()
    })
  })

  describe('resource handling', () => {
    it('should create resource when media library resource is provided and be projectless', () => {
      const client = getClient(instance, {
        apiVersion: '2024-11-12',
        resource: {mediaLibraryId: 'media-lib-123'},
      })

      expect(vi.mocked(createClient)).toHaveBeenCalledWith(
        expect.objectContaining({
          resource: {type: 'media-library', id: 'media-lib-123'},
          apiVersion: '2024-11-12',
        }),
      )
      // Client should be projectless - no projectId/dataset in config
      expect(client.config()).not.toHaveProperty('projectId')
      expect(client.config()).not.toHaveProperty('dataset')
      expect(client.config()).toEqual(
        expect.objectContaining({
          resource: {type: 'media-library', id: 'media-lib-123'},
        }),
      )
    })

    it('should create resource when canvas resource is provided and be projectless', () => {
      const client = getClient(instance, {
        apiVersion: '2024-11-12',
        resource: {canvasId: 'canvas-123'},
      })

      expect(vi.mocked(createClient)).toHaveBeenCalledWith(
        expect.objectContaining({
          resource: {type: 'canvas', id: 'canvas-123'},
          apiVersion: '2024-11-12',
        }),
      )
      // Client should be projectless - no projectId/dataset in config
      expect(client.config()).not.toHaveProperty('projectId')
      expect(client.config()).not.toHaveProperty('dataset')
      expect(client.config()).toEqual(
        expect.objectContaining({
          resource: {type: 'canvas', id: 'canvas-123'},
        }),
      )
    })

    it('should transform dataset resource to project-based config for now', () => {
      const client = getClient(instance, {
        apiVersion: '2024-11-12',
        resource: {projectId: 'source-project', dataset: 'source-dataset'},
      })

      expect(vi.mocked(createClient)).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'source-project',
          dataset: 'source-dataset',
        }),
      )
      expect(client.config()).toEqual(
        expect.objectContaining({
          projectId: 'source-project',
          dataset: 'source-dataset',
        }),
      )
    })

    it('should create different clients for different resources', () => {
      const client1 = getClient(instance, {
        apiVersion: '2024-11-12',
        resource: {projectId: 'source-project', dataset: 'source-dataset'},
      })
      const client2 = getClient(instance, {
        apiVersion: '2024-11-12',
        resource: {mediaLibraryId: 'media-lib-123'},
      })
      const client3 = getClient(instance, {
        apiVersion: '2024-11-12',
        resource: {canvasId: 'canvas-123'},
      })

      expect(client1).not.toBe(client2)
      expect(client2).not.toBe(client3)
      expect(client1).not.toBe(client3)
      expect(vi.mocked(createClient)).toHaveBeenCalledTimes(3)
    })

    it('should reuse clients with identical resource configurations', () => {
      const client1 = getClient(instance, {
        apiVersion: '2024-11-12',
        resource: {projectId: 'source-project', dataset: 'source-dataset'},
      })
      const client2 = getClient(instance, {
        apiVersion: '2024-11-12',
        resource: {projectId: 'source-project', dataset: 'source-dataset'},
      })

      expect(client1).toBe(client2)
      expect(vi.mocked(createClient)).toHaveBeenCalledTimes(1)
    })
  })

  describe('in an OAuth app', () => {
    let auth$: BehaviorSubject<Promise<{token: string} | undefined>>
    let oauthInstance: SanityInstance

    beforeEach(() => {
      auth$ = new BehaviorSubject(
        Promise.resolve<{token: string} | undefined>({token: 'initial-token'}),
      )
      vi.mocked(getClientAuthState).mockReturnValue({
        getCurrent: () => auth$.value,
        subscribe: vi.fn(),
        observable: auth$,
      })
      oauthInstance = createSanityInstance({
        projectId: 'test-project',
        dataset: 'test-dataset',
        auth: {oauth: {clientId: 'client', redirectUri: 'https://app.example.com/callback'}},
      })
      onTestFinished(() => oauthInstance.dispose())
    })

    it('gives clients the credential stream instead of the token', () => {
      getClient(oauthInstance, {apiVersion: '2024-11-12'})

      const [config] = vi.mocked(createClient).mock.calls[0]
      expect(config.auth).toBe(auth$)
      expect(config).not.toHaveProperty('token')
    })

    it('keeps the same client when the token changes', () => {
      const state = getClientState(oauthInstance, {apiVersion: '2024-11-12'})
      const nextSpy = vi.fn()
      const subscription = state.observable.subscribe(nextSpy)

      const token$ = getTokenState(oauthInstance).observable as Subject<string>
      token$.next('new-token')

      expect(nextSpy).toHaveBeenCalledTimes(1)
      expect(vi.mocked(createClient)).toHaveBeenCalledTimes(1)
      subscription.unsubscribe()
    })

    it('drops withCredentials, which the client rejects alongside the credential stream', () => {
      getClient(oauthInstance, {apiVersion: '2024-11-12', withCredentials: true})

      const [config] = vi.mocked(createClient).mock.calls[0]
      expect(config.auth).toBe(auth$)
      expect(config).not.toHaveProperty('withCredentials')
    })

    it('keeps the token when Studio config is also present, since Studio auth wins', () => {
      const studioInstance = createSanityInstance({
        projectId: 'test-project',
        dataset: 'test-dataset',
        studio: {},
        auth: {oauth: {clientId: 'client', redirectUri: 'https://app.example.com/callback'}},
      })
      onTestFinished(() => studioInstance.dispose())

      getClient(studioInstance, {apiVersion: '2024-11-12'})

      const [config] = vi.mocked(createClient).mock.calls[0]
      expect(config).toMatchObject({token: 'initial-token'})
      expect(config).not.toHaveProperty('auth')
    })

    it('uses a caller-supplied token instead of the credential stream', () => {
      getClient(oauthInstance, {apiVersion: '2024-11-12', token: 'caller-token'})

      const [config] = vi.mocked(createClient).mock.calls[0]
      expect(config).toMatchObject({token: 'caller-token'})
      expect(config).not.toHaveProperty('auth')
    })
  })

  describe('telemetry requestHandler', () => {
    it('attaches a telemetry requestHandler when telemetry is enabled', async () => {
      vi.mocked(isTelemetryEnabled).mockReturnValue(true)

      getClient(instance, {apiVersion: '2024-11-12'})

      const [config] = vi.mocked(createClient).mock.calls[0]
      expect(typeof config.requestHandler).toBe('function')

      await config.requestHandler!(
        {
          url: 'https://test-project.api.sanity.io/v2024-11-12/data/query/test-dataset',
          method: 'GET',
          tag: 'query',
        } as never,
        async () => ({result: []}),
      )

      expect(drainPerformanceSummaries(instance).api).toEqual([
        expect.objectContaining({
          tag: 'query',
          method: 'GET',
          useCdn: false,
          count: 1,
          errorCount: 0,
        }),
      ])
    })

    it('omits requestHandler when telemetry is disabled', () => {
      vi.mocked(isTelemetryEnabled).mockReturnValue(false)

      getClient(instance, {apiVersion: '2024-11-12'})

      const [config] = vi.mocked(createClient).mock.calls[0]
      expect(config).not.toHaveProperty('requestHandler')
    })
  })
})
