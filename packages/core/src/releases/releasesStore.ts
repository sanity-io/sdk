import {type ReleaseDocument} from '@sanity/client'
import {map} from 'rxjs'

import {type DocumentResource} from '../config/sanityConfig'
import {bindActionByResource, type BoundResourceKey} from '../store/createActionBinder'
import {type SanityInstance} from '../store/createSanityInstance'
import {createStateSourceAction, type StateSource} from '../store/createStateSourceAction'
import {defineStore, type StoreContext} from '../store/defineStore'
import {observeReleases} from './observeReleases'
import {sortReleases} from './utils/sortReleases'

const ARCHIVED_RELEASE_STATES = ['archived', 'published']
const STABLE_EMPTY_RELEASES: ReleaseDocument[] = []

/**
 * Lifecycle states a release document can be in. Mirrors the server's
 * `ReleaseState`.
 * @beta
 */
export type ReleaseState =
  | 'active'
  | 'archiving'
  | 'unarchiving'
  | 'archived'
  | 'published'
  | 'publishing'
  | 'scheduled'
  | 'scheduling'

export interface ReleasesStoreState {
  activeReleases?: ReleaseDocument[]
  allReleases?: ReleaseDocument[]
  error?: unknown
  fetchError?: unknown
}

export const releasesStore = defineStore<ReleasesStoreState, BoundResourceKey>({
  name: 'Releases',
  // Empty rather than undefined, so the React hooks do not suspend on first load. A
  // reconnect keeps whatever was last known until the fetch returns.
  getInitialState: (): ReleasesStoreState => ({
    activeReleases: STABLE_EMPTY_RELEASES,
    allReleases: STABLE_EMPTY_RELEASES,
  }),
  upstream: (context) => subscribeToReleases(context),
})

/**
 * Get the active releases from the store.
 * @internal
 */
const _getActiveReleasesState = bindActionByResource(
  releasesStore,
  createStateSourceAction({
    selector: ({state}) => {
      if (state.error ?? state.fetchError) throw state.error ?? state.fetchError
      return state.activeReleases
    },
  }),
)

/**
 * Get the active releases from the store.
 * @internal
 */
export const getActiveReleasesState = (
  instance: SanityInstance,
  options?: {resource?: DocumentResource},
): StateSource<ReleaseDocument[] | undefined> =>
  // bindActionByResource keyFn destructures { resource } from the first param, so pass {} when no options
  _getActiveReleasesState(instance, options ?? {})

/**
 * Options for {@link getAllReleasesState}.
 * @internal
 */
interface AllReleasesStateOptions {
  resource?: DocumentResource
  /**
   * Only return releases in this state, or in any of these states. Omit it to
   * return every release.
   */
  state?: ReleaseState | ReleaseState[]
}

// Filtered lists are cached per `allReleases` array and requested states, so a
// selector run against unchanged releases returns the same array. React's
// `useSyncExternalStore` needs that stable reference, and `distinctUntilChanged`
// relies on it to skip emissions.
const filteredReleasesCache = new WeakMap<ReleaseDocument[], Map<string, ReleaseDocument[]>>()

function filterReleasesByState(
  releases: ReleaseDocument[],
  state: ReleaseState | ReleaseState[],
): ReleaseDocument[] {
  const states = new Set(Array.isArray(state) ? state : [state])
  const cacheKey = [...states].sort().join(',')

  let byStates = filteredReleasesCache.get(releases)
  if (!byStates) {
    byStates = new Map()
    filteredReleasesCache.set(releases, byStates)
  }

  let filtered = byStates.get(cacheKey)
  if (!filtered) {
    filtered = releases.filter((release) => states.has(release.state))
    byStates.set(cacheKey, filtered)
  }
  return filtered
}

/**
 * Get every release in the store, including archived and published.
 * @internal
 */
const _getAllReleasesState = bindActionByResource(
  releasesStore,
  createStateSourceAction({
    selector: ({state}, options: AllReleasesStateOptions) => {
      if (state.error ?? state.fetchError) throw state.error ?? state.fetchError
      if (!state.allReleases || options.state === undefined) return state.allReleases
      return filterReleasesByState(state.allReleases, options.state)
    },
  }),
)

/**
 * Get every release in the store, including archived and published. Pass
 * `state` to keep only the releases in that state, or in any of a list of
 * states.
 * @internal
 */
export const getAllReleasesState = (
  instance: SanityInstance,
  options?: AllReleasesStateOptions,
): StateSource<ReleaseDocument[] | undefined> => _getAllReleasesState(instance, options ?? {})

const subscribeToReleases = ({
  instance,
  state,
  key: {resource},
}: StoreContext<ReleasesStoreState, BoundResourceKey>) => {
  const releases$ = observeReleases(instance, {
    resource,
    // Surface CORS errors as store state instead of erroring the stream so
    // they can be handled by the Cors Error component
    onCorsError: (error) => state.set('setError', {error}),
    onError: (fetchError) => state.set('setFetchError', {fetchError}),
  })
  return releases$
    .pipe(
      map((releases) => {
        // logic here mirrors that of studio:
        // https://github.com/sanity-io/sanity/blob/156e8fa482703d99219f08da7bacb384517f1513/packages/sanity/src/core/releases/store/useActiveReleases.ts#L29
        const sorted = sortReleases(releases ?? STABLE_EMPTY_RELEASES).reverse()
        state.set('setReleases', {
          allReleases: sorted,
          activeReleases: sorted.filter(
            (release) => !ARCHIVED_RELEASE_STATES.includes(release.state),
          ),
          fetchError: undefined,
        })
      }),
    )
    .subscribe({error: (error) => state.set('setError', {error})})
}
