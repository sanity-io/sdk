import {defer, firstValueFrom} from 'rxjs'

import {getClientState} from '../client/clientStore'
import {type SanityInstance} from '../store/createSanityInstance'
import {defineFetcher} from '../store/fetcherStore'
import {API_VERSION, MAX_OAUTH_ACTORS_PER_REQUEST, OAUTH_ACTORS_BATCH_DELAY_MS} from './constants'
import {type OAuthActor} from './types'

interface OAuthActorRequest {
  id: string
  resolve: (actor: OAuthActor | null) => void
  reject: (error: unknown) => void
}

/**
 * Lookups waiting for their batch to be sent, one queue per SDK instance.
 */
const queues = new WeakMap<SanityInstance, OAuthActorRequest[]>()

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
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

function isReturnedActor(entry: unknown): entry is ReturnedActor {
  if (!isRecord(entry)) return false
  const id = entry['id']
  const type = entry['type']
  const displayName = entry['displayName']
  const imageUrl = entry['imageUrl']
  const verified = entry['verified']
  return (
    typeof id === 'string' &&
    typeof type === 'string' &&
    typeof displayName === 'string' &&
    (imageUrl == null || typeof imageUrl === 'string') &&
    (verified === undefined || typeof verified === 'boolean')
  )
}

function readActorList(response: unknown): unknown[] {
  if (!isRecord(response) || !Array.isArray(response['data'])) {
    throw new Error('OAuth actor lookup returned no list of actors')
  }
  return response['data']
}

function toActor(entry: ReturnedActor): OAuthActor {
  return {
    id: entry.id,
    type: entry.type,
    displayName: entry.displayName,
    imageUrl: entry.imageUrl ?? null,
    verified: entry.verified ?? false,
  }
}

/**
 * Indexes a batch response by actor id. An actor the list leaves out is absent.
 */
function actorsById(response: unknown, requestedIds: readonly string[]): Map<string, OAuthActor> {
  const list = readActorList(response)
  const byId = new Map<string, OAuthActor>()
  for (const entry of list) {
    if (!isReturnedActor(entry)) throw new Error('OAuth actor lookup returned an unexpected actor')
    if (requestedIds.includes(entry.id)) byId.set(entry.id, toActor(entry))
  }
  if (list.length > 0 && byId.size === 0) {
    throw new Error('OAuth actor lookup returned actors for none of the requested ids')
  }
  return byId
}

/**
 * Sends one batch request for at most {@link MAX_OAUTH_ACTORS_PER_REQUEST}
 * actors, then settles each waiting lookup from the actors the response names.
 */
async function sendBatch(instance: SanityInstance, batch: OAuthActorRequest[]): Promise<void> {
  const ids = [...new Set(batch.map(({id}) => id))]
  try {
    const client = await firstValueFrom(
      getClientState(instance, {apiVersion: API_VERSION, scope: 'global'}).observable,
    )
    const response = await firstValueFrom(
      client.observable.request<unknown>({
        method: 'POST',
        url: '/auth/oauth/clients/batch',
        body: {ids},
        tag: 'oauth.clients.get',
      }),
    )
    const byId = actorsById(response, ids)
    for (const request of batch) request.resolve(byId.get(request.id) ?? null)
  } catch (error) {
    for (const request of batch) request.reject(error)
  }
}

function flush(instance: SanityInstance): void {
  const queue = queues.get(instance) ?? []
  queues.delete(instance)
  for (let start = 0; start < queue.length; start += MAX_OAUTH_ACTORS_PER_REQUEST) {
    void sendBatch(instance, queue.slice(start, start + MAX_OAUTH_ACTORS_PER_REQUEST))
  }
}

/**
 * Queues one actor lookup and resolves once the batch carrying it is answered.
 */
function lookup(instance: SanityInstance, id: string): Promise<OAuthActor | null> {
  return new Promise((resolve, reject) => {
    const queue = queues.get(instance)
    if (queue) {
      queue.push({id, resolve, reject})
      return
    }
    queues.set(instance, [{id, resolve, reject}])
    setTimeout(() => flush(instance), OAUTH_ACTORS_BATCH_DELAY_MS)
  })
}

/**
 * Fetcher for one OAuth actor, by the id stored on a comment. Lookups requested
 * close together share one batch request. An actor a successful response leaves
 * out resolves to `null`.
 *
 * @beta
 */
export const oauthActors = defineFetcher<[id: string], OAuthActor | null>({
  name: 'oauthActors',
  getKey: (instance, id) => `${instance.instanceId}:${id}`,
  fetch: (instance) => (id) => defer(() => lookup(instance, id)),
  tags: (_data, id) => [{type: 'oauthActor', id}],
})
