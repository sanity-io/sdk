// The session outside a browser, as a CLI or a script would run it: no `document`, the pair kept
// in a file between runs, and a process that must be able to exit once the session is disposed.
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

import {firstValueFrom} from 'rxjs'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {createOAuthSessionInternal} from './createOAuthSession'
import {type OAuthSessionEndpoints, type OAuthTokenResponse} from './endpoints'
import {type OAuthSessionInstanceStorage} from './types'

const CLIENT_ID = 'oc-session-node-test'
const STORAGE_KEY = 'oauth-session-node-test'

function tokenResponse(accessToken: string, refreshToken: string): OAuthTokenResponse {
  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: 'bearer',
    expires_in: 3600,
  }
}

/** Keeps every item in one JSON file, read and written synchronously as the interface requires. */
function createFileStorage(file: string): OAuthSessionInstanceStorage {
  const read = (): Record<string, string> => {
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>
    } catch {
      return {}
    }
  }
  const write = (items: Record<string, string>) => writeFileSync(file, JSON.stringify(items))
  return {
    getItem: (key) => read()[key] ?? null,
    setItem: (key, value) => write({...read(), [key]: value}),
    removeItem(key) {
      const {[key]: _removed, ...rest} = read()
      write(rest)
    },
  }
}

function createEndpoints() {
  return {
    refresh: vi.fn<OAuthSessionEndpoints['refresh']>(async () =>
      tokenResponse('access-2', 'refresh-2'),
    ),
    revoke: vi.fn<OAuthSessionEndpoints['revoke']>(async () => {}),
  }
}

/** The timers holding the process open, as Node counts them. */
const pendingTimers = () =>
  process.getActiveResourcesInfo().filter((resource) => resource === 'Timeout').length

let dir: string
let file: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oauth-session-'))
  file = join(dir, 'auth.json')
})

afterEach(() => {
  rmSync(dir, {recursive: true, force: true})
})

describe('createOAuthSession in Node', () => {
  it('runs without a document', () => {
    expect(typeof document).toBe('undefined')
  })

  it('keeps the pair in a file for the next run, which renews it', async () => {
    const firstRun = createOAuthSessionInternal({
      clientId: CLIENT_ID,
      storageKey: STORAGE_KEY,
      endpoints: createEndpoints(),
      storage: createFileStorage(file),
    })
    await firstRun.beginSignIn().complete(tokenResponse('access-1', 'refresh-1'))
    firstRun.dispose()

    const endpoints = createEndpoints()
    const nextRun = createOAuthSessionInternal({
      clientId: CLIENT_ID,
      storageKey: STORAGE_KEY,
      endpoints,
      storage: createFileStorage(file),
    })
    expect(nextRun.get()).toMatchObject({accessToken: 'access-1'})
    await expect(firstValueFrom(nextRun.auth)).resolves.toMatchObject({
      token: 'access-1',
    })

    await expect(nextRun.renew('access-1')).resolves.toMatchObject({accessToken: 'access-2'})
    expect(endpoints.refresh).toHaveBeenCalledWith({
      clientId: CLIENT_ID,
      refreshToken: 'refresh-1',
    })
    expect(JSON.parse(createFileStorage(file).getItem(STORAGE_KEY)!)).toMatchObject({
      accessToken: 'access-2',
      refreshToken: 'refresh-2',
    })
    nextRun.dispose()
  })

  it('leaves no timer behind once disposed, so the process can exit', async () => {
    const before = pendingTimers()
    const session = createOAuthSessionInternal({
      clientId: CLIENT_ID,
      storageKey: STORAGE_KEY,
      endpoints: createEndpoints(),
      storage: createFileStorage(file),
    })
    await session.beginSignIn().complete(tokenResponse('access-1', 'refresh-1'))
    session.keepAlive()
    expect(pendingTimers()).toBeGreaterThan(before)

    session.dispose()

    expect(pendingTimers()).toBe(before)
  })
})
