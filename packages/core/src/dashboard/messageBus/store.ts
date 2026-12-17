import {getIsInDashboardState} from '../../auth/authStore'
import {createActionBinder} from '../../store/createActionBinder'
import {type SanityInstance} from '../../store/createSanityInstance'
import {defineStore} from '../../store/defineStore'
import {connectMessageBus, type MessageBusConnection} from './bus'
import {isMessageBusInstalled} from './environment'

interface DashboardMessageBusState {
  connection?: MessageBusConnection
}

const bindActionByInstance = createActionBinder<
  {name: string},
  [moduleId?: string, parentKey?: string]
>((instance) => ({name: instance.instanceId}))

const dashboardMessageBusStore = defineStore<DashboardMessageBusState>({
  name: 'dashboardMessageBus',
  getInitialState: () => ({}),
  // Runs when the instance is disposed, tearing down this window's connection.
  initialize:
    ({state}) =>
    () =>
      state.get().connection?.disconnect(),
})

const connectDashboardMessageBus = /*#__PURE__*/ bindActionByInstance(
  dashboardMessageBusStore,
  ({state}, moduleId?: string, parentKey?: string): MessageBusConnection | undefined => {
    const current = state.get().connection
    if (current) return current
    if (!isMessageBusInstalled()) return undefined
    const connection = connectMessageBus({moduleId, parentKey})
    if (!connection) return undefined
    state.set('connect', {connection})
    return connection
  },
)

/**
 * Returns the message bus connection for this instance, connecting on first call.
 *
 * @remarks
 * One connection is made per {@link SanityInstance}, carrying that window's
 * module identity and, when a host rendered it, its parent's key. The first
 * caller wins; later callers get the cached connection. When no host bus is
 * installed it returns `undefined` without caching, so a later call retries
 * once a host installs the bus. It throws for a disposed instance: its dispose
 * has already run, so nothing would close a new connection.
 * @internal
 */
export function getDashboardMessageBus(
  instance: SanityInstance,
  moduleId?: string,
  parentKey?: string,
): MessageBusConnection | undefined {
  if (instance.isDisposed()) {
    throw new Error(
      'Cannot connect to the Dashboard message bus: this Sanity instance was disposed when the Dashboard removed the app. Stop pending work, such as timers or awaited calls, when the app unmounts.',
    )
  }
  return connectDashboardMessageBus(instance, moduleId, parentKey)
}

/**
 * Returns the instance's message bus connection, or throws when no dashboard host has
 * installed a bus. `action` names what the caller was about to do, e.g. `read topic "x"`.
 * @internal
 */
export function requireDashboardMessageBus(
  instance: SanityInstance,
  action: string,
): MessageBusConnection {
  const messageBus = getDashboardMessageBus(instance)
  if (!messageBus) {
    throw new Error(`Cannot ${action} without an installed dashboard message bus`)
  }
  return messageBus
}

/**
 * Returns whether a dashboard hosts the instance, over Comlink or an installed message bus.
 *
 * @remarks
 * Answers "does a host own this session", not "has this instance connected yet". Callers
 * such as the login redirect run before {@link getDashboardMessageBus} has been called for
 * the instance, so this must not depend on the connection state.
 * @internal
 */
export function isDashboardEnvironment(instance: SanityInstance): boolean {
  return getIsInDashboardState(instance).getCurrent() || isMessageBusInstalled()
}
