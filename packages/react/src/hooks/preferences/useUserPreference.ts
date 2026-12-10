import {
  type PreferenceKey,
  type UserPreference,
  userPreference,
  type UserPreferenceReadOptions,
} from '@sanity/sdk'

import {useOrganizationId} from '../dashboard/useOrganizationId'
import {createFetcherHook, type FetcherHookResult} from '../helpers/createFetcherHook'
import {useResolvedProjectId} from '../helpers/useResolvedProjectId'
import {useSignedInUserId} from './useSignedInUserId'

// Typed by key, as `useApplication` is by `include`: the cache holds every key's value in one type
const useUserPreferenceFetcher = createFetcherHook(userPreference) as <K extends PreferenceKey>(
  userId: string,
  key: K,
  options?: UserPreferenceReadOptions,
) => FetcherHookResult<UserPreference<K>>

/**
 * Reads a preference of the signed-in user. Suspends until the user and a value are known: the
 * value cached from the user's last visit, or else the API's. When the API can't be reached, it
 * shows the key's default, with the failure on `error`, and reads again until the API answers.
 * Change it with {@link useUpdateUserPreference}.
 *
 * The options say where to read, and only take the places the key is stored in. Without a
 * `projectId`, it uses the project of the nearest resource; without an `organizationId`, the
 * Dashboard's organization, which it waits for and follows when it changes. `shared: true` reads
 * the value everyone in the project or organization shares, where the key has one.
 * `resourceType` names the kind of resource, which a key stored in both projects and
 * organizations needs. `refetchInterval` sets how often (in ms) to poll for changes while
 * mounted, or `false` to turn off polling (defaults to 60 seconds).
 *
 * `data` says where the value comes from:
 *
 * - `isDefault`: nobody has set a value, so it's the key's default.
 * - `shared`: it's the value everyone in the resource shares, not the user's own.
 * - `resourceType`: the kind of resource it's stored in. Missing for the default, and for a value
 *   that applies everywhere, like the user's starred projects.
 * - `canEdit`: whether the user can change it where a change goes.
 *
 * @example
 * ```tsx
 * const {data} = useUserPreference('studio.structure-tool.layout.book')
 * return <p>Layout: {data.value}{data.isDefault && ' (default)'}</p>
 * ```
 * @beta
 * @returns The fetcher envelope `{data, isFetching, error, refetch}`.
 */
export function useUserPreference<K extends PreferenceKey>(
  key: K,
  options?: UserPreferenceReadOptions<K>,
): FetcherHookResult<UserPreference<K>> {
  const userId = useSignedInUserId()
  const projectId = useResolvedProjectId({projectId: options?.projectId})
  // The fetcher cache only sees a change in the params, so the organization comes in as one
  const dashboardOrganizationId = useOrganizationId()
  return useUserPreferenceFetcher(userId, key, {
    ...options,
    projectId,
    organizationId: options?.organizationId ?? dashboardOrganizationId,
  })
}
