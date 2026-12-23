import {map, switchMap} from 'rxjs'

import {getClientState} from '../client/clientStore'
import {type SanityInstance} from '../store/createSanityInstance'
import {type StateSource} from '../store/createStateSourceAction'
import {defineFetcher} from '../store/fetcherStore'
import {createBatchedRead} from '../utils/batchReads'
import {type OAuthActor, type OAuthActorState} from './types'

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
 * How long lookups wait for more ids before their batch is sent.
 */
const BATCH_DELAY_MS = 50

/**
 * The reasons the API gives for an id it cannot name. Each one resolves to `null`: the client is
 * missing or deleted, the id is not a URN, or the type has no answer yet.
 */
const UNNAMEABLE_REASONS = new Set(['not_found', 'gone', 'invalid', 'unsupported'])

/**
 * An entry in the batch response.
 */
interface ReturnedActor {
  id: string
  type: string
  displayName: string
  kind?: string
}

interface ActorBatchResponse {
  data: ReturnedActor[]
  omitted?: Array<{id: string; reason: string}>
}

const readTogether = createBatchedRead<ActorBatchResponse>({
  delayMs: BATCH_DELAY_MS,
  maxKeys: MAX_OAUTH_ACTORS_PER_REQUEST,
  send: (instance, _scope, ids) =>
    getClientState(instance, {apiVersion: API_VERSION, scope: 'global'}).observable.pipe(
      switchMap((client) =>
        client.observable.request<ActorBatchResponse>({
          method: 'POST',
          url: '/auth/oauth/clients/batch',
          body: {ids},
          tag: 'oauth.clients.get',
        }),
      ),
    ),
})

function toOAuthActor({id, type, displayName, kind}: ReturnedActor): OAuthActor {
  return {id, type, displayName, ...(kind === undefined ? {} : {kind})}
}

function actorFrom(response: ActorBatchResponse, id: string): OAuthActor | null {
  if (!Array.isArray(response?.data)) {
    throw new Error('OAuth actor lookup returned no list of actors')
  }
  const actor = response.data.find((entry) => entry.id === id)
  if (actor) return toOAuthActor(actor)
  const omitted = response.omitted?.find((entry) => entry.id === id)
  if (omitted && UNNAMEABLE_REASONS.has(omitted.reason)) return null
  if (omitted) throw new Error(`OAuth actor "${id}" is ${omitted.reason}`)
  throw new Error(`OAuth actor lookup returned nothing for "${id}"`)
}

/**
 * Fetcher for one OAuth actor, by the id stored on a comment. Lookups requested
 * close together share one batch request. An id the API cannot name resolves to
 * `null`: a missing or deleted client, an id that is not a URN, or a type with no
 * answer yet. An id the response never mentions rejects that one lookup.
 *
 * @internal
 */
export const oauthActor = defineFetcher<[id: string], OAuthActor | null>({
  name: 'oauthActor',
  getKey: (_instance, id) => id,
  fetch: (instance) => (id) =>
    readTogether(instance, 'clients', id).pipe(map((response) => actorFrom(response, id))),
  tags: (_data, id) => [{type: 'oauthActor', id}],
})

/**
 * Gets the state of one OAuth actor lookup, by the ID stored on a comment, for a
 * caller that cannot suspend. Lookups requested close together share one batch
 * request.
 *
 * The actor is `null` when the API cannot name it: a missing or deleted client, or
 * an ID the API does not resolve. A lookup that fails settles on the `error`
 * status.
 *
 * @example
 * ```ts
 * const source = getOAuthActorState(instance, actorId)
 * const unsubscribe = source.subscribe(() => {
 *   const {status, data} = source.getCurrent()
 *   if (status === 'success' && data) console.log(`via ${data.displayName}`)
 * })
 * ```
 *
 * @beta
 */
export function getOAuthActorState(
  instance: SanityInstance,
  actorId: string,
): StateSource<OAuthActorState> {
  return oauthActor.getState(instance, actorId)
}
