import {oauthActor} from '@sanity/sdk'

import {createFetcherHook} from '../helpers/createFetcherHook'

/**
 * Returns the OAuth actor that wrote a change on a user's behalf, such as the
 * MCP server or app that wrote a comment. Lookups made close together share
 * one request.
 *
 * @category OAuth actors
 * @param actorId - The actor's ID, for example a comment's `createdByActorId`
 * @returns A {@link FetcherHookResult} whose `data` is the actor, or `null`
 *   when the client is missing or was deleted
 * @example
 * ```tsx
 * function ViaActor({actorId}: {actorId: string}) {
 *   const {data: actor} = useOAuthActor(actorId)
 *   return actor ? <span>via {actor.displayName}</span> : null
 * }
 * ```
 * @beta
 * @function
 */
export const useOAuthActor = createFetcherHook(oauthActor)
