import {getDashboardOrganizationId, type OrganizationBase, type SanityInstance} from '@sanity/sdk'
import {getTopicState, isMessageBusEnvironment, resolveTopic} from '@sanity/sdk/_internal'
import {useEffect, useMemo, useSyncExternalStore} from 'react'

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

/** Wait only when the Dashboard has not published an organization (null means none). */
export function pendingOrganization(instance: SanityInstance): Promise<void> | undefined {
  if (
    isMessageBusEnvironment() &&
    getTopicState(instance, 'organizations.current').getCurrent() === undefined
  ) {
    return resolveTopic(instance, 'organizations.current')
  }
  return undefined
}

const inactive = {subscribe: () => () => {}, getCurrent: () => undefined}

/** Skip Dashboard reads and subscriptions for hooks that need no inferred resources. */
export function useOptionalOrganizationId(instance?: SanityInstance): string | undefined {
  const pending = instance && pendingOrganization(instance)
  if (pending) throw pending
  return useCurrentOrganization(instance, true) ?? undefined
}

/** Undefined means the Dashboard is still loading; null means no organization is available. */
export function useOrganizationSnapshot(instance?: SanityInstance): string | null | undefined {
  const id = useCurrentOrganization(instance, false)
  useEffect(() => {
    if (instance && id === undefined && isMessageBusEnvironment()) {
      void resolveTopic(instance, 'organizations.current')
    }
  }, [instance, id])
  return id
}

function useCurrentOrganization(instance: SanityInstance | undefined, suspend: boolean) {
  const {subscribe, getCurrent} = useMemo(() => {
    if (!instance) return inactive
    if (!isMessageBusEnvironment()) {
      const source = getDashboardOrganizationId(instance)
      return {subscribe: source.subscribe, getCurrent: () => source.getCurrent() ?? null}
    }
    const source = getTopicState(instance, 'organizations.current')
    return {
      subscribe: source.subscribe,
      getCurrent: () => {
        try {
          const org = source.getCurrent() as CurrentOrganization
          return org === null ? null : org?.id
        } catch (error) {
          if (suspend) throw error
          return null
        }
      },
    }
  }, [instance, suspend])

  return useSyncExternalStore(subscribe, getCurrent)
}
