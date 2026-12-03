import {
  type DatasetHandle,
  type DocumentResource,
  getAllReleasesState,
  type ReleaseDocument,
  type ReleaseState,
  type SanityInstance,
  type StateSource,
} from '@sanity/sdk'
import {filter, firstValueFrom} from 'rxjs'

import {createStateSourceHook} from '../helpers/createStateSourceHook'
import {
  useNormalizedResourceOptions,
  type WithResourceNameSupport,
} from '../helpers/useNormalizedResourceOptions'

type AllReleasesStateOptions = {resource?: DocumentResource; state?: ReleaseState | ReleaseState[]}

type UseAllReleasesValue = {
  (options?: AllReleasesStateOptions): ReleaseDocument[]
}

const useAllReleasesValue: UseAllReleasesValue = createStateSourceHook({
  getState: getAllReleasesState as (
    instance: SanityInstance,
    options?: AllReleasesStateOptions,
  ) => StateSource<ReleaseDocument[]>,
  shouldSuspend: (instance: SanityInstance, options?: AllReleasesStateOptions) =>
    getAllReleasesState(instance, options ?? {}).getCurrent() === undefined,
  suspender: (instance: SanityInstance, options?: AllReleasesStateOptions) =>
    firstValueFrom(getAllReleasesState(instance, options ?? {}).observable.pipe(filter(Boolean))),
})

/**
 * Options for {@link useAllReleases}.
 * @public
 */
export interface UseAllReleasesOptions extends WithResourceNameSupport<DatasetHandle> {
  /**
   * Only return releases in this state, or in any of these states. Omit it to
   * return every release.
   *
   * @remarks
   * This matches the release document's `state` field exactly, so `'active'`
   * returns only releases whose state is `'active'`. That is narrower than
   * {@link useActiveReleases}, which also includes releases that are
   * scheduled or mid-transition. An empty array matches no releases.
   *
   * Without `state`, the hook returns every release, archived and published
   * ones included. The next major is planned to change that default to leave out
   * archived releases, so pass `state` explicitly if you depend on seeing them.
   */
  state?: ReleaseState | ReleaseState[]
}

/**
 * @public
 * @function
 *
 * Returns every release the dataset has — including `archived`, `published`,
 * and mid-transition states (`archiving`, `unarchiving`, `publishing`,
 * `scheduling`).
 *
 * Use this hook when you're building a release-management UI (listing
 * releases, surfacing lifecycle controls, etc.) so a release stays visible
 * across its full lifecycle — including after it's been published or
 * archived. For perspective / content queries, prefer
 * {@link useActiveReleases}, which filters to releases that still affect
 * what's queryable.
 *
 * Pass `state` to keep only the releases in a given lifecycle state, or in
 * any of a list of states.
 *
 * @param options - The resource to read releases from, and an optional
 * `state` filter.
 * @returns Every release for the current project, or only those matching
 * `state` when it's set, sorted to match the order used by
 * {@link useActiveReleases}.
 * @category Releases
 * @example
 * ```tsx
 * import {useAllReleases} from '@sanity/sdk-react'
 *
 * const releases = useAllReleases()
 * ```
 * @example Only published and archived releases
 * ```tsx
 * import {useAllReleases} from '@sanity/sdk-react'
 *
 * const pastReleases = useAllReleases({state: ['published', 'archived']})
 * ```
 */
export function useAllReleases(options?: UseAllReleasesOptions | undefined): ReleaseDocument[] {
  const normalizedOptions = useNormalizedResourceOptions(options ?? {})
  return useAllReleasesValue(normalizedOptions)
}
