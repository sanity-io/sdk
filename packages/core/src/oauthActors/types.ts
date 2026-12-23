/**
 * An OAuth actor that wrote a change on a user's behalf, such as an MCP server
 * or an app.
 *
 * @beta
 */
export interface OAuthActor {
  /**
   * The actor's ID, as stored on a comment in `createdByActorId`.
   */
  id: string
  /**
   * The kind of actor, as the API reports it.
   */
  type: string
  /**
   * The actor's name, for showing to readers.
   */
  displayName: string
  /**
   * What the client is: `'studio'` marks a Studio's own client, and `'application'`
   * marks an app or agent. Older API responses omit it. It is a string so that a new
   * kind is not a breaking change.
   */
  kind?: string
}

/**
 * The state of one OAuth actor lookup, discriminated on `status`.
 *
 * `data` is the actor, or `null` when the API cannot name it: a missing or
 * deleted client, or an ID the API does not resolve. `error` on the `success`
 * arm is the most recent background failure, while the actor still renders.
 *
 * @beta
 */
export type OAuthActorState =
  | {
      /** No answer yet: the lookup has not been sent or is still in flight. */
      status: 'pending'
      data: undefined
      error: undefined
    }
  | {
      /** The actor, or `null` when the API cannot name it. */
      status: 'success'
      data: OAuthActor | null
      error: unknown
    }
  | {
      /** The lookup failed and there is no answer to show. */
      status: 'error'
      data: undefined
      error: unknown
    }
