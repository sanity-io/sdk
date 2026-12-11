/**
 * OAuth tokens issued by Sanity's OAuth token endpoint.
 *
 * @beta
 */
export interface OAuthTokens {
  accessToken: string
  tokenType: 'bearer'
  expiresIn: number
  expiresAt: Date
  refreshToken?: string
  /**
   * When the user signed in, in milliseconds since the epoch. A refresh keeps it, so every pair
   * from one sign-in shares it. Missing on tokens stored before it was recorded.
   */
  signedInAt?: number
}
