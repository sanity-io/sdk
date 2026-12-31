import {describe, expect, it, onTestFinished, vi} from 'vitest'

import {type SanityConfig} from '../config/sanityConfig'
import {uninstallTestMessageBus} from '../dashboard/messageBus/__fixtures__/uninstallTestMessageBus'
import {installMessageBus} from '../dashboard/messageBus/bus'
import {getStudioAuthSource, isStudioConfig, resolveAuthMode} from './authMode'

describe('resolveAuthMode', () => {
  it('returns "studio" when studio config is provided', () => {
    const config: SanityConfig = {studio: {}}
    expect(resolveAuthMode(config, 'https://example.com')).toBe('studio')
  })

  it('returns "dashboard" when _context URL param has a non-empty JSON object', () => {
    const context = encodeURIComponent(JSON.stringify({orgId: '123'}))
    const href = `https://example.com?_context=${context}`
    expect(resolveAuthMode({}, href)).toBe('dashboard')
  })

  it('returns "dashboard" when a message bus is installed', () => {
    vi.stubGlobal('__SANITY_APP_ID__', 'app')
    installMessageBus({appId: 'dashboard'})
    onTestFinished(() => {
      uninstallTestMessageBus()
      vi.unstubAllGlobals()
    })
    expect(resolveAuthMode({}, 'https://example.com')).toBe('dashboard')
  })

  it('returns "standalone" by default', () => {
    expect(resolveAuthMode({}, 'https://example.com')).toBe('standalone')
  })

  it('returns "oauth" when auth.oauth config is provided', () => {
    const config: SanityConfig = {
      auth: {oauth: {clientId: 'c', redirectUri: 'https://app/cb', organizationId: 'o'}},
    }
    expect(resolveAuthMode(config, 'https://example.com')).toBe('oauth')
  })

  it('prefers "oauth" over dashboard context detection', () => {
    const context = encodeURIComponent(JSON.stringify({orgId: '123'}))
    const href = `https://example.com?_context=${context}`
    const config: SanityConfig = {
      auth: {oauth: {clientId: 'c', redirectUri: 'https://app/cb', organizationId: 'o'}},
    }
    expect(resolveAuthMode(config, href)).toBe('oauth')
  })

  it('returns "standalone" for the application that installed the message bus', () => {
    vi.stubGlobal('__SANITY_APP_ID__', 'dashboard')
    installMessageBus({appId: 'dashboard'})
    onTestFinished(() => {
      uninstallTestMessageBus()
      vi.unstubAllGlobals()
    })
    expect(resolveAuthMode({}, 'https://example.com')).toBe('standalone')
  })

  it('prefers "oauth" over an installed message bus', () => {
    installMessageBus({appId: 'dashboard'})
    onTestFinished(uninstallTestMessageBus)
    const config: SanityConfig = {
      auth: {oauth: {clientId: 'c', redirectUri: 'https://app/cb', organizationId: 'o'}},
    }
    expect(resolveAuthMode(config, 'https://example.com')).toBe('oauth')
  })

  it('prefers "studio" over oauth config', () => {
    const config: SanityConfig = {
      studio: {},
      auth: {oauth: {clientId: 'c', redirectUri: 'https://app/cb', organizationId: 'o'}},
    }
    expect(resolveAuthMode(config, 'https://example.com')).toBe('studio')
  })
})

describe('isStudioConfig', () => {
  it('returns true when studio config is provided', () => {
    expect(isStudioConfig({studio: {}})).toBe(true)
  })

  it('returns false for empty config', () => {
    expect(isStudioConfig({})).toBe(false)
  })
})

describe('getStudioAuthSource', () => {
  const source = {subscribe: () => ({unsubscribe() {}})}

  it.each<{name: string; studio: SanityConfig['studio']; expected: unknown}>([
    {name: 'no studio config', studio: undefined, expected: undefined},
    {name: 'no auth', studio: {}, expected: undefined},
    {name: 'an empty auth object', studio: {auth: {}}, expected: undefined},
    {
      name: 'a token source left undefined',
      studio: {auth: {token: undefined}},
      expected: undefined,
    },
    {name: 'an auth source', studio: {auth: source}, expected: {auth: source}},
    {name: 'a token source', studio: {auth: {token: source}}, expected: {token: source}},
  ])('finds $expected for $name', ({studio, expected}) => {
    expect(getStudioAuthSource({studio})).toEqual(expected)
  })

  it('takes an auth source that also has a token as the auth source', () => {
    const both = {...source, token: source}

    expect(getStudioAuthSource({studio: {auth: both}})).toEqual({auth: both})
  })
})
