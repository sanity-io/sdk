// Requests to the token and revocation endpoints of the Sanity API (`/v1/auth/oauth/token` and
// `/v1/auth/oauth/revoke`), which an OAuth session needs to renew and end itself.
//
// These use `fetch` rather than a Sanity client: the endpoints are form-encoded, unversioned, and
// must never carry the credentials of the session they manage.

/** @beta */
export interface OAuthTokenResponse {
  access_token: string
  token_type: string
  expires_in: number
  refresh_token?: string
  /**
   * How many seconds the refresh token can go unused before it expires
   * (draft-ietf-oauth-refresh-token-expiration). Every renewal gives a new refresh token with the
   * full timeout.
   */
  refresh_token_timeout?: number
}

/**
 * An error response from an OAuth endpoint. `error` is the RFC 6749 error code when the server
 * sent one, e.g. `invalid_grant` for a refresh token that was already used, expired, or whose
 * session was revoked.
 *
 * @beta
 */
export class OAuthTokenRequestError extends Error {
  readonly statusCode: number
  readonly error: string | undefined
  /** Whether the body had an `error` at all, whether or not it was a usable code. */
  readonly sentError: boolean

  constructor(statusCode: number, body: unknown, options?: ErrorOptions) {
    const parsed =
      typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {}
    const rawError = typeof parsed['error'] === 'string' ? parsed['error'] : undefined
    const description =
      typeof parsed['error_description'] === 'string'
        ? parsed['error_description']
        : typeof parsed['message'] === 'string'
          ? parsed['message']
          : undefined
    super(
      `OAuth request failed (${statusCode})${rawError ? `: ${rawError}` : ''}${description ? ` - ${description}` : ''}`,
      options,
    )
    this.name = 'OAuthTokenRequestError'
    this.statusCode = statusCode
    this.sentError = rawError !== undefined
    this.error = rfcErrorCode(rawError) ?? errorCodeFromMessage(description)
  }
}

/** RFC 6749 section 5.2 error codes, and the text the API's error wrapper puts in front of them. */
const RFC_ERROR_CODES = new Set([
  'invalid_request',
  'invalid_client',
  'invalid_grant',
  'unauthorized_client',
  'unsupported_grant_type',
  'invalid_scope',
  'server_error',
  'temporarily_unavailable',
])

/** The shape of an RFC 6749 error code. Anything else from a server is free text. */
const OAUTH_ERROR_CODE = /^[a-z_]{1,64}$/

/**
 * Whether `value` has the shape of an OAuth error code (RFC 6749): lowercase letters and
 * underscores, at most 64 characters. Use it before showing or reporting a code a server sent.
 *
 * @beta
 */
export function isOAuthErrorCode(value: string): boolean {
  return OAUTH_ERROR_CODE.test(value)
}

function rfcErrorCode(value: string | undefined): string | undefined {
  return value !== undefined && OAUTH_ERROR_CODE.test(value) ? value : undefined
}

/**
 * The API currently answers token endpoint failures in its generic error shape,
 * `{"statusCode": 400, "error": "Bad Request", "message": "Invalid grant: refresh token is invalid"}`,
 * where `error` is the HTTP reason phrase and the OAuth code survives only as the prefix of
 * `message`. Recover it from there, so a refused refresh token still reads as `invalid_grant`.
 * Remove once the endpoint sends the RFC 6749 body.
 */
function errorCodeFromMessage(message: string | undefined): string | undefined {
  const prefix = message?.split(':')[0]?.trim().toLowerCase().replace(/\s+/g, '_')
  return prefix && RFC_ERROR_CODES.has(prefix) ? prefix : undefined
}

/**
 * An OAuth request that did not answer in time. Transient, like a network error: it says nothing
 * about the session.
 *
 * @beta
 */
export class OAuthTokenRequestTimeoutError extends Error {
  /** Lets a host's request error handler treat it like any other network failure. */
  // fallow-ignore-next-line unused-class-member -- read by duck typing in hosts that classify network errors, such as Sanity Studio
  readonly isNetworkError = true

  constructor(url: string, timeoutMs: number, cause: unknown) {
    super(`OAuth request timed out after ${timeoutMs}ms: ${url}`, {cause})
    this.name = 'OAuthTokenRequestTimeoutError'
  }
}

/**
 * Checks that a successful token endpoint body is a usable bearer token response. A 200 alone
 * does not guarantee it, and persisting a malformed body would store a credential that can never
 * authenticate.
 */
