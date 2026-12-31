import {type SanityClient} from '@sanity/client'

import {resolveRequestTagPrefix} from '../../utils/requestTagPrefix'
import {type AuthStoreState} from '../authStore'
import {type OAuthTokens} from './types'

/** The token endpoint's JSON response shape. */
export interface TokenEndpointResponse {
  access_token: string
  token_type: string
  expires_in: number
  refresh_token?: string
  /** Seconds until the refresh token expires. */
  refresh_token_timeout?: number
}

type AuthOptions = AuthStoreState['options']

/** Auth store options narrowed to an instance configured for OAuth. */
export type ConfiguredOAuthOptions = AuthOptions & {oauth: NonNullable<AuthOptions['oauth']>}

/** Builds the RFC 8707 resource indicator for an organisation. */
function getResourceIndicator(organizationId: string): string {
  return `urn:io.sanity:organization:${organizationId}`
}

/**
 * Appends the RFC 8707 `resource` indicator to `params` when an organisation
 * id is configured. Without one, the request is left unscoped.
 */
export function appendResourceIndicator(
  params: URLSearchParams,
  oauth: ConfiguredOAuthOptions['oauth'],
): void {
  if (oauth.organizationId) {
    params.append('resource', getResourceIndicator(oauth.organizationId))
  }
}

/**
 * Serialises tokens for storage, converting `expiresAt` to an ISO string.
 *
 * @internal
 */
export function serializeTokens(tokens: OAuthTokens): string {
  return JSON.stringify({
    accessToken: tokens.accessToken,
    tokenType: tokens.tokenType,
    expiresIn: tokens.expiresIn,
    expiresAt: tokens.expiresAt.toISOString(),
    ...(tokens.refreshToken !== undefined && {refreshToken: tokens.refreshToken}),
    ...(tokens.refreshTokenExpiresAt !== undefined && {
      refreshTokenExpiresAt: tokens.refreshTokenExpiresAt.toISOString(),
    }),
    ...(tokens.signedInAt !== undefined && {signedInAt: tokens.signedInAt}),
    ...(tokens.signInId !== undefined && {signInId: tokens.signInId}),
  })
}

/** The persisted JSON shape of {@link OAuthTokens}, with its dates as ISO strings. */
interface SerializedOAuthTokens extends Omit<OAuthTokens, 'expiresAt' | 'refreshTokenExpiresAt'> {
  expiresAt: string
  refreshTokenExpiresAt?: string
}

/**
 * Parses persisted token JSON back into {@link OAuthTokens}. Returns `null`
 * when the value is missing or malformed, including an `expiresAt` that does
 * not parse to a valid date (an `Invalid Date` would otherwise read as never
 * expiring, since `NaN <= now` is always `false`).
 *
 * @internal
 */
export function deserializeTokens(raw: string | null): OAuthTokens | null {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('accessToken' in parsed) ||
      typeof (parsed as SerializedOAuthTokens).accessToken !== 'string' ||
      !('expiresAt' in parsed) ||
      typeof (parsed as SerializedOAuthTokens).expiresAt !== 'string'
    ) {
      return null
    }
    const value = parsed as SerializedOAuthTokens
    const expiresAt = new Date(value.expiresAt)
    if (Number.isNaN(expiresAt.getTime())) return null
    return {
      accessToken: value.accessToken,
      tokenType: 'bearer',
      expiresIn: value.expiresIn,
      expiresAt,
      ...(value.refreshToken !== undefined && {refreshToken: value.refreshToken}),
      ...(typeof value.refreshTokenExpiresAt === 'string' && {
        refreshTokenExpiresAt: new Date(value.refreshTokenExpiresAt),
      }),
      ...(typeof value.signedInAt === 'number' && {signedInAt: value.signedInAt}),
      ...(typeof value.signInId === 'string' && {signInId: value.signInId}),
    }
  } catch {
    return null
  }
}

/**
 * Reads the store options, throwing when the instance was not configured for
 * OAuth.
 */
export function getOAuthOptions(state: AuthStoreState): ConfiguredOAuthOptions {
  const {options} = state
  if (!options.oauth) {
    throw new Error('OAuth is not configured on this instance (missing `auth.oauth`).')
  }
  return options as ConfiguredOAuthOptions
}

/** Creates a client for the (unauthenticated) public OAuth token/revoke calls. */
export function createOAuthClient(
  options: AuthOptions,
  requestTagPrefix: string = resolveRequestTagPrefix(undefined, 'auth'),
): SanityClient {
  return options.clientFactory({
    apiVersion: 'v1',
    requestTagPrefix,
    useProjectHostname: false,
    useCdn: false,
    ...(options.apiHost && {apiHost: options.apiHost}),
  })
}

/** POSTs form-encoded params to the OAuth token endpoint. */
export function postTokenRequest(
  client: SanityClient,
  params: URLSearchParams,
  tag: string,
): Promise<TokenEndpointResponse> {
  return client.request<TokenEndpointResponse>({
    method: 'POST',
    url: '/auth/oauth/token',
    headers: {'content-type': 'application/x-www-form-urlencoded'},
    body: params.toString(),
    tag,
  })
}

/** POSTs a token to the OAuth revoke endpoint. */
export function postRevokeRequest(
  client: SanityClient,
  token: string,
  clientId: string,
): Promise<void> {
  const params = new URLSearchParams({token, client_id: clientId})
  return client.request<void>({
    method: 'POST',
    url: '/auth/oauth/revoke',
    headers: {'content-type': 'application/x-www-form-urlencoded'},
    body: params.toString(),
    tag: 'oauth.revoke',
  })
}

/**
 * Whether `tokens` has a refresh token the token endpoint would still accept: one that hasn't
 * passed its `refresh_token_timeout`.
 *
 * @internal
 */
export function hasUsableRefreshToken(
  tokens: OAuthTokens | null | undefined,
): tokens is OAuthTokens & {refreshToken: string} {
  if (!tokens?.refreshToken) return false
  return !tokens.refreshTokenExpiresAt || tokens.refreshTokenExpiresAt.getTime() > Date.now()
}

/**
 * Converts a token endpoint response to the {@link OAuthTokens} shape. `previous` is the pair a
 * refresh renews: when the endpoint keeps its refresh token, the refresh token keeps its timeout.
 */
export function toOAuthTokens(
  response: TokenEndpointResponse,
  previous?: OAuthTokens,
): OAuthTokens {
  let refreshTokenExpiresAt = response.refresh_token ? undefined : previous?.refreshTokenExpiresAt
  if (response.refresh_token_timeout !== undefined) {
    refreshTokenExpiresAt = new Date(Date.now() + response.refresh_token_timeout * 1000)
  }
  return {
    accessToken: response.access_token,
    tokenType: 'bearer',
    expiresIn: response.expires_in,
    expiresAt: new Date(Date.now() + response.expires_in * 1000),
    ...(response.refresh_token !== undefined && {refreshToken: response.refresh_token}),
    ...(refreshTokenExpiresAt !== undefined && {refreshTokenExpiresAt}),
  }
}
