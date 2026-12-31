import {getDashboardOrganizationId, type OrganizationBase, type SanityInstance} from '@sanity/sdk'
import {getTopicState, isMessageBusEnvironment, resolveTopic} from '@sanity/sdk/_internal'
import {useMemo, useSyncExternalStore} from 'react'

import {useSanityInstance} from '../context/useSanityInstance'

type CurrentOrganization = Pick<OrganizationBase, 'id' | 'name' | 'slug'> | null | undefined

/**
 * @beta
 *
 * A React hook that retrieves the dashboard organization ID that is currently selected in the Sanity Dashboard.
 *
 * Works in both Dashboard runtimes: it reads the `organizations.current` message bus topic when a
 * host has installed the bus, suspending until the Dashboard publishes it, and falls back to the
 * Comlink connection otherwise.
 *
 * @example
 * ```tsx
 * function DashboardComponent() {
 *   const orgId = useOrganizationId()
 *
 *   if (!orgId) return null
 *
 *   return <div>Organization ID: {String(orgId)}</div>
 * }
 * ```
 *
 * @category Dashboard
 * @returns The dashboard organization ID (string | undefined)
 */
export function useOrganizationId(): string | undefined {
  return useOptionalOrganizationId(useSanityInstance())
}

const disabled = {subscribe: () => () => {}, getCurrent: () => undefined}

/** Skip the Dashboard subscription and suspension when no inference is needed. */
export function useOptionalOrganizationId(
  instance: SanityInstance | undefined,
): string | undefined {
  // Like the other Dashboard hooks, it waits for the Dashboard to publish the organization
  if (
    instance &&
    isMessageBusEnvironment() &&
    getTopicState(instance, 'organizations.current').getCurrent() === undefined
  ) {
    throw resolveTopic(instance, 'organizations.current')
  }
  const {subscribe, getCurrent} = useMemo(() => {
    if (!instance) return disabled
    if (!isMessageBusEnvironment()) return getDashboardOrganizationId(instance)
    const source = getTopicState(instance, 'organizations.current')
    return {
      subscribe: source.subscribe,
      getCurrent: () => (source.getCurrent() as CurrentOrganization)?.id ?? undefined,
    }
  }, [instance])

  return useSyncExternalStore(subscribe, getCurrent)
}