function toTokenResponse(body: unknown): OAuthTokenResponse {
  const response =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {}
  const {access_token, token_type, expires_in, refresh_token, refresh_token_timeout} = response
  if (
    !isNonEmptyString(access_token) ||
    typeof token_type !== 'string' ||
    token_type.toLowerCase() !== 'bearer' ||
    !isPositiveNumber(expires_in) ||
    (refresh_token !== undefined && !isNonEmptyString(refresh_token))
  ) {
    throw new Error('OAuth token endpoint returned a malformed token response')
  }
  return {
    access_token,
    token_type,
    expires_in,
    refresh_token,
    // Ignore a value that is not a positive number. The tokens are still good.
    ...(isPositiveNumber(refresh_token_timeout) ? {refresh_token_timeout} : {}),
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

/**
 * The requests an OAuth session makes on its own: renewing the pair and revoking its tokens.
 *
 * @beta
 */
export interface OAuthSessionEndpoints {
  /**
   * Redeems a refresh token. When the token endpoint answers with an error, reject with an
   * `OAuthTokenRequestError`, as `createOAuthTokenEndpoints` does: that's how the session tells
   * a refused refresh token, which ends the sign-in, from a failure worth trying again.
   */
  refresh: (params: {clientId: string; refreshToken: string}) => Promise<OAuthTokenResponse>
  revoke: (params: {clientId: string; token: string}) => Promise<void>
}

/**
 * The session's requests, and any other grant at the token endpoint, such as the authorization
 * code grant a sign-in ends with.
 *
 * @beta
 */
export interface OAuthTokenEndpoints extends OAuthSessionEndpoints {
  requestToken: (fields: Record<string, string>) => Promise<OAuthTokenResponse>
}

/**
 * How long an OAuth request may take. A refresh runs under a lock that a sign-in waits for,
 * so a request that never settles must not be able to hold it forever.
 */
const OAUTH_REQUEST_TIMEOUT_MS = 30_000

/** @beta */
export interface OAuthTokenEndpointOptions {
  /** The authorization server's issuer identifier, the API origin, e.g. `https://api.sanity.io`. */
  issuer: string
  projectId: string
  /**
   * Prefix of the request tags. Refreshes are tagged `<prefix>.oauth.refresh`, other token
   * requests `<prefix>.oauth.token`, and revocations `<prefix>.oauth.revoke`. Defaults to
   * `sanity.sdk.auth`.
   */
  requestTagPrefix?: string
  /** The `fetch` to send the requests with. Defaults to the global `fetch`; meant for tests. */
  fetch?: typeof fetch
  /** How long a request may take, in milliseconds. Defaults to 30 seconds; meant for tests. */
  timeoutMs?: number
}

/**
 * The token and revocation requests go to the project's API host rather than the issuer: that
 * host checks the origin against the project's CORS settings, while the issuer's own host only
 * allows a fixed list of origins (localhost and sanity.studio), so an app hosted anywhere else
 * could not complete a sign-in.
 *
 * @beta
 */
export function createOAuthTokenEndpoints({
  issuer,
  projectId,
  requestTagPrefix = 'sanity.sdk.auth',
  fetch: fetchImpl = (...args) => fetch(...args),
  timeoutMs = OAUTH_REQUEST_TIMEOUT_MS,
}: OAuthTokenEndpointOptions): OAuthTokenEndpoints {
  // The project host, the way the client derives it from `apiHost`. Parsed, so a trailing slash
  // in the issuer doesn't end up in the path.
  const {protocol, host} = new URL(issuer)
  const projectHost = `${protocol}//${projectId}.${host}`
  // A refresh goes to the token endpoint but gets its own tag, as in the SDK's existing OAuth
  // requests.
  const endpoint = (name: 'token' | 'revoke', tag: 'token' | 'refresh' | 'revoke' = name) =>
    `${projectHost}/v1/auth/oauth/${name}?tag=${encodeURIComponent(`${requestTagPrefix}.oauth.${tag}`)}`

  async function postForm<T>(url: string, fields: Record<string, string>): Promise<T> {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs)
    try {
      return await request<T>(url, fields, controller.signal)
    } catch (err) {
      if (controller.signal.aborted) throw new OAuthTokenRequestTimeoutError(url, timeoutMs, err)
      throw err
    } finally {
      clearTimeout(timeoutId)
    }
  }

  async function request<T>(
    url: string,
    fields: Record<string, string>,
    signal: AbortSignal,
  ): Promise<T> {
    const response = await fetchImpl(url, {
      signal,
      method: 'POST',
      headers: {
        'accept': 'application/json',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(fields).toString(),
      // Never send the cookie of the session these endpoints manage.
      credentials: 'omit',
    })
    const text = await response.text()
    let body: unknown = text
    try {
      body = text ? JSON.parse(text) : undefined
    } catch {
      // Not JSON: keep the raw text for the error message.
    }
    if (!response.ok) throw new OAuthTokenRequestError(response.status, body)
    return body as T
  }

  const requestToken = async (fields: Record<string, string>) =>
    toTokenResponse(await postForm(endpoint('token'), fields))

  return {
    requestToken,

    refresh: async ({clientId, refreshToken}) =>
      toTokenResponse(
        await postForm(endpoint('token', 'refresh'), {
          grant_type: 'refresh_token',
          client_id: clientId,
          refresh_token: refreshToken,
        }),
      ),

    // RFC 7009: the server answers 200 whether or not the token was valid.
    revoke: async ({clientId, token}) => {
      await postForm(endpoint('revoke'), {client_id: clientId, token})
    },
  }
}
