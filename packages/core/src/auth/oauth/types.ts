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
   * When the refresh token times out, from the token endpoint's `refresh_token_timeout`. A
   * refresh that keeps the refresh token keeps this time. Missing when the endpoint didn't send one.
   */
  refreshTokenExpiresAt?: Date
  /**
   * When the user signed in, in milliseconds since the epoch. A refresh keeps it, so every pair
   * from one sign-in shares it. Missing on tokens stored before it was recorded.
   */
  signedInAt?: number
  /**
   * A random id of the sign-in, kept by every refresh, so every pair from one sign-in shares it
   * and two sign-ins never do. Missing on tokens stored before it was recorded.
   */
  signInId?: string
}
