import {
  BehaviorSubject,
  debounceTime,
  map,
  type Observable,
  share,
  switchMap,
  take,
  tap,
} from 'rxjs'

import {getClientState} from '../client/clientStore'
import {type SanityInstance} from '../store/createSanityInstance'
import {defineFetcher} from '../store/fetcherStore'
import {type OAuthActor} from './types'

/**
 * The dated API version the client lookup is pinned to, so a change to the
 * API does not change what the SDK sends.
 */
const API_VERSION = 'v2026-11-25'

/**
 * The most client ids one batch request carries. A later id starts a new read.
 */
const MAX_OAUTH_ACTORS_PER_REQUEST = 100

/**
 * The same window the preference reads batch in, so the stores batch alike.
 */
const BATCH_DELAY_MS = 50

interface Read {
  ids: Set<string>
  /** Emits each time an id joins, so the window starts again. */
  joined: BehaviorSubject<void>
  answer: Observable<ActorBatchResponse>
}

/**
 * An entry in the batch response. `imageUrl` and `verified` may be left off.
 */
interface ReturnedActor {
  id: string
  type: string
  displayName: string
  imageUrl?: string | null
  verified?: boolean
}

interface ActorBatchResponse {
  data: ReturnedActor[]
  omitted?: Array<{id: string; reason: string}>
}

// One open read per instance. The answer is shared, so the cache stopping one
// id's read does not cancel it for the others.
const reads = new WeakMap<SanityInstance, Read>()

function toActor(entry: ReturnedActor): OAuthActor {
  return {
    id: entry.id,
    type: entry.type,
    displayName: entry.displayName,
    imageUrl: entry.imageUrl ?? null,
    verified: entry.verified ?? false,
  }
}

function actorFrom(response: ActorBatchResponse, id: string): OAuthActor | null {
  if (!Array.isArray(response?.data)) {
    throw new Error('OAuth actor lookup returned no list of actors')
  }
  const actor = response.data.find((entry) => entry.id === id)
  if (actor) return toActor(actor)
  const omitted = response.omitted?.find((entry) => entry.id === id)
  // A client that is missing or deleted is the same to a reader: no name to show.
  if (omitted?.reason === 'not_found' || omitted?.reason === 'gone') return null
  if (omitted) throw new Error(`OAuth actor "${id}" is ${omitted.reason}`)
  throw new Error(`OAuth actor lookup returned nothing for "${id}"`)
}

/**
 * Queues `id` onto the instance's open read. Ids that arrive within
 * {@link BATCH_DELAY_MS} share one request, and a read stops at
 * {@link MAX_OAUTH_ACTORS_PER_REQUEST}.
 */
function readTogether(instance: SanityInstance, id: string): Observable<OAuthActor | null> {
  let read = reads.get(instance)
  if (!read) {
    const ids = new Set<string>()
    const joined = new BehaviorSubject<void>(undefined)
    const created: Read = {
      ids,
      joined,
      answer: joined.pipe(
        debounceTime(BATCH_DELAY_MS),
        take(1),
        tap(() => {
          if (reads.get(instance) === created) reads.delete(instance)
        }),
        switchMap(() =>
          getClientState(instance, {apiVersion: API_VERSION, scope: 'global'}).observable.pipe(
            switchMap((client) =>
              client.observable.request<ActorBatchResponse>({
                method: 'POST',
                url: '/auth/oauth/clients/batch',
                body: {ids: [...ids]},
                tag: 'oauth.clients.get',
              }),
            ),
          ),
        ),
        share(),
      ),
    }
    read = created
    reads.set(instance, read)
  }

  if (!read.ids.has(id)) {
    read.ids.add(id)
    // The next id starts a new read. This one already holds the limit.
    if (read.ids.size >= MAX_OAUTH_ACTORS_PER_REQUEST) reads.delete(instance)
    read.joined.next()
  }

  return read.answer.pipe(map((response) => actorFrom(response, id)))
}

/**
 * Fetcher for one OAuth actor, by the id stored on a comment. Lookups requested
 * close together share one batch request. A client the response reports as
 * `not_found` or `gone` resolves to `null`. An `invalid` or `unsupported` id,
 * or an id the response never mentions, rejects that one lookup.
 *
 * Public, unlike the other fetchers: a caller that cannot suspend, such as a
 * comment list, subscribes to `getState` directly. `useOAuthActor` suspends.
 *
 * @beta
 */
export const oauthActor = defineFetcher<[id: string], OAuthActor | null>({
  name: 'oauthActor',
  getKey: (_instance, id) => id,
  fetch: (instance) => (id) => readTogether(instance, id),
  tags: (_data, id) => [{type: 'oauthActor', id}],
})
