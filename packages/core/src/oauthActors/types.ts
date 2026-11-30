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
   * The actor's icon, or `null` when it has none.
   */
  imageUrl: string | null
  /**
   * Whether the actor is verified.
   */
  verified: boolean
}
