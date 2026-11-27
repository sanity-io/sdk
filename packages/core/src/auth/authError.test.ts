import {describe, expect, it} from 'vitest'

import {AuthError, toAuthError} from './authError'
import {OAuthError} from './oauth/oauthError'

describe('toAuthError', () => {
  it('keeps the message of the error it wraps', () => {
    const originalError = new Error('Authentication failed')
    const authError = toAuthError(originalError)

    expect(authError).toBeInstanceOf(AuthError)
    expect(authError.message).toBe('Authentication failed')
    expect(authError.cause).toBe(originalError)
  })

  it('keeps the message of a non-error object with a message property', () => {
    const customError = {message: 'Custom error message'}
    const authError = toAuthError(customError)

    expect(authError.message).toBe('Custom error message')
    expect(authError.cause).toBe(customError)
  })

  it('leaves the message empty for an object without a message property', () => {
    const nonError = {foo: 'bar'}
    const authError = toAuthError(nonError)

    expect(authError.message).toBe('')
    expect(authError.cause).toBe(nonError)
  })

  it('leaves the message empty for a primitive value', () => {
    const authError = toAuthError('string error')

    expect(authError.message).toBe('')
    expect(authError.cause).toBe('string error')
  })

  it('returns an OAuthError as it is', () => {
    const refusal = new OAuthError('invalid_target')

    expect(toAuthError(refusal)).toBe(refusal)
  })
})
