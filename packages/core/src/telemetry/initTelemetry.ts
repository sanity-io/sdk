import {
  catchError,
  concatMap,
  debounceTime,
  defer,
  EMPTY,
  finalize,
  from,
  merge,
  of,
  tap,
} from 'rxjs'

import {type getStudioAuthSource} from '../auth/authMode'
import {
  forgetSentOAuthEvents,
  getKeptOAuthEvents,
  recordOAuthTelemetryConsent,
} from '../auth/oauth/oauthActions'
import {oauthEventKept$} from '../auth/oauth/oauthTelemetry'
import {type SanityConfig} from '../config/sanityConfig'
import {type SanityInstance} from '../store/createSanityInstance'
import {createLogger} from '../utils/logger'
import {getTelemetryEnvironment} from './environment'
import {type TelemetryManager} from './telemetryManager'

const DEFAULT_TELEMETRY_API_VERSION = '2024-11-12'

const logger = createLogger('telemetry')

/**
 * How long a kept OAuth event waits before it is sent. A sign-out or a redirect to sign-in takes
 * the token away in that time, so the event stays kept for the next sign-in rather than going out
 * without a token.
 */
const OAUTH_EVENT_SEND_DELAY_MS = 1000
/** Every instance in a page reads the same kept events, so one sends them at a time. */
let sendingOAuthEvents = false

/**
 * Per-instance map of active telemetry managers. Allows the React
 * package (and other consumers) to look up the manager for a given
 * instance and log hook usage / errors without importing the full
 * telemetry module themselves.
 *
 * @internal
 */
const telemetryManagers = new WeakMap<SanityInstance, TelemetryManager>()
const pendingHooks = new WeakMap<SanityInstance, Set<string>>()
const initInFlight = new WeakSet<SanityInstance>()

/** How the instance authenticates, as telemetry reports it. */
function telemetryAuthMethod(
  config: SanityConfig,
  studioAuthSource: ReturnType<typeof getStudioAuthSource>,
): string {
  if (config.auth?.token) return 'token'
  if (!studioAuthSource) return 'default'
  // `studio` stays the name for a token source, so the series goes on
  return 'auth' in studioAuthSource ? 'studio-auth' : 'studio'
}

/**
 * Initializes telemetry for a SDK instance if the runtime environment
 * qualifies. The environment is resolved by `getTelemetryEnvironment()`:
 *
 * - `'development'` — local dev servers (`localhost` / `127.0.0.1`, or
 *   Node with `NODE_ENV=development`). This is the original opt-in
 *   surface.
 * - `'production'` — apps deployed to Sanity-controlled domains
 *   (e.g. `*.sanity.studio`, the dashboard). End users are
 *   authenticated Sanity users with Populus consent records, so we
 *   apply the same consent gate as the Studio's `telemetry-sink`.
 *
 * Apps on customer-controlled domains return `null` and skip telemetry
 * entirely.
 *
 * `telemetryManager` and `clientStore` are dynamically imported so the
 * telemetry code path stays out of production bundles for apps that
 * don't qualify. Only the lightweight environment check runs at boot.
 *
 * The `projectId` must be passed explicitly because the resource
 * configuration is typically set by the React layer after the
 * instance has already been created. An instance configured with an
 * `organizationId` can start without one, as the Dashboard's own
 * instance does.
 *
 * @internal
 */
