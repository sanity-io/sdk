import {describe, expect, it, vi} from 'vitest'

import {
  createOAuthTokenEndpoints,
  OAuthTokenRequestError,
  OAuthTokenRequestTimeoutError,
} from './endpoints'

function respond(status: number, body: unknown) {
  return vi.fn<typeof fetch>(
    async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), {status}),
  )
}

const HOSTS = {issuer: 'https://api.sanity.io', projectId: 'p1'}

// The authorization code grant a sign-in ends with
const EXCHANGE = {
  grant_type: 'authorization_code',
  client_id: 'oc-1',
  redirect_uri: 'http://localhost:3333',
  code: 'c',
  code_verifier: 'v',
}

describe('createOAuthTokenEndpoints', () => {
  it('posts a token request as a form without credentials', async () => {
    const fetchImpl = respond(200, {access_token: 'a', token_type: 'bearer', expires_in: 3600})
    await createOAuthTokenEndpoints({...HOSTS, fetch: fetchImpl}).requestToken(EXCHANGE)

    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('https://p1.api.sanity.io/v1/auth/oauth/token?tag=sanity.sdk.auth.oauth.token')
    expect(init).toMatchObject({method: 'POST', credentials: 'omit'})
    expect(Object.fromEntries(new URLSearchParams(String(init?.body)))).toEqual({
      grant_type: 'authorization_code',
      client_id: 'oc-1',
      redirect_uri: 'http://localhost:3333',
      code: 'c',
      code_verifier: 'v',
    })
  })

  it('posts the refresh as a form without credentials', async () => {
    const fetchImpl = respond(200, {access_token: 'a', token_type: 'bearer', expires_in: 3600})
    await createOAuthTokenEndpoints({...HOSTS, fetch: fetchImpl}).refresh({
      clientId: 'oc-1',
      refreshToken: 'r',
    })

    const [, init] = fetchImpl.mock.calls[0]
    expect(Object.fromEntries(new URLSearchParams(String(init?.body)))).toEqual({
      grant_type: 'refresh_token',
      client_id: 'oc-1',
      refresh_token: 'r',
    })
  })

  it('sends token and revoke requests to the project host, which applies its CORS origins', async () => {
    // The issuer's own host only allows a fixed list of origins (localhost, sanity.studio), so a
    // studio anywhere else could never exchange its code there, whatever the project allows.
    const fetchImpl = respond(200, {access_token: 'a', token_type: 'bearer', expires_in: 3600})
    const endpoints = createOAuthTokenEndpoints({
      issuer: 'https://api.sanity.work',
      projectId: 'p1',
      fetch: fetchImpl,
    })
    await endpoints.requestToken(EXCHANGE)
    await endpoints.refresh({clientId: 'oc-1', refreshToken: 'r'})
    await endpoints.revoke({clientId: 'oc-1', token: 't'})

    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      'https://p1.api.sanity.work/v1/auth/oauth/token?tag=sanity.sdk.auth.oauth.token',
      'https://p1.api.sanity.work/v1/auth/oauth/token?tag=sanity.sdk.auth.oauth.refresh',
      'https://p1.api.sanity.work/v1/auth/oauth/revoke?tag=sanity.sdk.auth.oauth.revoke',
    ])
  })

  it('leaves the resource indicator off the token, refresh and revoke requests', async () => {
    // The server keeps the resource with the grant and applies it to every token it issues
    // from it, so only the authorization request names it.
    const fetchImpl = respond(200, {access_token: 'a', token_type: 'bearer', expires_in: 3600})
    const endpoints = createOAuthTokenEndpoints({...HOSTS, fetch: fetchImpl})
    await endpoints.requestToken(EXCHANGE)
    await endpoints.refresh({clientId: 'oc-1', refreshToken: 'r'})
    await endpoints.revoke({clientId: 'oc-1', token: 't'})

    expect(fetchImpl).toHaveBeenCalledTimes(3)
    for (const [url, init] of fetchImpl.mock.calls) {
      expect(new URL(String(url)).searchParams.has('resource')).toBe(false)
      expect(new URLSearchParams(String(init?.body)).has('resource')).toBe(false)
    }
  })

  it.each([
    ['an empty body', ''],
    ['a non-JSON body', 'ok'],
    ['a missing access token', {token_type: 'bearer', expires_in: 3600}],
    ['a non-bearer token type', {access_token: 'a', token_type: 'mac', expires_in: 3600}],
    ['a non-positive lifetime', {access_token: 'a', token_type: 'bearer', expires_in: 0}],
    [
      'an empty refresh token',
      {access_token: 'a', token_type: 'Bearer', expires_in: 60, refresh_token: ''},
    ],
  ])('rejects a successful response with %s', async (_label, body) => {
    const endpoints = createOAuthTokenEndpoints({...HOSTS, fetch: respond(200, body)})
    await expect(endpoints.requestToken(EXCHANGE)).rejects.toThrow('malformed token response')
    await expect(endpoints.refresh({clientId: 'oc-1', refreshToken: 'r'})).rejects.toThrow(
      'malformed token response',
    )
  })

  it('reads how long the refresh token may be held unused', async () => {
    // draft-ietf-oauth-refresh-token-expiration: integer seconds, relative to the response.
    const endpoints = createOAuthTokenEndpoints({
      ...HOSTS,
      fetch: respond(200, {
        access_token: 'a',
        token_type: 'bearer',
        expires_in: 3600,
        refresh_token: 'r',
        refresh_token_timeout: 7_776_000,
      }),
    })
    await expect(endpoints.refresh({clientId: 'oc-1', refreshToken: 'r'})).resolves.toEqual({
      access_token: 'a',
      token_type: 'bearer',
      expires_in: 3600,
      refresh_token: 'r',
      refresh_token_timeout: 7_776_000,
    })
    await expect(endpoints.requestToken(EXCHANGE)).resolves.toMatchObject({
      refresh_token_timeout: 7_776_000,
    })
  })

  it.each([
    ['missing', undefined],
    ['zero', 0],
    ['negative', -60],
    ['a string', '7776000'],
    ['null', null],
  ])('ignores a refresh token timeout that is %s', async (_label, timeout) => {
    // The tokens are still good, so the response is used as if it had no timeout.
    const endpoints = createOAuthTokenEndpoints({
      ...HOSTS,
      fetch: respond(200, {
        access_token: 'a',
        token_type: 'bearer',
        expires_in: 3600,
        refresh_token: 'r',
        refresh_token_timeout: timeout,
      }),
    })
    const response = await endpoints.refresh({clientId: 'oc-1', refreshToken: 'r'})
    expect(response).toEqual({
      access_token: 'a',
      token_type: 'bearer',
      expires_in: 3600,
      refresh_token: 'r',
    })
    expect(response).not.toHaveProperty('refresh_token_timeout')
  })

  it('reports the OAuth error code of a failed request', async () => {
    const endpoints = createOAuthTokenEndpoints({
      ...HOSTS,
      fetch: respond(400, {error: 'invalid_grant', error_description: 'used'}),
    })
    const error = await endpoints.refresh({clientId: 'oc-1', refreshToken: 'r'}).catch((e) => e)

    expect(error).toBeInstanceOf(OAuthTokenRequestError)
    expect(error).toMatchObject({statusCode: 400, error: 'invalid_grant'})
  })

  it('recognises the error code in the token endpoint error body the API sends today', async () => {
    // The API wraps its OAuth errors in its generic error shape (`error` is the HTTP reason
    // phrase, the code is only in `message`) instead of the RFC 6749 body. Until that is fixed
    // server side, a refused refresh token must still be recognised as `invalid_grant`, or the
    // studio cannot tell a dead session from a transient failure.
    const fetchImpl = respond(400, {
      statusCode: 400,
      error: 'Bad Request',
      message: 'Invalid grant: refresh token is invalid',
    })
    const err = await createOAuthTokenEndpoints({...HOSTS, fetch: fetchImpl})
      .refresh({clientId: 'oc-1', refreshToken: 'r'})
      .catch((e: unknown) => e)

    expect(err).toBeInstanceOf(OAuthTokenRequestError)
    expect((err as OAuthTokenRequestError).error).toBe('invalid_grant')
    expect((err as OAuthTokenRequestError).statusCode).toBe(400)
  })

  it('times out a request that never answers, as a transient error', async () => {
    const hanging = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))
        }),
    )
    const endpoints = createOAuthTokenEndpoints({...HOSTS, fetch: hanging, timeoutMs: 10})

    const error = await endpoints.refresh({clientId: 'oc-1', refreshToken: 'r'}).catch((e) => e)

    expect(error).toBeInstanceOf(OAuthTokenRequestTimeoutError)
    expect(error).not.toBeInstanceOf(OAuthTokenRequestError)
  })
  it('tags the requests with the given prefix', async () => {
    const fetchImpl = respond(200, {access_token: 'a', token_type: 'bearer', expires_in: 3600})
    const endpoints = createOAuthTokenEndpoints({
      ...HOSTS,
      requestTagPrefix: 'sanity.studio.auth',
      fetch: fetchImpl,
    })
    await endpoints.refresh({clientId: 'oc-1', refreshToken: 'r'})
    await endpoints.revoke({clientId: 'oc-1', token: 't'})

    expect(
      fetchImpl.mock.calls.map(([url]) => new URL(String(url)).searchParams.get('tag')),
    ).toEqual(['sanity.studio.auth.oauth.refresh', 'sanity.studio.auth.oauth.revoke'])
  })

  it('ignores a trailing slash in the issuer', async () => {
    const fetchImpl = respond(200, {access_token: 'a', token_type: 'bearer', expires_in: 3600})
    await createOAuthTokenEndpoints({
      issuer: 'https://api.sanity.io/',
      projectId: 'p1',
      fetch: fetchImpl,
    }).refresh({clientId: 'oc-1', refreshToken: 'r'})

    expect(new URL(String(fetchImpl.mock.calls[0][0])).pathname).toBe('/v1/auth/oauth/token')
  })
})