export function initTelemetry(instance: SanityInstance, projectId?: string): void {
  const environment = getTelemetryEnvironment()
  if (!environment) {
    logger.trace('initTelemetry skipped: environment not eligible', {internal: true})
    return
  }
  if (!projectId && !instance.config.organizationId) {
    logger.trace('initTelemetry skipped: no projectId or organizationId', {internal: true})
    return
  }
  if (telemetryManagers.has(instance) || initInFlight.has(instance)) {
    return
  }
  initInFlight.add(instance)

  logger.debug('initializing telemetry', {projectId, environment})

  Promise.all([
    import('./telemetryManager'),
    import('../client/clientStore'),
    import('../auth/authStore'),
    import('../auth/authMode'),
  ])
    .then(async ([{createTelemetryManager}, {getClient}, {getTokenState}, authMode]) => {
      if (instance.isDisposed()) {
        initInFlight.delete(instance)
        logger.debug('telemetry skipped: instance disposed before imports resolved')
        return
      }

      // Wait for the auth store to resolve a token. The client needs a
      // Bearer token for the consent check and batch POSTs. If the token
      // is already available (e.g. static token config), this resolves
      // immediately. For OAuth/localStorage discovery it waits for the
      // first emission. For unauthenticated apps the promise never
      // resolves, which is fine since telemetry requires auth anyway.
      const token = getTokenState(instance).getCurrent()
      logger.trace('auth token check', {tokenPresent: !!token, internal: true})

      if (!token) {
        logger.debug('waiting for auth token')
        const hasToken = await new Promise<boolean>((resolve) => {
          if (instance.isDisposed()) return resolve(false)
          const cleanup = {unsubscribe: () => {}}
          const unsub = instance.onDispose(() => {
            cleanup.unsubscribe()
            resolve(false)
          })
          // The token observable is a `shareReplay({bufferSize: 1, refCount: true})`
          // (see `createStateSourceAction`), so it can deliver a buffered value
          // synchronously while we're still inside `.subscribe(cb)`. At that
          // moment `sub` is in the TDZ, so the callback can't reach it. We
          // gate on a `received` flag and let the post-subscribe block do the
          // unsubscribe in the sync-emission case.
          let received = false
          const sub = getTokenState(instance).observable.subscribe((t) => {
            if (received || !t) return
            received = true
            logger.debug('auth token received')
            unsub()
            resolve(true)
            cleanup.unsubscribe()
          })
          cleanup.unsubscribe = () => sub.unsubscribe()
          if (received) cleanup.unsubscribe()
        })
        if (!hasToken || instance.isDisposed()) {
          initInFlight.delete(instance)
          logger.debug('telemetry skipped: no token resolved or instance disposed')
          return
        }
      }

      const config = instance.config
      const {organizationId} = config
      const perspective = typeof config.perspective === 'string' ? config.perspective : 'published'
      // Studio instances can use explicit tokens. Keep runtime context independent of auth.
      const runtimeContext = authMode.isStudioConfig(config) ? 'studio' : 'app'
      const authMethod = telemetryAuthMethod(config, authMode.getStudioAuthSource(config))

      const manager = createTelemetryManager({
        sessionId: instance.instanceId,
        getClient: () => getClient(instance, {apiVersion: DEFAULT_TELEMETRY_API_VERSION}),
        hasToken: () => Boolean(getTokenState(instance).getCurrent()),
        projectId,
        environment,
        authMethod,
        runtimeContext,
      })

      const consented = await manager.checkConsent()
      logger.debug('consent check complete', {consented})
      initInFlight.delete(instance)
      // Checked before recording consent: a disposed instance may have been the auth store's last
      // user, and an action would rebuild the store for it
      if (instance.isDisposed()) {
        manager.dispose()
        return
      }
      recordOAuthTelemetryConsent(instance, consented)
      if (!consented) {
        manager.dispose()
        return
      }

      telemetryManagers.set(instance, manager)

      const buffered = pendingHooks.get(instance)
      if (buffered) {
        logger.debug('flushing buffered hooks', {hooks: Array.from(buffered)})
        for (const hookName of buffered) {
          manager.logHookFirstUsed(hookName)
        }
        pendingHooks.delete(instance)
      }

      logger.info('telemetry session started', {
        projectId,
        organizationId,
        perspective,
        authMethod,
        runtimeContext,
        environment,
      })
      manager.logSessionStarted({
        projectId,
        organizationId,
        perspective,
      })

      // OAuth events stay kept in storage until the intake has them. Those kept while signed out
      // go once the next sign-in starts telemetry, in any tab, and the rest shortly after they
      // happen. They're read as each send starts, so a send waiting for another doesn't repeat it,
      // and what one instance is sending isn't sent by another.
      const oauthEvents = merge(
        of(undefined),
        oauthEventKept$.pipe(debounceTime(OAUTH_EVENT_SEND_DELAY_MS)),
      )
        .pipe(
          concatMap(() =>
            defer(() => {
              if (sendingOAuthEvents || !getTokenState(instance).getCurrent()) return EMPTY
              const events = getKeptOAuthEvents(instance)
              if (!events.length) return EMPTY
              sendingOAuthEvents = true
              return from(manager.sendOAuthEvents(events)).pipe(
                tap(() => forgetSentOAuthEvents(instance, events)),
                finalize(() => {
                  sendingOAuthEvents = false
                }),
              )
            }).pipe(
              // Still kept, for the next sign-in or the next event
              catchError(() => EMPTY),
            ),
          ),
        )
        .subscribe()

      instance.onDispose(() => {
        oauthEvents.unsubscribe()
        manager.endSession()
        telemetryManagers.delete(instance)
        logger.debug('telemetry session ended')
      })
    })
    .catch((err) => {
      initInFlight.delete(instance)
      logger.warn('telemetry init failed', {error: err})
    })
}

/**
 * Retrieves the telemetry manager for an instance, if one exists.
 * Returns undefined when telemetry is disabled or not yet initialized.
 *
 * @internal
 */
export function getTelemetryManager(instance: SanityInstance): TelemetryManager | undefined {
  return telemetryManagers.get(instance)
}

/**
 * Record a hook name for an instance. If the telemetry manager is
 * already initialized the event is logged immediately. Otherwise
 * the name is buffered and flushed when init completes.
 *
 * @internal
 */
export function trackHookMounted(instance: SanityInstance, hookName: string): void {
  if (!getTelemetryEnvironment()) return

  const manager = findManager(instance)
  if (manager) {
    logger.trace('hook mounted (logged)', {hookName, internal: true})
    manager.logHookFirstUsed(hookName)
    return
  }

  const root = getRootInstance(instance)
  let hooks = pendingHooks.get(root)
  if (!hooks) {
    hooks = new Set()
    pendingHooks.set(root, hooks)
  }
  if (!hooks.has(hookName)) {
    logger.trace('hook mounted (buffered)', {hookName, internal: true})
  }
  hooks.add(hookName)
}

function findManager(instance: SanityInstance): TelemetryManager | undefined {
  return telemetryManagers.get(instance)
}

function getRootInstance(instance: SanityInstance): SanityInstance {
  return instance
}
